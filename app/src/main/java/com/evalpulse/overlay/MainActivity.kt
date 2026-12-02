package com.skyblocknooobb.evalpulse

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.view.WindowManager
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

    private fun injectEvalPulse(view: WebView?) {
        try {
            val inputStream = assets.open("overlay.js")
            val jsCode = BufferedReader(InputStreamReader(inputStream)).use { it.readText() }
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
