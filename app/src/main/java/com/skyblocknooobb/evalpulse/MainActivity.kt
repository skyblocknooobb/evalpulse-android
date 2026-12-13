package com.skyblocknooobb.evalpulse

import android.annotation.SuppressLint
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private var process: Process? = null
    private var writer: BufferedWriter? = null
    private var reader: BufferedReader? = null
    private val lock = Any()
    @Volatile private var destroyed = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(19, 26, 38)
        window.navigationBarColor = Color.rgb(19, 26, 38)
        webView = WebView(this).apply {
            setBackgroundColor(Color.rgb(19, 26, 38))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            settings.userAgentString = settings.userAgentString.replace("; wv", "")
            webChromeClient = WebChromeClient()
            addJavascriptInterface(EngineBridge(), "NativeStockfish")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val target = request?.url ?: return true
                    return !isChessUrl(target)
                }
                override fun onPageFinished(view: WebView?, url: String?) { super.onPageFinished(view, url); if (url != null && isChessUrl(Uri.parse(url))) inject(view) }
            }
        }
        setContentView(webView)
        startEngine()
        webView.loadUrl("https://www.chess.com/play")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { if (webView.canGoBack()) webView.goBack() else finish() }
        })
    }

    private fun isChessUrl(uri: Uri): Boolean {
        val host = uri.host?.lowercase() ?: return false
        return uri.scheme == "https" && (host == "chess.com" || host.endsWith(".chess.com"))
    }
    private fun send(command: String) { synchronized(lock) { try { writer?.apply { write(command); newLine(); flush() } } catch (_: Exception) { } } }
    private fun startEngine() {
        try {
            val binary = applicationInfo.nativeLibraryDir + "/libstockfish19.so"
            val p = ProcessBuilder(binary).redirectErrorStream(true).start()
            process = p; writer = BufferedWriter(OutputStreamWriter(p.outputStream)); reader = BufferedReader(InputStreamReader(p.inputStream))
            send("uci"); send("isready")
            Thread({
                try { while (!destroyed) { val line = reader?.readLine() ?: break; val q = JSONObject.quote(line); runOnUiThread { if (!destroyed && ::webView.isInitialized) webView.evaluateJavascript("window.onNativeSfLine && window.onNativeSfLine($q);", null) } } } catch (_: Exception) { }
            }, "EvalPulse-Stockfish").apply { isDaemon = true; start() }
        } catch (_: Exception) { }
    }
    private fun validFen(fen: String): Boolean {
        val f = fen.trim().split(Regex("\\s+")); if (f.size != 6 || f[0].split("/").size != 8) return false
        var wk = 0; var bk = 0
        for (rank in f[0].split("/")) { var width = 0; for (c in rank) { if (c in '1'..'8') width += c.digitToInt() else if (c in "prnbqkPRNBQK") { width++; if (c == 'K') wk++; if (c == 'k') bk++ } else return false }; if (width != 8) return false }
        return wk == 1 && bk == 1 && f[1] in listOf("w", "b") &&
            (f[2] == "-" || (f[2].matches(Regex("^[KQkq]+$")) && f[2].toSet().size == f[2].length)) &&
            (f[3] == "-" || f[3].matches(Regex("^[a-h][36]$"))) &&
            (f[4].toIntOrNull()?.let { it >= 0 } == true) && (f[5].toIntOrNull()?.let { it > 0 } == true)
    }
    inner class EngineBridge {
        @JavascriptInterface fun setOption(name: String, value: String) {
            val ranges = mapOf("Threads" to (1..4), "Hash" to (16..256), "MultiPV" to (1..5)); val range = ranges[name] ?: return
            val n = value.toIntOrNull() ?: return; if (n !in range) return; send("setoption name $name value $n")
        }
        @JavascriptInterface fun analyze(fen: String, mode: String, elo: Int, depth: Int, multiPv: Int, moveTimeMs: Int) {
            if (!validFen(fen) || mode !in listOf("best", "rating")) return
            val d = depth.coerceIn(8, 30); val mpv = multiPv.coerceIn(1, 5); val time = moveTimeMs.coerceIn(250, 2500)
            synchronized(lock) {
                try { writer?.apply {
                    write("stop"); newLine(); write("setoption name MultiPV value $mpv"); newLine()
                    if (mode == "rating") { val r = elo.coerceIn(800, 3190); if (r >= 1320) { write("setoption name UCI_LimitStrength value true"); newLine(); write("setoption name UCI_Elo value $r"); newLine(); write("setoption name Skill Level value 20"); newLine() } else { val skill = (((r - 800) / 520.0) * 6.0).toInt().coerceIn(0, 6); write("setoption name UCI_LimitStrength value false"); newLine(); write("setoption name Skill Level value $skill"); newLine() } } else { write("setoption name UCI_LimitStrength value false"); newLine(); write("setoption name Skill Level value 20"); newLine() }
                    write("position fen $fen"); newLine(); write("go depth $d movetime $time"); newLine(); flush()
                } } catch (_: Exception) { }
            }
        }
        @JavascriptInterface fun stop() = send("stop")
    }
    private fun inject(view: WebView?) { try { val core = assets.open("analysis-core.js").bufferedReader().use { it.readText() }; val ui = assets.open("overlay.js").bufferedReader().use { it.readText() }; view?.evaluateJavascript(core + "\n" + ui, null) } catch (_: Exception) { } }
    override fun onDestroy() {
        destroyed = true
        synchronized(lock) { try { writer?.write("stop\nquit\n"); writer?.flush() } catch (_: Exception) { }; try { reader?.close() } catch (_: Exception) { }; try { writer?.close() } catch (_: Exception) { } }
        process?.destroy()
        if (::webView.isInitialized) { webView.stopLoading(); webView.removeJavascriptInterface("NativeStockfish"); webView.destroy() }
        super.onDestroy()
    }
}