package com.skyblocknooobb.evalpulse

import android.annotation.SuppressLint
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.Typeface
import android.os.Bundle
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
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

    private var isDestroyedFlag = false

    private class Page(val label: String, val icon: String, val url: String) {
        var web: WebView? = null
        lateinit var tab: TextView
    }

    private val pages = listOf(
        Page("Review", "\u265E", "file:///android_asset/review.html"),
        Page("Chess.com", "\u265F", "https://www.chess.com/play"),
        Page("Lichess", "\u265C", "https://lichess.org"),
        Page("TakeTakeTake", "\u265B", "https://taketaketake.com")
    )
    private var current = 0
    private lateinit var content: FrameLayout
    private lateinit var progress: ProgressBar

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.parseColor("#101622")
        window.navigationBarColor = Color.parseColor("#101622")

        content = FrameLayout(this)
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            progressTintList = ColorStateList.valueOf(Color.parseColor("#22d3ee"))
            visibility = View.INVISIBLE
        }
        val bar = LinearLayout(this).apply { setBackgroundColor(Color.parseColor("#101622")) }
        pages.forEachIndexed { i, page ->
            page.tab = TextView(this).apply {
                text = "${page.icon}\n${page.label}"
                gravity = Gravity.CENTER
                textSize = 11f
                typeface = Typeface.DEFAULT_BOLD
                setOnClickListener { if (i == current && i > 0) page.web?.loadUrl(page.url) else show(i) }
            }
            bar.addView(page.tab, LinearLayout.LayoutParams(0, dp(56), 1f).apply { setMargins(dp(4), dp(4), dp(4), dp(4)) })
        }
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#131A26"))
            fitsSystemWindows = true
            addView(progress, LinearLayout.LayoutParams(-1, dp(3)))
            addView(content, LinearLayout.LayoutParams(-1, 0, 1f))
            addView(bar)
        })
        show(0)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val web = pages[current].web
                when {
                    current == 0 -> finish()
                    web?.canGoBack() == true -> web.goBack()
                    else -> show(0)
                }
            }
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWeb(index: Int): WebView = WebView(this).apply {
        setBackgroundColor(Color.parseColor("#131A26"))
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.userAgentString = settings.userAgentString.replace("; wv", "")
        // Only the local review page may talk to the engine.
        if (index == 0) addJavascriptInterface(Bridge(), "Engine")
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme
                // Keep the engine page local; ignore app-only links on sites.
                return if (index == 0) scheme != "file" else scheme != "https"
            }
        }
        webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, value: Int) {
                if (index != current) return
                this@MainActivity.progress.progress = value
                this@MainActivity.progress.visibility = if (value < 100) View.VISIBLE else View.INVISIBLE
            }
        }
        loadUrl(pages[index].url)
    }

    private fun show(index: Int) {
        current = index
        this@MainActivity.progress.visibility = View.INVISIBLE
        val page = pages[index]
        val web = page.web ?: createWeb(index).also { page.web = it; content.addView(it) }
        pages.forEachIndexed { i, p ->
            p.web?.visibility = if (p.web === web) View.VISIBLE else View.GONE
            p.tab.setTextColor(Color.parseColor(if (i == index) "#22d3ee" else "#94a3b8"))
            p.tab.background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(Color.parseColor(if (i == index) "#1c2536" else "#101622"))
            }
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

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
                    pages[0].web?.let { web ->
                        web.evaluateJavascript("window.onEngine && window.onEngine($reply);", null)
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
            // Only info lines carry scores; skip regex work on the rest.
            if (!line.startsWith("info ")) return@readUntil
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

        pages.forEach { it.web?.destroy() }
        super.onDestroy()
    }
}
