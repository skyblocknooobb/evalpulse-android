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

    inner class StockfishBridge {
        @JavascriptInterface
        fun analyze(fen: String, elo: Int, depth: Int, style: String, isMaxElo: Boolean) {
            sendUci("stop")
            val multiPv = if (style != "best") 4 else 1
            sendUci("setoption name MultiPV value $multiPv")

            val maxTime = when {
                depth <= 10 -> 180
                depth <= 18 -> 420
                depth <= 24 -> 900
                else -> 1800
            }

            if (isMaxElo || elo >= 3200 || style != "best") {
                sendUci("setoption name UCI_LimitStrength value false")
                sendUci("setoption name Skill Level value 20")
                sendUci("position fen $fen")
                sendUci("go depth $depth movetime $maxTime")
            } else if (elo >= 1320) {
                sendUci("setoption name UCI_LimitStrength value true")
                sendUci("setoption name UCI_Elo value $elo")
                sendUci("position fen $fen")
                sendUci("go depth $depth movetime $maxTime")
            } else {
                val ratio = ((elo - 800f) / (1320f - 800f)).coerceIn(0f, 1f)
                val skill = (ratio * 3f).roundToInt()
                val nodes = (50 + ratio.pow(2) * 1200).roundToInt()
                sendUci("setoption name UCI_LimitStrength value false")
                sendUci("setoption name Skill Level value $skill")
                sendUci("position fen $fen")
                sendUci("go nodes $nodes")
            }
        }

        @JavascriptInterface
        fun stop() {
            sendUci("stop")
        }
    }

    private fun injectEvalPulse(view: WebView?) {
        val js = """
        (function() {
          if (window.__epV23Injected) return;
          window.__epV23Injected = true;

          const STORE = 'evalpulse_v23_cfg';
          let cfg = {};
          try { cfg = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch {}

          let running = false;
          let targetElo = cfg.elo ?? 1600;
          let isMaxElo = cfg.isMaxElo ?? false;
          let targetDepth = cfg.depth ?? 14;
          let activeStyle = cfg.style ?? 'best';
          let showThreat = cfg.showThreat ?? true;
          let autoStart = cfg.autoStart ?? false;
          let autoPlay = cfg.autoPlay ?? false;
          let autoDelaySec = cfg.autoDelaySec ?? 1.2;
          let humanVarPct = cfg.humanVarPct ?? 35;
          let manualSide = cfg.manualSide ?? 'auto';

          let playerColor = 'w';
          let currentSide = 'w';
          let lastPlacement = '';
          let activeArrows = { primary: null, engineTop: null, threat: null, flipped: false };
          let castlingState = { K: true, Q: true, k: true, q: true };
          let pvCandidates = {};
          let boardObserver = null;
          let debounceTimer = null;
          let autoPlayTimer = null;

          function saveCfg() {
            try {
              localStorage.setItem(STORE, JSON.stringify({
                elo: targetElo, isMaxElo, depth: targetDepth, style: activeStyle,
                showThreat, autoStart, autoPlay, autoDelaySec, humanVarPct, manualSide
              }));
            } catch {}
          }

          const css = document.createElement('style');
          css.textContent = `
            :root {
              --ep-bg: rgba(19, 26, 38, 0.96);
              --ep-card: #1c2536;
              --ep-border: rgba(103, 232, 249, 0.16);
              --ep-cyan: #22d3ee;
              --ep-mint: #10b981;
              --ep-grad: linear-gradient(135deg, #22d3ee 0%, #10b981 100%);
              --ep-text: #f1f5f9;
              --ep-muted: #94a3b8;
            }
            .ep-wrap {
              position: fixed; bottom: 10px; left: 10px; right: 10px; max-width: 390px; margin: 0 auto;
              background: var(--ep-bg); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
              border: 1px solid var(--ep-border); border-radius: 16px;
              font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
              color: var(--ep-text); z-index: 999999; box-shadow: 0 14px 34px rgba(0,0,0,0.75);
              overflow: hidden; user-select: none; -webkit-user-select: none;
            }
            .ep-wrap.hidden { display: none !important; }
            .ep-pill {
              position: fixed; bottom: 14px; right: 14px; height: 42px; padding: 0 14px;
              border-radius: 21px; background: #131a26; border: 1.5px solid #22d3ee;
              color: #67e8f9; font-size: 12px; font-weight: 700; display: none;
              align-items: center; gap: 6px; z-index: 999999; box-shadow: 0 6px 20px rgba(0,0,0,0.65);
            }
            .ep-pill.vis { display: flex; }
            .ep-top {
              display: flex; align-items: center; justify-content: space-between;
              padding: 8px 12px; background: rgba(13, 18, 28, 0.65);
              border-bottom: 1px solid var(--ep-border); touch-action: none;
            }
            .ep-brand { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 800; letter-spacing: -0.2px; }
            .ep-brand span { background: var(--ep-grad); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
            .ep-tabs { display: flex; gap: 3px; background: #131a26; padding: 3px; border-radius: 8px; }
            .ep-tab {
              border: none; background: transparent; color: var(--ep-muted);
              font-size: 9.5px; font-weight: 700; padding: 4px 6px; border-radius: 6px;
            }
            .ep-tab.act { background: var(--ep-card); color: var(--ep-cyan); }
            .ep-min-btn {
              border: 1px solid var(--ep-border); background: var(--ep-card); color: var(--ep-muted);
              border-radius: 7px; width: 26px; height: 26px; font-size: 11px; font-weight: 700;
            }
            .ep-pane { padding: 10px 12px; display: none; max-height: 290px; overflow-y: auto; }
            .ep-pane.act { display: block; }
            .ep-cta {
              width: 100%; height: 36px; border: none; border-radius: 10px;
              background: var(--ep-grad); color: #0b111a; font-size: 12.5px; font-weight: 800;
              letter-spacing: 0.2px; margin-bottom: 8px;
            }
            .ep-cta.stop { background: linear-gradient(135deg, #f43f5e, #e11d48); color: #fff; }
            .ep-row2 { display: grid; grid-template-columns: 1.35fr 0.85fr 0.8fr; gap: 6px; margin-bottom: 8px; }
            .ep-field {
              background: var(--ep-card); border: 1px solid var(--ep-border); border-radius: 9px;
              padding: 5px 8px; display: flex; flex-direction: column; justify-content: center;
            }
            .ep-lbl { font-size: 9px; font-weight: 700; color: var(--ep-muted); text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 2px; }
            .ep-sel, .ep-inp {
              width: 100%; background: transparent; border: none; color: var(--ep-text);
              font-size: 12px; font-weight: 700; outline: none; padding: 0;
            }
            .ep-sel option { background: #131a26; color: #f1f5f9; }
            .ep-inp { font-family: monospace; color: var(--ep-cyan); }
            .ep-card-out {
              background: var(--ep-card); border: 1px solid var(--ep-border); border-radius: 10px; padding: 8px 10px;
            }
            .ep-out-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
            .ep-mv { font-family: monospace; font-size: 15px; font-weight: 800; color: var(--ep-cyan); }
            .ep-eco { font-size: 10.5px; font-weight: 700; color: var(--ep-mint); background: rgba(16,185,129,0.12); padding: 2px 6px; border-radius: 5px; }
            .ep-ev { font-family: monospace; font-size: 11px; font-weight: 800; background: rgba(34,211,238,0.14); color: var(--ep-cyan); padding: 2px 6px; border-radius: 5px; }
            .ep-rs { font-size: 11px; color: #cbd5e1; line-height: 1.3; }
            .ep-th { font-size: 10px; color: #fb7185; margin-top: 3px; }
            .ep-chk-row {
              display: flex; align-items: center; justify-content: space-between;
              background: var(--ep-card); border: 1px solid var(--ep-border); border-radius: 9px;
              padding: 7px 10px; margin-bottom: 6px; font-size: 11.5px; font-weight: 600;
            }
            .ep-chk-row input[type="checkbox"] { accent-color: #22d3ee; width: 16px; height: 16px; }
            .ep-about-box { font-size: 11px; color: #cbd5e1; line-height: 1.45; }
            .ep-about-box h4 { color: #22d3ee; margin: 6px 0 2px 0; font-size: 11.5px; }
            .ep-ftr {
              font-size: 9px; color: var(--ep-muted); text-align: center; padding: 5px 8px;
              border-top: 1px solid rgba(255,255,255,0.06); background: rgba(10,14,22,0.5);
            }
            #ep-arrow-svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 103; }
          `;
          document.head.appendChild(css);

          const wrap = document.createElement('div');
          wrap.className = 'ep-wrap';
          wrap.innerHTML = `
            <div class="ep-top" id="ep-drag-hdr">
              <div class="ep-brand">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path d="M2 13h4l2-5 3 10 3-13 2 8h6" stroke="#22d3ee" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                Eval<span>Pulse</span>
              </div>
              <div class="ep-tabs">
                <button class="ep-tab act" data-t="analyze">Analyze</button>
                <button class="ep-tab" data-t="auto">Auto</button>
                <button class="ep-tab" data-t="config">Config</button>
                <button class="ep-tab" data-t="about">About</button>
              </div>
              <button class="ep-min-btn" id="ep-min">✕</button>
            </div>

            <!-- ANALYZE TAB -->
            <div class="ep-pane act" id="pane-analyze">
              <button class="ep-cta" id="ep-start">▶ Start Analysis</button>
              <div class="ep-row2">
                <div class="ep-field">
                  <span class="ep-lbl">Personality</span>
                  <select class="ep-sel" id="ep-style">
                    <option value="best" ${'$'}{activeStyle==='best'?'selected':''}>Engine Best</option>
                    <option value="human" ${'$'}{activeStyle==='human'?'selected':''}>Human Realistic</option>
                    <option value="tal" ${'$'}{activeStyle==='tal'?'selected':''}>Mikhail Tal</option>
                    <option value="magnus" ${'$'}{activeStyle==='magnus'?'selected':''}>Magnus Positional</option>
                    <option value="fischer" ${'$'}{activeStyle==='fischer'?'selected':''}>Bobby Fischer</option>
                    <option value="karpov" ${'$'}{activeStyle==='karpov'?'selected':''}>Anatoly Karpov</option>
                    <option value="trickster" ${'$'}{activeStyle==='trickster'?'selected':''}>Trickster / Trap</option>
                    <option value="bullet" ${'$'}{activeStyle==='bullet'?'selected':''}>Speed / Bullet</option>
                  </select>
                </div>
                <div class="ep-field">
                  <span class="ep-lbl">Elo (3200=Max)</span>
                  <input type="number" class="ep-inp" id="ep-elo" min="800" max="3200" value="${'$'}{isMaxElo ? 3200 : targetElo}">
                </div>
                <div class="ep-field">
                  <span class="ep-lbl">Depth (1-30)</span>
                  <input type="number" class="ep-inp" id="ep-dep" min="1" max="30" value="${'$'}{targetDepth}">
                </div>
              </div>
              <div class="ep-card-out">
                <div class="ep-out-top">
                  <span class="ep-mv" id="ep-mv">Ready</span>
                  <span class="ep-eco" id="ep-eco">Standard Game</span>
                  <span class="ep-ev" id="ep-ev">+0.3</span>
                </div>
                <div class="ep-rs" id="ep-rs">Open a game on Chess.com and tap Start.</div>
                <div class="ep-th" id="ep-th"></div>
              </div>
            </div>

            <!-- AUTOPLAY TAB -->
            <div class="ep-pane" id="pane-auto">
              <div class="ep-chk-row">
                <span>Enable Autoplay Moves</span>
                <input type="checkbox" id="ep-autoplay" ${'$'}{autoPlay?'checked':''}>
              </div>
              <div class="ep-row2" style="grid-template-columns: 1fr 1fr;">
                <div class="ep-field">
                  <span class="ep-lbl">Base Delay (sec)</span>
                  <input type="number" step="0.1" min="0.2" max="15" class="ep-inp" id="ep-delay" value="${'$'}{autoDelaySec}">
                </div>
                <div class="ep-field">
                  <span class="ep-lbl">Human Pacing Var %</span>
                  <input type="number" step="5" min="0" max="80" class="ep-inp" id="ep-var" value="${'$'}{humanVarPct}">
                </div>
              </div>
              <div class="ep-rs" style="font-size:10.5px;color:#94a3b8;">
                <b>Base Delay:</b> Target wait time before playing.<br>
                <b>Human Pacing Var %:</b> Adds natural randomness so moves don't fire at robotic intervals.
              </div>
            </div>

            <!-- CONFIG TAB -->
            <div class="ep-pane" id="pane-config">
              <div class="ep-field" style="margin-bottom: 6px;">
                <span class="ep-lbl">Manual Side Override</span>
                <select class="ep-sel" id="ep-side">
                  <option value="auto" ${'$'}{manualSide==='auto'?'selected':''}>Auto-Detect (Board Flip)</option>
                  <option value="w" ${'$'}{manualSide==='w'?'selected':''}>Force White (Bottom)</option>
                  <option value="b" ${'$'}{manualSide==='b'?'selected':''}>Force Black (Bottom)</option>
                </select>
              </div>
              <div class="ep-chk-row">
                <span>Auto-Start on Board Detected</span>
                <input type="checkbox" id="ep-autostart" ${'$'}{autoStart?'checked':''}>
              </div>
              <div class="ep-chk-row">
                <span>Opponent Threat Arrow</span>
                <input type="checkbox" id="ep-showthr" ${'$'}{showThreat?'checked':''}>
              </div>
            </div>

            <!-- ABOUT TAB -->
            <div class="ep-pane" id="pane-about">
              <div class="ep-about-box">
                <h4>⚡ EvalPulse v2.3</h4>
                <p style="margin:2px 0 6px 0;">Open-source native chess companion powered by Stockfish 19.</p>
                <h4>🎨 Arrow Legend</h4>
                <ul style="margin:0 0 6px 16px; padding:0;">
                  <li><b style="color:#22d3ee;">Cyan Arrow:</b> Recommended move for your chosen personality.</li>
                  <li><b style="color:#10b981;">Emerald Arrow:</b> Pure Stockfish #1 best engine line.</li>
                  <li><b style="color:#fb7185;">Red Dashed:</b> Opponent threat or expected reply.</li>
                </ul>
                <h4>🧠 Playstyle Personalities</h4>
                <ul style="margin:0 0 6px 16px; padding:0; font-size:10.5px;">
                  <li><b>Engine Best:</b> Pure Stockfish 19 calculation.</li>
                  <li><b>Human Realistic:</b> Scales accuracy to your chosen Elo.</li>
                  <li><b>Mikhail Tal:</b> Aggressive sacrifices & king attacks.</li>
                  <li><b>Magnus Positional:</b> Prophylaxis & endgame squeezes.</li>
                  <li><b>Bobby Fischer:</b> Classical central domination.</li>
                  <li><b>Anatoly Karpov:</b> Boa-constrictor restriction.</li>
                  <li><b>Trickster:</b> Complex tactical traps & forks.</li>
                  <li><b>Speed/Bullet:</b> Practical low-clock tempo moves.</li>
                </ul>
              </div>
            </div>

            <div class="ep-ftr">Original by SaverinOnRails &amp; ferdianhafid · Modified by Gemini &amp; Skyblocknooobb</div>
          `;
          document.body.appendChild(wrap);

          const pill = document.createEle
