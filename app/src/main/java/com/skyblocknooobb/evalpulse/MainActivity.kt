package com.skyblocknooobb.evalpulse

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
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
import kotlin.math.pow
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var sfProcess: java.lang.Process? = null
    private var sfWriter: BufferedWriter? = null
    private var sfReader: BufferedReader? = null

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
                    if (url != null && (url.contains("chess.com") || url.contains("lichess.org"))) {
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

            sendUci("uci")
            sendUci("setoption name Hash value 32")
            sendUci("setoption name Threads value 2")
            sendUci("isready")

            Thread {
                try {
                    while (true) {
                        val line = sfReader?.readLine() ?: break
                        val escaped = line.replace("\\", "\\\\").replace("'", "\\'")
                        runOnUiThread {
                            webView.evaluateJavascript("window.onNativeSfLine && window.onNativeSfLine('$escaped');", null)
                        }
                    }
                } catch (_: Exception) {}
            }.start()
        } catch (_: Exception) {}
    }

    private fun sendUci(cmd: String) {
        try {
            sfWriter?.write("$cmd\n")
            sfWriter?.flush()
        } catch (_: Exception) {}
    }

    inner class StockfishBridge {
        @JavascriptInterface
        fun setOption(name: String, value: String) {
            sendUci("setoption name $name value $value")
        }

        @JavascriptInterface
        fun analyze(fen: String, elo: Int, depth: Int, style: String, isMaxElo: Boolean, isPonder: Boolean) {
            if (!isPonder) sendUci("stop")
            val multiPv = if (style != "best") 4 else 1
            sendUci("setoption name MultiPV value $multiPv")

            val maxTime = when {
                depth <= 10 -> 180
                depth <= 18 -> 420
                depth <= 24 -> 900
                else -> 1800
            }

            val goCmd = if (isPonder) "go ponder depth $depth" else "go depth $depth movetime $maxTime"

            if (isMaxElo || elo >= 3200 || style != "best") {
                sendUci("setoption name UCI_LimitStrength value false")
                sendUci("setoption name Skill Level value 20")
                sendUci("position fen $fen")
                sendUci(goCmd)
            } else if (elo >= 1320) {
                sendUci("setoption name UCI_LimitStrength value true")
                sendUci("setoption name UCI_Elo value $elo")
                sendUci("position fen $fen")
                sendUci(goCmd)
            } else {
                val ratio = ((elo - 800f) / (1320f - 800f)).coerceIn(0f, 1f)
                val skill = (ratio * 3f).roundToInt()
                val nodes = (50 + ratio.pow(2) * 1200).roundToInt()
                sendUci("setoption name UCI_LimitStrength value false")
                sendUci("setoption name Skill Level value $skill")
                sendUci("position fen $fen")
                sendUci(if (isPonder) "go ponder nodes $nodes" else "go nodes $nodes")
            }
        }

        @JavascriptInterface
        fun stop() {
            sendUci("stop")
        }
    }

    private fun injectEvalPulse(view: WebView?) {
        try {
            val jsCode = assets.open("overlay.js").bufferedReader().use { it.readText() }
            view?.evaluateJavascript(jsCode, null)
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    override fun onDestroy() {
        sfProcess?.destroy()
        super.onDestroy()
    }
}
