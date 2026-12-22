package com.skyblocknooobb.evalpulse

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.pow
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "EvalPulse"
    }

    private lateinit var webView: WebView
    private var sfProcess: java.lang.Process? = null
    private var sfWriter: BufferedWriter? = null
    private var sfReader: BufferedReader? = null
    private val writerLock = Any()

    // Coordinates UCI stop/isready/go so stale bestmove lines from fast moves
    // or premoves can never leak into a newer search request.
    private val activeRequestId = AtomicInteger(0)
    private val latestRequestId = AtomicInteger(0)
    private val waitingForReady = AtomicBoolean(false)
    private var pendingCommands: List<String>? = null
    private var pendingRequestId: Int = 0
    private var isDestroyedFlag = false

    // Cache last-sent engine options to avoid redundant setoption overhead
    // that slows down Stockfish between moves.
    private var lastMultiPv: Int = -1
    private var lastLimitStrength: Boolean? = null
    private var lastElo: Int = -1
    private var lastSkillLevel: Int = -1

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.parseColor("#131A26")
        window.navigationBarColor = Color.parseColor("#131A26")

        startNativeStockfish()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#131A26"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.userAgentString = settings.userAgentString.replace("; wv", "")
            webChromeClient = WebChromeClient()

            addJavascriptInterface(StockfishBridge(), "NativeStockfish")

            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (url != null && url.contains("chess.com")) {
                        injectEvalPulse(view)
                    }
                }
            }
        }

        setContentView(webView)
        webView.loadUrl("https://www.chess.com/play")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })
    }

    private fun startNativeStockfish() {
        try {
            val libPath = "${applicationInfo.nativeLibraryDir}/libstockfish19.so"
            sfProcess = ProcessBuilder(libPath).redirectErrorStream(true).start()
            sfWriter = BufferedWriter(OutputStreamWriter(sfProcess!!.outputStream))
            sfReader = BufferedReader(InputStreamReader(sfProcess!!.inputStream))

            val startupThreads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
            sendUciBatch(
                listOf(
                    "uci",
                    "setoption name Hash value 64",
                    "setoption name Threads value $startupThreads",
                    "setoption name Move Overhead value 10",
                    "setoption name Ponder value false",
                    "isready"
                )
            )

            Thread({
                try {
                    while (!isDestroyedFlag) {
                        val line = sfReader?.readLine() ?: break

                        if (line == "readyok") {
                            var cmdsToSend: List<String>? = null
                            var reqId = 0
                            synchronized(writerLock) {
                                if (waitingForReady.get()) {
                                    cmdsToSend = pendingCommands
                                    reqId = pendingRequestId
                                    pendingCommands = null
                                    waitingForReady.set(false)
                                    if (cmdsToSend != null) {
                                        activeRequestId.set(reqId)
                                    }
                                }
                            }
                            cmdsToSend?.let { cmds ->
                                sendUciBatch(cmds)
                            }
                            continue
                        }

                        val reqId = activeRequestId.get()
                        if (waitingForReady.get() && (line.startsWith("info") || line.startsWith("bestmove"))) {
                            continue
                        }
                        if (reqId == 0 && (line.startsWith("info") || line.startsWith("bestmove"))) {
                            continue
                        }

                        val escaped = escapeForJs(line)
                        runOnUiThread {
                            if (!isDestroyedFlag && ::webView.isInitialized) {
                                webView.evaluateJavascript(
                                    "window.onNativeSfLine && window.onNativeSfLine('$escaped', $reqId);",
                                    null
                                )
                            }
                        }
                    }
                } catch (e: Exception) {
                    if (!isDestroyedFlag) {
                        Log.e(TAG, "Stockfish reader thread stopped", e)
                    }
                }
            }, "StockfishReader").start()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to start native Stockfish binary", e)
        }
    }

    private fun escapeForJs(input: String): String {
        return input
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\r", "")
            .replace("\n", "\\n")
    }

    private fun sendUci(cmd: String) {
        synchronized(writerLock) {
            try {
                sfWriter?.write("$cmd\n")
                sfWriter?.flush()
            } catch (e: Exception) {
                Log.e(TAG, "Failed to send UCI command: $cmd", e)
            }
        }
    }

    private fun sendUciBatch(cmds: List<String>) {
        synchronized(writerLock) {
            try {
                val writer = sfWriter ?: return
                for (cmd in cmds) {
                    writer.write("$cmd\n")
                }
                writer.flush()
            } catch (e: Exception) {
                Log.e(TAG, "Failed to send UCI batch", e)
            }
        }
    }

    private fun buildSearchCommands(
        fen: String,
        elo: Int,
        depth: Int,
        style: String,
        isMaxElo: Boolean,
        isPonder: Boolean
    ): List<String> {
        // Use MultiPV=3 for personalities (faster than 4 while keeping strong variety)
        val multiPv = if (style != "best") 3 else 1
        val maxTime = when {
            depth <= 8 -> 120
            depth <= 12 -> 220
            depth <= 16 -> 360
            depth <= 22 -> 650
            else -> 1200
        }
        val goCmd = if (isPonder) "go ponder depth $depth" else "go depth $depth movetime $maxTime"

        val cmds = mutableListOf<String>()

        if (lastMultiPv != multiPv) {
            cmds.add("setoption name MultiPV value $multiPv")
            lastMultiPv = multiPv
        }

        if (isMaxElo || elo >= 3200 || style != "best") {
            if (lastLimitStrength != false) {
                cmds.add("setoption name UCI_LimitStrength value false")
                lastLimitStrength = false
            }
            if (lastSkillLevel != 20) {
                cmds.add("setoption name Skill Level value 20")
                lastSkillLevel = 20
            }
            cmds.add("position fen $fen")
            cmds.add(goCmd)
        } else if (elo >= 1320) {
            if (lastLimitStrength != true) {
                cmds.add("setoption name UCI_LimitStrength value true")
                lastLimitStrength = true
            }
            if (lastElo != elo) {
                cmds.add("setoption name UCI_Elo value $elo")
                lastElo = elo
            }
            cmds.add("position fen $fen")
            cmds.add(goCmd)
        } else {
            val ratio = ((elo - 800f) / (1320f - 800f)).coerceIn(0f, 1f)
            val skill = (ratio * 3f).roundToInt()
            val nodes = (50 + ratio.pow(2) * 1200).roundToInt()
            if (lastLimitStrength != false) {
                cmds.add("setoption name UCI_LimitStrength value false")
                lastLimitStrength = false
            }
            if (lastSkillLevel != skill) {
                cmds.add("setoption name Skill Level value $skill")
                lastSkillLevel = skill
            }
            cmds.add("position fen $fen")
            cmds.add(if (isPonder) "go ponder nodes $nodes" else "go nodes $nodes")
        }
        return cmds
    }

    inner class StockfishBridge {
        @JavascriptInterface
        fun setOption(name: String, value: String) {
            sendUci("setoption name $name value $value")
        }

        @JavascriptInterface
        fun analyze(fen: String, elo: Int, depth: Int, style: String, isMaxElo: Boolean, isPonder: Boolean): Int {
            val reqId = latestRequestId.incrementAndGet()
            synchronized(writerLock) {
                val cmds = buildSearchCommands(fen, elo, depth, style, isMaxElo, isPonder)
                pendingCommands = cmds
                pendingRequestId = reqId
                activeRequestId.set(0)
                waitingForReady.set(true)
                try {
                    sfWriter?.write("stop\n")
                    sfWriter?.write("isready\n")
                    sfWriter?.flush()
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to queue Stockfish analysis", e)
                    waitingForReady.set(false)
                    pendingCommands = null
                }
            }
            return reqId
        }

        @JavascriptInterface
        fun stop() {
            latestRequestId.incrementAndGet()
            synchronized(writerLock) {
                pendingCommands = null
                activeRequestId.set(0)
                waitingForReady.set(false)
                try {
                    sfWriter?.write("stop\n")
                    sfWriter?.flush()
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to stop Stockfish", e)
                }
            }
        }
    }

    private fun injectEvalPulse(view: WebView?) {
        try {
            val jsCode = assets.open("overlay.js").bufferedReader().use { it.readText() }
            view?.evaluateJavascript(jsCode, null)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to inject overlay.js", e)
        }
    }

    override fun onDestroy() {
        isDestroyedFlag = true
        sendUci("quit")
        try {
            sfProcess?.destroy()
        } catch (_: Exception) {}
        super.onDestroy()
    }
}
