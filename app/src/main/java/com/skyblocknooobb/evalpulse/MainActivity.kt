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
import org.json.JSONObject
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var sfProcess: java.lang.Process? = null
    private var sfWriter: BufferedWriter? = null
    private var sfReader: BufferedReader? = null
    private val engineLock = Any()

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

            sendUci("uci")
            sendUci("setoption name Hash value 32")
            sendUci("setoption name Threads value 2")
            sendUci("isready")

            Thread {
                try {
                    while (true) {
                        val line = sfReader?.readLine() ?: break
                        val safeLine = JSONObject.quote(line)
                        runOnUiThread {
                            if (::webView.isInitialized) webView.evaluateJavascript("window.onNativeSfLine && window.onNativeSfLine($safeLine);", null)
                        }
                    }
                } catch (_: Exception) {}
            }.start()
        } catch (_: Exception) {}
    }

    private fun sendUci(cmd: String) {
        synchronized(engineLock) {
            try {
                sfWriter?.write("$cmd\n")
                sfWriter?.flush()
            } catch (_: Exception) {}
        }
    }

    inner class StockfishBridge {
        @JavascriptInterface
        fun setOption(name: String, value: String) {
            if (name !in setOf("Threads", "Hash")) return
            val number = value.toIntOrNull() ?: return
            val allowed = if (name == "Threads") setOf(1, 2, 4) else setOf(16, 32, 64, 128)
            if (number in allowed) sendUci("setoption name $name value $number")
        }

        @JavascriptInterface
        fun analyze(fen: String, depth: Int) {
            if (!isValidFen(fen)) return
            sendUci("stop")
            sendUci("setoption name UCI_LimitStrength value false")
            sendUci("setoption name Skill Level value 20")
            sendUci("setoption name MultiPV value 3")
            sendUci("position fen $fen")
            sendUci("go depth ${depth.coerceIn(1, 30)}")
        }

        private fun isValidFen(fen: String): Boolean {
            if (fen.length > 120 || fen.any { it.isISOControl() }) return false
            val fields = fen.trim().split(Regex("\\s+"))
            if (fields.size != 6 || fields[1] !in setOf("w", "b")) return false
            val ranks = fields[0].split("/")
            if (ranks.size != 8) return false
            for (rank in ranks) {
                var files = 0
                for (ch in rank) {
                    if (ch in '1'..'8') files += ch.digitToInt()
                    else if (ch in "prnbqkPRNBQK") files++
                    else return false
                }
                if (files != 8) return false
            }
            if (fields[2] != "-" && !fields[2].all { it in "KQkq" }) return false
            if (fields[3] != "-" && !Regex("^[a-h][36]$").matches(fields[3])) return false
            return fields[4].toIntOrNull()?.let { it >= 0 } == true &&
                fields[5].toIntOrNull()?.let { it >= 1 } == true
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
        sendUci("stop")
        sendUci("quit")
        try { sfWriter?.close() } catch (_: Exception) {}
        try { sfReader?.close() } catch (_: Exception) {}
        sfProcess?.destroy()
        super.onDestroy()
    }
}
