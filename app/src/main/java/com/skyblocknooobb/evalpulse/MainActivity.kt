package com.skyblocknooobb.evalpulse

import android.annotation.SuppressLint
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.pow
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "EvalPulse"
    }

    // --- Review tab (EvalPulse Review) engine ---
    private val worker = Executors.newSingleThreadExecutor()
    private var engine: java.lang.Process? = null
    private var reader: BufferedReader? = null
    private var lastThreads = -1
    private var lastHash = -1
    private var lastMultiPv = -1
    private var lastLimitStrength: Boolean? = null
    private var lastElo = -1
    private var lastSkillLevel = -1

    // --- Chess.com tab (overlay.js) streaming engine (lazy-started) ---
    private var sfProcess: java.lang.Process? = null
    private var sfWriter: BufferedWriter? = null
    private var sfReader: BufferedReader? = null
    private val sfWriterLock = Any()
    private val sfStarted = AtomicBoolean(false)
    private val activeRequestId = AtomicInteger(0)
    private val latestRequestId = AtomicInteger(0)
    private val waitingForReady = AtomicBoolean(false)
    private var pendingCommands: List<String>? = null
    private var pendingRequestId: Int = 0
    private var sfLastMultiPv: Int = -1
    private var sfLastLimitStrength: Boolean? = null
    private var sfLastElo: Int = -1
    private var sfLastSkillLevel: Int = -1

    private var isDestroyedFlag = false

    private lateinit var reviewWebView: WebView
    private lateinit var browserWebView: WebView
    private var showingReview = true

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.parseColor("#101622")
        window.navigationBarColor = Color.parseColor("#101622")

        // Chess.com browser with board-scraping & SVG arrow overlay (no autoplay).
        browserWebView = WebView(this).apply {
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
            loadUrl("https://www.chess.com/play")
            visibility = View.GONE
        }

        // Local review/analysis WebView: consumer of the JSON Engine bridge.
        reviewWebView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#131A26"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            webChromeClient = WebChromeClient()
            addJavascriptInterface(Bridge(), "Engine")
            loadUrl("file:///android_asset/review.html")
        }

        val tabReview = createTabView("EvalPulse Review")
        val tabBrowser = createTabView("Chess.com")

        fun updateTabs(isReview: Boolean) {
            showingReview = isReview
            reviewWebView.visibility = if (isReview) View.VISIBLE else View.GONE
            browserWebView.visibility = if (isReview) View.GONE else View.VISIBLE

            tabReview.setTextColor(Color.parseColor(if (isReview) "#22d3ee" else "#94a3b8"))
            tabReview.setBackgroundColor(Color.parseColor(if (isReview) "#1c2536" else "#101622"))
            tabBrowser.setTextColor(Color.parseColor(if (!isReview) "#22d3ee" else "#94a3b8"))
            tabBrowser.setBackgroundColor(Color.parseColor(if (!isReview) "#1c2536" else "#101622"))

            // Stop active overlay search when returning to Review tab to save CPU/battery.
            if (isReview && sfStarted.get()) {
                stopOverlaySearch()
            }
        }

        tabReview.setOnClickListener { updateTabs(true) }
        tabBrowser.setOnClickListener { updateTabs(false) }
        updateTabs(true)

        val tabBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(Color.parseColor("#101622"))
            addView(tabReview, LinearLayout.LayoutParams(0, dp(42), 1f))
            addView(tabBrowser, LinearLayout.LayoutParams(0, dp(42), 1f))
        }

        val divider = View(this).apply {
            setBackgroundColor(Color.parseColor("#243247"))
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#131A26"))
            fitsSystemWindows = true
            addView(tabBar)
            addView(divider, LinearLayout.LayoutParams(-1, dp(1)))
            addView(reviewWebView, LinearLayout.LayoutParams(-1, 0, 1f))
            addView(browserWebView, LinearLayout.LayoutParams(-1, 0, 1f))
        }

        setContentView(root)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (!showingReview && browserWebView.canGoBack()) {
                    browserWebView.goBack()
                } else if (!showingReview) {
                    updateTabs(true)
                } else {
                    finish()
                }
            }
        })
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    private fun createTabView(label: String): TextView {
        return TextView(this).apply {
            text = label
            gravity = Gravity.CENTER
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            isClickable = true
            isFocusable = true
        }
    }

    // =========================================================================
    // Chess.com Overlay Injection & Streaming Stockfish Bridge (from v2.7)
    // =========================================================================

    private fun injectEvalPulse(view: WebView?) {
        try {
            val jsCode = assets.open("overlay.js").bufferedReader().use { it.readText() }
            view?.evaluateJavascript(jsCode, null)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to inject overlay.js", e)
        }
    }

    private fun ensureOverlayStockfishStarted() {
        if (sfStarted.get() && sfProcess != null) return
        synchronized(sfWriterLock) {
            if (sfStarted.get() && sfProcess != null) return
            try {
                val libPath = "${applicationInfo.nativeLibraryDir}/libstockfish19.so"
                sfProcess = ProcessBuilder(libPath).redirectErrorStream(true).start()
                sfWriter = BufferedWriter(OutputStreamWriter(sfProcess!!.outputStream))
                sfReader = BufferedReader(InputStreamReader(sfProcess!!.inputStream))
                sfStarted.set(true)

                val startupThreads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
                sendSfUciBatchLocked(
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
                                synchronized(sfWriterLock) {
                                    if (waitingForReady.get()) {
                                        cmdsToSend = pendingCommands
                                        reqId = pendingRequestId
                                        pendingCommands = null
                                        waitingForReady.set(false)
                                        if (cmdsToSend != null) {
                                            activeRequestId.set(reqId)
                                        }
                                    }
                                    cmdsToSend?.let { cmds ->
                                        sendSfUciBatchLocked(cmds)
                                    }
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
                                if (!isDestroyedFlag && ::browserWebView.isInitialized) {
                                    browserWebView.evaluateJavascript(
                                        "window.onNativeSfLine && window.onNativeSfLine('$escaped', $reqId);",
                                        null
                                    )
                                }
                            }
                        }
                    } catch (e: Exception) {
                        if (!isDestroyedFlag) {
                            Log.e(TAG, "Overlay Stockfish reader thread stopped", e)
                        }
                    } finally {
                        sfStarted.set(false)
                    }
                }, "OverlayStockfishReader").start()
            } catch (e: Exception) {
                sfStarted.set(false)
                Log.e(TAG, "Failed to start overlay Stockfish binary", e)
            }
        }
    }

    private fun escapeForJs(input: String): String {
        return input
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\r", "")
            .replace("\n", "\\n")
    }

    private fun sendSfUci(cmd: String) {
        synchronized(sfWriterLock) {
            try {
                sfWriter?.write("$cmd\n")
                sfWriter?.flush()
            } catch (e: Exception) {
                Log.e(TAG, "Failed to send overlay UCI command: $cmd", e)
            }
        }
    }

    private fun sendSfUciBatchLocked(cmds: List<String>) {
        try {
            val writer = sfWriter ?: return
            for (cmd in cmds) {
                writer.write("$cmd\n")
            }
            writer.flush()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send overlay UCI batch", e)
        }
    }

    private fun stopOverlaySearch() {
        latestRequestId.incrementAndGet()
        synchronized(sfWriterLock) {
            pendingCommands = null
            activeRequestId.set(0)
            waitingForReady.set(false)
            try {
                sfWriter?.write("stop\n")
                sfWriter?.flush()
            } catch (e: Exception) {
                Log.e(TAG, "Failed to stop overlay Stockfish", e)
            }
        }
    }

    private fun buildOverlaySearchCommands(
        fen: String,
        elo: Int,
        depth: Int,
        style: String,
        isMaxElo: Boolean,
        isPonder: Boolean
    ): List<String> {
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

        if (sfLastMultiPv != multiPv) {
            cmds.add("setoption name MultiPV value $multiPv")
            sfLastMultiPv = multiPv
        }

        if (isMaxElo || elo >= 3200 || style != "best") {
            if (sfLastLimitStrength != false) {
                cmds.add("setoption name UCI_LimitStrength value false")
                sfLastLimitStrength = false
            }
            if (sfLastSkillLevel != 20) {
                cmds.add("setoption name Skill Level value 20")
                sfLastSkillLevel = 20
            }
            cmds.add("position fen $fen")
            cmds.add(goCmd)
        } else if (elo >= 1320) {
            if (sfLastLimitStrength != true) {
                cmds.add("setoption name UCI_LimitStrength value true")
                sfLastLimitStrength = true
            }
            if (sfLastElo != elo) {
                cmds.add("setoption name UCI_Elo value $elo")
                sfLastElo = elo
            }
            cmds.add("position fen $fen")
            cmds.add(goCmd)
        } else {
            val ratio = ((elo - 800f) / (1320f - 800f)).coerceIn(0f, 1f)
            val skill = (ratio * 3f).roundToInt()
            val nodes = (50 + ratio.pow(2) * 1200).roundToInt()
            if (sfLastLimitStrength != false) {
                cmds.add("setoption name UCI_LimitStrength value false")
                sfLastLimitStrength = false
            }
            if (sfLastSkillLevel != skill) {
                cmds.add("setoption name Skill Level value $skill")
                sfLastSkillLevel = skill
            }
            cmds.add("position fen $fen")
            cmds.add(if (isPonder) "go ponder nodes $nodes" else "go nodes $nodes")
        }
        return cmds
    }

    inner class StockfishBridge {
        @JavascriptInterface
        fun setOption(name: String, value: String) {
            ensureOverlayStockfishStarted()
            sendSfUci("setoption name $name value $value")
        }

        @JavascriptInterface
        fun analyze(fen: String, elo: Int, depth: Int, style: String, isMaxElo: Boolean, isPonder: Boolean): Int {
            if (fen.contains('\n') || fen.contains('\r')) return -1
            ensureOverlayStockfishStarted()
            val reqId = latestRequestId.incrementAndGet()
            synchronized(sfWriterLock) {
                val cmds = buildOverlaySearchCommands(fen, elo, depth, style, isMaxElo, isPonder)
                pendingCommands = cmds
                pendingRequestId = reqId
                activeRequestId.set(0)
                waitingForReady.set(true)
                try {
                    sfWriter?.write("stop\n")
                    sfWriter?.write("isready\n")
                    sfWriter?.flush()
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to queue overlay Stockfish analysis", e)
                    waitingForReady.set(false)
                    pendingCommands = null
                }
            }
            return reqId
        }

        @JavascriptInterface
        fun stop() {
            stopOverlaySearch()
        }
    }

    // =========================================================================
    // Review Tab Engine Bridge (v3.1.1)
    // =========================================================================

    inner class Bridge {
        /** Searches run sequentially on a single worker thread so output never mixes. */
        @JavascriptInterface
        fun analyze(id: Int, fen: String, depth: Int, lines: Int, elo: Int, threads: Int, hashMb: Int) {
            if (fen.contains('\n') || fen.contains('\r')) return
            worker.execute {
                val reply = JSONObject().put("id", id)
                try {
                    val result = search(
                        fen = fen,
                        depth = depth.coerceIn(4, 24),
                        lines = lines.coerceIn(1, 4),
                        elo = elo,
                        threads = threads.coerceIn(1, 4),
                        hashMb = hashMb.coerceIn(16, 256)
                    )
                    reply.put("lines", result.lines)
                    reply.put("depth", result.depth)
                    reply.put("nps", result.nps)
                } catch (e: Exception) {
                    Log.e(TAG, "Stockfish search failed", e)
                    resetEngine()
                    reply.put("error", e.message ?: "Engine failed")
                }
                runOnUiThread {
                    if (::reviewWebView.isInitialized) {
                        reviewWebView.evaluateJavascript("window.onEngine && window.onEngine($reply);", null)
                    }
                }
            }
        }
    }

    private data class SearchResult(val lines: JSONArray, val depth: Int, val nps: Int)

    private fun send(cmd: String) {
        val out = engine!!.outputStream
        out.write("$cmd\n".toByteArray())
        out.flush()
    }

    private fun readUntil(prefix: String, onLine: (String) -> Unit = {}) {
        while (true) {
            val line = reader!!.readLine() ?: error("Engine stopped")
            onLine(line)
            if (line.startsWith(prefix)) return
        }
    }

    private fun resetEngine() {
        try { engine?.destroy() } catch (_: Exception) {}
        engine = null
        reader = null
        lastThreads = -1
        lastHash = -1
        lastMultiPv = -1
        lastLimitStrength = null
        lastElo = -1
        lastSkillLevel = -1
    }

    private fun search(fen: String, depth: Int, lines: Int, elo: Int, threads: Int, hashMb: Int): SearchResult {
        var optionsChanged = false
        if (engine == null) {
            engine = ProcessBuilder("${applicationInfo.nativeLibraryDir}/libstockfish19.so")
                .redirectErrorStream(true).start()
            reader = engine!!.inputStream.bufferedReader()
            send("uci")
            readUntil("uciok")
            send("setoption name Move Overhead value 10")
            send("setoption name Ponder value false")
            optionsChanged = true
        }

        if (lastHash != hashMb) {
            send("setoption name Hash value $hashMb")
            lastHash = hashMb
            optionsChanged = true
        }
        if (lastThreads != threads) {
            send("setoption name Threads value $threads")
            lastThreads = threads
            optionsChanged = true
        }
        if (lastMultiPv != lines) {
            send("setoption name MultiPV value $lines")
            lastMultiPv = lines
            optionsChanged = true
        }

        val maxTime = when {
            depth <= 8 -> 140
            depth <= 12 -> 300
            depth <= 16 -> 650
            depth <= 20 -> 1200
            else -> 2000
        }

        // Full Elo range: 0 or >=3200 = Max, 1320..3190 = UCI_Elo, 800..1319 = Skill Level + node limit
        val goCmd: String
        if (elo <= 0 || elo >= 3200) {
            if (lastLimitStrength != false) {
                send("setoption name UCI_LimitStrength value false")
                lastLimitStrength = false
                optionsChanged = true
            }
            if (lastSkillLevel != 20) {
                send("setoption name Skill Level value 20")
                lastSkillLevel = 20
                optionsChanged = true
            }
            goCmd = "go depth $depth movetime $maxTime"
        } else if (elo >= 1320) {
            if (lastLimitStrength != true) {
                send("setoption name UCI_LimitStrength value true")
                lastLimitStrength = true
                optionsChanged = true
            }
            val clamped = elo.coerceIn(1320, 3190)
            if (lastElo != clamped) {
                send("setoption name UCI_Elo value $clamped")
                lastElo = clamped
                optionsChanged = true
            }
            goCmd = "go depth $depth movetime $maxTime"
        } else {
            val ratio = ((elo - 800f) / (1320f - 800f)).coerceIn(0f, 1f)
            val skill = (ratio * 3f).roundToInt()
            val nodes = (60 + ratio.pow(2) * 1400).roundToInt()
            if (lastLimitStrength != false) {
                send("setoption name UCI_LimitStrength value false")
                lastLimitStrength = false
                optionsChanged = true
            }
            if (lastSkillLevel != skill) {
                send("setoption name Skill Level value $skill")
                lastSkillLevel = skill
                optionsChanged = true
            }
            goCmd = "go nodes $nodes"
        }

        // Skip redundant isready round-trip when options haven't changed
        if (optionsChanged) {
            send("isready")
            readUntil("readyok")
        }

        send("position fen $fen")
        send(goCmd)

        val best = sortedMapOf<Int, JSONObject>()
        val pvPattern = Regex("""\bmultipv (\d+).*?\bscore (cp|mate) (-?\d+).*?\bpv (\S+)(?:\s+(\S+))?""")
        val depthPattern = Regex("""\bdepth (\d+)""")
        val npsPattern = Regex("""\bnps (\d+)""")
        var reachedDepth = 0
        var reachedNps = 0

        readUntil("bestmove") { line ->
            depthPattern.find(line)?.groupValues?.get(1)?.toIntOrNull()?.let { reachedDepth = it }
            npsPattern.find(line)?.groupValues?.get(1)?.toIntOrNull()?.let { reachedNps = it }
            pvPattern.find(line)?.destructured?.let { (rank, type, value, move, replyMove) ->
                val v = value.toInt()
                val cp = if (type == "cp") v else if (v > 0) 10000 - v else -10000 - v
                val obj = JSONObject()
                    .put("cp", cp)
                    .put("type", type)
                    .put("raw", v)
                    .put("move", move)
                if (replyMove.isNotEmpty()) obj.put("reply", replyMove)
                best[rank.toInt()] = obj
            }
        }
        return SearchResult(JSONArray(best.values.toList()), reachedDepth, reachedNps)
    }

    override fun onDestroy() {
        isDestroyedFlag = true
        worker.shutdownNow()
        try {
            engine?.outputStream?.apply {
                write("quit\n".toByteArray())
                flush()
            }
        } catch (_: Exception) {}
        resetEngine()

        if (sfStarted.get()) {
            sendSfUci("quit")
        }
        try { sfProcess?.destroy() } catch (_: Exception) {}
        sfProcess = null
        sfWriter = null
        sfReader = null

        super.onDestroy()
    }
}
