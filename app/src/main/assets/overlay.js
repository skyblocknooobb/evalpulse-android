/* EvalPulse HUD: live engine analysis for Chess.com bot games, the analysis board and practice. */
(function () {
  'use strict';
  const Core = window.EPCore;
  if (window.__epV3 || !Core || typeof NativeStockfish === 'undefined') return;
  window.__epV3 = true;

  /* ---------- Settings ---------- */
  const STORE = 'evalpulse_v3';
  const DEFAULTS = { elo: 3200, depth: 16, lines: 2, threads: 2, hash: 32, arrow: true, reply: true, autoStart: false, mini: false, theme: 'dark', unit: 'pawns' };
  const clamp = (v, lo, hi, d) => { v = parseInt(v, 10); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  let cfg = Object.assign({}, DEFAULTS);
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (e) { /* ignore corrupt settings */ }
  cfg.elo = clamp(cfg.elo, 800, 3200, 3200); cfg.depth = clamp(cfg.depth, 6, 30, 16); cfg.lines = clamp(cfg.lines, 1, 3, 2);
  if (!['dark', 'light', 'auto'].includes(cfg.theme)) cfg.theme = 'dark';
  if (!['pawns', 'win'].includes(cfg.unit)) cfg.unit = 'pawns';
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch (e) { /* storage unavailable */ } };

  /* ---------- State ---------- */
  let ctx = Core.contextFor(location.href);
  let running = false, finished = false, bestMove = null, pos = null, terminal = null, opening = '', lines = {};
  let observer = null, raf = 0, arrows = null, lastFlip = null;
  let rec = null;                 // { startFen, moves: [{ san, cls }] } for the game being tracked
  let history = [], pendingMove = null, lastQuality = null;
  const evalCache = new Map();    // position key -> { ws, depth }: final evaluations, reused for move grading
  const tracker = Core.createTracker();
  const START_PLACEMENT = Core.START_FEN.split(' ')[0];
  const keyOf = (p) => Core.toFen(p).split(' ').slice(0, 4).join(' ');
  const fmt = (ws) => (cfg.unit === 'win' && ws.mate === null ? Math.round(Core.winPercent(ws)) + '%' : Core.formatScore(ws));

  /* ---------- UI ---------- */
  const css = document.createElement('style');
  css.textContent = `
  .ep{--bg:#111827;--card:#1b2434;--well:#0b1220;--line:rgba(148,163,184,.2);--text:#f1f5f9;--sub:#cbd5e1;--mute:#94a3b8;--acc:#22d3ee;--onacc:#04111a;--good:#34d399;--bad:#fb7185;--track:#0b1220;
    position:fixed;left:10px;right:10px;bottom:10px;max-width:400px;margin:0 auto;z-index:999999;color:var(--text);background:var(--bg);
    border:1px solid var(--line);border-radius:16px;box-shadow:0 14px 34px rgba(0,0,0,.45);font:13px/1.35 -apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;
    overflow:hidden;-webkit-user-select:none;user-select:none}
  .ep.light{--bg:#f8fafc;--card:#fff;--well:#e2e8f0;--line:rgba(15,23,42,.14);--text:#0f172a;--sub:#334155;--mute:#475569;--acc:#0e7490;--onacc:#fff;--good:#047857;--bad:#be123c;--track:#334155}
  .ep.hidden{display:none!important}.ep *{box-sizing:border-box}
  .ep button,.ep select,.ep input{font:inherit;color:inherit}
  .ep button:focus-visible,.ep select:focus-visible,.ep input:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
  .ep-top{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--line);touch-action:none;cursor:grab}
  .ep-brand{font-weight:800;letter-spacing:-.2px;display:flex;align-items:center;gap:6px;margin-right:auto}.ep-brand b{color:var(--acc)}
  .ep-tabs{display:flex;gap:2px;background:var(--well);border-radius:9px;padding:2px}
  .ep-tab{border:0;background:transparent;color:var(--mute);padding:6px 8px;border-radius:7px;font-weight:700;font-size:12px;min-height:32px}
  .ep-tab[aria-selected=true]{background:var(--card);color:var(--acc)}
  .ep-ib{border:1px solid var(--line);background:var(--card);border-radius:8px;width:32px;height:32px;color:var(--mute)}
  .ep-strip{display:none;align-items:center;gap:8px;padding:6px 10px}
  .ep[data-mode=mini] .ep-strip{display:flex}.ep[data-mode=mini] .ep-tabs,.ep[data-mode=mini] .ep-pane{display:none!important}.ep[data-mode=mini] .ep-top{border-bottom:0;padding-bottom:0}
  .ep-strip .ep-ev{font-size:18px;min-width:62px}.ep-strip .ep-bar{flex:1;margin:0}.ep-strip span.mv{font:700 12px ui-monospace,monospace;color:var(--acc);min-width:42px;text-align:right}
  .ep-pane{display:none;padding:10px;max-height:min(46vh,330px);overflow-y:auto}.ep-pane.act{display:block}
  .ep-status{display:flex;justify-content:space-between;gap:8px;color:var(--mute);font-size:11.5px;margin-bottom:6px}
  .ep-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--mute);margin-right:5px}.ep-dot.on{background:var(--good);box-shadow:0 0 8px var(--good)}
  .ep-evrow{display:flex;align-items:baseline;justify-content:space-between;margin-bottom:5px}
  .ep-ev{font:800 26px/1 ui-monospace,Menlo,monospace;letter-spacing:-.5px}.ep-sub{color:var(--mute);font-size:11.5px;text-align:right}
  .ep-bar{height:10px;border-radius:5px;overflow:hidden;background:var(--track);border:1px solid var(--line);margin-bottom:8px}
  .ep-bar i{display:block;height:100%;width:50%;background:#f8fafc;transition:width .25s ease}
  .ep-badge{display:inline-block;font-size:11.5px;font-weight:700;border-radius:999px;padding:2px 9px;margin:0 0 6px;border:1px solid var(--line);background:var(--card)}
  .ep-badge.best,.ep-badge.good{color:var(--good)}.ep-badge.inaccuracy{color:#ca8a04}.ep-badge.mistake{color:#ea580c}.ep-badge.blunder{color:var(--bad)}
  .ep-spark{width:100%;height:26px;display:block;margin-bottom:6px;background:var(--well);border:1px solid var(--line);border-radius:6px}
  .ep-open{font-size:11.5px;color:var(--acc);min-height:15px;margin-bottom:6px}
  .ep-lines{display:flex;flex-direction:column;gap:4px;margin-bottom:8px}
  .ep-l{display:flex;gap:8px;align-items:baseline;background:var(--card);border:1px solid var(--line);border-radius:9px;padding:6px 8px}
  .ep-l.first{border-color:var(--acc)}.ep-l b{font:700 12px ui-monospace,Menlo,monospace;min-width:50px;color:var(--acc)}
  .ep-l span{font:12px ui-monospace,Menlo,monospace;color:var(--sub);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ep-chips{display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap}
  .ep-chip{border:1px solid var(--line);background:var(--card);border-radius:999px;padding:0 10px;min-height:32px;font-size:12px;font-weight:700;color:var(--mute)}
  .ep-chip[aria-pressed=true]{background:var(--acc);color:var(--onacc);border-color:var(--acc)}
  .ep-msg{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px;color:var(--sub);font-size:12px;margin-bottom:8px}
  .ep-msg.warn{border-color:var(--bad)}.ep-msg button{margin-top:6px}
  .ep-row{display:flex;gap:8px}.ep-cta{flex:1;min-height:40px;border:0;border-radius:10px;font-weight:800;background:var(--acc);color:var(--onacc)}
  .ep-cta.stop{background:#e11d48;color:#fff}.ep-cta:disabled{opacity:.45}.ep-ghost{min-height:40px;padding:0 12px;border-radius:10px;background:var(--card);border:1px solid var(--line);font-weight:700}.ep-ghost:disabled{opacity:.45}
  .ep-f{display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--card);border:1px solid var(--line);border-radius:9px;padding:7px 10px;margin-bottom:6px;min-height:40px}
  .ep-f select,.ep-f input[type=number]{background:var(--well);border:1px solid var(--line);border-radius:7px;padding:5px 7px;min-height:32px}
  .ep-f input[type=checkbox]{width:20px;height:20px;accent-color:var(--acc)}
  .ep-elo{flex-wrap:wrap}.ep-elo input[type=range]{width:100%;accent-color:var(--acc);min-height:32px}.ep-elo #ep-elo-val{margin-left:auto;font:700 12px ui-monospace,monospace;color:var(--acc)}
  .ep-mvs{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px}.ep-mv{background:var(--card);border:1px solid var(--line);border-radius:7px;padding:3px 7px;font:12px ui-monospace,monospace}
  .ep-mv.best,.ep-mv.good{border-color:var(--good)}.ep-mv.inaccuracy{border-color:#ca8a04}.ep-mv.mistake{border-color:#ea580c}.ep-mv.blunder{border-color:var(--bad)}
  .ep-about{font-size:12px;color:var(--sub)}.ep-about h4{margin:8px 0 2px;color:var(--acc);font-size:12px}.ep-about p{margin:0 0 4px}
  .ep-pill{position:fixed;right:12px;bottom:14px;min-height:42px;padding:0 14px;border-radius:21px;background:#111827;border:1.5px solid #22d3ee;color:#67e8f9;
    font:700 12px -apple-system,Inter,sans-serif;display:none;align-items:center;z-index:999999;box-shadow:0 6px 20px rgba(0,0,0,.5)}.ep-pill.vis{display:flex}
  #ep-arrows{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:103}
  @media (prefers-reduced-motion:reduce){.ep-bar i{transition:none}}`;
  document.head.appendChild(css);

  const root = document.createElement('div');
  root.className = 'ep'; root.setAttribute('role', 'region'); root.setAttribute('aria-label', 'EvalPulse analysis');
  root.innerHTML = `
  <div class="ep-top" id="ep-hdr">
    <div class="ep-brand"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 13h4l2-5 3 10 3-13 2 8h6" stroke="currentColor" style="color:var(--acc)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Eval<b>Pulse</b></div>
    <div class="ep-tabs" role="tablist">
      <button class="ep-tab" role="tab" data-t="analysis" aria-selected="true">Analysis</button>
      <button class="ep-tab" role="tab" data-t="moves" aria-selected="false">Moves</button>
      <button class="ep-tab" role="tab" data-t="settings" aria-selected="false">Settings</button>
      <button class="ep-tab" role="tab" data-t="about" aria-selected="false">About</button>
    </div>
    <button class="ep-ib" id="ep-mode" aria-label="Switch between compact and full view">▾</button>
    <button class="ep-ib" id="ep-min" aria-label="Hide EvalPulse">✕</button>
  </div>
  <div class="ep-strip" id="ep-strip"><div class="ep-ev" id="ep-mini-ev">–</div><div class="ep-bar" aria-hidden="true"><i id="ep-mini-bar"></i></div><span class="mv" id="ep-mini-mv"></span></div>
  <div class="ep-pane act" id="pane-analysis">
    <div class="ep-status"><span><i class="ep-dot" id="ep-dot"></i><span id="ep-state">Idle</span></span><span id="ep-ctx"></span></div>
    <div id="ep-msg" class="ep-msg" hidden></div>
    <div id="ep-main">
      <div class="ep-evrow"><div class="ep-ev" id="ep-ev" aria-live="polite">–</div><div class="ep-sub" id="ep-sub"></div></div>
      <div class="ep-bar" aria-hidden="true"><i id="ep-barfill"></i></div>
      <div class="ep-badge" id="ep-badge" hidden></div>
      <svg class="ep-spark" id="ep-spark" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label="Evaluation history of this game" hidden></svg>
      <div class="ep-open" id="ep-open"></div>
      <div class="ep-lines" id="ep-lines"></div>
    </div>
    <div class="ep-chips" id="ep-chips" role="group" aria-label="Play strength presets"></div>
    <div class="ep-row"><button class="ep-cta" id="ep-start">Start analysis</button><button class="ep-ghost" id="ep-offline" title="Analyze a FEN or PGN without internet">Offline board</button></div>
  </div>
  <div class="ep-pane" id="pane-moves">
    <div id="ep-moves-empty" class="ep-msg">Moves appear here once analysis is running. Tap Copy PGN to save the game, or review it with full-game analysis on the offline board.</div>
    <div class="ep-mvs" id="ep-mvs"></div>
    <div class="ep-row"><button class="ep-ghost" id="ep-copy" disabled>Copy PGN</button><button class="ep-cta" id="ep-review" disabled>Review game</button></div>
  </div>
  <div class="ep-pane" id="pane-settings">
    <div class="ep-f ep-elo"><span>Play strength</span><span id="ep-elo-val"></span><input type="range" id="ep-elo" min="800" max="3200" step="50" aria-label="Playing strength in Elo, 3200 is full engine strength"></div>
    <label class="ep-f"><span>Search depth</span><input type="number" id="ep-depth" min="6" max="30" inputmode="numeric"></label>
    <label class="ep-f"><span>Lines shown</span><select id="ep-nlines"><option>1</option><option>2</option><option>3</option></select></label>
    <label class="ep-f"><span>Evaluation shown as</span><select id="ep-unit"><option value="pawns">Pawns</option><option value="win">Win chance</option></select></label>
    <label class="ep-f"><span>Theme</span><select id="ep-theme"><option value="dark">Dark</option><option value="light">Light</option><option value="auto">Match phone</option></select></label>
    <label class="ep-f"><span>Engine threads</span><select id="ep-threads"><option>1</option><option>2</option><option>4</option></select></label>
    <label class="ep-f"><span>Hash (MB)</span><select id="ep-hash"><option>16</option><option>32</option><option>64</option><option>128</option></select></label>
    <label class="ep-f"><span>Arrows on the board</span><input type="checkbox" id="ep-arrow"></label>
    <label class="ep-f"><span>Show the expected reply</span><input type="checkbox" id="ep-reply"></label>
    <label class="ep-f"><span>Start when a board is open</span><input type="checkbox" id="ep-auto"></label>
  </div>
  <div class="ep-pane" id="pane-about"><div class="ep-about">
    <h4>EvalPulse v3</h4><p>Local Stockfish analysis for Chess.com. Everything runs on your device.</p>
    <h4>Where live analysis runs</h4><p>Bot games, the analysis board (including game review) and practice. It pauses on human games.</p>
    <h4>Play strength</h4><p>Slide the Elo to see what a player of that rating would choose (Max = full engine). The lines still show the engine's own evaluation.</p>
    <h4>Arrows</h4><p><b style="color:var(--acc)">Cyan solid</b>: your move. <b style="color:var(--bad)">Red dashed</b>: your opponent's expected move. The thick arrow is the move to be played next.</p>
    <h4>Move quality</h4><p>After a move, its quality comes from the change in engine win chance (inaccuracy ≥10%, mistake ≥20%, blunder ≥30%).</p>
    <h4>Scores</h4><p>Shown from White's point of view. M3 means mate in 3.</p>
  </div></div>`;
  document.body.appendChild(root);

  const pill = document.createElement('button');
  pill.className = 'ep-pill'; pill.type = 'button'; pill.textContent = 'EvalPulse'; pill.setAttribute('aria-label', 'Open EvalPulse');
  document.body.appendChild(pill);

  const $ = (id) => root.querySelector('#' + id);
  const applyTheme = () => {
    const dark = cfg.theme === 'dark' || (cfg.theme === 'auto' && !(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches));
    root.classList.toggle('light', !dark);
  };
  const applyMode = () => { root.dataset.mode = cfg.mini ? 'mini' : 'full'; $('ep-mode').textContent = cfg.mini ? '▴' : '▾'; };
  applyTheme(); applyMode();

  const tabs = root.querySelectorAll('.ep-tab');
  tabs.forEach((t) => (t.onclick = () => {
    tabs.forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    root.querySelectorAll('.ep-pane').forEach((p) => p.classList.toggle('act', p.id === 'pane-' + t.dataset.t));
  }));
  $('ep-min').onclick = () => { root.classList.add('hidden'); pill.classList.add('vis'); };
  $('ep-mode').onclick = () => { cfg.mini = !cfg.mini; save(); applyMode(); };
  pill.onclick = () => { root.classList.remove('hidden'); pill.classList.remove('vis'); };

  let drag = null; const hdr = $('ep-hdr');
  hdr.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = root.getBoundingClientRect(); drag = { x: e.clientX, y: e.clientY, l: r.left, t: r.top };
    root.style.left = r.left + 'px'; root.style.top = r.top + 'px'; root.style.right = 'auto'; root.style.bottom = 'auto'; root.style.margin = '0';
    hdr.setPointerCapture(e.pointerId);
  });
  hdr.addEventListener('pointermove', (e) => {
    if (!drag) return;
    root.style.left = Math.max(4, Math.min(innerWidth - root.offsetWidth - 4, drag.l + e.clientX - drag.x)) + 'px';
    root.style.top = Math.max(4, Math.min(innerHeight - root.offsetHeight - 4, drag.t + e.clientY - drag.y)) + 'px';
  });
  hdr.addEventListener('pointerup', () => { drag = null; });

  /* ---------- Settings wiring ---------- */
  const reanalyze = () => { if (running && pos && !terminal) requestAnalysis(); };
  const eloLabel = () => { $('ep-elo-val').textContent = cfg.elo >= 3200 ? 'Max (full strength)' : '≈ ' + cfg.elo + ' Elo'; };
  const PRESETS = [800, 1200, 1600, 2000, 2400, 3200];
  const chips = $('ep-chips');
  const drawChips = () => { chips.textContent = ''; PRESETS.forEach((v) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ep-chip';
    b.textContent = v >= 3200 ? 'Max' : String(v); b.setAttribute('aria-pressed', String(cfg.elo === v)); b.setAttribute('aria-label', v >= 3200 ? 'Full strength' : 'Play strength ' + v + ' Elo');
    b.onclick = () => setElo(v, true); chips.appendChild(b); }); };
  function setElo(v, apply) { cfg.elo = clamp(v, 800, 3200, 3200); $('ep-elo').value = cfg.elo; eloLabel(); drawChips(); if (apply) { save(); lines = {}; bestMove = null; reanalyze(); render(); } }
  $('ep-elo').oninput = (e) => { cfg.elo = clamp(e.target.value, 800, 3200, 3200); eloLabel(); drawChips(); };
  $('ep-elo').onchange = () => { save(); lines = {}; bestMove = null; reanalyze(); render(); };
  $('ep-depth').value = cfg.depth; $('ep-nlines').value = cfg.lines; $('ep-threads').value = cfg.threads; $('ep-hash').value = cfg.hash;
  $('ep-unit').value = cfg.unit; $('ep-theme').value = cfg.theme;
  $('ep-arrow').checked = cfg.arrow; $('ep-reply').checked = cfg.reply; $('ep-auto').checked = cfg.autoStart;
  setElo(cfg.elo, false);
  $('ep-depth').onchange = (e) => { cfg.depth = clamp(e.target.value, 6, 30, 16); e.target.value = cfg.depth; save(); reanalyze(); };
  $('ep-nlines').onchange = (e) => { cfg.lines = clamp(e.target.value, 1, 3, 2); save(); lines = {}; reanalyze(); render(); };
  $('ep-unit').onchange = (e) => { cfg.unit = e.target.value === 'win' ? 'win' : 'pawns'; save(); render(); };
  $('ep-theme').onchange = (e) => { cfg.theme = ['light', 'auto'].includes(e.target.value) ? e.target.value : 'dark'; save(); applyTheme(); };
  $('ep-threads').onchange = (e) => { cfg.threads = clamp(e.target.value, 1, 4, 2); save(); NativeStockfish.setOption('Threads', String(cfg.threads)); };
  $('ep-hash').onchange = (e) => { cfg.hash = clamp(e.target.value, 16, 128, 32); save(); NativeStockfish.setOption('Hash', String(cfg.hash)); };
  $('ep-arrow').onchange = (e) => { cfg.arrow = e.target.checked; save(); render(); };
  $('ep-reply').onchange = (e) => { cfg.reply = e.target.checked; save(); render(); };
  $('ep-auto').onchange = (e) => { cfg.autoStart = e.target.checked; save(); };
  $('ep-offline').onclick = () => NativeStockfish.openAnalysis();
  $('ep-start').onclick = () => { if (running) stopSession('Stopped'); else startSession(); };
  $('ep-review').onclick = () => { const pgn = currentPgn(); if (pgn) { NativeStockfish.setPendingPgn(pgn); NativeStockfish.openAnalysis(); } };
  $('ep-copy').onclick = async () => {
    const pgn = currentPgn(); if (!pgn) return;
    const btn = $('ep-copy'); let ok = false;
    try { await navigator.clipboard.writeText(pgn); ok = true; } catch (e) { /* clipboard blocked in this context */ }
    btn.textContent = ok ? 'Copied ✓' : 'Copy failed'; setTimeout(() => { btn.textContent = 'Copy PGN'; }, 1500);
  };
  NativeStockfish.setOption('Threads', String(cfg.threads)); NativeStockfish.setOption('Hash', String(cfg.hash));

  /* ---------- Chess.com board reading ---------- */
  const boardEl = () => document.querySelector('wc-chess-board');
  const isFlipped = (b) => b.classList.contains('flipped');
  const myColor = () => { const b = boardEl(); return b && isFlipped(b) ? 'b' : 'w'; }; // Chess.com flips the board when you play Black

  function readPlacement(board) {
    if (!board || board.querySelector('.dragging')) return null;
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    let count = 0;
    for (const p of board.querySelectorAll('.piece')) {
      let type = null, sq = null;
      for (const c of p.classList) {
        if (/^[wb][pnbrqk]$/.test(c)) type = c;
        else if (c.startsWith('square-')) sq = c.slice(7);
      }
      if (!type || !sq || !/^[1-8]{2}$/.test(sq)) continue;
      const f = +sq[0] - 1, r = +sq[1] - 1;
      if (grid[7 - r][f]) return null; // two pieces on one square: a capture is mid-animation, wait for the next update
      grid[7 - r][f] = type[0] === 'w' ? type[1].toUpperCase() : type[1]; count++;
    }
    if (count < 2) return null;
    const placement = grid.map((row) => { let s = '', e = 0; for (const c of row) { if (c) { if (e) { s += e; e = 0; } s += c; } else e++; } return s + (e || ''); }).join('/');
    return Core.isValidFen(placement + ' w - - 0 1') ? placement : null;
  }

  // The side to move is the opposite colour of the piece standing on a highlighted (last-move) square.
  function turnHint(board, placement) {
    const rows = placement.split('/').map((r) => r.replace(/\d/g, (d) => '.'.repeat(+d)));
    for (const hl of board.querySelectorAll('.highlight')) {
      const sc = Array.from(hl.classList).find((c) => /^square-[1-8]{2}$/.test(c));
      if (!sc) continue;
      const ch = rows[8 - +sc[8]][+sc[7] - 1]; // sc = 'square-<file><rank>'
      if (ch && ch !== '.') return ch === ch.toUpperCase() ? 'b' : 'w';
    }
    return pos ? (pos.turn === 'w' ? 'b' : 'w') : 'w';
  }

  /* ---------- Session ---------- */
  function requestAnalysis() {
    finished = false; lines = {}; bestMove = null;
    NativeStockfish.analyze(Core.toFen(pos), cfg.depth, cfg.lines, cfg.elo);
  }

  function sansFor(prevPos, moves) { const out = []; let p = prevPos; for (const m of moves) { out.push(Core.toSan(p, m)); p = Core.applyMove(p, m); } return out; }

  function syncFromBoard() {
    const board = boardEl(); if (!board) return;
    const flipNow = isFlipped(board);
    if (flipNow !== lastFlip) { lastFlip = flipNow; if (arrows) drawArrows(); render(); }  // orientation change: redraw and re-colour arrows
    else if (arrows && !document.getElementById('ep-arrows')) drawArrows();                // Chess.com re-rendered the board and dropped our SVG
    const placement = readPlacement(board); if (!placement) return;
    if (placement === START_PLACEMENT && !(pos && Core.placementOf(pos.board) === placement)) tracker.reset();
    const prevPos = pos;
    const r = tracker.update(placement, turnHint(board, placement));
    if (!r) return;
    pendingMove = null; lastQuality = null;
    if (r.how === 'move' || r.how === 'moves') {
      if (!rec) rec = { startFen: prevPos ? Core.toFen(prevPos) : null, moves: [] };
      const sans = sansFor(prevPos, r.moves);
      sans.forEach((san) => rec.moves.push({ san, cls: null }));
      if (r.how === 'move') pendingMove = { prevKey: keyOf(prevPos), mover: prevPos.turn, index: rec.moves.length - 1 };
    } else {
      history = []; rec = { startFen: Core.toFen(r.pos), moves: [] };
    }
    pos = r.pos; clearArrows(); lines = {};
    opening = '';
    try { const o = NativeStockfish.opening(placement + ' ' + pos.turn); if (o) opening = o; } catch (e) { /* book is optional */ }
    const st = Core.status(pos);
    if (st.over) { terminal = st; NativeStockfish.stop(); }
    else { terminal = null; requestAnalysis(); }
    render();
  }

  function startSession() {
    ctx = Core.contextFor(location.href);
    if (!ctx.allowed || !boardEl()) { render(); return false; }
    running = true; tracker.reset(); pos = null; terminal = null; rec = null; history = [];
    observer?.disconnect();
    observer = new MutationObserver(() => syncFromBoard()); // no delay: MutationObserver already batches DOM changes
    observer.observe(boardEl(), { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    syncFromBoard(); render();
    return true;
  }

  function stopSession(reason) {
    history = []; pendingMove = null; lastQuality = null;
    running = false; observer?.disconnect(); observer = null;
    try { NativeStockfish.stop(); } catch (e) { /* engine may be gone */ }
    clearArrows(); lines = {}; pos = null; terminal = null; opening = '';
    render(reason);
  }

  window.onNativeSfLine = function (line) {
    if (!running || !pos || terminal) return;
    if (line.startsWith('bestmove')) {
      finished = true; recordFinished();
      const m = line.split(' ')[1]; bestMove = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m || '') ? m : null; schedule(); return;
    }
    const info = Core.parseInfo(line);
    if (!info || info.bound || info.multipv > cfg.lines) return;
    lines[info.multipv] = info; schedule();
  };

  // When a search completes: remember its evaluation, extend the game history and grade the move that led here.
  function recordFinished() {
    const top = lines[1]; if (!top || !pos || terminal || top.depth < 8) return;
    const ws = Core.whiteScore(top, pos.turn), key = keyOf(pos);
    evalCache.set(key, { ws, depth: top.depth });
    if (evalCache.size > 400) evalCache.delete(evalCache.keys().next().value);
    const wp = Core.winPercent(ws);
    if (history.length && history[history.length - 1].key === key) history[history.length - 1].wp = wp; else history.push({ key, wp });
    if (history.length > 200) history.shift();
    const before = pendingMove && evalCache.get(pendingMove.prevKey);
    if (before) {
      const a = Core.winPercent(before.ws), loss = Math.max(0, pendingMove.mover === 'w' ? a - wp : wp - a), cls = Core.classifyLoss(loss);
      const mv = rec && rec.moves[pendingMove.index];
      if (mv) { mv.cls = cls; lastQuality = { san: mv.san, cls }; }
    }
  }

  function currentPgn() { return rec && rec.moves.length ? Core.toPgn(rec.startFen || Core.START_FEN, rec.moves.map((m) => m.san)) : ''; }

  /* ---------- Rendering ---------- */
  const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };

  function renderMoves() {
    const box = $('ep-mvs'); box.textContent = '';
    const list = rec ? rec.moves : [];
    $('ep-moves-empty').hidden = list.length > 0;
    let n = rec && rec.startFen ? Core.parseFen(rec.startFen).fullmove : 1, turn = rec && rec.startFen ? Core.parseFen(rec.startFen).turn : 'w';
    list.forEach((m, i) => {
      const el = document.createElement('span'); el.className = 'ep-mv' + (m.cls ? ' ' + m.cls : '');
      el.textContent = (turn === 'w' ? n + '. ' : (i === 0 ? n + '… ' : '')) + m.san; box.appendChild(el);
      if (turn === 'b') n++; turn = turn === 'w' ? 'b' : 'w';
    });
    $('ep-copy').disabled = !list.length; $('ep-review').disabled = !list.length;
  }

  function render(note) {
    ctx = Core.contextFor(location.href);
    const engineOk = (() => { try { return NativeStockfish.engineAvailable(); } catch (e) { return false; } })();
    $('ep-ctx').textContent = ctx.allowed ? ctx.label : '';
    const msg = $('ep-msg'), main = $('ep-main'), btn = $('ep-start');
    msg.textContent = '';
    let text = '', warn = false;
    if (!engineOk) { text = 'The Stockfish engine is not running. EvalPulse supports 64-bit ARM (arm64-v8a) phones.'; warn = true; }
    else if (!ctx.allowed) text = ctx.label;
    else if (!boardEl()) text = 'Open a bot game or the analysis board, then tap Start analysis.';
    msg.hidden = !text; msg.classList.toggle('warn', warn);
    if (text) msg.append(document.createTextNode(text));
    if (warn) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ep-ghost'; b.id = 'ep-restart'; b.textContent = 'Restart engine';
      b.onclick = () => { try { NativeStockfish.restartEngine(); } catch (e) { /* older shell */ } setTimeout(() => render(), 600); };
      msg.append(document.createElement('br'), b);
    }
    main.hidden = !(running && pos);
    btn.disabled = !engineOk || !ctx.allowed;
    btn.textContent = running ? 'Stop analysis' : 'Start analysis'; btn.classList.toggle('stop', running);
    $('ep-dot').classList.toggle('on', running && !terminal);
    $('ep-state').textContent = !running ? (note || 'Idle') : terminal ? 'Game over' : finished ? 'Done' : 'Analysing';
    renderMoves();

    const mini = { ev: $('ep-mini-ev'), bar: $('ep-mini-bar'), mv: $('ep-mini-mv') };
    if (!running || !pos) { pill.textContent = 'EvalPulse'; mini.ev.textContent = '–'; mini.mv.textContent = ''; mini.bar.style.width = '50%'; return; }
    const badge = $('ep-badge');
    badge.hidden = !lastQuality; badge.className = 'ep-badge' + (lastQuality ? ' ' + lastQuality.cls : '');
    if (lastQuality) badge.textContent = `Last move ${lastQuality.san}: ${lastQuality.cls}`;
    const spark = $('ep-spark'); spark.hidden = history.length < 2;
    if (history.length >= 2) {
      const n = history.length - 1, pts = history.map((h, i) => `${(i / n) * 100},${24 - (h.wp / 100) * 24}`).join(' ');
      spark.innerHTML = `<line x1="0" y1="12" x2="100" y2="12" stroke="#64748b" stroke-width=".4"/><polyline fill="none" stroke="#22d3ee" stroke-width="1.2" vector-effect="non-scaling-stroke" points="${pts}"/>`;
    }
    $('ep-open').textContent = opening ? opening.replace('\t', ' · ') : '';
    const box = $('ep-lines'); box.textContent = '';
    const setEval = (txt, pct, sub) => { $('ep-ev').textContent = txt; mini.ev.textContent = txt; $('ep-barfill').style.width = pct + '%'; mini.bar.style.width = pct + '%'; $('ep-sub').textContent = sub; pill.textContent = txt; };
    if (terminal) {
      const who = terminal.result === 'draw' ? 'Draw' : (terminal.result === 'white' ? 'White' : 'Black') + ' wins';
      setEval(terminal.result === 'draw' ? '½–½' : terminal.result === 'white' ? '1–0' : '0–1', terminal.result === 'draw' ? 50 : terminal.result === 'white' ? 100 : 0, `${who} · ${terminal.reason}`);
      mini.mv.textContent = ''; return;
    }
    const top = lines[1], side = pos.turn === 'w' ? 'White' : 'Black';
    if (!top) { setEval('…', 50, side + ' to move'); mini.mv.textContent = ''; return; }
    const ws = Core.whiteScore(top, pos.turn);
    const nps = top.nps ? ` · ${top.nps >= 1e6 ? (top.nps / 1e6).toFixed(1) + 'M' : Math.round(top.nps / 1000) + 'k'} n/s` : '';
    setEval(fmt(ws), Core.barPercent(ws), `depth ${top.depth}${nps} · ${side} to move`);
    const limited = cfg.elo < 3200 && bestMove;
    const shown = limited ? bestMove : top.pv[0];
    mini.mv.textContent = (Core.pvToSan(pos, [shown], 1)[0] || '').replace(/^\d+\.+\s*/, '');
    if (limited) {
      const row = document.createElement('div'); row.className = 'ep-l first';
      const tag = document.createElement('b'); tag.textContent = '≈' + cfg.elo;
      const mv = document.createElement('span'); mv.textContent = (Core.pvToSan(pos, [bestMove], 1)[0] || bestMove) + '  ← a ' + cfg.elo + '-rated player\'s choice';
      row.append(tag, mv); box.appendChild(row);
    }
    for (let i = 1; i <= cfg.lines; i++) {
      const info = lines[i]; if (!info) continue;
      const row = document.createElement('div'); row.className = 'ep-l' + (i === 1 && !limited ? ' first' : '');
      const sc = document.createElement('b'); sc.textContent = fmt(Core.whiteScore(info, pos.turn));
      const mv = document.createElement('span'); mv.textContent = Core.pvToSan(pos, info.pv, 8).join(' ');
      row.append(sc, mv); box.appendChild(row);
    }
    // Each arrow belongs to the side that plays it: yours are solid cyan, the opponent's are red and dashed.
    const me = myColor(), other = pos.turn === 'w' ? 'b' : 'w', list = [];
    list.push({ uci: shown, mine: pos.turn === me });
    if (cfg.reply && !limited && top.pv[1]) list.push({ uci: top.pv[1], mine: other === me });
    arrows = cfg.arrow ? list : null;
    drawArrows();
  }

  /* ---------- Arrows ---------- */
  function clearArrows() { document.getElementById('ep-arrows')?.remove(); arrows = null; }
  function drawArrows() {
    document.getElementById('ep-arrows')?.remove();
    const board = boardEl(); if (!board || !arrows) return;
    const ns = 'http://www.w3.org/2000/svg', flipped = isFlipped(board);
    const svg = document.createElementNS(ns, 'svg'); svg.id = 'ep-arrows'; svg.setAttribute('viewBox', '0 0 800 800'); svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = ['c:#22d3ee', 'r:#fb7185'].map((s) => { const [i, col] = s.split(':'); return `<defs><marker id="ep-m${i}" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="${col}"/></marker></defs>`; }).join('');
    const line = (uci, col, id, w, dash) => {
      if (!uci || uci.length < 4) return;
      let fx = 'abcdefgh'.indexOf(uci[0]), fy = +uci[1] - 1, tx = 'abcdefgh'.indexOf(uci[2]), ty = +uci[3] - 1;
      if (fx < 0 || tx < 0) return;
      if (flipped) { fx = 7 - fx; fy = 7 - fy; tx = 7 - tx; ty = 7 - ty; }
      const x1 = (fx + .5) * 100, y1 = (7 - fy + .5) * 100, x2 = (tx + .5) * 100, y2 = (7 - ty + .5) * 100, len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 1) return;
      const ux = (x2 - x1) / len, uy = (y2 - y1) / len, l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', x1 + ux * 18); l.setAttribute('y1', y1 + uy * 18); l.setAttribute('x2', x2 - ux * 24); l.setAttribute('y2', y2 - uy * 24);
      l.setAttribute('stroke', col); l.setAttribute('stroke-width', w); l.setAttribute('stroke-linecap', 'round'); l.setAttribute('marker-end', `url(#ep-m${id})`);
      if (dash) l.setAttribute('stroke-dasharray', '16 14');
      svg.appendChild(l);
    };
    arrows.slice().reverse().forEach((a, i, all) => { const primary = i === all.length - 1; line(a.uci, a.mine ? '#22d3ee' : '#fb7185', a.mine ? 'c' : 'r', primary ? 16 : 10, !a.mine); });
    board.appendChild(svg);
  }

  /* ---------- Page watcher (Chess.com is a single-page app) ---------- */
  setInterval(() => {
    const next = Core.contextFor(location.href);
    if (next.kind !== ctx.kind || next.allowed !== ctx.allowed) {
      ctx = next;
      if (!ctx.allowed && running) { stopSession('Paused'); return; }
      render();
    }
    if (running && !boardEl()) { stopSession('Board closed'); return; }
    if (cfg.autoStart && !running && ctx.allowed && boardEl()?.querySelector('.piece')) startSession();
  }, 800);
  // Safety net: re-read the board even if a mutation was missed, so the position can never stay stale.
  setInterval(() => { if (running) syncFromBoard(); }, 300);

  render();
})();
