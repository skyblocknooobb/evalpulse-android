(function() {
  if (window.__epV27Injected) return;
  window.__epV27Injected = true;

  const STORE = 'evalpulse_v27_cfg';
  const LEGACY_STORES = ['evalpulse_v26_cfg', 'evalpulse_v25_cfg'];
  let cfg = {};
  try {
    let raw = localStorage.getItem(STORE);
    if (!raw) {
      for (const k of LEGACY_STORES) {
        raw = localStorage.getItem(k);
        if (raw) break;
      }
    }
    cfg = JSON.parse(raw || '{}');
  } catch {}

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
  let engineHash = cfg.hash ?? 64;
  let activeTab = cfg.activeTab ?? 'analyze';
  let isMinimized = cfg.isMinimized ?? false;
  let isCompact = cfg.isCompact ?? false;
  let savedPos = cfg.pos ?? null;

  let playerColor = 'w';
  let currentSide = 'w';
  let prevGrid = null;
  let lastPlacement = '';
  let epSquare = '-';
  let halfMoveClock = 0;
  let fullMoveNumber = 1;
  let activeArrows = { primary: null, engineTop: null, threat: null, flipped: false };
  let predictedReply = null;
  let castlingState = { K: true, Q: true, k: true, q: true };
  let pvCandidates = {};
  let currentRequestId = 0;
  let lastLiveRenderTs = 0;
  let lastDepth = 0;
  let lastNps = 0;
  let boardObserver = null;
  let debounceTimer = null;
  let maxWaitTimer = null;
  let pollTimer = null;
  let toastTimer = null;
  let autoPlayTimer = null;

  const START_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

  function hasNativeBridge() {
    return typeof window.NativeStockfish !== 'undefined' && window.NativeStockfish !== null;
  }

  function nativeSetOption(name, value) {
    try {
      if (hasNativeBridge() && window.NativeStockfish.setOption) {
        window.NativeStockfish.setOption(String(name), String(value));
      }
    } catch {}
  }

  function nativeAnalyze(fen, elo, depth, style, maxElo, isPonder) {
    try {
      if (hasNativeBridge() && window.NativeStockfish.analyze) {
        const ret = window.NativeStockfish.analyze(fen, elo, depth, style, maxElo, isPonder);
        if (typeof ret === 'number' && ret > 0) {
          currentRequestId = ret;
        } else {
          currentRequestId++;
        }
        return currentRequestId;
      }
    } catch {}
    currentRequestId++;
    return currentRequestId;
  }

  function nativeStop() {
    currentRequestId++;
    try {
      if (hasNativeBridge() && window.NativeStockfish.stop) {
        window.NativeStockfish.stop();
      }
    } catch {}
  }

  function saveCfg() {
    try {
      localStorage.setItem(STORE, JSON.stringify({
        elo: targetElo, isMaxElo, depth: targetDepth, style: activeStyle,
        showThreat, autoStart, autoPlay, autoDelaySec, humanVarPct,
        timePressureSim, threads: engineThreads, hash: engineHash,
        activeTab, isMinimized, isCompact, pos: savedPos
      }));
    } catch {}
  }

  const css = document.createElement('style');
  css.textContent = `
    :root {
      --ep-bg: rgba(19, 26, 38, 0.96);
      --ep-bg-bar: #101622;
      --ep-surface: #1c2536;
      --ep-border: rgba(103, 232, 249, 0.14);
      --ep-border-strong: rgba(103, 232, 249, 0.28);
      --ep-cyan: #22d3ee;
      --ep-cyan-soft: rgba(34, 211, 238, 0.12);
      --ep-mint: #10b981;
      --ep-mint-soft: rgba(16, 185, 129, 0.14);
      --ep-rose: #fb7185;
      --ep-rose-soft: rgba(251, 113, 133, 0.14);
      --ep-text: #f1f5f9;
      --ep-text-sec: #cbd5e1;
      --ep-muted: #94a3b8;
      --ep-radius: 12px;
      --ep-radius-sm: 8px;
      --ep-font: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', system-ui, sans-serif;
      --ep-mono: ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace;
    }

    .ep-wrap, .ep-wrap * {
      box-sizing: border-box;
      -webkit-tap-highlight-color: transparent;
    }

    .ep-wrap {
      position: fixed;
      bottom: 12px;
      left: 12px;
      right: 12px;
      max-width: 380px;
      margin: 0 auto;
      background: var(--ep-bg);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid var(--ep-border);
      border-radius: var(--ep-radius);
      font-family: var(--ep-font);
      color: var(--ep-text);
      z-index: 999999;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.03) inset;
      overflow: hidden;
      user-select: none;
      -webkit-user-select: none;
    }
    .ep-wrap.hidden { display: none !important; }
    .ep-wrap.compact .ep-tabs,
    .ep-wrap.compact .ep-pane,
    .ep-wrap.compact .ep-ftr { display: none !important; }
    .ep-wrap.compact .ep-strip { display: flex; }

    .ep-strip {
      display: none;
      align-items: center;
      gap: 8px;
      padding: 7px 10px;
      background: var(--ep-surface);
      border-top: 1px solid var(--ep-border);
    }
    .ep-strip-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--ep-muted);
      flex-shrink: 0;
    }
    .ep-strip-dot.you { background: var(--ep-mint); }
    .ep-strip-dot.opp { background: var(--ep-cyan); }
    .ep-strip-mv {
      font-family: var(--ep-mono);
      font-size: 12.5px;
      font-weight: 700;
      color: var(--ep-text);
      white-space: nowrap;
    }
    .ep-strip-bar {
      flex: 1;
      height: 4px;
      border-radius: 2px;
      background: #0f1623;
      overflow: hidden;
    }
    .ep-strip-fill {
      height: 100%;
      width: 50%;
      background: var(--ep-cyan);
      transition: width 0.2s ease, background 0.2s ease;
    }
    .ep-strip-ev {
      font-family: var(--ep-mono);
      font-size: 11px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: var(--ep-cyan);
      white-space: nowrap;
    }

    .ep-pill {
      position: fixed;
      bottom: 14px;
      right: 14px;
      height: 38px;
      padding: 0 12px;
      border-radius: 999px;
      background: #131A26;
      border: 1px solid var(--ep-border-strong);
      color: var(--ep-text);
      font-family: var(--ep-font);
      font-size: 12px;
      font-weight: 600;
      display: none;
      align-items: center;
      gap: 7px;
      z-index: 999999;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
      cursor: pointer;
    }
    .ep-pill.vis { display: inline-flex; }
    .ep-pill-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--ep-muted);
      flex-shrink: 0;
    }
    .ep-pill-dot.you { background: var(--ep-mint); }
    .ep-pill-dot.opp { background: var(--ep-cyan); }
    .ep-pill-txt {
      font-family: var(--ep-mono);
      font-size: 11.5px;
      font-variant-numeric: tabular-nums;
      color: var(--ep-text);
    }

    .ep-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 8px 10px;
      background: var(--ep-bg-bar);
      border-bottom: 1px solid var(--ep-border);
      touch-action: none;
      cursor: grab;
    }
    .ep-top:active { cursor: grabbing; }

    .ep-brand {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--ep-text);
      white-space: nowrap;
    }
    .ep-brand-accent { color: var(--ep-cyan); }

    .ep-hdr-btns {
      display: flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }

    .ep-tabs {
      display: flex;
      align-items: center;
      gap: 2px;
      background: var(--ep-surface);
      padding: 2px;
      border-radius: 7px;
      border: 1px solid rgba(255, 255, 255, 0.04);
    }
    .ep-tab {
      border: none;
      background: transparent;
      color: var(--ep-muted);
      font-family: var(--ep-font);
      font-size: 10.5px;
      font-weight: 600;
      padding: 4px 7px;
      border-radius: 5px;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .ep-tab.act {
      background: #131A26;
      color: var(--ep-text);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
    }

    .ep-icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid transparent;
      background: transparent;
      color: var(--ep-muted);
      border-radius: 6px;
      width: 26px;
      height: 26px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .ep-icon-btn:hover { background: var(--ep-surface); color: var(--ep-text); }

    .ep-pane {
      padding: 10px 12px 12px;
      display: none;
      max-height: 295px;
      overflow-y: auto;
    }
    .ep-pane.act { display: block; }

    .ep-action-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 10px;
    }

    .ep-cta {
      flex: 1;
      height: 36px;
      border: 1px solid transparent;
      border-radius: var(--ep-radius-sm);
      background: var(--ep-cyan);
      color: #0b111a;
      font-family: var(--ep-font);
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.01em;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    .ep-cta:active { transform: scale(0.99); }
    .ep-cta.stop {
      background: var(--ep-rose-soft);
      border-color: rgba(251, 113, 133, 0.35);
      color: var(--ep-rose);
    }

    .ep-turn-badge {
      height: 36px;
      padding: 0 10px;
      border-radius: var(--ep-radius-sm);
      background: var(--ep-surface);
      border: 1px solid var(--ep-border);
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 600;
      color: var(--ep-muted);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ep-turn-badge.you {
      background: var(--ep-mint-soft);
      border-color: rgba(16, 185, 129, 0.3);
      color: #6ee7b7;
    }
    .ep-turn-badge.opp {
      background: var(--ep-cyan-soft);
      border-color: rgba(34, 211, 238, 0.25);
      color: #67e8f9;
    }
    .ep-status-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }

    .ep-card-out {
      background: var(--ep-surface);
      border: 1px solid var(--ep-border);
      border-radius: var(--ep-radius-sm);
      padding: 10px 11px;
      margin-bottom: 10px;
    }
    .ep-out-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }
    .ep-mv {
      font-family: var(--ep-mono);
      font-size: 15px;
      font-weight: 700;
      color: var(--ep-text);
      letter-spacing: -0.01em;
    }
    .ep-ev {
      font-family: var(--ep-mono);
      font-size: 11.5px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      background: var(--ep-cyan-soft);
      color: var(--ep-cyan);
      padding: 2px 7px;
      border-radius: 5px;
    }
    .ep-ev.neg {
      background: var(--ep-rose-soft);
      color: var(--ep-rose);
    }
    .ep-ev.pos {
      background: var(--ep-mint-soft);
      color: #6ee7b7;
    }

    .ep-eval-track {
      width: 100%;
      height: 4px;
      border-radius: 2px;
      background: #0f1623;
      overflow: hidden;
      margin-bottom: 7px;
    }
    .ep-eval-fill {
      height: 100%;
      width: 50%;
      background: var(--ep-cyan);
      border-radius: 2px;
      transition: width 0.2s ease, background 0.2s ease;
    }

    .ep-rs {
      font-size: 11px;
      color: var(--ep-text-sec);
      line-height: 1.35;
    }
    .ep-meta-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-top: 4px;
    }
    .ep-th {
      font-family: var(--ep-mono);
      font-size: 10.5px;
      color: var(--ep-rose);
    }
    .ep-diag {
      font-family: var(--ep-mono);
      font-size: 10px;
      font-variant-numeric: tabular-nums;
      color: var(--ep-muted);
      margin-left: auto;
    }

    .ep-lines {
      display: none;
      margin-top: 7px;
      padding-top: 6px;
      border-top: 1px solid rgba(255, 255, 255, 0.06);
      flex-direction: column;
      gap: 3px;
    }
    .ep-lines.vis { display: flex; }
    .ep-line-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--ep-mono);
      font-size: 10.5px;
      color: var(--ep-text-sec);
    }
    .ep-line-ev {
      color: var(--ep-cyan);
      font-variant-numeric: tabular-nums;
    }

    .ep-grid-3 {
      display: grid;
      grid-template-columns: 1.4fr 0.85fr 0.75fr;
      gap: 6px;
    }
    .ep-grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      margin-bottom: 8px;
    }
    .ep-field {
      background: var(--ep-surface);
      border: 1px solid var(--ep-border);
      border-radius: var(--ep-radius-sm);
      padding: 6px 8px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .ep-field:focus-within {
      border-color: var(--ep-border-strong);
    }
    .ep-lbl {
      font-size: 9.5px;
      font-weight: 600;
      color: var(--ep-muted);
      letter-spacing: 0.02em;
    }
    .ep-sel, .ep-inp {
      width: 100%;
      background: transparent;
      border: none;
      color: var(--ep-text);
      font-family: var(--ep-font);
      font-size: 12px;
      font-weight: 600;
      outline: none;
      padding: 0;
    }
    .ep-sel option { background: #131A26; color: #f1f5f9; }
    .ep-inp {
      font-family: var(--ep-mono);
      font-variant-numeric: tabular-nums;
      color: var(--ep-cyan);
    }

    .ep-toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: var(--ep-surface);
      border: 1px solid var(--ep-border);
      border-radius: var(--ep-radius-sm);
      padding: 8px 10px;
      margin-bottom: 6px;
      font-size: 11.5px;
      font-weight: 500;
      color: var(--ep-text);
      cursor: pointer;
    }
    .ep-toggle-row input {
      position: absolute;
      opacity: 0;
      width: 0;
      height: 0;
    }
    .ep-switch {
      position: relative;
      width: 32px;
      height: 18px;
      border-radius: 999px;
      background: #0f1623;
      border: 1px solid rgba(255, 255, 255, 0.12);
      flex-shrink: 0;
      transition: background 0.16s ease, border-color 0.16s ease;
    }
    .ep-switch::after {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--ep-muted);
      transition: transform 0.16s ease, background 0.16s ease;
    }
    .ep-toggle-row input:checked + .ep-switch {
      background: var(--ep-cyan-soft);
      border-color: var(--ep-cyan);
    }
    .ep-toggle-row input:checked + .ep-switch::after {
      transform: translateX(14px);
      background: var(--ep-cyan);
    }

    .ep-note {
      font-size: 10.5px;
      color: var(--ep-muted);
      line-height: 1.4;
      margin-top: 2px;
    }

    .ep-about-box {
      font-size: 11px;
      color: var(--ep-text-sec);
      line-height: 1.45;
    }
    .ep-about-title {
      font-size: 12px;
      font-weight: 700;
      color: var(--ep-text);
      margin: 0 0 2px;
    }
    .ep-about-sec {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ep-cyan);
      margin: 10px 0 4px;
    }
    .ep-legend {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .ep-legend li {
      display: flex;
      align-items: center;
      gap: 7px;
    }
    .ep-swatch {
      width: 10px;
      height: 3px;
      border-radius: 2px;
      flex-shrink: 0;
    }

    .ep-toast {
      display: none;
      margin-bottom: 8px;
      padding: 6px 9px;
      border-radius: 6px;
      background: var(--ep-rose-soft);
      border: 1px solid rgba(251, 113, 133, 0.3);
      color: var(--ep-rose);
      font-size: 11px;
      font-weight: 500;
    }
    .ep-toast.vis { display: block; }

    .ep-ftr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 9.5px;
      color: var(--ep-muted);
      padding: 6px 12px;
      border-top: 1px solid var(--ep-border);
      background: var(--ep-bg-bar);
    }

    #ep-arrow-svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
      z-index: 103;
    }
  `;
  document.head.appendChild(css);

  const ICON_PLAY = `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
  const ICON_STOP = `<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`;

  const wrap = document.createElement('div');
  wrap.className = 'ep-wrap';
  wrap.innerHTML = `
    <div class="ep-top" id="ep-drag-hdr">
      <div class="ep-brand">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
          <path d="M2 13h4l2-5 3 10 3-13 2 8h6" stroke="#22d3ee" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>Eval<span class="ep-brand-accent">Pulse</span></span>
      </div>
      <div class="ep-tabs">
        <button class="ep-tab" data-t="analyze">Analyze</button>
        <button class="ep-tab" data-t="auto">Auto</button>
        <button class="ep-tab" data-t="config">Config</button>
        <button class="ep-tab" data-t="about">About</button>
      </div>
      <div class="ep-hdr-btns">
        <button class="ep-icon-btn" id="ep-compact" aria-label="Compact strip" title="Compact strip">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="4" y="8" width="16" height="8" rx="2"/>
          </svg>
        </button>
        <button class="ep-icon-btn" id="ep-min" aria-label="Minimize" title="Minimize">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M6 12h12"/>
          </svg>
        </button>
      </div>
    </div>

    <div class="ep-strip" id="ep-strip">
      <span class="ep-strip-dot" id="ep-strip-dot"></span>
      <span class="ep-strip-mv" id="ep-strip-mv">Ready</span>
      <div class="ep-strip-bar"><div class="ep-strip-fill" id="ep-strip-fill"></div></div>
      <span class="ep-strip-ev" id="ep-strip-ev">0.0</span>
    </div>

    <div class="ep-pane" id="pane-analyze">
      <div class="ep-toast" id="ep-toast"></div>
      <div class="ep-action-bar">
        <button class="ep-cta" id="ep-start">${ICON_PLAY}<span>Start Analysis</span></button>
        <div class="ep-turn-badge" id="ep-turn">
          <span class="ep-status-dot"></span>
          <span id="ep-turn-txt">Idle</span>
        </div>
      </div>

      <div class="ep-card-out">
        <div class="ep-out-top">
          <span class="ep-mv" id="ep-mv">Ready</span>
          <span class="ep-ev" id="ep-ev">0.0</span>
        </div>
        <div class="ep-eval-track"><div class="ep-eval-fill" id="ep-eval-fill"></div></div>
        <div class="ep-rs" id="ep-rs">Open a board on Chess.com to begin.</div>
        <div class="ep-meta-row">
          <div class="ep-th" id="ep-th"></div>
          <div class="ep-diag" id="ep-diag"></div>
        </div>
        <div class="ep-lines" id="ep-lines"></div>
      </div>

      <div class="ep-grid-3">
        <div class="ep-field">
          <label class="ep-lbl" for="ep-style">Style</label>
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
          <label class="ep-lbl" for="ep-elo">Elo (3200=Max)</label>
          <input type="number" class="ep-inp" id="ep-elo" min="800" max="3200" value="${isMaxElo ? 3200 : targetElo}">
        </div>
        <div class="ep-field">
          <label class="ep-lbl" for="ep-dep">Depth</label>
          <input type="number" class="ep-inp" id="ep-dep" min="1" max="30" value="${targetDepth}">
        </div>
      </div>
    </div>

    <div class="ep-pane" id="pane-auto">
      <label class="ep-toggle-row">
        <span>Enable Autoplay Moves</span>
        <input type="checkbox" id="ep-autoplay" ${autoPlay?'checked':''}>
        <span class="ep-switch"></span>
      </label>
      <label class="ep-toggle-row">
        <span>Time-Pressure Panic (&lt;2m / &lt;1m)</span>
        <input type="checkbox" id="ep-timepress" ${timePressureSim?'checked':''}>
        <span class="ep-switch"></span>
      </label>
      <div class="ep-grid-2">
        <div class="ep-field">
          <label class="ep-lbl" for="ep-delay">Base Delay (sec)</label>
          <input type="number" step="0.1" min="0.2" max="15" class="ep-inp" id="ep-delay" value="${autoDelaySec}">
        </div>
        <div class="ep-field">
          <label class="ep-lbl" for="ep-var">Pacing Var %</label>
          <input type="number" step="5" min="0" max="80" class="ep-inp" id="ep-var" value="${humanVarPct}">
        </div>
      </div>
      <div class="ep-note">
        Under 2:00, moves speed up and allow inaccuracies. Under 1:00, moves snap rapidly with higher blunder risk.
      </div>
    </div>

    <div class="ep-pane" id="pane-config">
      <div class="ep-grid-2">
        <div class="ep-field">
          <label class="ep-lbl" for="ep-threads">Engine Threads</label>
          <select class="ep-sel" id="ep-threads">
            <option value="1" ${engineThreads==1?'selected':''}>1 Thread</option>
            <option value="2" ${engineThreads==2?'selected':''}>2 Threads</option>
            <option value="4" ${engineThreads==4?'selected':''}>4 Threads</option>
          </select>
        </div>
        <div class="ep-field">
          <label class="ep-lbl" for="ep-hash">Hash Size</label>
          <select class="ep-sel" id="ep-hash">
            <option value="16" ${engineHash==16?'selected':''}>16 MB</option>
            <option value="32" ${engineHash==32?'selected':''}>32 MB</option>
            <option value="64" ${engineHash==64?'selected':''}>64 MB</option>
            <option value="128" ${engineHash==128?'selected':''}>128 MB</option>
          </select>
        </div>
      </div>
      <label class="ep-toggle-row">
        <span>Auto-Start on Board Detected</span>
        <input type="checkbox" id="ep-autostart" ${autoStart?'checked':''}>
        <span class="ep-switch"></span>
      </label>
      <label class="ep-toggle-row">
        <span>Opponent Threat Arrow</span>
        <input type="checkbox" id="ep-showthr" ${showThreat?'checked':''}>
        <span class="ep-switch"></span>
      </label>
    </div>

    <div class="ep-pane" id="pane-about">
      <div class="ep-about-box">
        <div class="ep-about-title">EvalPulse v2.7</div>
        <div>Local ARM64 Stockfish 19 overlay for Chess.com with live streaming analysis.</div>

        <div class="ep-about-sec">Arrow Legend</div>
        <ul class="ep-legend">
          <li><span class="ep-swatch" style="background:#22d3ee;"></span><span>Recommended move for selected style</span></li>
          <li><span class="ep-swatch" style="background:#10b981;"></span><span>Stockfish #1 engine line</span></li>
          <li><span class="ep-swatch" style="background:#fb7185; opacity:0.85;"></span><span>Predicted opponent reply / threat</span></li>
        </ul>

        <div class="ep-about-sec">Performance &amp; Turn Sync</div>
        <div>Caches UCI options between moves, streams live candidate lines while searching, and tracks turns with board-diff, filtered last-move highlights, and clock fallback.</div>
      </div>
    </div>

    <div class="ep-ftr">
      <span>Chess.com · Stockfish 19</span>
      <span>SaverinOnRails · ferdianhafid · Skyblocknooobb</span>
    </div>
  `;
  document.body.appendChild(wrap);

  const pill = document.createElement('button');
  pill.className = 'ep-pill';
  pill.innerHTML = `
    <span class="ep-pill-dot" id="ep-pill-dot"></span>
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M2 13h4l2-5 3 10 3-13 2 8h6" stroke="#22d3ee" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <span class="ep-pill-txt" id="ep-pill-txt">EvalPulse</span>
  `;
  document.body.appendChild(pill);

  function setTab(tabName) {
    activeTab = tabName;
    wrap.querySelectorAll('.ep-tab').forEach(b => b.classList.toggle('act', b.dataset.t === tabName));
    wrap.querySelectorAll('.ep-pane').forEach(p => p.classList.toggle('act', p.id === 'pane-' + tabName));
    saveCfg();
  }

  function applySavedPos() {
    if (!savedPos || typeof savedPos.left !== 'number' || typeof savedPos.top !== 'number') return;
    wrap.style.right = 'auto';
    wrap.style.bottom = 'auto';
    const maxL = Math.max(4, window.innerWidth - (wrap.offsetWidth || 360) - 4);
    const maxT = Math.max(4, window.innerHeight - (wrap.offsetHeight || 180) - 4);
    const left = Math.max(4, Math.min(maxL, savedPos.left));
    const top = Math.max(4, Math.min(maxT, savedPos.top));
    wrap.style.left = left + 'px';
    wrap.style.top = top + 'px';
  }

  function applyCompactState() {
    wrap.classList.toggle('compact', isCompact);
  }

  function applyMinimizedState() {
    wrap.classList.toggle('hidden', isMinimized);
    pill.classList.toggle('vis', isMinimized);
  }

  setTab(activeTab);
  applyCompactState();
  applyMinimizedState();
  requestAnimationFrame(applySavedPos);

  window.addEventListener('resize', () => {
    if (savedPos && !isMinimized) applySavedPos();
  });

  function showToast(msg) {
    const el = document.getElementById('ep-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('vis');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('vis'), 2800);
  }

  function updateTurnBadge(state) {
    const badge = document.getElementById('ep-turn');
    const txt = document.getElementById('ep-turn-txt');
    const dot = document.getElementById('ep-pill-dot');
    const sdot = document.getElementById('ep-strip-dot');
    if (!badge || !txt) return;
    badge.classList.remove('you', 'opp');
    dot?.classList.remove('you', 'opp');
    sdot?.classList.remove('you', 'opp');
    if (state === 'you') {
      badge.classList.add('you');
      dot?.classList.add('you');
      sdot?.classList.add('you');
      txt.textContent = 'Your turn';
    } else if (state === 'opp') {
      badge.classList.add('opp');
      dot?.classList.add('opp');
      sdot?.classList.add('opp');
      txt.textContent = 'Opponent';
    } else {
      txt.textContent = 'Idle';
    }
  }

  function formatEval(whiteCp, mate) {
    if (mate !== null) return whiteCp >= 0 ? `+M${Math.abs(mate)}` : `-M${Math.abs(mate)}`;
    return whiteCp > 0 ? `+${(whiteCp / 100).toFixed(1)}` : (whiteCp / 100).toFixed(1);
  }

  function updateEvalBar(whiteCp, mate) {
    const fill = document.getElementById('ep-eval-fill');
    const sfill = document.getElementById('ep-strip-fill');
    const evEl = document.getElementById('ep-ev');
    if (!fill || !evEl) return;

    let pct = 50;
    if (mate !== null) {
      pct = whiteCp >= 0 ? 100 : 0;
    } else {
      const clamped = Math.max(-800, Math.min(800, whiteCp));
      pct = Math.max(4, Math.min(96, 50 + (clamped / 800) * 46));
    }
    const widthStr = `${pct.toFixed(1)}%`;
    fill.style.width = widthStr;
    if (sfill) sfill.style.width = widthStr;

    evEl.classList.remove('pos', 'neg');
    let barColor = '#22d3ee';
    if (whiteCp > 80) {
      evEl.classList.add('pos');
      barColor = '#10b981';
    } else if (whiteCp < -80) {
      evEl.classList.add('neg');
      barColor = '#fb7185';
    }
    fill.style.background = barColor;
    if (sfill) sfill.style.background = barColor;
  }

  function updateDiagLine() {
    const el = document.getElementById('ep-diag');
    if (!el) return;
    if (!lastDepth) {
      el.textContent = '';
      return;
    }
    const npsTxt = lastNps >= 1000 ? `${Math.round(lastNps / 1000)}k nps` : `${lastNps} nps`;
    el.textContent = `d${lastDepth} · ${npsTxt}`;
  }

  function renderCandidateLines(list) {
    const box = document.getElementById('ep-lines');
    if (!box) return;
    if (!list || list.length <= 1) {
      box.classList.remove('vis');
      box.innerHTML = '';
      return;
    }
    box.classList.add('vis');
    box.innerHTML = list.slice(0, 3).map(c => {
      const wcp = currentSide === 'b' ? -c.cp : c.cp;
      const ev = formatEval(wcp, c.mate);
      const mv = `${c.move.slice(0,2)} → ${c.move.slice(2,4)}`;
      return `<div class="ep-line-item"><span>${mv}</span><span class="ep-line-ev">${ev}</span></div>`;
    }).join('');
  }

  wrap.querySelectorAll('.ep-tab').forEach(btn => {
    btn.onclick = () => setTab(btn.dataset.t);
  });

  document.getElementById('ep-compact').onclick = () => {
    isCompact = !isCompact;
    applyCompactState();
    saveCfg();
    if (savedPos) applySavedPos();
  };

  document.getElementById('ep-min').onclick = () => {
    isMinimized = true;
    applyMinimizedState();
    saveCfg();
  };
  pill.onclick = () => {
    isMinimized = false;
    applyMinimizedState();
    saveCfg();
    requestAnimationFrame(applySavedPos);
  };

  let drag = null;
  const hdr = document.getElementById('ep-drag-hdr');
  hdr.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    const r = wrap.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, l: r.left, t: r.top };
    wrap.style.left = r.left + 'px';
    wrap.style.top = r.top + 'px';
    wrap.style.right = 'auto';
    wrap.style.bottom = 'auto';
  });
  window.addEventListener('pointermove', e => {
    if (!drag) return;
    const left = Math.max(4, Math.min(window.innerWidth - wrap.offsetWidth - 4, drag.l + (e.clientX - drag.x)));
    const top = Math.max(4, Math.min(window.innerHeight - wrap.offsetHeight - 4, drag.t + (e.clientY - drag.y)));
    wrap.style.left = left + 'px';
    wrap.style.top = top + 'px';
    savedPos = { left, top };
  });
  window.addEventListener('pointerup', () => {
    if (drag) {
      drag = null;
      saveCfg();
    }
  });
  window.addEventListener('pointercancel', () => { drag = null; });

  document.getElementById('ep-style').onchange = e => { activeStyle = e.target.value; saveCfg(); };
  document.getElementById('ep-elo').onchange = e => {
    const v = parseInt(e.target.value, 10) || 1600;
    if (v >= 3200) { isMaxElo = true; targetElo = 3650; e.target.value = 3200; }
    else { isMaxElo = false; targetElo = Math.max(800, Math.min(3190, v)); e.target.value = targetElo; }
    saveCfg();
  };
  document.getElementById('ep-dep').onchange = e => {
    targetDepth = Math.max(1, Math.min(30, parseInt(e.target.value, 10) || 14));
    e.target.value = targetDepth;
    saveCfg();
  };
  document.getElementById('ep-autoplay').onchange = e => { autoPlay = e.target.checked; saveCfg(); };
  document.getElementById('ep-timepress').onchange = e => { timePressureSim = e.target.checked; saveCfg(); };
  document.getElementById('ep-delay').onchange = e => {
    autoDelaySec = Math.max(0.2, Math.min(15, parseFloat(e.target.value) || 1.2));
    e.target.value = autoDelaySec;
    saveCfg();
  };
  document.getElementById('ep-var').onchange = e => {
    humanVarPct = Math.max(0, Math.min(80, parseInt(e.target.value, 10) || 0));
    e.target.value = humanVarPct;
    saveCfg();
  };
  document.getElementById('ep-autostart').onchange = e => { autoStart = e.target.checked; saveCfg(); };
  document.getElementById('ep-showthr').onchange = e => {
    showThreat = e.target.checked;
    saveCfg();
    if (activeArrows.primary) {
      drawArrows(activeArrows.primary, activeArrows.engineTop, activeArrows.threat, activeArrows.flipped);
    }
  };
  document.getElementById('ep-threads').onchange = e => {
    engineThreads = parseInt(e.target.value, 10);
    saveCfg();
    nativeSetOption('Threads', engineThreads);
  };
  document.getElementById('ep-hash').onchange = e => {
    engineHash = parseInt(e.target.value, 10);
    saveCfg();
    nativeSetOption('Hash', engineHash);
  };

  function getBoardElement() {
    return document.querySelector('wc-chess-board');
  }

  function isBoardFlipped(board) {
    return Boolean(board && board.classList.contains('flipped'));
  }

  function getPlayerClockSeconds() {
    const clockEl = document.querySelector('.clock-player-component.player-bottom .clock-time-monospace') ||
                    document.querySelector('.clock-bottom .clock-time-monospace') ||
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
    if (secs < 60) return 'panic';
    if (secs < 120) return 'trouble';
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
      const flipped = isBoardFlipped(board);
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
    const pieces = board.querySelectorAll('.piece');
    for (const p of pieces) {
      let type = null, sq = null;
      for (const c of p.classList) {
        if (c.length === 2 && (c[0] === 'w' || c[0] === 'b') && 'prnbqk'.includes(c[1])) type = c;
        else if (c.startsWith('square-')) sq = c.slice(7);
      }
      if (!type || !sq || sq.length < 2) continue;
      const f = parseInt(sq[0], 10) - 1;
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

  function isReddishColor(colorStr) {
    if (!colorStr) return false;
    const m = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!m) return false;
    const r = parseInt(m[1], 10), g = parseInt(m[2], 10), b = parseInt(m[3], 10);
    return r > 170 && r > g + 55 && r > b + 55;
  }

  function detectActiveClockSide() {
    const ccBottom = document.querySelector('.clock-player-component.player-bottom.clock-player-turn, .clock-bottom.clock-player-turn');
    const ccTop = document.querySelector('.clock-player-component.player-top.clock-player-turn, .clock-top.clock-player-turn');
    if (ccBottom && !ccTop) return playerColor;
    if (ccTop && !ccBottom) return playerColor === 'w' ? 'b' : 'w';
    return null;
  }

  function detectTurnFromHighlights(grid) {
    const board = getBoardElement();
    if (!board) return null;

    const lastMovePieces = [];
    for (const hl of board.querySelectorAll('.highlight')) {
      if (hl.classList.contains('selected') || hl.classList.contains('premove')) continue;
      const clsStr = hl.className || '';
      if (typeof clsStr === 'string' && /premove|arrow|selected/i.test(clsStr)) continue;
      const bg = window.getComputedStyle(hl).backgroundColor;
      if (isReddishColor(bg)) continue;

      let sq = null;
      for (const c of hl.classList) {
        if (c.startsWith('square-')) { sq = c.slice(7); break; }
      }
      if (!sq || sq.length < 2) continue;

      const f = parseInt(sq[0], 10) - 1;
      const r = parseInt(sq[1], 10) - 1;
      if (f < 0 || f > 7 || r < 0 || r > 7) continue;
      const pc = grid[7 - r][f];
      if (pc) {
        lastMovePieces.push(pc === pc.toUpperCase() ? 'w' : 'b');
      }
    }

    if (lastMovePieces.length > 0) {
      const unique = [...new Set(lastMovePieces)];
      if (unique.length === 1) {
        return unique[0] === 'w' ? 'b' : 'w';
      }
    }
    return null;
  }

  function diffGrids(oldG, newG) {
    const added = [];
    const removed = [];
    let oldCount = 0;
    let newCount = 0;

    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const a = oldG[r][f];
        const b = newG[r][f];
        if (a) oldCount++;
        if (b) newCount++;
        if (a !== b) {
          if (a) removed.push({ r, f, pc: a, color: a === a.toUpperCase() ? 'w' : 'b' });
          if (b) added.push({ r, f, pc: b, color: b === b.toUpperCase() ? 'w' : 'b' });
        }
      }
    }

    const addedColors = [...new Set(added.map(x => x.color))];
    return { added, removed, addedColors, isCapture: newCount < oldCount };
  }

  function updateFenStateFromDiff(oldG, newG, nextSide) {
    if (!oldG) { epSquare = '-'; return; }
    const diff = diffGrids(oldG, newG);

    epSquare = '-';
    if (diff.added.length === 1 && diff.removed.length === 1) {
      const src = diff.removed[0];
      const dst = diff.added[0];
      if (src.pc === 'P' && dst.pc === 'P' && src.f === dst.f && src.r === 6 && dst.r === 4) {
        epSquare = 'abcdefgh'[dst.f] + '3';
      } else if (src.pc === 'p' && dst.pc === 'p' && src.f === dst.f && src.r === 1 && dst.r === 3) {
        epSquare = 'abcdefgh'[dst.f] + '6';
      }
    }

    const pawnMoved = diff.added.some(x => x.pc === 'P' || x.pc === 'p') ||
                      diff.removed.some(x => x.pc === 'P' || x.pc === 'p');
    if (diff.isCapture || pawnMoved) halfMoveClock = 0;
    else halfMoveClock++;

    if (nextSide === 'w' && diff.added.length > 0) fullMoveNumber++;
  }

  function resolveTurn(oldG, newG, fallback) {
    if (gridToPlacement(newG) === START_PLACEMENT) return 'w';

    if (oldG) {
      const diff = diffGrids(oldG, newG);
      if (diff.addedColors.length === 1) {
        return diff.addedColors[0] === 'w' ? 'b' : 'w';
      }
    }

    const hlSide = detectTurnFromHighlights(newG);
    if (hlSide) return hlSide;

    const clkSide = detectActiveClockSide();
    if (clkSide) return clkSide;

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

    if (tier !== 'normal' && list.length > 1) {
      const roll = Math.random();
      if (tier === 'panic' && roll < 0.55) {
        const pool = list.slice(1).filter(c => (top.cp - c.cp) <= 260 && (c.mate === null || c.mate > -2));
        if (pool.length > 0) {
          const chosen = pool[Math.floor(Math.random() * pool.length)];
          const loss = top.cp - chosen.cp;
          return { cand: chosen, note: loss > 140 ? 'Panic Blunder (<1m)' : 'Panic Mistake (<1m)' };
        }
      } else if (tier === 'trouble' && roll < 0.35) {
        const pool = list.slice(1, 3).filter(c => (top.cp - c.cp) <= 115 && c.mate === null);
        if (pool.length > 0) {
          return { cand: pool[Math.floor(Math.random() * pool.length)], note: 'Time Trouble Inaccuracy (<2m)' };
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

  function renderAnalysis(list, isFinal) {
    if (!list.length) return;
    const top = list[0];
    const whiteCp = currentSide === 'b' ? -top.cp : top.cp;
    const evStr = formatEval(whiteCp, top.mate);

    document.getElementById('ep-ev').textContent = evStr;
    document.getElementById('ep-strip-ev').textContent = evStr;
    updateEvalBar(whiteCp, top.mate);
    updateDiagLine();
    renderCandidateLines(list);

    if (currentSide === playerColor) {
      updateTurnBadge('you');
      const g = prevGrid || getBoardGrid();
      const picked = pickPersonalityMove(list, g);
      const chosen = picked.cand;
      const mvText = `${chosen.move.slice(0,2)} → ${chosen.move.slice(2,4)}`;
      document.getElementById('ep-mv').textContent = mvText;
      document.getElementById('ep-strip-mv').textContent = mvText;
      document.getElementById('ep-pill-txt').textContent = `${mvText}  ${evStr}`;
      document.getElementById('ep-rs').textContent = isFinal
        ? `${picked.note} · ${chosen.move}`
        : `Refining · ${chosen.move}`;
      document.getElementById('ep-th').textContent = (showThreat && chosen.reply)
        ? `Threat: ${chosen.reply.slice(0,2)} → ${chosen.reply.slice(2,4)}`
        : '';
      drawArrows(chosen.move, top.move, chosen.reply, playerColor === 'b');
      if (isFinal) executeAutoPlayMove(chosen.move);
    } else {
      updateTurnBadge('opp');
      document.getElementById('ep-mv').textContent = 'Opponent turn';
      document.getElementById('ep-strip-mv').textContent = 'Opp';
      document.getElementById('ep-pill-txt').textContent = `Opp  ${evStr}`;
      document.getElementById('ep-rs').textContent = predictedReply
        ? `Expected reply: ${predictedReply.slice(0,2)} → ${predictedReply.slice(2,4)}`
        : 'Waiting for opponent move...';
      document.getElementById('ep-th').textContent = '';
    }
  }

  window.onNativeSfLine = function(line, reqId) {
    if (!running) return;
    if (typeof reqId === 'number' && reqId > 0 && reqId !== currentRequestId) {
      return;
    }

    if (line.startsWith('info') && line.includes(' pv ')) {
      const mpv = parseInt((line.match(/\bmultipv (\d+)/) || [])[1] || '1', 10);
      const pv = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)(?:\s+([a-h][1-8][a-h][1-8][qrbn]?))?/);
      const cpM = line.match(/score cp (-?\d+)/);
      const mtM = line.match(/score mate (-?\d+)/);
      const dpM = line.match(/\bdepth (\d+)/);
      const npsM = line.match(/\bnps (\d+)/);
      if (dpM) lastDepth = parseInt(dpM[1], 10);
      if (npsM) lastNps = parseInt(npsM[1], 10);

      if (pv) {
        const mate = mtM ? parseInt(mtM[1], 10) : null;
        const cp = mate !== null ? (mate > 0 ? 10000 - mate : -10000 - mate) : (cpM ? parseInt(cpM[1], 10) : 0);
        pvCandidates[mpv] = { move: pv[1], reply: pv[2] || null, cp, mate };
        if (mpv === 1) predictedReply = pv[2] || null;

        // Progressive live updates: show suggestions immediately once depth >= 6
        const now = Date.now();
        if (lastDepth >= 6 && now - lastLiveRenderTs > 75) {
          lastLiveRenderTs = now;
          const list = Object.keys(pvCandidates).sort((a,b)=>a-b).map(k=>pvCandidates[k]);
          renderAnalysis(list, false);
        }
      }
    } else if (line.startsWith('bestmove')) {
      const list = Object.keys(pvCandidates).sort((a,b)=>a-b).map(k=>pvCandidates[k]);
      pvCandidates = {};
      renderAnalysis(list, true);
    }
  };

  function syncBoardState(force) {
    if (!running) return;
    const board = getBoardElement();
    if (!board) return;

    const newPlayerColor = isBoardFlipped(board) ? 'b' : 'w';
    const orientationChanged = newPlayerColor !== playerColor;
    playerColor = newPlayerColor;

    const ng = getBoardGrid();
    if (!ng) return;
    const np = gridToPlacement(ng);

    if (!force && !orientationChanged && np === lastPlacement) {
      const clkSide = detectActiveClockSide();
      if (clkSide && clkSide !== currentSide) {
        currentSide = clkSide;
        updateTurnBadge(currentSide === playerColor ? 'you' : 'opp');
        pvCandidates = {};
        lastDepth = 0;
        nativeAnalyze(buildFen(ng, currentSide), targetElo, targetDepth, activeStyle, isMaxElo, false);
      }
      return;
    }

    if (np === START_PLACEMENT) {
      castlingState = { K: true, Q: true, k: true, q: true };
      epSquare = '-';
      halfMoveClock = 0;
      fullMoveNumber = 1;
      currentSide = 'w';
    } else {
      const nextSide = resolveTurn(prevGrid, ng, force ? playerColor : (currentSide === 'w' ? 'b' : 'w'));
      if (np !== lastPlacement) {
        updateFenStateFromDiff(prevGrid, ng, nextSide);
      }
      currentSide = nextSide;
    }

    prevGrid = ng;
    lastPlacement = np;
    updateTurnBadge(currentSide === playerColor ? 'you' : 'opp');

    clearTimeout(autoPlayTimer);
    document.getElementById('ep-arrow-svg')?.remove();
    activeArrows.primary = null;
    pvCandidates = {};
    lastDepth = 0;
    lastLiveRenderTs = 0;

    if (currentSide === playerColor) {
      document.getElementById('ep-mv').textContent = 'Analyzing...';
      document.getElementById('ep-strip-mv').textContent = '...';
    } else {
      document.getElementById('ep-mv').textContent = 'Opponent turn';
      document.getElementById('ep-strip-mv').textContent = 'Opp';
      document.getElementById('ep-th').textContent = '';
    }

    nativeAnalyze(buildFen(ng, currentSide), targetElo, targetDepth, activeStyle, isMaxElo, false);
  }

  function scheduleSync() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      clearTimeout(maxWaitTimer);
      maxWaitTimer = null;
      syncBoardState(false);
    }, 30);

    if (!maxWaitTimer) {
      maxWaitTimer = setTimeout(() => {
        clearTimeout(debounceTimer);
        maxWaitTimer = null;
        syncBoardState(false);
      }, 80);
    }
  }

  function startEngineSession() {
    const board = getBoardElement();
    if (!board) return false;
    running = true;
    const btn = document.getElementById('ep-start');
    btn.innerHTML = `${ICON_STOP}<span>Stop Analysis</span>`;
    btn.classList.add('stop');

    playerColor = isBoardFlipped(board) ? 'b' : 'w';
    castlingState = { K: true, Q: true, k: true, q: true };
    epSquare = '-';
    halfMoveClock = 0;
    fullMoveNumber = 1;
    prevGrid = null;
    lastPlacement = '';

    syncBoardState(true);

    boardObserver?.disconnect();
    boardObserver = new MutationObserver(mutations => {
      const onlyOwnOverlay = mutations.every(m => {
        if (m.target && m.target.id === 'ep-arrow-svg') return true;
        if (m.target && m.target.closest && m.target.closest('#ep-arrow-svg')) return true;
        const nodes = [...m.addedNodes, ...m.removedNodes];
        return nodes.length > 0 && nodes.every(n => n.id === 'ep-arrow-svg');
      });
      if (onlyOwnOverlay) return;

      if (activeArrows.primary && !document.getElementById('ep-arrow-svg')) {
        drawArrows(activeArrows.primary, activeArrows.engineTop, activeArrows.threat, activeArrows.flipped);
      }
      scheduleSync();
    });
    boardObserver.observe(board, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });

    clearInterval(pollTimer);
    pollTimer = setInterval(() => syncBoardState(false), 380);
    return true;
  }

  function stopEngineSession() {
    running = false;
    clearTimeout(autoPlayTimer);
    clearTimeout(debounceTimer);
    clearTimeout(maxWaitTimer);
    maxWaitTimer = null;
    clearInterval(pollTimer);
    boardObserver?.disconnect();
    nativeStop();
    document.getElementById('ep-arrow-svg')?.remove();
    activeArrows.primary = null;
    lastDepth = 0;
    updateDiagLine();
    renderCandidateLines([]);
    const btn = document.getElementById('ep-start');
    btn.innerHTML = `${ICON_PLAY}<span>Start Analysis</span>`;
    btn.classList.remove('stop');
    updateTurnBadge('idle');
    document.getElementById('ep-mv').textContent = 'Stopped';
    document.getElementById('ep-strip-mv').textContent = 'Idle';
    document.getElementById('ep-rs').textContent = 'Analysis paused. Tap Start to resume.';
    document.getElementById('ep-th').textContent = '';
    document.getElementById('ep-pill-txt').textContent = 'EvalPulse';
  }

  document.getElementById('ep-start').onclick = () => {
    if (running) stopEngineSession();
    else if (!startEngineSession()) showToast('Open a board on Chess.com first.');
  };

  setInterval(() => {
    if (autoStart && !running && getBoardElement()?.querySelector('.piece')) {
      startEngineSession();
    }
  }, 1200);
})();
