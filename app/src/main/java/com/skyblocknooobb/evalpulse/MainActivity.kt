package com.skyblocknooobb.evalpulse
import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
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
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private var sfProcess: Process? = null
    private var sfWriter: BufferedWriter? = null
    private var sfReaderThread: Thread? = null
    private val engineLock = Any()
    private val destroyed = AtomicBoolean(false)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.rgb(15, 23, 42)
        window.navigationBarColor = Color.rgb(15, 23, 42)
        webView = WebView(this).apply {
            setBackgroundColor(Color.rgb(15, 23, 42))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.userAgentString = settings.userAgentString.replace("; wv", "")
            webChromeClient = WebChromeClient()
            addJavascriptInterface(StockfishBridge(), "NativeStockfish")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return true
                    return uri.scheme != "https" || !isChessComHost(uri.host)
                }
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (url != null && isChessComUrl(url)) injectEvalPulse(view)
                }
            }
        }
        setContentView(webView)
        startNativeStockfish()
        webView.loadUrl("https://www.chess.com/play")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })
    }

    private fun isChessComHost(host: String?): Boolean {
        val normalized = host?.lowercase() ?: return false
        return normalized == "chess.com" || normalized.endsWith(".chess.com")
    }
    private fun isChessComUrl(url: String): Boolean = try {
        val uri = android.net.Uri.parse(url)
        uri.scheme == "https" && isChessComHost(uri.host)
    } catch (_: Exception) { false }

    private fun startNativeStockfish() {
        if (destroyed.get() || sfProcess != null) return
        try {
            val libPath = applicationInfo.nativeLibraryDir + "/libstockfish19.so"
            val process = ProcessBuilder(libPath).redirectErrorStream(true).start()
            sfProcess = process
            sfWriter = BufferedWriter(OutputStreamWriter(process.outputStream))
            val reader = BufferedReader(InputStreamReader(process.inputStream))
            sfReaderThread = Thread({
                try {
                    while (!destroyed.get()) {
                        val line = reader.readLine() ?: break
                        val escaped = line.replace("\\", "\\\\").replace("'", "\\'")
                        runOnUiThread {
                            if (!destroyed.get() && ::webView.isInitialized) {
                                webView.evaluateJavascript("window.onNativeSfLine && window.onNativeSfLine('$escaped');", null)
                            }
                        }
                    }
                } catch (_: Exception) {
                } finally { try { reader.close() } catch (_: Exception) {} }
            }, "EvalPulse-Stockfish-Reader").apply { isDaemon = true; start() }
            sendUci("uci")
            sendUci("setoption name Hash value 32")
            sendUci("setoption name Threads value 2")
            sendUci("isready")
        } catch (_: Exception) { stopNativeStockfish() }
    }

    private fun sendUci(command: String) {
        synchronized(engineLock) {
            try {
                val writer = sfWriter ?: return
                if (destroyed.get()) return
                writer.write(command)
                writer.newLine()
                writer.flush()
            } catch (_: Exception) {}
        }
    }

    inner class StockfishBridge {
        @JavascriptInterface
        fun setOption(name: String, value: String) {
            when (name) {
                "Threads" -> sendUci("setoption name Threads value " + (value.toIntOrNull()?.coerceIn(1, 4) ?: 2))
                "Hash" -> sendUci("setoption name Hash value " + (value.toIntOrNull()?.coerceIn(16, 128) ?: 32))
            }
        }
        @JavascriptInterface
        fun analyze(fen: String, elo: Int, depth: Int, threads: Int, hashMb: Int) {
            if (!UciFenValidator.isValid(fen)) return
            val safeElo = elo.coerceIn(800, 3200)
            sendUci("stop")
            sendUci("setoption name Threads value " + threads.coerceIn(1, 4))
            sendUci("setoption name Hash value " + hashMb.coerceIn(16, 128))
            if (safeElo >= 3200) {
                sendUci("setoption name UCI_LimitStrength value false")
                sendUci("setoption name Skill Level value 20")
            } else if (safeElo >= 1320) {
                sendUci("setoption name UCI_LimitStrength value true")
                sendUci("setoption name Skill Level value 20")
                sendUci("setoption name UCI_Elo value $safeElo")
            } else {
                // Stockfish's UCI_Elo option starts at 1320; retain the legacy
                // Skill Level approximation for the lower end of the Elo slider.
                val ratio = (safeElo - 800f) / (1320f - 800f)
                val skill = (ratio * 3f).roundToInt().coerceIn(0, 3)
                sendUci("setoption name UCI_LimitStrength value false")
                sendUci("setoption name Skill Level value $skill")
            }
            sendUci("position fen $fen")
            sendUci("go depth " + depth.coerceIn(1, 30))
        }
        @JavascriptInterface
        fun stop() = sendUci("stop")
    }

    private fun injectEvalPulse(view: WebView?) {
        try {
            val jsCode = assets.open("overlay.js").bufferedReader().use { it.readText() }
            view?.evaluateJavascript(jsCode, null)
        } catch (_: Exception) {}
    }

    private fun stopNativeStockfish() {
        synchronized(engineLock) {
            try { sfWriter?.write("quit\n"); sfWriter?.flush() } catch (_: Exception) {}
            try { sfWriter?.close() } catch (_: Exception) {}
            sfWriter = null
        }
        try { sfProcess?.destroy() } catch (_: Exception) {}
        try {
            if (sfProcess?.waitFor(300, java.util.concurrent.TimeUnit.MILLISECONDS) == false) sfProcess?.destroyForcibly()
        } catch (_: Exception) { sfProcess?.destroyForcibly() }
        sfProcess = null
        sfReaderThread?.interrupt()
        sfReaderThread = null
    }
    override fun onDestroy() {
        destroyed.set(true)
        stopNativeStockfish()
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.removeJavascriptInterface("NativeStockfish")
            webView.destroy()
        }
        super.onDestroy()
    }
}
