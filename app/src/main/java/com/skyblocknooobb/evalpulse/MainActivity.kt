package com.skyblocknooobb.evalpulse

import android.annotation.SuppressLint
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.widget.ImageView
import android.os.Build
import android.graphics.Shader
import android.graphics.RenderEffect
import android.graphics.Canvas
import android.graphics.Bitmap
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
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.pow
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "EvalPulse"
        private const val APP_VERSION = "4.1.5"
        private const val PREFS_NAME = "evalpulse_prefs"
        private const val PREF_GLASS_MODE = "glass_mode"
        private const val PREF_THEME = "theme"
        private const val PREF_GLOBAL_CFG = "global_config_json"
        private val SUPPORTED_HOSTS = listOf("chess.com", "lichess.org", "taketaketake.com")
        private val ALLOWED_ENGINE_OPTIONS = setOf("Threads", "Hash", "MultiPV")

        private const val GL_PRESERVE_PATCH = """
            (function() {
              if (window.__epWebGlPreserved) return;
              window.__epWebGlPreserved = true;
              const orig = HTMLCanvasElement.prototype.getContext;
              HTMLCanvasElement.prototype.getContext = function(type, attrs) {
                if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
                  this.__epIsWebGL = true;
                  const merged = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
                  return orig.call(this, type, merged);
                }
                return orig.apply(this, arguments);
              };
            })();
        """
    }

    private data class ActiveRequest(val id: Int, val tabIndex: Int)

    private class SitePage(val label: String, val icon: String, val url: String) {
        var web: WebView? = null
        var bridge: StockfishBridge? = null
        lateinit var tab: TextView
    }

    private val pages = listOf(
        SitePage("Chess.com", "\u265F", "https://www.chess.com/play"),
        SitePage("Lichess", "\u265C", "https://lichess.org"),
        SitePage("TakeTakeTake", "\u265B", "https://taketaketake.com")
    )

    @Volatile private var currentTab = 0
    @Volatile private var isDestroyedFlag = false
    @Volatile private var currentPageSupported = true
    private lateinit var content: FrameLayout
    private lateinit var progress: ProgressBar
    private lateinit var bottomBar: LinearLayout
    private lateinit var bottomBarWrap: FrameLayout
    private lateinit var bottomBarHairline: View
    private lateinit var bottomBlurBackdrop: ImageView
    @Volatile private var glassModeEnabled: Boolean = false
    @Volatile private var appTheme: String = "dark"
    private val blurRefreshHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private var blurRefreshRunnable: Runnable? = null

    // Cached scripts read once from assets
    private var coreJsCache: String? = null
    private var sidebarJsCache: String? = null

    // Shared lazily-started Stockfish 19 native process
    private var sfProcess: java.lang.Process? = null
    private var sfWriter: BufferedWriter? = null
    private var sfReader: BufferedReader? = null
    private val sfLock = Any()
    private val sfStarted = AtomicBoolean(false)
    private val latestRequestId = AtomicInteger(0)
    private val activeRequest = AtomicReference<ActiveRequest?>(null)
    private val waitingForReady = AtomicBoolean(false)
    private var pendingCommands: List<String>? = null
    private var pendingRequestId: Int = 0
    private var pendingRequestTab: Int = 0
    private val pendingOptionCmds = mutableListOf<String>()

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

        bottomBar = LinearLayout(this).apply {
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
            bottomBar.addView(
                page.tab,
                LinearLayout.LayoutParams(0, dp(56), 1f).apply {
                    setMargins(dp(4), dp(4), dp(4), dp(4))
                }
            )
        }

        bottomBlurBackdrop = ImageView(this).apply {
            scaleType = ImageView.ScaleType.FIT_XY
            visibility = View.GONE
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                setRenderEffect(RenderEffect.createBlurEffect(26f, 26f, Shader.TileMode.CLAMP))
            }
        }

        bottomBarHairline = View(this).apply {
            setBackgroundColor(Color.parseColor("#2EFFFFFF"))
            visibility = View.GONE
        }

        bottomBarWrap = FrameLayout(this).apply {
            clipChildren = true
            clipToOutline = true
            addView(bottomBlurBackdrop, FrameLayout.LayoutParams(-1, -1))
            addView(bottomBar, FrameLayout.LayoutParams(-1, dp(64)))
            addView(bottomBarHairline, FrameLayout.LayoutParams(-1, dp(1), Gravity.TOP))
        }

        setContentView(
            FrameLayout(this).apply {
                setBackgroundColor(Color.parseColor("#0E0E10"))
                fitsSystemWindows = true
                addView(content, FrameLayout.LayoutParams(-1, -1).apply {
                    topMargin = dp(3)
                    bottomMargin = dp(64)
                })
                addView(progress, FrameLayout.LayoutParams(-1, dp(3), Gravity.TOP))
                addView(bottomBarWrap, FrameLayout.LayoutParams(-1, dp(64), Gravity.BOTTOM))
            }
        )
        val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
        glassModeEnabled = prefs.getBoolean(PREF_GLASS_MODE, false)
        appTheme = prefs.getString(PREF_THEME, "dark") ?: "dark"
        applyBottomBarGlass(glassModeEnabled, appTheme)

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

    private fun isHostMatch(host: String?, domain: String): Boolean {
        if (host.isNullOrBlank()) return false
        val lower = host.lowercase()
        return lower == domain || lower.endsWith(".$domain")
    }

    private fun isSupportedUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            val uri = Uri.parse(url)
            if (!uri.scheme.equals("https", ignoreCase = true)) return false
            val host = uri.host
            SUPPORTED_HOSTS.any { isHostMatch(host, it) }
        } catch (_: Exception) {
            false
        }
    }

    private fun updateBridgeExposure(view: WebView?, index: Int, url: String?): Boolean {
        val supported = isSupportedUrl(url)
        if (index == currentTab) {
            currentPageSupported = supported
        }
        if (view != null) {
            if (supported) {
                pages[index].bridge?.let { view.addJavascriptInterface(it, "NativeStockfish") }
            } else {
                view.removeJavascriptInterface("NativeStockfish")
            }
        }
        return supported
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(index: Int): WebView {
        val page = pages[index]
        val bridge = StockfishBridge(index)
        page.bridge = bridge

        return WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0E0E10"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.setSupportZoom(false)
            settings.builtInZoomControls = false
            settings.displayZoomControls = false
            overScrollMode = View.OVER_SCROLL_NEVER
            settings.userAgentString = settings.userAgentString.replace("; wv", "")
            currentPageSupported = isSupportedUrl(page.url)
            addJavascriptInterface(bridge, "NativeStockfish")

            // True race-free document_start script for TakeTakeTake WebGL preserveDrawingBuffer
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                try {
                    WebViewCompat.addDocumentStartJavaScript(
                        this,
                        GL_PRESERVE_PATCH,
                        setOf("https://taketaketake.com", "https://*.taketaketake.com")
                    )
                } catch (e: Exception) {
                    Log.w(TAG, "addDocumentStartJavaScript failed", e)
                }
            }

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (!request.url.scheme.equals("https", ignoreCase = true)) return true
                    if (request.isForMainFrame && !isSupportedUrl(request.url.toString())) {
                        if (index == currentTab) {
                            currentPageSupported = false
                        }
                        view.removeJavascriptInterface("NativeStockfish")
                        if (sfStarted.get()) {
                            stopCurrentEngine()
                        }
                    }
                    return false
                }

                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    super.onPageStarted(view, url, favicon)
                    val supported = updateBridgeExposure(view, index, url)
                    if (!supported && sfStarted.get()) {
                        stopCurrentEngine()
                    }
                }

                override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                    super.doUpdateVisitedHistory(view, url, isReload)
                    updateBridgeExposure(view, index, url)
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (updateBridgeExposure(view, index, url)) {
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

            loadUrl(page.url)
        }
    }

    private fun refreshBottomBarBlur() {
        if (!glassModeEnabled || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val web = pages.getOrNull(currentTab)?.web ?: return
        val barH = dp(64)
        if (web.width <= 0 || web.height <= barH) return
        try {
            val scale = 0.25f
            val bmpW = (web.width * scale).toInt().coerceAtLeast(1)
            val bmpH = (barH * scale).toInt().coerceAtLeast(1)
            val bmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.ARGB_8888)
            val cvs = Canvas(bmp)
            cvs.scale(scale, scale)
            cvs.translate(0f, -(web.height - barH + web.scrollY).toFloat())
            web.draw(cvs)
            bottomBlurBackdrop.setImageBitmap(bmp)
        } catch (_: Exception) {
            // Fall back smoothly to translucent frosted tint
        }
    }

    private fun startBlurRefreshLoop() {
        stopBlurRefreshLoop()
        if (!glassModeEnabled || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val r = object : Runnable {
            override fun run() {
                if (!glassModeEnabled || isDestroyedFlag) return
                refreshBottomBarBlur()
                blurRefreshHandler.postDelayed(this, 180L)
            }
        }
        blurRefreshRunnable = r
        blurRefreshHandler.post(r)
    }

    private fun stopBlurRefreshLoop() {
        blurRefreshRunnable?.let { blurRefreshHandler.removeCallbacks(it) }
        blurRefreshRunnable = null
    }

    private fun updateTabColors() {
        val useLight = appTheme == "light"
        pages.forEachIndexed { i, page ->
            val active = i == currentTab
            val textColor = when {
                useLight && active -> "#248A3D"
                useLight -> if (glassModeEnabled) "#5A5A60" else "#6C6C70"
                active -> "#30D158"
                else -> if (glassModeEnabled) "#AEAEB2" else "#8E8E93"
            }
            val bgColor = when {
                glassModeEnabled && useLight && active -> Color.parseColor("#20000000")
                glassModeEnabled && useLight -> Color.TRANSPARENT
                glassModeEnabled && active -> Color.parseColor("#33FFFFFF")
                glassModeEnabled -> Color.TRANSPARENT
                useLight && active -> Color.parseColor("#E5E5EA")
                useLight -> Color.parseColor("#F9F9FB")
                active -> Color.parseColor("#1C1C1E")
                else -> Color.parseColor("#0E0E10")
            }
            page.tab.setTextColor(Color.parseColor(textColor))
            page.tab.background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(bgColor)
            }
        }
    }

    private fun applyBottomBarGlass(enabled: Boolean, theme: String = appTheme) {
        glassModeEnabled = enabled
        appTheme = if (theme == "light" || theme == "auto") theme else "dark"
        val useLight = appTheme == "light"
        val lp = content.layoutParams as? FrameLayout.LayoutParams
        if (lp != null) {
            lp.bottomMargin = if (enabled) 0 else dp(64)
            content.layoutParams = lp
        }
        if (enabled) {
            bottomBar.setBackgroundColor(Color.parseColor(if (useLight) "#B8F2F2F7" else "#A8121216"))
            bottomBarHairline.setBackgroundColor(Color.parseColor(if (useLight) "#26000000" else "#2EFFFFFF"))
            bottomBarHairline.visibility = View.VISIBLE
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                bottomBlurBackdrop.visibility = View.VISIBLE
                startBlurRefreshLoop()
            } else {
                bottomBlurBackdrop.visibility = View.GONE
            }
        } else {
            stopBlurRefreshLoop()
            bottomBlurBackdrop.visibility = View.GONE
            if (useLight) {
                bottomBarHairline.setBackgroundColor(Color.parseColor("#1F000000"))
                bottomBarHairline.visibility = View.VISIBLE
                bottomBar.setBackgroundColor(Color.parseColor("#F9F9FB"))
            } else {
                bottomBarHairline.visibility = View.GONE
                bottomBar.setBackgroundColor(Color.parseColor("#0E0E10"))
            }
        }
        updateTabColors()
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

        pages.forEach { page ->
            page.web?.visibility = if (page.web === web) View.VISIBLE else View.GONE
        }
        updateTabColors()
        web.evaluateJavascript("window.__epSyncGlobalSettings && window.__epSyncGlobalSettings(); window.__epSyncGlobalAppearance && window.__epSyncGlobalAppearance();", null)

        val activeUrl = web.url ?: target.url
        currentPageSupported = isSupportedUrl(activeUrl)
        updateBridgeExposure(web, index, activeUrl)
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

    private fun notifyJsError(message: String, targetTab: Int = currentTab) {
        if (isDestroyedFlag || targetTab !in pages.indices || targetTab != currentTab) return
        val escaped = escapeForJs(message)
        runOnUiThread {
            if (!isDestroyedFlag && targetTab == currentTab) {
                pages[targetTab].web?.evaluateJavascript(
                    "window.onNativeSfError && window.onNativeSfError('$escaped');",
                    null
                )
            }
        }
    }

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

                val ok = sendBatchLocked(
                    listOf(
                        "uci",
                        "setoption name Hash value 64",
                        "setoption name Threads value $startupThreads",
                        "setoption name Move Overhead value 10",
                        "setoption name Ponder value false",
                        "isready"
                    )
                )
                if (!ok) {
                    throw IllegalStateException("Failed to initialize Stockfish UCI pipe")
                }

                Thread({
                    var exitedUnexpectedly = false
                    try {
                        while (!isDestroyedFlag) {
                            val line = sfReader?.readLine()
                            if (line == null) {
                                exitedUnexpectedly = !isDestroyedFlag
                                break
                            }

                            if (line == "readyok") {
                                var failedReqTab: Int? = null
                                synchronized(sfLock) {
                                    val optCmds = pendingOptionCmds.toList()
                                    pendingOptionCmds.clear()
                                    val queued = pendingCommands
                                    if (waitingForReady.get() && queued != null) {
                                        val reqId = pendingRequestId
                                        val tabForReq = pendingRequestTab
                                        pendingCommands = null
                                        waitingForReady.set(false)
                                        activeRequest.set(ActiveRequest(reqId, tabForReq))
                                        val filteredOpts = optCmds.filter { opt ->
                                            queued.none { it.startsWith("${opt.substringBeforeLast(' ')} ") }
                                        }
                                        val allCmds = if (filteredOpts.isNotEmpty()) filteredOpts + queued else queued
                                        if (!sendBatchLocked(allCmds)) {
                                            activeRequest.set(null)
                                            failedReqTab = tabForReq
                                        }
                                    } else {
                                        waitingForReady.set(false)
                                        if (optCmds.isNotEmpty()) {
                                            sendBatchLocked(optCmds)
                                        }
                                    }
                                }
                                if (failedReqTab != null) {
                                    notifyJsError("Stockfish 19 pipe closed while starting search", failedReqTab!!)
                                }
                                continue
                            }

                            if (waitingForReady.get() && (line.startsWith("info") || line.startsWith("bestmove"))) {
                                continue
                            }

                            val req = activeRequest.get()
                            if (req == null || req.id == 0) {
                                if (line.startsWith("info") || line.startsWith("bestmove")) continue
                                continue
                            }

                            val targetTab = req.tabIndex
                            if (targetTab != currentTab) continue

                            val escaped = escapeForJs(line)
                            runOnUiThread {
                                if (!isDestroyedFlag && targetTab == currentTab) {
                                    pages[targetTab].web?.evaluateJavascript(
                                        "window.onNativeSfLine && window.onNativeSfLine('$escaped', ${req.id});",
                                        null
                                    )
                                }
                            }
                        }
                    } catch (e: Exception) {
                        if (!isDestroyedFlag) {
                            exitedUnexpectedly = true
                            Log.e(TAG, "Stockfish reader thread stopped", e)
                        }
                    } finally {
                        var shouldNotify = false
                        var notifyTab = currentTab
                        synchronized(sfLock) {
                            if (sfProcess === proc) {
                                shouldNotify = exitedUnexpectedly && !isDestroyedFlag &&
                                    (activeRequest.get() != null || waitingForReady.get())
                                notifyTab = activeRequest.get()?.tabIndex ?: currentTab
                                activeRequest.set(null)
                                waitingForReady.set(false)
                                pendingCommands = null
                                try { sfWriter?.close() } catch (_: Exception) {}
                                try { sfReader?.close() } catch (_: Exception) {}
                                try { proc.destroy() } catch (_: Exception) {}
                                sfWriter = null
                                sfReader = null
                                sfProcess = null
                                sfStarted.set(false)
                            }
                        }
                        if (shouldNotify) {
                            notifyJsError("Stockfish 19 engine stopped unexpectedly", notifyTab)
                        }
                    }
                }, "StockfishReader").start()
            } catch (e: Exception) {
                sfStarted.set(false)
                try { sfWriter?.close() } catch (_: Exception) {}
                try { sfReader?.close() } catch (_: Exception) {}
                try { sfProcess?.destroy() } catch (_: Exception) {}
                sfWriter = null
                sfReader = null
                sfProcess = null
                Log.e(TAG, "Failed to start native Stockfish 19 binary", e)
                notifyJsError("Failed to start native Stockfish 19 engine")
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
        pendingOptionCmds.clear()
    }

    private fun escapeForJs(input: String): String =
        input
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\r", "")
            .replace("\n", "\\n")

    private fun sendBatchLocked(cmds: List<String>): Boolean {
        return try {
            val writer = sfWriter ?: return false
            for (cmd in cmds) {
                writer.write("$cmd\n")
            }
            writer.flush()
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send UCI batch", e)
            false
        }
    }

    private fun stopCurrentEngine() {
        latestRequestId.incrementAndGet()
        synchronized(sfLock) {
            pendingCommands = null
            activeRequest.set(null)
            waitingForReady.set(false)
            try {
                sfWriter?.write("stop\n")
                sfWriter?.flush()
            } catch (_: Exception) {}
        }
    }

    private fun clampOptionValue(name: String, rawValue: String): Int? {
        val parsed = rawValue.trim().toIntOrNull() ?: return null
        return when (name) {
            "Threads" -> parsed.coerceIn(1, 8)
            "Hash" -> parsed.coerceIn(16, 512)
            "MultiPV" -> parsed.coerceIn(1, 6)
            else -> null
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
        val safeMultiPv = multiPv.coerceIn(1, 6)
        val safeThreads = threads.coerceIn(1, 8)
        val safeHash = hashMb.coerceIn(16, 512)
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
        fun getGlassMode(): Boolean = glassModeEnabled

        @JavascriptInterface
        fun setGlassMode(enabled: Boolean) {
            glassModeEnabled = enabled
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit().putBoolean(PREF_GLASS_MODE, enabled).apply()
            runOnUiThread {
                if (!isDestroyedFlag) {
                    applyBottomBarGlass(enabled, appTheme)
                }
            }
        }

        @JavascriptInterface
        fun getGlobalConfig(): String {
            return getSharedPreferences(PREFS_NAME, MODE_PRIVATE).getString(PREF_GLOBAL_CFG, "") ?: ""
        }

        @JavascriptInterface
        fun setGlobalConfig(json: String) {
            if (json.length > 65536) return
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit().putString(PREF_GLOBAL_CFG, json).apply()
        }

        @JavascriptInterface
        fun getTheme(): String = appTheme

        @JavascriptInterface
        fun setTheme(theme: String) {
            val normalized = if (theme == "light" || theme == "auto") theme else "dark"
            appTheme = normalized
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit().putString(PREF_THEME, normalized).apply()
            runOnUiThread {
                if (!isDestroyedFlag) {
                    applyBottomBarGlass(glassModeEnabled, normalized)
                }
            }
        }

        @JavascriptInterface
        fun getVersion(): String = APP_VERSION

        @JavascriptInterface
        fun setOption(name: String, value: String) {
            if (tabIndex != currentTab || !currentPageSupported) return
            val cleanName = name.trim()
            val cleanValue = value.trim()
            if (cleanName.contains('\n') || cleanValue.contains('\n') || cleanName.contains('\r') || cleanValue.contains('\r')) return
            if (cleanName !in ALLOWED_ENGINE_OPTIONS) return
            val clamped = clampOptionValue(cleanName, cleanValue) ?: return
            ensureEngineStarted()
            val conflictPrefix = "setoption name $cleanName value "
            synchronized(sfLock) {
                var changed = false
                when (cleanName) {
                    "Threads" -> if (lastThreads != clamped) { lastThreads = clamped; changed = true }
                    "Hash" -> if (lastHash != clamped) { lastHash = clamped; changed = true }
                    "MultiPV" -> if (lastMultiPv != clamped) { lastMultiPv = clamped; changed = true }
                }
                if (changed) {
                    pendingOptionCmds.removeAll { it.startsWith(conflictPrefix) }
                    pendingOptionCmds.add("$conflictPrefix$clamped")
                    pendingCommands = pendingCommands?.filterNot { it.startsWith(conflictPrefix) }
                    if (activeRequest.get() == null && !waitingForReady.get() && pendingCommands == null) {
                        waitingForReady.set(true)
                        try {
                            sfWriter?.write("isready\n")
                            sfWriter?.flush()
                        } catch (e: Exception) {
                            Log.e(TAG, "Failed to queue Stockfish option update", e)
                            waitingForReady.set(false)
                            notifyJsError("Failed to update Stockfish option")
                        }
                    }
                }
            }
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
            if (tabIndex != currentTab || !currentPageSupported) return -1
            if (fen.isBlank() || fen.contains('\n') || fen.contains('\r')) return -1
            ensureEngineStarted()
            if (!sfStarted.get()) return -1
            val reqId = latestRequestId.incrementAndGet()
            var queueFailed = false
            synchronized(sfLock) {
                val cmds = buildSearchCommands(fen, elo, depth, multiPv, threads, hashMb, isMaxElo)
                pendingCommands = cmds
                pendingRequestId = reqId
                pendingRequestTab = tabIndex
                activeRequest.set(null)
                waitingForReady.set(true)
                try {
                    val writer = sfWriter ?: throw IllegalStateException("Stockfish writer unavailable")
                    writer.write("stop\n")
                    writer.write("isready\n")
                    writer.flush()
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to queue Stockfish analysis", e)
                    waitingForReady.set(false)
                    pendingCommands = null
                    queueFailed = true
                }
            }
            if (queueFailed) {
                notifyJsError("Failed to queue Stockfish 19 analysis", tabIndex)
                return -1
            }
            return reqId
        }

        @JavascriptInterface
        fun stop() {
            if (tabIndex != currentTab || !currentPageSupported) return
            stopCurrentEngine()
        }
    }

    override fun onResume() {
        super.onResume()
        if (glassModeEnabled) startBlurRefreshLoop()
        val web = pages.getOrNull(currentTab)?.web
        if (web != null && currentPageSupported) {
            web.evaluateJavascript("window.__epOnResume && window.__epOnResume();", null)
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
        synchronized(sfLock) {
            try {
                sfWriter?.write("quit\n")
                sfWriter?.flush()
            } catch (_: Exception) {}
            try { sfWriter?.close() } catch (_: Exception) {}
            try { sfReader?.close() } catch (_: Exception) {}
            try { sfProcess?.destroy() } catch (_: Exception) {}
            sfWriter = null
            sfReader = null
            sfProcess = null
            sfStarted.set(false)
            activeRequest.set(null)
            pendingCommands = null
            waitingForReady.set(false)
        }
        pages.forEach { page ->
            page.web?.let { web ->
                web.stopLoading()
                web.removeJavascriptInterface("NativeStockfish")
                content.removeView(web)
                web.destroy()
            }
            page.web = null
            page.bridge = null
        }
        super.onDestroy()
    }
}
