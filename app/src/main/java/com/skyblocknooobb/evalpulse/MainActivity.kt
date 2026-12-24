package com.skyblocknooobb.evalpulse

import android.annotation.SuppressLint
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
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
        private const val APP_VERSION = "3.7.4"
        private val SUPPORTED_HOSTS = listOf("chess.com", "lichess.org", "taketaketake.com")
    }

    private class SitePage(val label: String, val icon: String, val url: String) {
        var web: WebView? = null
        lateinit var tab: TextView
    }

    private val pages = listOf(
        SitePage("Chess.com", "\u265F", "https://www.chess.com/play"),
        SitePage("Lichess", "\u265C", "https://lichess.org"),
        SitePage("TakeTakeTake", "\u265B", "https://taketaketake.com")
    )

    @Volatile private var currentTab = 0
    @Volatile private var isDestroyedFlag = false
    private lateinit var content: FrameLayout
    private lateinit var progress: ProgressBar

    // Cached scripts read once from assets
    private var coreJsCache: String? = null
    private var sidebarJsCache: String? = null

    // Shared lazily-started Stockfish 19 native process
    private var sfProcess: java.lang.Process? = null
    private var sfWriter: BufferedWriter? = null
    private var sfReader: BufferedReader? = null
    private val sfLock = Any()
    private val sfStarted = AtomicBoolean(false)
    private val activeRequestId = AtomicInteger(0)
    private val latestRequestId = AtomicInteger(0)
    private val waitingForReady = AtomicBoolean(false)
    private var pendingCommands: List<String>? = null
    private var pendingRequestId: Int = 0
    private var activeTabForRequest: Int = 0

    // Cached UCI options to avoid redundant setoption overhead
    private var lastHash = -1
    private var lastThreads = -1
    private var lastMultiPv = -1
    private var lastLimitStrength: Boolean? = null
    private var lastElo = -1
    private var lastSkillLevel = -1

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.parseColor("#0E0E10")
        window.navigationBarColor = Color.parseColor("#0E0E10")

        content = FrameLayout(this)
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            progressTintList = ColorStateList.valueOf(Color.parseColor("#30D158"))
            visibility = View.INVISIBLE
        }

        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(Color.parseColor("#0E0E10"))
        }

        pages.forEachIndexed { index, page ->
            page.tab = TextView(this).apply {
                text = "${page.icon}\n${page.label}"
                gravity = Gravity.CENTER
                textSize = 11f
                typeface = Typeface.DEFAULT_BOLD
                setOnClickListener {
                    if (index == currentTab) {
                        page.web?.reload()
                    } else {
                        showTab(index)
                    }
                }
            }
            bar.addView(
                page.tab,
                LinearLayout.LayoutParams(0, dp(56), 1f).apply {
                    setMargins(dp(4), dp(4), dp(4), dp(4))
                }
            )
        }

        setContentView(
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundColor(Color.parseColor("#0E0E10"))
                fitsSystemWindows = true
                addView(progress, LinearLayout.LayoutParams(-1, dp(3)))
                addView(content, LinearLayout.LayoutParams(-1, 0, 1f))
                addView(bar)
            }
        )

        showTab(0)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val web = pages[currentTab].web
                when {
                    web?.canGoBack() == true -> web.goBack()
                    currentTab != 0 -> showTab(0)
                    else -> finish()
                }
            }
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(index: Int): WebView = WebView(this).apply {
        setBackgroundColor(Color.parseColor("#0E0E10"))
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        overScrollMode = View.OVER_SCROLL_NEVER
        settings.userAgentString = settings.userAgentString.replace("; wv", "")
        addJavascriptInterface(StockfishBridge(index), "NativeStockfish")

        // True race-free document_start script for TakeTakeTake WebGL preserveDrawingBuffer
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            val glStartPatch = """
                (function() {
                  if (window.__epWebGlPreserved) return;
                  window.__epWebGlPreserved = true;
                  const orig = HTMLCanvasElement.prototype.getContext;
                  HTMLCanvasElement.prototype.getContext = function(type, attrs) {
                    if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
                      const merged = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
                      return orig.call(this, type, merged);
                    }
                    return orig.apply(this, arguments);
                  };
                })();
            """.trimIndent()
            try {
                WebViewCompat.addDocumentStartJavaScript(
                    this,
                    glStartPatch,
                    setOf("https://taketaketake.com", "https://*.taketaketake.com")
                )
            } catch (e: Exception) {
                Log.w(TAG, "addDocumentStartJavaScript fallback to onPageStarted", e)
            }
        }

        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                return request.url.scheme != "https"
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (url != null && url.contains("taketaketake.com", ignoreCase = true)) {
                    // Force preserveDrawingBuffer: true on WebGL contexts so canvas brightness orientation probes
                    // read actual rendered pieces instead of cleared 0/0 buffers.
                    val glPatch = """
                        (function() {
                          if (window.__epWebGlPreserved) return;
                          window.__epWebGlPreserved = true;
                          const orig = HTMLCanvasElement.prototype.getContext;
                          HTMLCanvasElement.prototype.getContext = function(type, attrs) {
                            if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
                              const merged = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
                              return orig.call(this, type, merged);
                            }
                            return orig.apply(this, arguments);
                          };
                        })();
                    """.trimIndent()
                    view?.evaluateJavascript(glPatch, null)
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (url != null && SUPPORTED_HOSTS.any { url.contains(it, ignoreCase = true) }) {
                    injectSidebar(view)
                }
            }
        }

        webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, value: Int) {
                if (index != currentTab) return
                this@MainActivity.progress.progress = value
                this@MainActivity.progress.visibility = if (value < 100) View.VISIBLE else View.INVISIBLE
            }
        }

        loadUrl(pages[index].url)
    }

    private fun showTab(index: Int) {
        val prevIndex = currentTab
        if (prevIndex != index) {
            stopCurrentEngine()
            pages[prevIndex].web?.evaluateJavascript(
                "window.__epStopSession && window.__epStopSession();",
                null
            )
        }

        currentTab = index
        progress.visibility = View.INVISIBLE
        val target = pages[index]
        val web = target.web ?: createWebView(index).also {
            target.web = it
            content.addView(it)
        }

        pages.forEachIndexed { i, page ->
            page.web?.visibility = if (page.web === web) View.VISIBLE else View.GONE
            page.tab.setTextColor(Color.parseColor(if (i == index) "#30D158" else "#8E8E93"))
            page.tab.background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(Color.parseColor(if (i == index) "#1C1C1E" else "#0E0E10"))
            }
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun loadAssetCached(name: String): String {
        return when (name) {
            "evalpulse-core.js" -> coreJsCache ?: assets.open(name).bufferedReader().use { it.readText() }.also { coreJsCache = it }
            "sidebar.js" -> sidebarJsCache ?: assets.open(name).bufferedReader().use { it.readText() }.also { sidebarJsCache = it }
            else -> assets.open(name).bufferedReader().use { it.readText() }
        }
    }

    private fun injectSidebar(view: WebView?) {
        if (view == null) return
        try {
            val coreJs = loadAssetCached("evalpulse-core.js")
            val sidebarJs = loadAssetCached("sidebar.js")
            view.evaluateJavascript(coreJs) {
                view.evaluateJavascript(sidebarJs, null)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to inject EvalPulse v$APP_VERSION sidebar", e)
        }
    }

    // =========================================================================
    // Native Stockfish 19 Streaming Engine (Lazy-started & Shared)
    // =========================================================================

    private fun ensureEngineStarted() {
        if (sfStarted.get() && sfProcess != null) return
        synchronized(sfLock) {
            if (sfStarted.get() && sfProcess != null) return
            try {
                val libPath = "${applicationInfo.nativeLibraryDir}/libstockfish19.so"
                val proc = ProcessBuilder(libPath).redirectErrorStream(true).start()
                sfProcess = proc
                sfWriter = BufferedWriter(OutputStreamWriter(proc.outputStream))
                sfReader = BufferedReader(InputStreamReader(proc.inputStream))
                sfStarted.set(true)

                resetOptionCacheLocked()
                val startupThreads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
                lastThreads = startupThreads
                lastHash = 64

                sendBatchLocked(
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
                                synchronized(sfLock) {
                                    if (waitingForReady.get()) {
                                        val cmds = pendingCommands
                                        val reqId = pendingRequestId
                                        pendingCommands = null
                                        waitingForReady.set(false)
                                        if (cmds != null) {
                                            activeRequestId.set(reqId)
                                            sendBatchLocked(cmds)
                                        }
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

                            val targetTab = activeTabForRequest
                            if (targetTab != currentTab) continue

                            val escaped = escapeForJs(line)
                            runOnUiThread {
                                if (!isDestroyedFlag && targetTab == currentTab) {
                                    pages[targetTab].web?.evaluateJavascript(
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
                    } finally {
                        sfStarted.set(false)
                    }
                }, "StockfishReader").start()
            } catch (e: Exception) {
                sfStarted.set(false)
                Log.e(TAG, "Failed to start native Stockfish 19 binary", e)
            }
        }
    }

    private fun resetOptionCacheLocked() {
        lastHash = -1
        lastThreads = -1
        lastMultiPv = -1
        lastLimitStrength = null
        lastElo = -1
        lastSkillLevel = -1
    }

    private fun escapeForJs(input: String): String =
        input
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\r", "")
            .replace("\n", "\\n")

    private fun sendBatchLocked(cmds: List<String>) {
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

    private fun sendUci(cmd: String) {
        synchronized(sfLock) {
            try {
                sfWriter?.write("$cmd\n")
                sfWriter?.flush()
            } catch (e: Exception) {
                Log.e(TAG, "Failed to send UCI command: $cmd", e)
            }
        }
    }

    private fun stopCurrentEngine() {
        latestRequestId.incrementAndGet()
        synchronized(sfLock) {
            pendingCommands = null
            activeRequestId.set(0)
            waitingForReady.set(false)
            try {
                sfWriter?.write("stop\n")
                sfWriter?.flush()
            } catch (_: Exception) {}
        }
    }

    private fun buildSearchCommands(
        fen: String,
        elo: Int,
        depth: Int,
        multiPv: Int,
        threads: Int,
        hashMb: Int,
        isMaxElo: Boolean
    ): List<String> {
        val safeDepth = depth.coerceIn(1, 30)
        val safeMultiPv = multiPv.coerceIn(1, 4)
        val safeThreads = threads.coerceIn(1, 4)
        val safeHash = hashMb.coerceIn(16, 256)
        val safeElo = elo.coerceIn(800, 3200)

        val maxTime = when {
            safeDepth <= 8 -> 140
            safeDepth <= 12 -> 280
            safeDepth <= 16 -> 520
            safeDepth <= 22 -> 950
            else -> 1600
        }

        val cmds = mutableListOf<String>()

        if (lastHash != safeHash) {
            cmds.add("setoption name Hash value $safeHash")
            lastHash = safeHash
        }
        if (lastThreads != safeThreads) {
            cmds.add("setoption name Threads value $safeThreads")
            lastThreads = safeThreads
        }
        if (lastMultiPv != safeMultiPv) {
            cmds.add("setoption name MultiPV value $safeMultiPv")
            lastMultiPv = safeMultiPv
        }

        if (isMaxElo || safeElo >= 3200) {
            if (lastLimitStrength != false) {
                cmds.add("setoption name UCI_LimitStrength value false")
                lastLimitStrength = false
            }
            if (lastSkillLevel != 20) {
                cmds.add("setoption name Skill Level value 20")
                lastSkillLevel = 20
            }
            cmds.add("position fen $fen")
            cmds.add("go depth $safeDepth movetime $maxTime")
        } else if (safeElo >= 1320) {
            if (lastLimitStrength != true) {
                cmds.add("setoption name UCI_LimitStrength value true")
                lastLimitStrength = true
            }
            val clamped = safeElo.coerceIn(1320, 3190)
            if (lastElo != clamped) {
                cmds.add("setoption name UCI_Elo value $clamped")
                lastElo = clamped
            }
            cmds.add("position fen $fen")
            cmds.add("go depth $safeDepth movetime $maxTime")
        } else {
            val ratio = ((safeElo - 800f) / (1320f - 800f)).coerceIn(0f, 1f)
            val skill = (ratio * 3f).roundToInt()
            val nodes = (60 + ratio.pow(2) * 1400).roundToInt()
            if (lastLimitStrength != false) {
                cmds.add("setoption name UCI_LimitStrength value false")
                lastLimitStrength = false
            }
            if (lastSkillLevel != skill) {
                cmds.add("setoption name Skill Level value $skill")
                lastSkillLevel = skill
            }
            cmds.add("position fen $fen")
            cmds.add("go nodes $nodes")
        }

        return cmds
    }

    inner class StockfishBridge(private val tabIndex: Int) {
        @JavascriptInterface
        fun getVersion(): String = APP_VERSION

        @JavascriptInterface
        fun setOption(name: String, value: String) {
            val cleanName = name.trim()
            val cleanValue = value.trim()
            if (cleanName.contains('\n') || cleanValue.contains('\n')) return
            if (cleanName !in setOf("Threads", "Hash", "MultiPV")) return
            ensureEngineStarted()
            synchronized(sfLock) {
                when (cleanName) {
                    "Threads" -> lastThreads = cleanValue.toIntOrNull()?.coerceIn(1, 4) ?: lastThreads
                    "Hash" -> lastHash = cleanValue.toIntOrNull()?.coerceIn(16, 256) ?: lastHash
                    "MultiPV" -> lastMultiPv = cleanValue.toIntOrNull()?.coerceIn(1, 4) ?: lastMultiPv
                }
            }
            sendUci("setoption name $cleanName value $cleanValue")
        }

        @JavascriptInterface
        fun analyze(
            fen: String,
            elo: Int,
            depth: Int,
            multiPv: Int,
            threads: Int,
            hashMb: Int,
            isMaxElo: Boolean
        ): Int {
            if (tabIndex != currentTab) return -1
            if (fen.isBlank() || fen.contains('\n') || fen.contains('\r')) return -1
            ensureEngineStarted()
            val reqId = latestRequestId.incrementAndGet()
            synchronized(sfLock) {
                activeTabForRequest = tabIndex
                val cmds = buildSearchCommands(fen, elo, depth, multiPv, threads, hashMb, isMaxElo)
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
            if (tabIndex != currentTab) return
            stopCurrentEngine()
        }
    }

    override fun onPause() {
        if (sfStarted.get()) {
            stopCurrentEngine()
        }
        super.onPause()
    }

    override fun onDestroy() {
        isDestroyedFlag = true
        if (sfStarted.get()) {
            sendUci("quit")
        }
        synchronized(sfLock) {
            try { sfWriter?.close() } catch (_: Exception) {}
            try { sfReader?.close() } catch (_: Exception) {}
            try { sfProcess?.destroy() } catch (_: Exception) {}
            sfWriter = null
            sfReader = null
            sfProcess = null
            sfStarted.set(false)
        }
        pages.forEach { it.web?.destroy() }
        super.onDestroy()
    }
}
