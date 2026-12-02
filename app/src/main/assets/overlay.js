(function() {
  if (window.__epV25Injected) return;
  window.__epV25Injected = true;

  const STORE = 'evalpulse_v25_cfg';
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
  let timePressureSim = cfg.timePressureSim ?? true;
  let engineThreads = cfg.threads ?? 2;
  let engineHash = cfg.hash ?? 32;

  let playerColor = 'w';
  let currentSide = 'w';
  let lastPlacement = '';
  let epSquare = '-';
  let halfMoveClock = 0;
  let fullMoveNumber = 1;
  let activeArrows = { primary: null, engineTop: null, threat: null, flipped: false };
  let predictedReply = null;
  let castlingState = { K: true, Q: true, k: true, q: true };
  let pvCandidates = {};
  let boardObserver = null;
  let debounceTimer = null;
  let autoPlayTimer = null;

  function saveCfg() {
    try {
      localStorage.setItem(STORE, JSON.stringify({
        elo: targetElo, isMaxElo, depth: targetDepth, style: activeStyle,
        showThreat, autoStart, autoPlay, autoDelaySec, humanVarPct,
        timePressureSim, threads: engineThreads, hash: engineHash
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

    <div class="ep-pane act" id="pane-analyze">
      <button class="ep-cta" id="ep-start">▶ Start Analysis</button>
      <div class="ep-row2">
        <div class="ep-field">
          <span class="ep-lbl">Personality</span>
          <select class="ep-sel" id="ep-style">
            <option value="best" ${activeStyle==='best'?'selected':''}>Engine Best</option>
            <option value="human" ${activeStyle==='human'?'selected':''}>Human Realistic</option>
            <option value="tal" ${activeStyle==='tal'?'selected':''}>Mikhail Tal</option>
            <option value="magnus" ${activeStyle==='magnus'?'selected':''}>Magnus Positional</option>
            <option value="fischer" ${activeStyle==='fischer'?'selected':''}>Bobby Fischer</option>
            <option value="karpov" ${activeStyle==='karpov'?'selected':''}>Anatoly Karpov</option>
            <option value="trickster" ${activeStyle==='trickster'?'selected':''}>Trickster / Trap</option>
            <option value="bullet" ${activeStyle==='bullet'?'selected':''}>Speed / Bullet</option>
          </select>
        </div>
        <div class="ep-field">
          <span class="ep-lbl">Elo (3200=Max)</span>
          <input type="number" class="ep-inp" id="ep-elo" min="800" max="3200" value="${isMaxElo ? 3200 : targetElo}">
        </div>
        <div class="ep-field">
          <span class="ep-lbl">Depth (1-30)</span>
          <input type="number" class="ep-inp" id="ep-dep" min="1" max="30" value="${targetDepth}">
        </div>
      </div>
      <div class="ep-card-out">
        <div class="ep-out-top">
          <span class="ep-mv" id="ep-mv">Ready</span>
          <span class="ep-ev" id="ep-ev">+0.3</span>
        </div>
        <div class="ep-rs" id="ep-rs">Open a game on Chess.com / Lichess and tap Start.</div>
        <div class="ep-th" id="ep-th"></div>
      </div>
    </div>

    <div class="ep-pane" id="pane-auto">
      <div class="ep-chk-row">
        <span>Enable Autoplay Moves</span>
        <input type="checkbox" id="ep-autoplay" ${autoPlay?'checked':''}>
      </div>
      <div class="ep-chk-row">
        <span>Time-Pressure Panic (&lt;2m / &lt;1m)</span>
        <input type="checkbox" id="ep-timepress" ${timePressureSim?'checked':''}>
      </div>
      <div class="ep-row2" style="grid-template-columns: 1fr 1fr;">
        <div class="ep-field">
          <span class="ep-lbl">Base Delay (sec)</span>
          <input type="number" step="0.1" min="0.2" max="15" class="ep-inp" id="ep-delay" value="${autoDelaySec}">
        </div>
        <div class="ep-field">
          <span class="ep-lbl">Human Pacing Var %</span>
          <input type="number" step="5" min="0" max="80" class="ep-inp" id="ep-var" value="${humanVarPct}">
        </div>
      </div>
      <div class="ep-rs" style="font-size:10.5px;color:#94a3b8;">
        <b>Time-Pressure Panic:</b> Under 2:00, moves speed up and allow inaccuracies. Under 1:00, moves snap rapidly with higher blunder risk.
      </div>
    </div>

    <div class="ep-pane" id="pane-config">
      <div class="ep-row2" style="grid-template-columns: 1fr 1fr; margin-bottom:6px;">
        <div class="ep-field">
          <span class="ep-lbl">Engine Threads</span>
          <select class="ep-sel" id="ep-threads">
            <option value="1" ${engineThreads==1?'selected':''}>1 Thread</option>
            <option value="2" ${engineThreads==2?'selected':''}>2 Threads</option>
            <option value="4" ${engineThreads==4?'selected':''}>4 Threads</option>
          </select>
        </div>
        <div class="ep-field">
          <span class="ep-lbl">Hash Size (MB)</span>
          <select class="ep-sel" id="ep-hash">
            <option value="16" ${engineHash==16?'selected':''}>16 MB</option>
            <option value="32" ${engineHash==32?'selected':''}>32 MB</option>
            <option value="64" ${engineHash==64?'selected':''}>64 MB</option>
            <option value="128" ${engineHash==128?'selected':''}>128 MB</option>
          </select>
        </div>
      </div>
      <div class="ep-chk-row">
        <span>Auto-Start on Board Detected</span>
        <input type="checkbox" id="ep-autostart" ${autoStart?'checked':''}>
      </div>
      <div class="ep-chk-row">
        <span>Opponent Threat Arrow</span>
        <input type="checkbox" id="ep-showthr" ${showThreat?'checked':''}>
      </div>
    </div>

    <div class="ep-pane" id="pane-about">
      <div class="ep-about-box">
        <h4>⚡ EvalPulse v2.5 Final</h4>
        <p style="margin:2px 0 6px 0;">Native Android chess companion with Stockfish 19, Pondering, Lichess support, &amp; Time-Pressure Panic simulation.</p>
        <h4>🎨 Arrow Legend</h4>
        <ul style="margin:0 0 6px 16px; padding:0;">
          <li><b style="color:#22d3ee;">Cyan Arrow:</b> Recommended move for your chosen personality &amp; clock state.</li>
          <li><b style="color:#10b981;">Emerald Arrow:</b> Pure Stockfish #1 best engine line.</li>
          <li><b style="color:#fb7185;">Red Dashed:</b> Opponent threat or expected reply.</li>
        </ul>
        <h4>⏱️ Autoplay &amp; Time-Pressure Tiers</h4>
        <ul style="margin:0 0 6px 16px; padding:0; font-size:10.5px;">
          <li><b>Base Delay &amp; Pacing Var %:</b> Average move wait time with natural random jitter.</li>
          <li><b>&lt; 2:00 Time Trouble:</b> Cuts delay by ~40% and introduces occasional inaccuracies.</li>
          <li><b>&lt; 1:00 Panic Scramble:</b> Cuts delay by ~70% with erratic pacing and realistic scramble mistakes/blunders.</li>
        </ul>
        <h4>🧠 Playstyle Personalities</h4>
        <ul style="margin:0 0 6px 16px; padding:0; font-size:10.5px;">
          <li><b>Engine Best / Human Realistic / Mikhail Tal / Magnus / Fischer / Karpov / Trickster / Bullet</b></li>
        </ul>
      </div>
    </div>

    <div class="ep-ftr">Original by SaverinOnRails &amp; ferdianhafid · Modified by Skyblocknooobb</div>
  `;
  document.body.appendChild(wrap);

  const pill = document.createElement('button');
  pill.className = 'ep-pill';
  pill.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M2 13h4l2-5 3 10 3-13 2 8h6" stroke="#22d3ee" stroke-width="2.5" stroke-linecap="round"/></svg><span id="ep-pill-txt">EvalPulse</span>`;
  document.body.appendChild(pill);

  wrap.querySelectorAll('.ep-tab').forEach(btn => {
    btn.onclick = () => {
      wrap.querySelectorAll('.ep-tab').forEach(b => b.classList.remove('act'));
      wrap.querySelectorAll('.ep-pane').forEach(p => p.classList.remove('act'));
      btn.classList.add('act');
      document.getElementById('pane-' + btn.dataset.t).classList.add('act');
    };
  });

  document.getElementById('ep-min').onclick = () => { wrap.classList.add('hidden'); pill.classList.add('vis'); };
  pill.onclick = () => { wrap.classList.remove('hidden'); pill.classList.remove('vis'); };

  let drag = null;
  const hdr = document.getElementById('ep-drag-hdr');
  hdr.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    const r = wrap.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, l: r.left, t: r.top };
    wrap.style.left = r.left + 'px'; wrap.style.top = r.top + 'px';
    wrap.style.right = 'auto'; wrap.style.bottom = 'auto';
  });
  hdr.addEventListener('pointermove', e => {
    if (!drag) return;
    wrap.style.left = Math.max(4, Math.min(window.innerWidth - wrap.offsetWidth - 4, drag.l + (e.clientX - drag.x))) + 'px';
    wrap.style.top = Math.max(4, Math.min(window.innerHeight - wrap.offsetHeight - 4, drag.t + (e.clientY - drag.y))) + 'px';
  });
  hdr.addEventListener('pointerup', () => { drag = null; });

  document.getElementById('ep-style').onchange = e => { activeStyle = e.target.value; saveCfg(); };
  document.getElementById('ep-elo').onchange = e => {
    let v = parseInt(e.target.value, 10) || 1600;
    if (v >= 3200) { isMaxElo = true; targetElo = 3650; e.target.value = 3200; }
    else { isMaxElo = false; targetElo = Math.max(800, Math.min(3190, v)); e.target.value = targetElo; }
    saveCfg();
  };
  document.getElementById('ep-dep').onchange = e => {
    targetDepth = Math.max(1, Math.min(30, parseInt(e.target.value, 10) || 14));
    e.target.value = targetDepth; saveCfg();
  };
  document.getElementById('ep-autoplay').onchange = e => { autoPlay = e.target.checked; saveCfg(); };
  document.getElementById('ep-timepress').onchange = e => { timePressureSim = e.target.checked; saveCfg(); };
  document.getElementById('ep-delay').onchange = e => { autoDelaySec = Math.max(0.2, Math.min(15, parseFloat(e.target.value) || 1.2)); e.target.value = autoDelaySec; saveCfg(); };
  document.getElementById('ep-var').onchange = e => { humanVarPct = Math.max(0, Math.min(80, parseInt(e.target.value, 10) || 0)); e.target.value = humanVarPct; saveCfg(); };
  document.getElementById('ep-autostart').onchange = e => { autoStart = e.target.checked; saveCfg(); };
  document.getElementById('ep-showthr').onchange = e => { showThreat = e.target.checked; saveCfg(); };
  document.getElementById('ep-threads').onchange = e => {
    engineThreads = parseInt(e.target.value, 10);
    saveCfg();
    NativeStockfish.setOption('Threads', engineThreads);
  };
  document.getElementById('ep-hash').onchange = e => {
    engineHash = parseInt(e.target.value, 10);
    saveCfg();
    NativeStockfish.setOption('Hash', engineHash);
  };

  function getBoardElement() {
    return document.querySelector('wc-chess-board') || document.querySelector('cg-board');
  }

  function getPlayerClockSeconds() {
    const clockEl = document.querySelector('.clock-player-component.player-bottom .clock-time-monospace') ||
                    document.querySelector('.clock-bottom .clock-time-monospace') ||
                    document.querySelector('.rclock-bottom .time') ||
                    document.querySelector('.clock-bottom');
    if (!clockEl) return 999;
    const txt = clockEl.textContent.trim().replace(/\s+/g, '');
    if (txt.includes(':')) {
      const parts = txt.split(':').map(Number);
      if (parts.some(isNaN)) return 999;
      return parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    const sec = parseFloat(txt);
    return isNaN(sec) ? 999 : sec;
  }

  function getTimePressureTier() {
    if (!timePressureSim) return 'normal';
    const secs = getPlayerClockSeconds();
    if (secs < 60) return 'panic';     // Under 1 minute
    if (secs < 120) return 'trouble';  // Under 2 minutes
    return 'normal';
  }

  function executeAutoPlayMove(uci) {
    clearTimeout(autoPlayTimer);
    if (!autoPlay || !running || !uci || uci.length < 4) return;
    const board = getBoardElement();
    if (!board) return;

    const tier = getTimePressureTier();
    let effectiveDelay = autoDelaySec;
    let effectiveVar = humanVarPct;

    if (tier === 'panic') {
      effectiveDelay = Math.max(0.25, autoDelaySec * 0.30);
      effectiveVar = Math.min(80, humanVarPct + 25);
    } else if (tier === 'trouble') {
      effectiveDelay = Math.max(0.45, autoDelaySec * 0.60);
      effectiveVar = Math.min(80, humanVarPct + 12);
    }

    const jitter = 1 + ((Math.random() * 2 - 1) * (effectiveVar / 100));
    const waitMs = Math.max(160, Math.round(effectiveDelay * 1000 * jitter));

    autoPlayTimer = setTimeout(() => {
      if (!running || !autoPlay) return;
      const rect = board.getBoundingClientRect();
      const flipped = board.classList.contains('flipped');
      const m = { a:0,b:1,c:2,d:3,e:4,f:5,g:6,h:7 };
      let fx = m[uci[0]], fy = parseInt(uci[1], 10) - 1;
      let tx = m[uci[2]], ty = parseInt(uci[3], 10) - 1;
      if (flipped) { fx = 7 - fx; fy = 7 - fy; tx = 7 - tx; ty = 7 - ty; }

      const sqW = rect.width / 8, sqH = rect.height / 8;
      const x1 = rect.left + (fx + 0.5) * sqW, y1 = rect.top + (7 - fy + 0.5) * sqH;
      const x2 = rect.left + (tx + 0.5) * sqW, y2 = rect.top + (7 - ty + 0.5) * sqH;

      const fire = (type, x, y) => {
        const el = document.elementFromPoint(x, y) || board;
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1 }));
        el.dispatchEvent(new MouseEvent(type.replace('pointer', 'mouse'), { bubbles: true, cancelable: true, clientX: x, clientY: y }));
      };

      fire('pointerdown', x1, y1);
      fire('pointerup', x1, y1);
      setTimeout(() => {
        fire('pointerdown', x2, y2);
        fire('pointerup', x2, y2);
        if (uci.length === 5) {
          setTimeout(() => {
            const promo = document.querySelector(`.promotion-piece.${playerColor}${uci[4]}`);
            promo?.click();
          }, 140);
        }
      }, 70);
    }, waitMs);
  }

  function getBoardGrid() {
    const board = getBoardElement();
    if (!board || board.querySelector('.dragging')) return null;

    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    let wk = 0, bk = 0, total = 0;
    const pieces = board.querySelectorAll('.piece, piece');
    for (const p of pieces) {
      let type = null, sq = null;
      for (const c of p.classList) {
        if (c.length === 2 && (c[0] === 'w' || c[0] === 'b')) type = c;
        else if (c.startsWith('square-')) sq = c.slice(7);
      }
      if (!type) {
        if (p.classList.contains('white')) type = 'w';
        else if (p.classList.contains('black')) type = 'b';
        for (const c of p.classList) {
          if (['p','r','n','b','q','k'].includes(c)) type += c;
        }
      }
      if (!sq) {
        const style = p.getAttribute('style') || '';
        const match = style.match(/transform: translate\((\d+(?:\.\d+)?)px,\s*(\d+(?:\.\d+)?)px\)/);
        if (match) {
          const px = parseFloat(match[1]), py = parseFloat(match[2]);
          const sqSize = board.clientWidth / 8;
          const fx = Math.round(px / sqSize);
          const fy = Math.round(py / sqSize);
          const files = 'abcdefgh';
          sq = files[board.classList.contains('flipped') ? (7 - fx) : fx] + (board.classList.contains('flipped') ? (fy + 1) : (8 - fy));
        }
      }

      if (!type || !sq || sq.length < 2) continue;
      const f = sq.charCodeAt(0) >= 97 ? sq.charCodeAt(0) - 97 : parseInt(sq[0], 10) - 1;
      const r = parseInt(sq[1], 10) - 1;
      if (f >= 0 && f < 8 && r >= 0 && r < 8) {
        const ch = type[0] === 'b' ? type[1] : type[1].toUpperCase();
        if (ch === 'K') wk++;
        if (ch === 'k') bk++;
        grid[7 - r][f] = ch;
        total++;
      }
    }
    if (wk !== 1 || bk !== 1 || total < 2) return null;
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

  function detectLastMoveAndTurn(grid, fallback) {
    const board = getBoardElement();
    if (board) {
      for (const hl of board.querySelectorAll('.highlight, .selected')) {
        const sc = Array.from(hl.classList).find(c => c.startsWith('square-'));
        if (!sc) continue;
        const sq = sc.slice(7);
        const f = sq.charCodeAt(0) >= 97 ? sq.charCodeAt(0) - 97 : parseInt(sq[0], 10) - 1;
        const r = parseInt(sq[1], 10) - 1;
        const pc = grid?.[7 - r]?.[f];
        if (pc) {
          const movedSide = pc === pc.toUpperCase() ? 'w' : 'b';
          return movedSide === 'w' ? 'b' : 'w';
        }
      }
    }
    if (gridToPlacement(grid) === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR') {
      return 'w';
    }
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
    return `${gridToPlacement(grid)} ${side} ${c || '-'} ${epSquare} ${halfMoveClock} ${fullMoveNumber}`;
  }

  function pickPersonalityMove(list, grid) {
    const top = list[0];
    const tier = getTimePressureTier();

    // Time-pressure inaccuracy & blunder injection (<2m and <1m)
    if (tier !== 'normal' && list.length > 1) {
      const roll = Math.random();
      if (tier === 'panic' && roll < 0.55) {
        // Under 1m: pick from MultiPV 2-4 within 260cp (allows mistakes/blunders without instant mate-in-1 suicide)
        const pool = list.slice(1).filter(c => (top.cp - c.cp) <= 260 && (c.mate === null || c.mate > -2));
        if (pool.length > 0) {
          const chosen = pool[Math.floor(Math.random() * pool.length)];
          const loss = top.cp - chosen.cp;
          const tag = loss > 140 ? 'Panic Blunder (<1m)' : 'Panic Mistake (<1m)';
          return { cand: chosen, note: tag };
        }
      } else if (tier === 'trouble' && roll < 0.35) {
        // Under 2m: pick MultiPV 2 or 3 within 115cp (simulates rushed inaccuracies)
        const pool = list.slice(1, 3).filter(c => (top.cp - c.cp) <= 115 && c.mate === null);
        if (pool.length > 0) {
          const chosen = pool[Math.floor(Math.random() * pool.length)];
          return { cand: chosen, note: 'Time Trouble Inaccuracy (<2m)' };
        }
      }
    }

    if (activeStyle === 'best' || list.length === 1) {
      const suffix = tier === 'panic' ? ' · Panic (<1m)' : (tier === 'trouble' ? ' · Rushed (<2m)' : '');
      return { cand: top, note: 'Engine Top Line' + suffix };
    }

    const m = { a:0,b:1,c:2,d:3,e:4,f:5,g:6,h:7 };
    let best = { cand: top, score: -9999, note: '' };

    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const drop = top.cp - c.cp;
      const ff = m[c.move[0]], fr = 8 - parseInt(c.move[1], 10);
      const tf = m[c.move[2]], tr = 8 - parseInt(c.move[3], 10);
      const pc = (grid?.[fr]?.[ff] || 'p').toLowerCase();
      const isCap = Boolean(grid?.[tr]?.[tf]);
      const isFwd = playerColor === 'w' ? (tr < fr) : (tr > fr);
      const isCenter = tf >= 2 && tf <= 5 && tr >= 2 && tr <= 5;
      let bonus = 0, note = '';

      if (activeStyle === 'tal') {
        if (drop > 125) continue;
        if (isCap) bonus += 50; if (isFwd) bonus += 35; if (isCenter) bonus += 25;
        note = 'Tal: Sharp initiative';
      } else if (activeStyle === 'magnus') {
        if (drop > 65) continue;
        if (pc === 'k' || pc === 'r' || isCenter) bonus += 35;
        note = 'Magnus: Endgame & squeeze';
      } else if (activeStyle === 'fischer') {
        if (drop > 55) continue;
        if (isCenter) bonus += 40; if (pc === 'b' || pc === 'n') bonus += 25;
        note = 'Fischer: Classical central play';
      } else if (activeStyle === 'karpov') {
        if (drop > 65) continue;
        if (!isCap && isCenter) bonus += 45;
        note = 'Karpov: Prophylactic restriction';
      } else if (activeStyle === 'trickster') {
        if (drop > 115) continue;
        if (pc === 'n' || pc === 'q') bonus += 45;
        note = 'Trickster: Tactical complications';
      } else if (activeStyle === 'bullet') {
        if (drop > 95) continue;
        if (isCap || isFwd) bonus += 40;
        note = 'Bullet: Practical tempo move';
      } else {
        if (drop > 85) continue;
        if (pc === 'n' || pc === 'b' || isCenter) bonus += 30;
        note = 'Human: Natural development';
      }
      if (c.cp + bonus > best.score) best = { cand: c, score: c.cp + bonus, note };
    }
    return { cand: best.cand, note: best.note || 'Engine Top Line' };
  }

  function drawArrows(primary, engineTop, threat, flipped) {
    document.getElementById('ep-arrow-svg')?.remove();
    activeArrows = { primary, engineTop, threat, flipped };
    const board = getBoardElement();
    if (!board || !primary) return;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.id = 'ep-arrow-svg';
    svg.setAttribute('viewBox', '0 0 800 800');
    svg.innerHTML = `<defs>
      <marker id="ep-c" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="#22d3ee"/></marker>
      <marker id="ep-m" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="#10b981"/></marker>
      <marker id="ep-r" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="#fb7185"/></marker>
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
      l.setAttribute('marker-end', `url(#${mid})`);
      svg.appendChild(l);
    }

    if (engineTop && engineTop !== primary) addLine(engineTop, '#10b981', 'ep-m', '11', false);
    if (showThreat && threat) addLine(threat, '#fb7185', 'ep-r', '10', true);
    addLine(primary, '#22d3ee', 'ep-c', '16', false);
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
        if (mpv === 1) predictedReply = pv[2] || null;
      }
    } else if (line.startsWith('bestmove')) {
      const list = Object.keys(pvCandidates).sort((a,b)=>a-b).map(k=>pvCandidates[k]);
      pvCandidates = {};
      if (!list.length) return;
      const top = list[0];
      const whiteCp = currentSide === 'b' ? -top.cp : top.cp;

      const evStr = top.mate !== null ? `M${Math.abs(top.mate)}` : (whiteCp > 0 ? `+${(whiteCp/100).toFixed(1)}` : (whiteCp/100).toFixed(1));
      document.getElementById('ep-ev').textContent = evStr;

      if (currentSide === playerColor) {
        const g = getBoardGrid();
        const picked = pickPersonalityMove(list, g);
        const chosen = picked.cand;
        const mvText = `${chosen.move.slice(0,2)} → ${chosen.move.slice(2,4)}`;
        document.getElementById('ep-mv').textContent = mvText;
        document.getElementById('ep-pill-txt').textContent = `${mvText} (${evStr})`;
        document.getElementById('ep-rs').textContent = `${picked.note} · ${chosen.move}`;
        document.getElementById('ep-th').textContent = (showThreat && chosen.reply) ? `Threat: ${chosen.reply.slice(0,2)} → ${chosen.reply.slice(2,4)}` : '';
        drawArrows(chosen.move, top.move, chosen.reply, playerColor === 'b');
        executeAutoPlayMove(chosen.move);
      } else {
        document.getElementById('ep-mv').textContent = 'Opponent turn';
        document.getElementById('ep-pill-txt').textContent = `Opp (${evStr})`;
        document.getElementById('ep-rs').textContent = 'Evaluating opponent response...';
        document.getElementById('ep-th').textContent = '';

        if (predictedReply) {
          const g = getBoardGrid();
          if (g) {
            const fen = buildFen(g, currentSide);
            NativeStockfish.analyze(fen, targetElo, targetDepth, activeStyle, isMaxElo, true);
          }
        }
      }
    }
  };

  function startEngineSession() {
    const board = getBoardElement();
    if (!board) return false;
    running = true;
    const btn = document.getElementById('ep-start');
    btn.textContent = '■ Stop Analysis';
    btn.classList.add('stop');

    playerColor = board.classList.contains('flipped') ? 'b' : 'w';
    castlingState = { K: true, Q: true, k: true, q: true };
    epSquare = '-';
    halfMoveClock = 0;
    fullMoveNumber = 1;

    const g = getBoardGrid();
    if (g) {
      lastPlacement = gridToPlacement(g);
      currentSide = detectLastMoveAndTurn(g, playerColor);
      pvCandidates = {};
      NativeStockfish.analyze(buildFen(g, currentSide), targetElo, targetDepth, activeStyle, isMaxElo, false);
    }

    boardObserver?.disconnect();
    boardObserver = new MutationObserver(() => {
      if (activeArrows.primary && !document.getElementById('ep-arrow-svg')) {
        drawArrows(activeArrows.primary, activeArrows.engineTop, activeArrows.threat, activeArrows.flipped);
      }
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const ng = getBoardGrid();
        if (!ng) return;
        const np = gridToPlacement(ng);
        if (np === lastPlacement) return;

        epSquare = '-';
        if (Math.abs(lastPlacement.length - np.length) > 0) halfMoveClock = 0; else halfMoveClock++;
        fullMoveNumber++;

        lastPlacement = np;
        currentSide = detectLastMoveAndTurn(ng, currentSide === 'w' ? 'b' : 'w');

        document.getElementById('ep-arrow-svg')?.remove();
        activeArrows.primary = null;
        pvCandidates = {};
        NativeStockfish.analyze(buildFen(ng, currentSide), targetElo, targetDepth, activeStyle, isMaxElo, false);
      }, 260);
    });
    boardObserver.observe(board, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    return true;
  }

  function stopEngineSession() {
    running = false;
    clearTimeout(autoPlayTimer);
    boardObserver?.disconnect();
    NativeStockfish.stop();
    document.getElementById('ep-arrow-svg')?.remove();
    activeArrows.primary = null;
    const btn = document.getElementById('ep-start');
    btn.textContent = '▶ Start Analysis';
    btn.classList.remove('stop');
    document.getElementById('ep-mv').textContent = 'Stopped';
    document.getElementById('ep-pill-txt').textContent = 'EvalPulse';
  }

  document.getElementById('ep-start').onclick = () => {
    if (running) stopEngineSession();
    else if (!startEngineSession()) alert('Open a game board on Chess.com / Lichess first!');
  };

  setInterval(() => {
    if (autoStart && !running && getBoardElement()?.querySelector('.piece, piece')) {
      startEngineSession();
    }
  }, 1200);
})();
