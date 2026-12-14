package com.skyblocknooobb.evalpulse

import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.net.Uri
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
import org.json.JSONObject

/**
 * Hosts Chess.com in a WebView, injects the EvalPulse overlay and exposes a small, validated bridge to a local
 * Stockfish process. An offline analysis board (assets/analysis.html) shares the same bridge.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var engine: StockfishEngine
    private lateinit var openings: OpeningBook
    @Volatile private var pendingPgn: String = ""

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.parseColor(BG)
        window.navigationBarColor = Color.parseColor(BG)

        openings = OpeningBook(applicationContext)
        engine = StockfishEngine("${applicationInfo.nativeLibraryDir}/libstockfish19.so", ::deliverEngineLine)
        engine.start()

        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor(BG))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.allowContentAccess = false
            // Chess.com's Google sign-in rejects the "; wv" WebView marker, so it is removed for login compatibility.
            settings.userAgentString = settings.userAgentString.replace("; wv", "")
            webChromeClient = WebChromeClient()
            addJavascriptInterface(Bridge(), "NativeStockfish")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val scheme = request.url.scheme
                    return scheme != "https" && scheme != "file" // block intent:, market:, http: downgrades
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    super.onPageFinished(view, url)
                    if (url != null && isChessCom(url)) inject(view, "chess-core.js", "overlay.js")
                }
            }
        }
        setContentView(webView)
        webView.loadUrl(START_URL)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })
    }

    private fun isChessCom(url: String): Boolean {
        val host = Uri.parse(url).host ?: return false
        return host == "chess.com" || host.endsWith(".chess.com")
    }

    private fun inject(view: WebView, vararg assets: String) {
        try {
            val js = assets.joinToString("\n") { name -> this.assets.open(name).bufferedReader().use { it.readText() } }
            view.evaluateJavascript(js, null)
        } catch (e: Exception) {
            android.util.Log.e("EvalPulse", "Overlay injection failed", e)
        }
    }

    private fun deliverEngineLine(line: String) {
        runOnUiThread {
            if (isDestroyed || isFinishing) return@runOnUiThread
            webView.evaluateJavascript("window.onNativeSfLine&&window.onNativeSfLine(${JSONObject.quote(line)});", null)
        }
    }

    /** Methods callable from page JavaScript. Every argument is validated: pages are untrusted input. */
    inner class Bridge {
        @JavascriptInterface
        fun engineAvailable(): Boolean = engine.available

        @JavascriptInterface
        fun analyze(fen: String, depth: Int, multiPv: Int, elo: Int) {
            if (BridgeGuard.isValidFen(fen)) engine.search(fen, depth, multiPv, elo)
        }

        @JavascriptInterface
        fun stop() = engine.cancel()

        @JavascriptInterface
        fun setOption(name: String, value: String) {
            BridgeGuard.optionCommand(name, value)?.let { engine.setOption(it) }
        }

        @JavascriptInterface
        fun opening(key: String): String = if (BridgeGuard.isValidOpeningKey(key)) openings.lookup(key) else ""

        /** Hands a game from the live HUD to the offline board; consumed once by [takePendingPgn]. */
        @JavascriptInterface
        fun setPendingPgn(pgn: String) {
            if (BridgeGuard.isValidPgnText(pgn)) pendingPgn = pgn
        }

        @JavascriptInterface
        fun takePendingPgn(): String {
            val pgn = pendingPgn
            pendingPgn = ""
            return pgn
        }

        @JavascriptInterface
        fun restartEngine() {
            engine.stop()
            engine.start()
        }

        @JavascriptInterface
        fun openAnalysis() {
            runOnUiThread { webView.loadUrl("file:///android_asset/analysis.html") }
        }

        @JavascriptInterface
        fun openChessCom() {
            runOnUiThread { webView.loadUrl(START_URL) }
        }
    }

    override fun onStop() {
        engine.cancel()
        super.onStop()
    }

    override fun onDestroy() {
        engine.stop()
        webView.removeJavascriptInterface("NativeStockfish")
        webView.destroy()
        super.onDestroy()
    }

    private companion object {
        const val BG = "#111827"
        const val START_URL = "https://www.chess.com/play/computer"
    }
}
