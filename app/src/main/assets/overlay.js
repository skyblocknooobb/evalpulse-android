/* EvalPulse overlay: live engine analysis HUD for Chess.com bot games, the analysis board and practice. */
(function () {
  'use strict';
  const Core = window.EPCore;
  if (window.__epV3 || !Core || typeof NativeStockfish === 'undefined') return;
  window.__epV3 = true;

  const STORE = 'evalpulse_v3';
  const DEFAULTS = { elo: 3200, depth: 16, lines: 2, threads: 2, hash: 32, arrow: true, reply: true, autoStart: false };
  let cfg = Object.assign({}, DEFAULTS);
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (e) { /* ignore corrupt settings */ }
  const clamp = (v, lo, hi, d) => { v = parseInt(v, 10); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  cfg.elo = clamp(cfg.elo, 800, 3200, 3200); cfg.depth = clamp(cfg.depth, 6, 30, 16); cfg.lines = clamp(cfg.lines, 1, 3, 2);
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch (e) { /* storage unavailable */ } };

  let ctx = Core.contextFor(location.href);
  let running = false, finished = false, bestMove = null, pos = null, terminal = null, opening = '', lines = {}, observer = null, raf = 0;
  const tracker = Core.createTracker();
  const START_PLACEMENT = Core.START_FEN.split(' ')[0];
  let arrows = null, lastFlip = null;
  const evalCache = new Map(); // "<placement> <side> <castling> <ep>" -> { ws, depth }: final evaluations, reused for move quality
  let history = [], pendingMove = null, lastQuality = null;
  const keyOf = (p) => Core.toFen(p).split(' ').slice(0, 4).join(' ');

  /* ---------- UI ---------- */
  const css = document.createElement('style');
  css.textContent = `
  .ep{--bg:#111827;--card:#1b2434;--line:rgba(148,163,184,.18);--text:#f1f5f9;--mute:#94a3b8;--acc:#22d3ee;--good:#34d399;--bad:#fb7185;
    position:fixed;left:10px;right:10px;bottom:10px;max-width:400px;margin:0 auto;z-index:999999;color:var(--text);background:var(--bg);
    border:1px solid var(--line);border-radius:16px;box-shadow:0 14px 34px rgba(0,0,0,.6);font:13px/1.35 -apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;
    overflow:hidden;-webkit-user-select:none;user-select:none}
  .ep.hidden{display:none!important}.ep *{box-sizing:border-box}
  .ep button,.ep select,.ep input{font:inherit;color:inherit}
  .ep button:focus-visible,.ep select:focus-visible,.ep input:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
  .ep-top{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--line);touch-action:none;cursor:grab}
  .ep-brand{font-weight:800;letter-spacing:-.2px;display:flex;align-items:center;gap:6px;margin-right:auto}.ep-brand b{color:var(--acc)}
  .ep-tabs{display:flex;gap:2px;background:#0b1220;border-radius:9px;padding:2px}
  .ep-tab{border:0;background:transparent;color:var(--mute);padding:6px 10px;border-radius:7px;font-weight:700;font-size:12px;min-height:32px}
  .ep-tab[aria-selected=true]{background:var(--card);color:var(--acc)}
  .ep-x{border:1px solid var(--line);background:var(--card);border-radius:8px;width:32px;height:32px;color:var(--mute)}
  .ep-pane{display:none;padding:10px;max-height:min(46vh,330px);overflow-y:auto}.ep-pane.act{display:block}
  .ep-status{display:flex;justify-content:space-between;gap:8px;color:var(--mute);font-size:11.5px;margin-bottom:6px}
  .ep-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--mute);margin-right:5px}.ep-dot.on{background:var(--good);box-shadow:0 0 8px var(--good)}
  .ep-evrow{display:flex;align-items:baseline;justify-content:space-between;margin-bottom:5px}
  .ep-ev{font:800 26px/1 ui-monospace,Menlo,monospace;letter-spacing:-.5px}.ep-sub{color:var(--mute);font-size:11.5px;text-align:right}
  .ep-bar{height:10px;border-radius:5px;overflow:hidden;background:#0b1220;border:1px solid var(--line);margin-bottom:8px}
  .ep-bar i{display:block;height:100%;width:50%;background:linear-gradient(90deg,#e2e8f0,#f8fafc);transition:width .25s ease}
  .ep-badge{display:inline-block;font-size:11.5px;font-weight:700;border-radius:999px;padding:2px 9px;margin:0 0 6px;border:1px solid var(--line);background:var(--card)}
  .ep-badge.best,.ep-badge.good{color:var(--good)}.ep-badge.inaccuracy{color:#facc15}.ep-badge.mistake{color:#fb923c}.ep-badge.blunder{color:var(--bad)}
  .ep-spark{width:100%;height:26px;display:block;margin-bottom:6px;background:#0b1220;border:1px solid var(--line);border-radius:6px}
  .ep-open{font-size:11.5px;color:var(--acc);min-height:15px;margin-bottom:6px}
  .ep-lines{display:flex;flex-direction:column;gap:4px;margin-bottom:8px}
  .ep-l{display:flex;gap:8px;align-items:baseline;background:var(--card);border:1px solid var(--line);border-radius:9px;padding:6px 8px}
  .ep-l.first{border-color:rgba(34,211,238,.45)}.ep-l b{font:700 12px ui-monospace,Menlo,monospace;min-width:50px;color:var(--acc)}
  .ep-l span{font:12px ui-monospace,Menlo,monospace;color:#cbd5e1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ep-msg{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px;color:#cbd5e1;font-size:12px;margin-bottom:8px}
  .ep-msg.warn{border-color:rgba(251,113,133,.5)}
  .ep-row{display:flex;gap:8px}.ep-cta{flex:1;min-height:40px;border:0;border-radius:10px;font-weight:800;background:var(--acc);color:#04111a}
  .ep-cta.stop{background:#e11d48;color:#fff}.ep-cta:disabled{opacity:.45}.ep-ghost{min-height:40px;padding:0 12px;border-radius:10px;background:var(--card);border:1px solid var(--line);font-weight:700}
  .ep-f{display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--card);border:1px solid var(--line);border-radius:9px;padding:7px 10px;margin-bottom:6px;min-height:40px}
  .ep-f select,.ep-f input[type=number]{background:#0b1220;border:1px solid var(--line);border-radius:7px;padding:5px 7px;min-height:32px}
  .ep-elo{flex-wrap:wrap}.ep-elo input[type=range]{width:100%;accent-color:#22d3ee;min-height:32px}.ep-elo #ep-elo-val{margin-left:auto;font:700 12px ui-monospace,monospace;color:var(--acc)}
  .ep-f input[type=checkbox]{width:20px;height:20px;accent-color:#22d3ee}
  .ep-about{font-size:12px;color:#cbd5e1}.ep-about h4{margin:8px 0 2px;color:var(--acc);font-size:12px}.ep-about p{margin:0 0 4px}
  .ep-pill{position:fixed;right:12px;bottom:14px;min-height:42px;padding:0 14px;border-radius:21px;background:var(--bg,#111827);border:1.5px solid #22d3ee;color:#67e8f9;
    font:700 12px -apple-system,Inter,sans-serif;display:none;align-items:center;z-index:999999;box-shadow:0 6px 20px rgba(0,0,0,.6)}.ep-pill.vis{display:flex}
  #ep-arrows{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:103}
  @media (prefers-reduced-motion:reduce){.ep-bar i{transition:none}}`;
  document.head.appendChild(css);

  const root = document.createElement('div');
  root.className = 'ep';
  root.setAttribute('role', 'region'); root.setAttribute('aria-label', 'EvalPulse analysis');
  root.innerHTML = `
  <div class="ep-top" id="ep-hdr">
    <div class="ep-brand"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 13h4l2-5 3 10 3-13 2 8h6" stroke="#22d3ee" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Eval<b>Pulse</b></div>
    <div class="ep-tabs" role="tablist">
      <button class="ep-tab" role="tab" data-t="analysis" aria-selected="true">Analysis</button>
      <button class="ep-tab" role="tab" data-t="settings" aria-selected="false">Settings</button>
      <button class="ep-tab" role="tab" data-t="about" aria-selected="false">About</button>
    </div>
    <button class="ep-x" id="ep-min" aria-label="Minimize EvalPulse">✕</button>
  </div>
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
    <div class="ep-row"><button class="ep-cta" id="ep-start">Start analysis</button><button class="ep-ghost" id="ep-offline" title="Analyze a FEN or PGN without internet">Offline board</button></div>
  </div>
  <div class="ep-pane" id="pane-settings">
    <div class="ep-f ep-elo"><span>Play strength</span><span id="ep-elo-val"></span><input type="range" id="ep-elo" min="800" max="3200" step="50" aria-label="Playing strength in Elo, 3200 is full engine strength"></div>
    <label class="ep-f"><span>Search depth</span><input type="number" id="ep-depth" min="6" max="30" inputmode="numeric"></label>
    <label class="ep-f"><span>Lines shown</span><select id="ep-nlines"><option>1</option><option>2</option><option>3</option></select></label>
    <label class="ep-f"><span>Engine threads</span><select id="ep-threads"><option>1</option><option>2</option><option>4</option></select></label>
    <label class="ep-f"><span>Hash (MB)</span><select id="ep-hash"><option>16</option><option>32</option><option>64</option><option>128</option></select></label>
    <label class="ep-f"><span>Best-move arrow</span><input type="checkbox" id="ep-arrow"></label>
    <label class="ep-f"><span>Show expected reply</span><input type="checkbox" id="ep-reply"></label>
    <label class="ep-f"><span>Start when a board is open</span><input type="checkbox" id="ep-auto"></label>
  </div>
  <div class="ep-pane" id="pane-about"><div class="ep-about">
    <h4>EvalPulse v3</h4><p>Local Stockfish analysis for Chess.com. Everything runs on your device.</p>
    <h4>Where live analysis runs</h4><p>Bot games, the analysis board (including game review) and practice. It pauses on human games, where engine help is against Chess.com's rules.</p>
    <h4>Play strength</h4><p>Slide the Elo to see what a player of that rating would choose (Max = full engine). The lines below still show the engine's own evaluation.</p><h4>Arrows</h4><p><b style="color:#22d3ee">Cyan solid</b>: your move. <b style="color:#fb7185">Red dashed</b>: your opponent's expected move. The thick arrow is the move to be played next.</p><h4>Move quality</h4><p>After a move, its quality comes from the change in engine win chance (inaccuracy ≥10%, mistake ≥20%, blunder ≥30%).</p>
    <h4>Scores</h4><p>Shown from White's point of view. M3 means mate in 3.</p>
  </div></div>`;
  document.body.appendChild(root);

  const pill = document.createElement('button');
  pill.className = 'ep-pill'; pill.type = 'button'; pill.textContent = 'EvalPulse'; pill.setAttribute('aria-label', 'Open EvalPulse');
  document.body.appendChild(pill);

  const $ = (id) => root.querySelector('#' + id);
  const tabs = root.querySelectorAll('.ep-tab');
  tabs.forEach((t) => (t.onclick = () => {
    tabs.forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    root.querySelectorAll('.ep-pane').forEach((p) => p.classList.toggle('act', p.id === 'pane-' + t.dataset.t));
  }));
  $('ep-min').onclick = () => { root.classList.add('hidden'); pill.classList.add('vis'); };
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

  /* settings wiring */
  const eloLabel = () => { $('ep-elo-val').textContent = cfg.elo >= 3200 ? 'Max (full strength)' : '≈ ' + cfg.elo + ' Elo'; };
  $('ep-elo').value = cfg.elo; eloLabel();
  $('ep-elo').oninput = (e) => { cfg.elo = clamp(e.target.value, 800, 3200, 3200); eloLabel(); };
  $('ep-elo').onchange = () => { save(); lines = {}; bestMove = null; reanalyze(); render(); };
  $('ep-depth').value = cfg.depth; $('ep-nlines').value = cfg.lines; $('ep-threads').value = cfg.threads; $('ep-hash').value = cfg.hash;
  $('ep-arrow').checked = cfg.arrow; $('ep-reply').checked = cfg.reply; $('ep-auto').checked = cfg.autoStart;
  const reanalyze = () => { if (running && pos && !terminal) requestAnalysis(); };
  $('ep-depth').onchange = (e) => { cfg.depth = clamp(e.target.value, 6, 30, 16); e.target.value = cfg.depth; save(); reanalyze(); };
  $('ep-nlines').onchange = (e) => { cfg.lines = clamp(e.target.value, 1, 3, 2); save(); lines = {}; reanalyze(); render(); };
  $('ep-threads').onchange = (e) => { cfg.threads = clamp(e.target.value, 1, 4, 2); save(); NativeStockfish.setOption('Threads', String(cfg.threads)); };
  $('ep-hash').onchange = (e) => { cfg.hash = clamp(e.target.value, 16, 128, 32); save(); NativeStockfish.setOption('Hash', String(cfg.hash)); };
  $('ep-arrow').onchange = (e) => { cfg.arrow = e.target.checked; save(); render(); };
  $('ep-reply').onchange = (e) => { cfg.reply = e.target.checked; save(); render(); };
  $('ep-auto').onchange = (e) => { cfg.autoStart = e.target.checked; save(); };
  $('ep-offline').onclick = () => NativeStockfish.openAnalysis();
  $('ep-start').onclick = () => { if (running) stopSession('Stopped'); else startSession(); };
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

  function syncFromBoard() {
    const board = boardEl(); if (!board) return;
    const flipNow = isFlipped(board);
    if (flipNow !== lastFlip) { lastFlip = flipNow; if (arrows) drawArrows(); render(); }  // orientation change: redraw arrows and re-colour them
    else if (arrows && !document.getElementById('ep-arrows')) drawArrows();                // Chess.com re-rendered the board and dropped our SVG
    const placement = readPlacement(board); if (!placement) return;
    if (placement === START_PLACEMENT && !(pos && Core.placementOf(pos.board) === placement)) tracker.reset();
    const prevPos = pos;
    const r = tracker.update(placement, turnHint(board, placement));
    if (!r) return;
    pendingMove = r.how === 'move' && prevPos ? { prevKey: keyOf(prevPos), mover: prevPos.turn, san: Core.toSan(prevPos, r.move) } : null;
    if (r.how !== 'move' && r.how !== 'moves') history = [];
    lastQuality = null;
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
    running = true; tracker.reset(); pos = null; terminal = null;
    observer?.disconnect();
    observer = new MutationObserver(() => {
      if (arrows && !document.getElementById('ep-arrows')) drawArrows();
      syncFromBoard(); // no delay: MutationObserver already batches DOM changes
    });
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
    if (line.startsWith('bestmove')) { finished = true; recordFinished(); const m = line.split(' ')[1]; bestMove = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m || '') ? m : null; schedule(); return; }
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
      const a = Core.winPercent(before.ws), loss = Math.max(0, pendingMove.mover === 'w' ? a - wp : wp - a);
      lastQuality = { san: pendingMove.san, cls: Core.classifyLoss(loss) };
    }
  }

  /* ---------- Rendering ---------- */
  const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };

  function render(note) {
    ctx = Core.contextFor(location.href);
    const engineOk = (() => { try { return NativeStockfish.engineAvailable(); } catch (e) { return false; } })();
    $('ep-ctx').textContent = ctx.allowed ? ctx.label : '';
    const msg = $('ep-msg'), main = $('ep-main'), btn = $('ep-start');
    let text = '', warn = false;
    if (!engineOk) { text = 'The Stockfish engine could not be started on this device. EvalPulse supports 64-bit ARM (arm64-v8a) phones.'; warn = true; }
    else if (!ctx.allowed) text = ctx.label;
    else if (!boardEl()) text = 'Open a bot game or the analysis board, then tap Start analysis.';
    else if (note === 'Stopped' || (!running && !pos)) text = '';
    msg.hidden = !text; msg.textContent = text; msg.classList.toggle('warn', warn);
    main.hidden = !(running && pos);
    btn.disabled = !engineOk || !ctx.allowed;
    btn.textContent = running ? 'Stop analysis' : 'Start analysis'; btn.classList.toggle('stop', running);
    $('ep-dot').classList.toggle('on', running && !terminal);
    $('ep-state').textContent = !running ? (note || 'Idle') : terminal ? 'Game over' : finished ? 'Done' : 'Analysing';

    if (!running || !pos) { pill.textContent = 'EvalPulse'; return; }
    const badge = $('ep-badge');
    badge.hidden = !lastQuality; badge.className = 'ep-badge' + (lastQuality ? ' ' + lastQuality.cls : '');
    if (lastQuality) badge.textContent = `Last move ${lastQuality.san}: ${lastQuality.cls === 'best' ? 'best' : lastQuality.cls}`;
    const spark = $('ep-spark'); spark.hidden = history.length < 2;
    if (history.length >= 2) {
      const n = history.length - 1, pts = history.map((h, i) => `${(i / n) * 100},${24 - (h.wp / 100) * 24}`).join(' ');
      spark.innerHTML = `<line x1="0" y1="12" x2="100" y2="12" stroke="#475569" stroke-width=".4"/><polyline fill="none" stroke="#22d3ee" stroke-width="1.2" vector-effect="non-scaling-stroke" points="${pts}"/>`;
    }
    $('ep-open').textContent = opening ? opening.replace('\t', ' · ') : '';
    const box = $('ep-lines'); box.textContent = '';
    if (terminal) {
      const who = terminal.result === 'draw' ? 'Draw' : (terminal.result === 'white' ? 'White' : 'Black') + ' wins';
      $('ep-ev').textContent = terminal.result === 'draw' ? '½–½' : terminal.result === 'white' ? '1–0' : '0–1';
      $('ep-sub').textContent = `${who} · ${terminal.reason}`; $('ep-barfill').style.width = terminal.result === 'draw' ? '50%' : terminal.result === 'white' ? '100%' : '0%';
      pill.textContent = $('ep-ev').textContent; return;
    }
    const top = lines[1];
    if (!top) { $('ep-ev').textContent = '…'; $('ep-sub').textContent = (pos.turn === 'w' ? 'White' : 'Black') + ' to move'; $('ep-barfill').style.width = '50%'; return; }
    const ws = Core.whiteScore(top, pos.turn), txt = Core.formatScore(ws);
    $('ep-ev').textContent = txt; pill.textContent = txt;
    $('ep-barfill').style.width = Core.barPercent(ws) + '%';
    const nps = top.nps ? ` · ${top.nps >= 1e6 ? (top.nps / 1e6).toFixed(1) + 'M' : Math.round(top.nps / 1000) + 'k'} n/s` : '';
    $('ep-sub').textContent = `depth ${top.depth}${nps} · ${pos.turn === 'w' ? 'White' : 'Black'} to move`;
    const limited = cfg.elo < 3200 && bestMove;
    if (limited) {
      const row = document.createElement('div'); row.className = 'ep-l first';
      const tag = document.createElement('b'); tag.textContent = '≈' + cfg.elo;
      const mv = document.createElement('span'); mv.textContent = (Core.pvToSan(pos, [bestMove], 1)[0] || bestMove) + '  ← a ' + cfg.elo + '-rated player\'s choice';
      row.append(tag, mv); box.appendChild(row);
    }
    for (let i = 1; i <= cfg.lines; i++) {
      const info = lines[i]; if (!info) continue;
      const row = document.createElement('div'); row.className = 'ep-l' + (i === 1 ? ' first' : '');
      const sc = document.createElement('b'); sc.textContent = Core.formatScore(Core.whiteScore(info, pos.turn));
      const mv = document.createElement('span'); mv.textContent = Core.pvToSan(pos, info.pv, 8).join(' ');
      row.append(sc, mv); box.appendChild(row);
    }
    // Each arrow belongs to the side that plays it: yours are solid cyan, the opponent's are red and dashed.
    const me = myColor(), other = pos.turn === 'w' ? 'b' : 'w', list = [];
    list.push({ uci: limited ? bestMove : top.pv[0], mine: pos.turn === me });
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
    const svg = document.createElementNS(ns, 'svg'); svg.id = 'ep-arrows'; svg.setAttribute('viewBox', '0 0 800 800');
    svg.setAttribute('aria-hidden', 'true');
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
