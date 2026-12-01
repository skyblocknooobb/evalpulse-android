package com.evalpulse.overlay

import android.annotation.SuppressLint
import android.os.Bundle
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

        startNativeStockfish()

        webView = WebView(this).apply {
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
            sendUci("setoption name Hash value 16")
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
        fun analyze(fen: String, elo: Int, depth: Int, style: String) {
            sendUci("stop")
            val multiPv = if (style != "best") 3 else 1
            sendUci("setoption name MultiPV value $multiPv")

            if (elo >= 2600 || style != "best") {
                sendUci("setoption name UCI_LimitStrength value false")
                sendUci("setoption name Skill Level value 20")
                sendUci("position fen $fen")
                sendUci("go depth $depth movetime 350")
            } else if (elo >= 1320) {
                sendUci("setoption name UCI_LimitStrength value true")
                sendUci("setoption name UCI_Elo value $elo")
                sendUci("position fen $fen")
                sendUci("go depth $depth movetime 350")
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
          if (window.__epInjected) return;
          window.__epInjected = true;

          const STORAGE_KEY = 'evalpulse_apk_settings';
          let saved = {};
          try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch {}

          let running = false;
          let targetElo = saved.elo ?? 1500;
          let targetDepth = saved.depth ?? 12;
          let activeStyle = saved.style ?? 'best';
          let showThreat = saved.showThreat ?? true;
          let activeArrows = { primary: null, engineTop: null, threat: null, flipped: false };
          let castlingState = { K: true, Q: true, k: true, q: true };
          let enPassantSquare = '-';
          let prevGrid = null;
          let lastWhiteEvalCp = null;
          let pvCandidates = {};
          let currentSideToMove = 'w';
          let playerColor = 'w';
          let lastPlacement = '';
          let observer = null;
          let debounce = null;

          function saveSettings() {
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify({
                elo: targetElo, depth: targetDepth, style: activeStyle, showThreat
              }));
            } catch {}
          }

          const styleTag = document.createElement('style');
          styleTag.textContent = `
            .ep-panel { position: fixed; bottom: 10px; left: 10px; right: 10px; max-width: 400px; margin: 0 auto; background: #12131a; border: 1px solid rgba(255,255,255,0.14); border-radius: 14px; font-family: sans-serif; z-index: 999999; box-shadow: 0 10px 28px rgba(0,0,0,0.75); color: #f3f4f6; overflow: hidden; }
            .ep-panel.ep-hidden { display: none !important; }
            .ep-fab { position: fixed; bottom: 14px; right: 14px; width: 46px; height: 46px; border-radius: 50%; background: #eab308; color: #12131a; border: none; font-size: 20px; font-weight: 800; display: none; align-items: center; justify-content: center; z-index: 999999; box-shadow: 0 4px 14px rgba(0,0,0,0.6); }
            .ep-fab.visible { display: flex; }
            .ep-hdr { background: #1b1d28; padding: 8px 12px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.1); }
            .ep-logo { font-size: 13px; font-weight: 800; } .ep-logo span { color: #eab308; }
            .ep-btn-sm { background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #9ca3af; border-radius: 6px; padding: 3px 8px; font-size: 11px; font-weight: 700; }
            .ep-btn-sm.on { color: #f87171; border-color: #f87171; }
            .ep-body { padding: 10px; }
            .ep-toggle { width: 100%; height: 38px; border: none; border-radius: 9px; font-size: 13px; font-weight: 800; background: #eab308; color: #12131a; margin-bottom: 8px; }
            .ep-toggle.stop { background: #dc2626; color: #fff; }
            .ep-styles { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; margin-bottom: 8px; }
            .ep-sbtn { padding: 5px 2px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.12); background: #1b1d28; color: #9ca3af; font-size: 10px; font-weight: 700; }
            .ep-sbtn.sel { border-color: #eab308; color: #eab308; background: rgba(234,179,8,0.16); }
            .ep-inputs { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px; }
            .ep-box { background: #1b1d28; border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; padding: 6px 8px; display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #9ca3af; font-weight: 700; }
            .ep-num { width: 58px; background: #0d0e14; border: 1px solid rgba(255,255,255,0.2); border-radius: 5px; color: #eab308; font-family: monospace; font-size: 12px; font-weight: 700; text-align: right; padding: 3px 5px; }
            .ep-out { background: #1b1d28; border: 1px solid rgba(255,255,255,0.12); border-radius: 9px; padding: 8px 10px; }
            .ep-move { font-family: monospace; font-size: 16px; font-weight: 800; color: #eab308; }
            .ep-eval { font-family: monospace; font-size: 12px; background: rgba(255,255,255,0.1); padding: 2px 6px; border-radius: 5px; }
            .ep-reason { font-size: 11px; margin-top: 4px; color: #e5e7eb; }
            .ep-threat { font-size: 10px; margin-top: 3px; color: #f87171; }
            .ep-ftr { font-size: 9px; color: #9ca3af; text-align: center; padding: 5px; background: rgba(0,0,0,0.25); }
            #ep-arrow-svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 102; }
          `;
          document.head.appendChild(styleTag);

          const panel = document.createElement('div');
          panel.className = 'ep-panel';
          panel.innerHTML = `
            <div class="ep-hdr">
              <div class="ep-logo">⚡ Eval<span>Pulse</span> <small style="color:#4ade80">ARM64</small></div>
              <div style="display:flex;gap:5px;align-items:center;">
                <button class="ep-btn-sm ${'$'}{showThreat ? 'on' : ''}" id="ep-th-btn">Threat</button>
                <button class="ep-btn-sm" id="ep-hide-btn">✕</button>
              </div>
            </div>
            <div class="ep-body">
              <button class="ep-toggle" id="ep-tog-btn">▶ Start EvalPulse</button>
              <div class="ep-styles" id="ep-st-bar">
                ${'$'}{['best','human','tal','positional','trickster'].map(s => `<button class="ep-sbtn ${'$'}{activeStyle===s?'sel':''}" data-s="${'$'}{s}">${'$'}{s==='positional'?'Posit.':s==='trickster'?'Tricky':s[0].toUpperCase()+s.slice(1)}</button>`).join('')}
              </div>
              <div class="ep-inputs">
                <div class="ep-box"><span>ELO</span><input type="number" class="ep-num" id="ep-elo" min="800" max="2600" value="${'$'}{targetElo}"></div>
                <div class="ep-box"><span>DEPTH</span><input type="number" class="ep-num" id="ep-dep" min="1" max="22" value="${'$'}{targetDepth}"></div>
              </div>
              <div class="ep-out">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span class="ep-move" id="ep-mv">Ready</span>
                  <span class="ep-eval" id="ep-ev">0.0</span>
                </div>
                <div class="ep-reason" id="ep-rs">Open a game and tap Start EvalPulse.</div>
                <div class="ep-threat" id="ep-th"></div>
              </div>
            </div>
            <div class="ep-ftr">Original by SaverinOnRails &amp; ferdianhafid · Modified by Gemini (Hydrogen) &amp; Desroy</div>
          `;
          document.body.appendChild(panel);

          const fab = document.createElement('button');
          fab.className = 'ep-fab';
          fab.textContent = '⚡';
          document.body.appendChild(fab);

          document.getElementById('ep-hide-btn').onclick = () => { panel.classList.add('ep-hidden'); fab.classList.add('visible'); };
          fab.onclick = () => { panel.classList.remove('ep-hidden'); fab.classList.remove('visible'); };

          document.getElementById('ep-th-btn').onclick = (e) => {
            showThreat = !showThreat;
            e.target.classList.toggle('on', showThreat);
            saveSettings();
            if (activeArrows.primary) drawArrows(activeArrows.primary, activeArrows.engineTop, activeArrows.threat, activeArrows.flipped);
          };

          document.getElementById('ep-st-bar').onclick = (e) => {
            const b = e.target.closest('.ep-sbtn');
            if (!b) return;
            activeStyle = b.dataset.s;
            document.querySelectorAll('.ep-sbtn').forEach(x => x.classList.remove('sel'));
            b.classList.add('sel');
            saveSettings();
          };

          document.getElementById('ep-elo').onchange = (e) => {
            targetElo = Math.max(800, Math.min(2600, parseInt(e.target.value, 10) || 1500));
            e.target.value = targetElo;
            saveSettings();
          };

          document.getElementById('ep-dep').onchange = (e) => {
            targetDepth = Math.max(1, Math.min(22, parseInt(e.target.value, 10) || 12));
            e.target.value = targetDepth;
            saveSettings();
          };

          function getBoardGrid() {
            const board = document.querySelector('wc-chess-board');
            if (!board) return null;
            const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
            let wk = 0, bk = 0;
            for (const p of board.querySelectorAll('.piece')) {
              let type = null, sq = null;
              for (const c of p.classList) {
                if (c.length === 2 && (c[0] === 'w' || c[0] === 'b')) type = c;
                else if (c.startsWith('square-')) sq = c.slice(7);
              }
              if (!type || !sq || sq.length < 2) continue;
              const f = sq.charCodeAt(0) >= 97 ? sq.charCodeAt(0) - 97 : parseInt(sq[0], 10) - 1;
              const r = parseInt(sq[1], 10) - 1;
              if (f >= 0 && f < 8 && r >= 0 && r < 8) {
                const ch = type[0] === 'b' ? type[1] : type[1].toUpperCase();
                if (ch === 'K') wk++;
                if (ch === 'k') bk++;
                grid[7 - r][f] = ch;
              }
            }
            if (wk !== 1 || bk !== 1) return null;
            return grid;
          }

          function gridToPlacement(grid) {
            return grid.map(row => {
              let s = '', e = 0;
              for (const c of row) {
                if (c) { if (e) { s += e; e = 0; } s += c; }
                else e++;
              }
              if (e) s += e;
              return s;
            }).join('/');
          }

          function detectTurn(grid, fallback) {
            const board = document.querySelector('wc-chess-board');
            if (!board) return fallback;
            for (const hl of board.querySelectorAll('.highlight')) {
              const sc = Array.from(hl.classList).find(c => c.startsWith('square-'));
              if (!sc) continue;
              const sq = sc.slice(7);
              const f = sq.charCodeAt(0) >= 97 ? sq.charCodeAt(0) - 97 : parseInt(sq[0], 10) - 1;
              const r = parseInt(sq[1], 10) - 1;
              const pc = grid?.[7 - r]?.[f];
              if (pc) return (pc === pc.toUpperCase() ? 'b' : 'w');
            }
            if (gridToPlacement(grid) === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR') return 'w';
            return fallback;
          }

          function buildFen(grid, side) {
            if (grid[7][4] !== 'K') { castlingState.K = false; castlingState.Q = false; }
            if (grid[7][7] !== 'R') castlingState.K = false;
            if (grid[7][0] !== 'R') castlingState.Q = false;
            if (grid[0][4] !== 'k') { castlingState.k = false; castlingState.q = false; }
            if (grid[0][7] !== 'r') castlingState.k = false;
            if (grid[0][0] !== 'r') castlingState.q = false;
            let c = '';
            if (castlingState.K) c += 'K';
            if (castlingState.Q) c += 'Q';
            if (castlingState.k) c += 'k';
            if (castlingState.q) c += 'q';
            return `${'$'}{gridToPlacement(grid)} ${'$'}{side} ${'$'}{c || '-'} - 0 1`;
          }

          function drawArrows(primary, engineTop, threat, flipped) {
            document.getElementById('ep-arrow-svg')?.remove();
            activeArrows = { primary, engineTop, threat, flipped };
            const board = document.querySelector('wc-chess-board');
            if (!board || !primary) return;

            const svgNS = 'http://www.w3.org/2000/svg';
            const svg = document.createElementNS(svgNS, 'svg');
            svg.id = 'ep-arrow-svg';
            svg.setAttribute('viewBox', '0 0 800 800');
            svg.innerHTML = `<defs>
              <marker id="ep-g" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="#eab308"/></marker>
              <marker id="ep-b" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="#38bdf8"/></marker>
              <marker id="ep-r" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="#f87171"/></marker>
            </defs>`;

            function addLine(uci, color, mid, w, dash) {
              if (!uci || uci.length < 4) return;
              const m = { a:1,b:2,c:3,d:4,e:5,f:6,g:7,h:8 };
              let fx = m[uci[0]], fy = parseInt(uci[1],10), tx = m[uci[2]], ty = parseInt(uci[3],10);
              if (flipped) { fx = 9-fx; fy = 9-fy; tx = 9-tx; ty = 9-ty; }
              const x1 = (fx - 0.5)*100, y1 = (8 - fy + 0.5)*100, x2 = (tx - 0.5)*100, y2 = (8 - ty + 0.5)*100;
              const len = Math.hypot(x2-x1, y2-y1);
              if (len < 1) return;
              const ux = (x2-x1)/len, uy = (y2-y1)/len;
              const l = document.createElementNS(svgNS, 'line');
              l.setAttribute('x1', x1 + ux*18); l.setAttribute('y1', y1 + uy*18);
              l.setAttribute('x2', x2 - ux*24); l.setAttribute('y2', y2 - uy*24);
              l.setAttribute('stroke', color); l.setAttribute('stroke-width', w);
              l.setAttribute('stroke-linecap', 'round');
              if (dash) l.setAttribute('stroke-dasharray', '16 14');
              l.setAttribute('marker-end', `url(#${'$'}{mid})`);
              svg.appendChild(l);
            }

            if (engineTop && engineTop !== primary) addLine(engineTop, '#38bdf8', 'ep-b', '11', false);
            if (showThreat && threat) addLine(threat, '#f87171', 'ep-r', '10', true);
            addLine(primary, '#eab308', 'ep-g', '16', false);
            board.appendChild(svg);
          }

          window.onNativeSfLine = function(line) {
            if (!running) return;
            if (line.startsWith('info') && line.includes(' pv ')) {
              const mpv = parseInt((line.match(/\bmultipv (\d+)/) || [])[1] || '1', 10);
              const pv = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)(?:\s+([a-h][1-8][a-h][1-8][qrbn]?))?/);
              const cpM = line.match(/score cp (-?\d+)/);
              const mtM = line.match(/score mate (-?\d+)/);
              if (pv) {
                const mate = mtM ? parseInt(mtM[1], 10) : null;
                const cp = mate !== null ? (mate > 0 ? 10000 - mate : -10000 - mate) : (cpM ? parseInt(cpM[1], 10) : 0);
                pvCandidates[mpv] = { move: pv[1], reply: pv[2] || null, cp, mate };
              }
            } else if (line.startsWith('bestmove')) {
              const list = Object.keys(pvCandidates).sort((a,b)=>a-b).map(k=>pvCandidates[k]);
              pvCandidates = {};
              if (!list.length) return;
              const top = list[0];
              let chosen = top;
              if (activeStyle === 'tal') chosen = list.find((c, i) => i > 0 && (top.cp - c.cp) <= 120) || top;
              else if (activeStyle === 'positional') chosen = list.find(c => (top.cp - c.cp) <= 75) || top;
              else if (activeStyle === 'trickster') chosen = [...list].reverse().find(c => (top.cp - c.cp) <= 110) || top;

              const whiteCp = currentSideToMove === 'b' ? -top.cp : top.cp;
              document.getElementById('ep-mv').textContent = `${'$'}{chosen.move.slice(0,2)} → ${'$'}{chosen.move.slice(2,4)}`;
              document.getElementById('ep-ev').textContent = top.mate !== null ? `M${'$'}{Math.abs(top.mate)}` : (whiteCp > 0 ? `+${'$'}{(whiteCp/100).toFixed(1)}` : (whiteCp/100).toFixed(1));
              document.getElementById('ep-rs').textContent = `Style [${'$'}{activeStyle.toUpperCase()}]: ${'$'}{chosen.move}`;
              document.getElementById('ep-th').textContent = (showThreat && chosen.reply) ? `⚠️ Threat: ${'$'}{chosen.reply.slice(0,2)} → ${'$'}{chosen.reply.slice(2,4)}` : '';
              drawArrows(chosen.move, top.move, chosen.reply, playerColor === 'b');
            }
          };

          document.getElementById('ep-tog-btn').onclick = (e) => {
            const board = document.querySelector('wc-chess-board');
            if (!board) { alert('Open a game board on chess.com first!'); return; }
            running = !running;
            if (running) {
              e.target.textContent = '■ Stop EvalPulse';
              e.target.classList.add('stop');
              playerColor = board.classList.contains('flipped') ? 'b' : 'w';
              castlingState = { K: true, Q: true, k: true, q: true };
              const g = getBoardGrid();
              if (g) {
                lastPlacement = gridToPlacement(g);
                currentSideToMove = detectTurn(g, playerColor);
                if (currentSideToMove === playerColor) {
                  pvCandidates = {};
                  NativeStockfish.analyze(buildFen(g, currentSideToMove), targetElo, targetDepth, activeStyle);
                } else {
                  document.getElementById('ep-mv').textContent = 'Opponent turn';
                }
              }
              observer = new MutationObserver(() => {
                if (activeArrows.primary && !document.getElementById('ep-arrow-svg')) {
                  drawArrows(activeArrows.primary, activeArrows.engineTop, activeArrows.threat, activeArrows.flipped);
                }
                clearTimeout(debounce);
                debounce = setTimeout(() => {
                  const ng = getBoardGrid();
                  if (!ng) return;
                  const np = gridToPlacement(ng);
                  if (np === lastPlacement) return;
                  lastPlacement = np;
                  currentSideToMove = detectTurn(ng, currentSideToMove === 'w' ? 'b' : 'w');
                  document.getElementById('ep-arrow-svg')?.remove();
                  activeArrows.primary = null;
                  if (currentSideToMove === playerColor) {
                    pvCandidates = {};
                    NativeStockfish.analyze(buildFen(ng, currentSideToMove), targetElo, targetDepth, activeStyle);
                  } else {
                    document.getElementById('ep-mv').textContent = 'Opponent turn';
                  }
                }, 180);
              });
              observer.observe(board, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
            } else {
              e.target.textContent = '▶ Start EvalPulse';
              e.target.classList.remove('stop');
              observer?.disconnect();
              NativeStockfish.stop();
              document.getElementById('ep-arrow-svg')?.remove();
              activeArrows.primary = null;
              document.getElementById('ep-mv').textContent = 'Stopped';
            }
          };
        })();
        """.trimIndent()
        view?.evaluateJavascript(js, null)
    }

    override fun onDestroy() {
        sfProcess?.destroy()
        super.onDestroy()
    }
}
