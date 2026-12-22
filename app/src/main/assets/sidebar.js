(function() {
  'use strict';

  if (window.__epV35Injected) return;
  const Core = window.EvalPulseCore;
  if (!Core) return;
  window.__epV35Injected = true;

  // =========================================================================
  // Platform Detection & Multi-Site Board Adapters
  // =========================================================================
  const HOST = (window.location.hostname || '').toLowerCase();

  function detectSite() {
    if (HOST.includes('chess.com')) return 'chess.com';
    if (HOST.includes('lichess.org')) return 'lichess.org';
    if (HOST.includes('taketaketake.com')) return 'taketaketake.com';
    return 'generic';
  }

  const SITE = detectSite();
  const STORE = 'evalpulse_v35_cfg';
  const LEGACY_STORES = ['evalpulse_v311_overlay_cfg', 'evalpulse_v27_cfg', 'evalpulse_v26_cfg'];

  function loadRawConfig() {
    try {
      let raw = localStorage.getItem(STORE);
      if (!raw) {
        for (const k of LEGACY_STORES) {
          raw = localStorage.getItem(k);
          if (raw) break;
        }
      }
      return JSON.parse(raw || '{}');
    } catch {
      return {};
    }
  }

  let settings = Core.validateSettings(loadRawConfig());
  let sidebarOpen = false;

  // Runtime session state
  let running = false;
  let playerColor = 'w';
  let currentSide = 'w';
  let prevGrid = null;
  let lastPlacement = '';
  let fenState = Core.createInitialFenState();
  let lastCandidates = [];
  let pvCandidates = {};
  let predictedReply = null;
  let lastThreatMove = null;
  let activeArrows = { primary: null, engineTop: null, threat: null, flipped: false };
  let currentRequestId = 0;
  let lastLiveRenderTs = 0;
  let lastDepth = 0;
  let lastNps = 0;

  let boardObserver = null;
  let resizeObserver = null;
  let observedBoard = null;
  let debounceTimer = null;
  let maxWaitTimer = null;
  let pollTimer = null;
  let autoStartTimer = null;
  let toastTimer = null;
  let themeMq = null;

  function saveSettings() {
    try {
      localStorage.setItem(STORE, JSON.stringify({
        elo: settings.elo,
        isMaxElo: settings.isMaxElo,
        depth: settings.depth,
        threads: settings.threads,
        hash: settings.hash,
        multiPv: settings.multiPv,
        style: settings.style,
        theme: settings.theme,
        activeTab: settings.activeTab,
        showThreat: settings.showThreat,
        showEngineLine: settings.showEngineLine,
        autoStart: settings.autoStart
      }));
    } catch {}
  }

  // =========================================================================
  // Native Bridge Helpers (shared lazy Stockfish 19 process in MainActivity)
  // =========================================================================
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

  function nativeAnalyze(fen) {
    try {
      if (hasNativeBridge() && window.NativeStockfish.analyze) {
        const ret = window.NativeStockfish.analyze(
          fen,
          settings.isMaxElo ? 3200 : settings.elo,
          settings.depth,
          settings.multiPv,
          settings.threads,
          settings.hash,
          settings.isMaxElo
        );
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

  // =========================================================================
  // Board Adapters (Chess.com, Lichess, TakeTakeTake)
  // =========================================================================
  function parseTranslatePx(transformStr) {
    if (!transformStr || transformStr === 'none') return null;
    const m3d = transformStr.match(/matrix3d\(([^)]+)\)/);
    if (m3d) {
      const vals = m3d[1].split(',').map(Number);
      if (vals.length >= 16 && Number.isFinite(vals[12]) && Number.isFinite(vals[13])) {
        return { x: vals[12], y: vals[13] };
      }
    }
    const m2d = transformStr.match(/matrix\(([^)]+)\)/);
    if (m2d) {
      const vals = m2d[1].split(',').map(Number);
      if (vals.length >= 6 && Number.isFinite(vals[4]) && Number.isFinite(vals[5])) {
        return { x: vals[4], y: vals[5] };
      }
    }
    const mt = transformStr.match(/translate(?:3d)?\(\s*(-?[\d.]+)(px|%)\s*,\s*(-?[\d.]+)(px|%)/i);
    if (mt) {
      return {
        x: parseFloat(mt[1]),
        y: parseFloat(mt[3]),
        unit: mt[2].toLowerCase()
      };
    }
    return null;
  }

  function isReddishColor(colorStr) {
    if (!colorStr) return false;
    const m = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!m) return false;
    const r = parseInt(m[1], 10);
    const g = parseInt(m[2], 10);
    const b = parseInt(m[3], 10);
    return r > 170 && r > g + 55 && r > b + 55;
  }

  function validateGrid(grid) {
    let wk = 0;
    let bk = 0;
    let total = 0;
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const ch = grid[r][f];
        if (!ch) continue;
        total++;
        if (ch === 'K') wk++;
        if (ch === 'k') bk++;
      }
    }
    return (wk === 1 && bk === 1 && total >= 2) ? grid : null;
  }

  function pieceLetterFromClassOrData(el) {
    const cls = el.classList;
    if (cls) {
      for (const c of cls) {
        if (c.length === 2 && (c[0] === 'w' || c[0] === 'b') && 'prnbqk'.includes(c[1])) {
          return c[0] === 'b' ? c[1] : c[1].toUpperCase();
        }
      }
      const isWhite = cls.contains('white');
      const isBlack = cls.contains('black');
      if (isWhite || isBlack) {
        const map = { pawn: 'p', rook: 'r', knight: 'n', bishop: 'b', queen: 'q', king: 'k' };
        for (const [word, ch] of Object.entries(map)) {
          if (cls.contains(word)) return isWhite ? ch.toUpperCase() : ch;
        }
      }
    }
    const dp = (el.getAttribute && (el.getAttribute('data-piece') || el.getAttribute('data-role'))) || '';
    if (dp) {
      const m = dp.match(/^([wb])([prnbqk])$/i);
      if (m) return m[1].toLowerCase() === 'b' ? m[2].toLowerCase() : m[2].toUpperCase();
    }
    const alt = (el.getAttribute && el.getAttribute('alt')) || '';
    if (alt) {
      const m = alt.match(/\b(white|black)\s+(pawn|rook|knight|bishop|queen|king)\b/i);
      if (m) {
        const map = { pawn: 'p', rook: 'r', knight: 'n', bishop: 'b', queen: 'q', king: 'k' };
        const ch = map[m[2].toLowerCase()];
        return m[1].toLowerCase() === 'white' ? ch.toUpperCase() : ch;
      }
    }
    return null;
  }

  function squareToFileRank(sqStr) {
    if (!sqStr) return null;
    const num = sqStr.match(/^([1-8])([1-8])$/);
    if (num) return { f: parseInt(num[1], 10) - 1, r: parseInt(num[2], 10) - 1 };
    const alg = sqStr.match(/^([a-h])([1-8])$/i);
    if (alg) return { f: alg[1].toLowerCase().charCodeAt(0) - 97, r: parseInt(alg[2], 10) - 1 };
    return null;
  }

  // --- Chess.com Adapter ---
  const ChessComAdapter = {
    name: 'Chess.com',
    getBoard() {
      return document.querySelector('wc-chess-board');
    },
    isFlipped(board) {
      return Boolean(board && board.classList.contains('flipped'));
    },
    getGrid(board) {
      if (!board || board.querySelector('.dragging')) return null;
      const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
      for (const p of board.querySelectorAll('.piece')) {
        let type = null;
        let sq = null;
        for (const c of p.classList) {
          if (c.length === 2 && (c[0] === 'w' || c[0] === 'b') && 'prnbqk'.includes(c[1])) type = c;
          else if (c.startsWith('square-')) sq = c.slice(7);
        }
        if (!type || !sq) continue;
        const fr = squareToFileRank(sq);
        if (!fr) continue;
        grid[7 - fr.r][fr.f] = type[0] === 'b' ? type[1] : type[1].toUpperCase();
      }
      return validateGrid(grid);
    },
    detectTurnFromHighlights(board, grid) {
      const sides = [];
      for (const hl of board.querySelectorAll('.highlight')) {
        if (hl.classList.contains('selected') || hl.classList.contains('premove')) continue;
        const clsStr = typeof hl.className === 'string' ? hl.className : '';
        if (/premove|arrow|selected/i.test(clsStr)) continue;
        if (isReddishColor(window.getComputedStyle(hl).backgroundColor)) continue;
        let sq = null;
        for (const c of hl.classList) {
          if (c.startsWith('square-')) { sq = c.slice(7); break; }
        }
        const fr = squareToFileRank(sq);
        if (!fr) continue;
        const pc = grid[7 - fr.r][fr.f];
        if (pc) sides.push(pc === pc.toUpperCase() ? 'w' : 'b');
      }
      const unique = [...new Set(sides)];
      return unique.length === 1 ? (unique[0] === 'w' ? 'b' : 'w') : null;
    },
    detectActiveClockSide(pColor) {
      const ccBottom = document.querySelector('.clock-player-component.player-bottom.clock-player-turn, .clock-bottom.clock-player-turn');
      const ccTop = document.querySelector('.clock-player-component.player-top.clock-player-turn, .clock-top.clock-player-turn');
      if (ccBottom && !ccTop) return pColor;
      if (ccTop && !ccBottom) return pColor === 'w' ? 'b' : 'w';
      return null;
    }
  };

  // --- Lichess Adapter ---
  const LichessAdapter = {
    name: 'Lichess',
    getBoard() {
      return document.querySelector('cg-board');
    },
    isFlipped(board) {
      const wrap = board && (board.closest('.cg-wrap') || board.closest('cg-container') || board.parentElement);
      return Boolean(wrap && wrap.classList.contains('orientation-black'));
    },
    getGrid(board) {
      if (!board) return null;
      const rect = board.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return null;
      const flipped = this.isFlipped(board);
      const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
      const sqW = rect.width / 8;
      const sqH = rect.height / 8;

      for (const p of board.querySelectorAll('piece')) {
        if (p.classList.contains('ghost') || p.classList.contains('dragging')) return null;
        const ch = pieceLetterFromClassOrData(p);
        if (!ch) continue;
        const tr = parseTranslatePx(window.getComputedStyle(p).transform || p.style.transform);
        if (!tr) continue;
        let col;
        let rowFromTop;
        if (tr.unit === '%') {
          col = Math.round(tr.x / 100);
          rowFromTop = Math.round(tr.y / 100);
        } else {
          col = Math.round(tr.x / sqW);
          rowFromTop = Math.round(tr.y / sqH);
        }
        if (col < 0 || col > 7 || rowFromTop < 0 || rowFromTop > 7) continue;
        const file = flipped ? 7 - col : col;
        const rank = flipped ? rowFromTop : 7 - rowFromTop;
        grid[7 - rank][file] = ch;
      }
      return validateGrid(grid);
    },
    detectTurnFromHighlights(board, grid) {
      const rect = board.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return null;
      const flipped = this.isFlipped(board);
      const sqW = rect.width / 8;
      const sqH = rect.height / 8;
      const sides = [];
      for (const sqEl of board.querySelectorAll('square.last-move')) {
        const tr = parseTranslatePx(window.getComputedStyle(sqEl).transform || sqEl.style.transform);
        if (!tr) continue;
        const col = tr.unit === '%' ? Math.round(tr.x / 100) : Math.round(tr.x / sqW);
        const rowFromTop = tr.unit === '%' ? Math.round(tr.y / 100) : Math.round(tr.y / sqH);
        if (col < 0 || col > 7 || rowFromTop < 0 || rowFromTop > 7) continue;
        const file = flipped ? 7 - col : col;
        const rank = flipped ? rowFromTop : 7 - rowFromTop;
        const pc = grid[7 - rank][file];
        if (pc) sides.push(pc === pc.toUpperCase() ? 'w' : 'b');
      }
      const unique = [...new Set(sides)];
      return unique.length === 1 ? (unique[0] === 'w' ? 'b' : 'w') : null;
    },
    detectActiveClockSide(pColor) {
      const bot = document.querySelector('.rclock-bottom.running, .rclock-bottom.rclock-turn');
      const top = document.querySelector('.rclock-top.running, .rclock-top.rclock-turn');
      if (bot && !top) return pColor;
      if (top && !bot) return pColor === 'w' ? 'b' : 'w';
      return null;
    }
  };

  // --- TakeTakeTake / Generic Multi-Strategy Adapter ---
  const TakeTakeTakeAdapter = {
    name: 'TakeTakeTake',
    getBoard() {
      return document.querySelector('wc-chess-board') ||
             document.querySelector('cg-board') ||
             document.querySelector('[data-board]') ||
             document.querySelector('[class*="chessboard"]') ||
             document.querySelector('[class*="chess-board"]');
    },
    isFlipped(board) {
      if (!board) return false;
      if (board.classList.contains('flipped') || board.classList.contains('orientation-black')) return true;
      const wrap = board.closest('[data-orientation], .cg-wrap, .board-layout-main');
      if (wrap) {
        if (wrap.classList.contains('orientation-black') || wrap.classList.contains('flipped')) return true;
        if ((wrap.getAttribute('data-orientation') || '').toLowerCase() === 'black') return true;
      }
      return false;
    },
    getGrid(board) {
      if (!board) return null;
      if (board.tagName.toLowerCase() === 'wc-chess-board') return ChessComAdapter.getGrid(board);
      if (board.tagName.toLowerCase() === 'cg-board') return LichessAdapter.getGrid(board);

      const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
      const rect = board.getBoundingClientRect();
      const flipped = this.isFlipped(board);
      const candidates = board.querySelectorAll('[data-piece], .piece, piece, img[alt]');

      for (const el of candidates) {
        const ch = pieceLetterFromClassOrData(el);
        if (!ch) continue;
        let fr = null;
        const dataSq = el.getAttribute('data-square') ||
                       el.closest('[data-square]')?.getAttribute('data-square');
        if (dataSq) fr = squareToFileRank(dataSq);
        if (!fr && el.classList) {
          for (const c of el.classList) {
            if (c.startsWith('square-')) { fr = squareToFileRank(c.slice(7)); break; }
          }
        }
        if (!fr && rect.width >= 40 && rect.height >= 40) {
          const er = el.getBoundingClientRect();
          const cx = (er.left + er.width / 2) - rect.left;
          const cy = (er.top + er.height / 2) - rect.top;
          const col = Math.floor(cx / (rect.width / 8));
          const rowFromTop = Math.floor(cy / (rect.height / 8));
          if (col >= 0 && col < 8 && rowFromTop >= 0 && rowFromTop < 8) {
            fr = {
              f: flipped ? 7 - col : col,
              r: flipped ? rowFromTop : 7 - rowFromTop
            };
          }
        }
        if (!fr) continue;
        grid[7 - fr.r][fr.f] = ch;
      }
      return validateGrid(grid);
    },
    detectTurnFromHighlights(board, grid) {
      if (board.tagName.toLowerCase() === 'wc-chess-board') return ChessComAdapter.detectTurnFromHighlights(board, grid);
      if (board.tagName.toLowerCase() === 'cg-board') return LichessAdapter.detectTurnFromHighlights(board, grid);
      return null;
    },
    detectActiveClockSide(pColor) {
      return ChessComAdapter.detectActiveClockSide(pColor) || LichessAdapter.detectActiveClockSide(pColor);
    }
  };

  const ADAPTER = SITE === 'chess.com'
    ? ChessComAdapter
    : SITE === 'lichess.org'
      ? LichessAdapter
      : TakeTakeTakeAdapter;

  // =========================================================================
  // Styles (v3.3 Sidebar Aesthetic + Light/Dark Themes + Subtle Animations)
  // =========================================================================
  const css = document.createElement('style');
  css.id = 'ep-v35-style';
  css.textContent = `
    .ep-root, .ep-root * {
      box-sizing: border-box;
      -webkit-tap-highlight-color: transparent;
    }

    .ep-root {
      --ep-bg: #131A26;
      --ep-bar: #101622;
      --ep-card: #1c2536;
      --ep-card-hover: #243047;
      --ep-border: rgba(103, 232, 249, 0.14);
      --ep-border-strong: rgba(103, 232, 249, 0.32);
      --ep-cyan: #22d3ee;
      --ep-cyan-soft: rgba(34, 211, 238, 0.14);
      --ep-mint: #10b981;
      --ep-mint-soft: rgba(16, 185, 129, 0.14);
      --ep-rose: #fb7185;
      --ep-rose-soft: rgba(251, 113, 133, 0.14);
      --ep-amber: #fbbf24;
      --ep-amber-soft: rgba(251, 191, 36, 0.14);
      --ep-text: #f1f5f9;
      --ep-sec: #cbd5e1;
      --ep-muted: #94a3b8;
      --ep-scrim: rgba(5, 8, 14, 0.50);
      --ep-shadow: -12px 0 36px rgba(0, 0, 0, 0.55);
      --ep-font: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', system-ui, sans-serif;
      --ep-mono: ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace;
      font-family: var(--ep-font);
      color: var(--ep-text);
    }

    .ep-root.ep-theme-light {
      --ep-bg: #f4f7fb;
      --ep-bar: #ffffff;
      --ep-card: #eef3f9;
      --ep-card-hover: #e2eaf4;
      --ep-border: rgba(15, 23, 42, 0.12);
      --ep-border-strong: rgba(8, 145, 178, 0.38);
      --ep-cyan: #0891b2;
      --ep-cyan-soft: rgba(8, 145, 178, 0.12);
      --ep-mint: #059669;
      --ep-mint-soft: rgba(5, 150, 105, 0.12);
      --ep-rose: #e11d48;
      --ep-rose-soft: rgba(225, 29, 72, 0.11);
      --ep-amber: #d97706;
      --ep-amber-soft: rgba(217, 119, 6, 0.12);
      --ep-text: #0f172a;
      --ep-sec: #334155;
      --ep-muted: #64748b;
      --ep-scrim: rgba(15, 23, 42, 0.32);
      --ep-shadow: -10px 0 28px rgba(15, 23, 42, 0.18);
    }

    /* Non-obstructive docked edge toggle button */
    .ep-edge-btn {
      position: fixed;
      right: 0;
      top: 50%;
      transform: translateY(-50%);
      z-index: 999990;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 10px 8px 10px 10px;
      border: 1px solid var(--ep-border-strong);
      border-right: none;
      border-radius: 12px 0 0 12px;
      background: var(--ep-bar);
      color: var(--ep-text);
      font-family: var(--ep-font);
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: -4px 4px 18px rgba(0, 0, 0, 0.35);
      transition: transform 0.18s ease, background 0.18s ease, opacity 0.18s ease;
    }
    .ep-edge-btn:hover { background: var(--ep-card); }
    .ep-edge-btn:active { transform: translateY(-50%) scale(0.96); }
    .ep-edge-btn.hidden { opacity: 0; pointer-events: none; transform: translate(100%, -50%); }

    .ep-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--ep-muted);
      flex-shrink: 0;
      transition: background 0.2s ease, box-shadow 0.2s ease;
    }
    .ep-dot.you {
      background: var(--ep-mint);
      box-shadow: 0 0 8px var(--ep-mint);
    }
    .ep-dot.opp {
      background: var(--ep-rose);
      box-shadow: 0 0 8px var(--ep-rose);
    }
    .ep-dot.pulse {
      animation: epPulse 1.3s ease-in-out infinite;
    }
    @keyframes epPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.82); }
    }

    /* Scrim + Right-Hand Sidebar Drawer (v3.3 layout) */
    .ep-scrim {
      position: fixed;
      inset: 0;
      background: var(--ep-scrim);
      z-index: 999991;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.22s ease;
    }
    .ep-scrim.open { opacity: 1; pointer-events: auto; }

    .ep-sidebar {
      position: fixed;
      top: 0;
      right: 0;
      bottom: 0;
      width: min(332px, 88vw);
      background: var(--ep-bar);
      border-left: 1px solid var(--ep-border-strong);
      z-index: 999992;
      display: flex;
      flex-direction: column;
      transform: translateX(100%);
      transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), background 0.2s ease;
      box-shadow: var(--ep-shadow);
      user-select: none;
      -webkit-user-select: none;
    }
    .ep-sidebar.open { transform: translateX(0); }

    .ep-sb-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 11px 12px;
      border-bottom: 1px solid var(--ep-border);
      flex-shrink: 0;
    }
    .ep-brand {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 13.5px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--ep-text);
    }
    .ep-brand-acc { color: var(--ep-cyan); }
    .ep-ver {
      font-family: var(--ep-mono);
      font-size: 9.5px;
      font-weight: 700;
      padding: 2px 5px;
      border-radius: 5px;
      background: var(--ep-cyan-soft);
      color: var(--ep-cyan);
    }
    .ep-hdr-actions { display: flex; align-items: center; gap: 4px; }
    .ep-icon-btn {
      width: 28px;
      height: 28px;
      border: 1px solid transparent;
      border-radius: 7px;
      background: transparent;
      color: var(--ep-muted);
      font-size: 15px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .ep-icon-btn:hover { background: var(--ep-card); color: var(--ep-text); }

    .ep-sb-tabs {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 3px;
      padding: 7px 10px;
      border-bottom: 1px solid var(--ep-border);
      flex-shrink: 0;
    }
    .ep-sb-tab {
      border: none;
      background: transparent;
      color: var(--ep-muted);
      font-family: var(--ep-font);
      font-size: 11px;
      font-weight: 700;
      padding: 6px 4px;
      border-radius: 7px;
      cursor: pointer;
      transition: background 0.16s ease, color 0.16s ease;
    }
    .ep-sb-tab:hover { color: var(--ep-text); background: var(--ep-card); }
    .ep-sb-tab.act { background: var(--ep-card); color: var(--ep-cyan); }

    .ep-sb-body {
      flex: 1;
      overflow-y: auto;
      padding: 11px 12px 22px;
    }
    .ep-sb-pane { display: none; }
    .ep-sb-pane.act {
      display: block;
      animation: epFadeIn 0.18s ease;
    }
    @keyframes epFadeIn {
      from { opacity: 0; transform: translateY(3px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .ep-toast {
      display: none;
      margin-bottom: 8px;
      padding: 7px 9px;
      border-radius: 8px;
      background: var(--ep-rose-soft);
      border: 1px solid rgba(251, 113, 133, 0.35);
      color: var(--ep-rose);
      font-size: 11px;
      font-weight: 600;
    }
    .ep-toast.vis { display: block; }

    .ep-action-row {
      display: flex;
      align-items: center;
      gap: 7px;
      margin-bottom: 10px;
    }
    .ep-cta {
      flex: 1;
      height: 36px;
      border: none;
      border-radius: 9px;
      background: var(--ep-cyan);
      color: #0b111a;
      font-family: var(--ep-font);
      font-size: 12px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      cursor: pointer;
      transition: transform 0.12s ease, opacity 0.15s ease, background 0.15s ease;
    }
    .ep-root.ep-theme-light .ep-cta { color: #ffffff; }
    .ep-cta:active { transform: scale(0.97); }
    .ep-cta.stop {
      background: var(--ep-rose-soft);
      color: var(--ep-rose);
      border: 1px solid rgba(251, 113, 133, 0.35);
    }

    .ep-turn-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 0 9px;
      height: 36px;
      border-radius: 9px;
      background: var(--ep-card);
      border: 1px solid var(--ep-border);
      font-size: 11px;
      font-weight: 700;
      color: var(--ep-muted);
      white-space: nowrap;
    }
    .ep-turn-badge.you { color: var(--ep-mint); border-color: rgba(16, 185, 129, 0.35); }
    .ep-turn-badge.opp { color: var(--ep-rose); border-color: rgba(251, 113, 133, 0.35); }

    .ep-card {
      background: var(--ep-card);
      border: 1px solid var(--ep-border);
      border-radius: 10px;
      padding: 10px 11px;
      margin-bottom: 9px;
    }
    .ep-out-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }
    .ep-mv-wrap { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .ep-mv {
      font-family: var(--ep-mono);
      font-size: 14.5px;
      font-weight: 700;
      color: var(--ep-text);
    }
    .ep-promo-pill {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 2px 6px;
      border-radius: 6px;
      font-family: var(--ep-mono);
      font-size: 10.5px;
      font-weight: 800;
      background: var(--ep-amber-soft);
      color: var(--ep-amber);
      border: 1px solid rgba(251, 191, 36, 0.35);
    }
    .ep-ev {
      font-family: var(--ep-mono);
      font-size: 12px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 6px;
      background: var(--ep-cyan-soft);
      color: var(--ep-cyan);
      font-variant-numeric: tabular-nums;
    }
    .ep-ev.pos { background: var(--ep-mint-soft); color: var(--ep-mint); }
    .ep-ev.neg { background: var(--ep-rose-soft); color: var(--ep-rose); }

    .ep-eval-track {
      width: 100%;
      height: 5px;
      border-radius: 3px;
      background: rgba(0, 0, 0, 0.25);
      overflow: hidden;
      margin-bottom: 7px;
    }
    .ep-root.ep-theme-light .ep-eval-track { background: rgba(15, 23, 42, 0.12); }
    .ep-eval-fill {
      height: 100%;
      width: 50%;
      background: var(--ep-cyan);
      transition: width 0.22s ease, background 0.22s ease;
    }

    .ep-rs { font-size: 11.5px; color: var(--ep-sec); margin-bottom: 4px; }
    .ep-meta-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10.5px;
      min-height: 1.25em;
    }
    .ep-th { color: var(--ep-rose); font-weight: 600; font-family: var(--ep-mono); }
    .ep-diag { color: var(--ep-muted); font-family: var(--ep-mono); }

    .ep-lines {
      display: none;
      flex-direction: column;
      gap: 4px;
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--ep-border);
    }
    .ep-lines.vis { display: flex; }
    .ep-line-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 7px;
      border-radius: 6px;
      background: var(--ep-bg);
      font-family: var(--ep-mono);
      font-size: 11px;
      color: var(--ep-sec);
    }
    .ep-line-ev { color: var(--ep-cyan); font-weight: 700; }

    /* Directly editable numerical inputs (no sliders) */
    .ep-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px; }
    .ep-field {
      background: var(--ep-card);
      border: 1px solid var(--ep-border);
      border-radius: 9px;
      padding: 8px 9px;
      margin-bottom: 8px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .ep-grid-2 .ep-field { margin-bottom: 0; }
    .ep-lbl {
      font-size: 10px;
      font-weight: 700;
      color: var(--ep-muted);
      text-transform: uppercase;
      letter-spacing: 0.04em;
      display: flex;
      justify-content: space-between;
    }
    .ep-lbl b { color: var(--ep-cyan); font-family: var(--ep-mono); text-transform: none; }
    .ep-inp, .ep-sel {
      width: 100%;
      background: var(--ep-bg);
      color: var(--ep-text);
      border: 1px solid var(--ep-border);
      border-radius: 6px;
      padding: 6px 8px;
      font-family: var(--ep-mono);
      font-size: 12.5px;
      font-weight: 700;
      outline: none;
      transition: border-color 0.15s ease;
    }
    .ep-inp:focus, .ep-sel:focus { border-color: var(--ep-cyan); }
    .ep-inp.invalid { border-color: var(--ep-rose); }
    .ep-err {
      font-size: 10px;
      color: var(--ep-rose);
      min-height: 0;
      line-height: 1.25;
    }

    .ep-toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: var(--ep-card);
      border: 1px solid var(--ep-border);
      border-radius: 9px;
      padding: 8px 10px;
      margin-bottom: 8px;
      font-size: 11.5px;
      color: var(--ep-text);
      cursor: pointer;
    }
    .ep-toggle-row input {
      accent-color: #22d3ee;
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }

    /* Personality Selection Cards */
    .ep-style-grid {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ep-style-card {
      width: 100%;
      text-align: left;
      background: var(--ep-card);
      border: 1px solid var(--ep-border);
      border-radius: 9px;
      padding: 8px 10px;
      color: var(--ep-text);
      cursor: pointer;
      transition: border-color 0.15s ease, background 0.15s ease, transform 0.12s ease;
    }
    .ep-style-card:hover { background: var(--ep-card-hover); }
    .ep-style-card:active { transform: scale(0.985); }
    .ep-style-card.act {
      border-color: var(--ep-cyan);
      background: var(--ep-cyan-soft);
    }
    .ep-style-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 2px;
    }
    .ep-style-name { font-size: 12px; font-weight: 700; }
    .ep-style-tag {
      font-size: 9.5px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 5px;
      background: var(--ep-bg);
      color: var(--ep-muted);
      font-family: var(--ep-mono);
    }
    .ep-style-card.act .ep-style-tag {
      background: var(--ep-cyan);
      color: #0b111a;
    }
    .ep-root.ep-theme-light .ep-style-card.act .ep-style-tag { color: #ffffff; }
    .ep-style-desc { font-size: 10.5px; color: var(--ep-sec); line-height: 1.3; }

    .ep-about-sec {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ep-cyan);
      margin: 10px 0 5px;
    }
    .ep-about-sec:first-child { margin-top: 0; }
    .ep-about-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 11px;
      color: var(--ep-sec);
    }
    .ep-swatch {
      display: inline-block;
      width: 12px;
      height: 3px;
      border-radius: 2px;
      vertical-align: middle;
      margin-right: 6px;
    }
    .ep-sb-ftr {
      padding: 8px 12px;
      border-top: 1px solid var(--ep-border);
      font-size: 10px;
      color: var(--ep-muted);
      display: flex;
      justify-content: space-between;
      flex-shrink: 0;
    }

    #ep-arrow-svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none !important;
      z-index: 103;
    }

    @media (prefers-reduced-motion: reduce) {
      .ep-sidebar, .ep-scrim, .ep-edge-btn, .ep-eval-fill, .ep-sb-pane.act {
        transition: none !important;
        animation: none !important;
      }
      .ep-dot.pulse { animation: none !important; }
    }
  `;
  document.head.appendChild(css);

  // =========================================================================
  // DOM Construction
  // =========================================================================
  const ICON_PLAY = `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
  const ICON_STOP = `<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`;

  const root = document.createElement('div');
  root.className = 'ep-root';
  root.id = 'ep-v35-root';

  function buildStyleCardsHtml() {
    return Core.PERSONALITIES.map(p => `
      <button type="button" class="ep-style-card${settings.style === p.id ? ' act' : ''}" data-style="${p.id}">
        <div class="ep-style-top">
          <span class="ep-style-name">${p.name}</span>
          <span class="ep-style-tag">${settings.style === p.id ? 'Selected' : p.tag}</span>
        </div>
        <div class="ep-style-desc">${p.desc}</div>
      </button>
    `).join('');
  }

  root.innerHTML = `
    <button type="button" class="ep-edge-btn" id="ep-edge-btn" aria-label="Open EvalPulse Sidebar">
      <span class="ep-dot" id="ep-edge-dot"></span>
      <span>EP</span>
    </button>

    <div class="ep-scrim" id="ep-scrim"></div>

    <aside class="ep-sidebar" id="ep-sidebar" role="complementary" aria-label="EvalPulse Sidebar">
      <div class="ep-sb-hdr">
        <div class="ep-brand">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
            <path d="M2 13h4l2-5 3 10 3-13 2 8h6" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ep-cyan)"/>
          </svg>
          <span>Eval<span class="ep-brand-acc">Pulse</span></span>
          <span class="ep-ver">v3.5</span>
        </div>
        <div class="ep-hdr-actions">
          <button type="button" class="ep-icon-btn" id="ep-theme-btn" title="Toggle theme" aria-label="Toggle theme">◐</button>
          <button type="button" class="ep-icon-btn" id="ep-close-btn" title="Close sidebar" aria-label="Close sidebar">×</button>
        </div>
      </div>

      <div class="ep-sb-tabs">
        <button type="button" class="ep-sb-tab" data-t="analyze">Analyze</button>
        <button type="button" class="ep-sb-tab" data-t="engine">Engine</button>
        <button type="button" class="ep-sb-tab" data-t="style">Style</button>
        <button type="button" class="ep-sb-tab" data-t="about">About</button>
      </div>

      <div class="ep-sb-body">
        <!-- Analyze Tab -->
        <div class="ep-sb-pane" id="ep-pane-analyze">
          <div class="ep-toast" id="ep-toast"></div>
          <div class="ep-action-row">
            <button type="button" class="ep-cta" id="ep-start">${ICON_PLAY}<span>Start Analysis</span></button>
            <div class="ep-turn-badge" id="ep-turn">
              <span class="ep-dot" id="ep-turn-dot"></span>
              <span id="ep-turn-txt">Idle</span>
            </div>
          </div>

          <div class="ep-card">
            <div class="ep-out-top">
              <div class="ep-mv-wrap">
                <span class="ep-mv" id="ep-mv">Ready</span>
                <span class="ep-promo-pill" id="ep-promo-pill" style="display:none;"></span>
              </div>
              <span class="ep-ev" id="ep-ev">0.0</span>
            </div>
            <div class="ep-eval-track"><div class="ep-eval-fill" id="ep-eval-fill"></div></div>
            <div class="ep-rs" id="ep-rs">Open a board on ${ADAPTER.name} to begin.</div>
            <div class="ep-meta-row">
              <div class="ep-th" id="ep-th"></div>
              <div class="ep-diag" id="ep-diag"></div>
            </div>
            <div class="ep-lines" id="ep-lines"></div>
          </div>

          <div class="ep-card" style="display:flex;justify-content:space-between;align-items:center;font-size:11px;">
            <span style="color:var(--ep-muted);">Active Style</span>
            <strong id="ep-active-style-lbl" style="color:var(--ep-cyan);">Engine Best</strong>
          </div>
          <div class="ep-card" style="display:flex;justify-content:space-between;align-items:center;font-size:11px;">
            <span style="color:var(--ep-muted);">Target</span>
            <span id="ep-active-target-lbl" style="font-family:var(--ep-mono);font-weight:700;">1600 Elo · d14</span>
          </div>
        </div>

        <!-- Engine Tab (Numerical Inputs — No Sliders) -->
        <div class="ep-sb-pane" id="ep-pane-engine">
          <div class="ep-grid-2">
            <div class="ep-field">
              <label class="ep-lbl" for="ep-elo">Elo <b id="ep-elo-tag">3200=Max</b></label>
              <input type="number" inputmode="numeric" class="ep-inp" id="ep-elo"
                     min="${Core.LIMITS.elo.min}" max="${Core.LIMITS.elo.max}" value="${settings.elo}">
              <div class="ep-err" id="ep-elo-err"></div>
            </div>
            <div class="ep-field">
              <label class="ep-lbl" for="ep-dep">Depth <b>${Core.LIMITS.depth.min}–${Core.LIMITS.depth.max}</b></label>
              <input type="number" inputmode="numeric" class="ep-inp" id="ep-dep"
                     min="${Core.LIMITS.depth.min}" max="${Core.LIMITS.depth.max}" value="${settings.depth}">
              <div class="ep-err" id="ep-dep-err"></div>
            </div>
          </div>

          <div class="ep-grid-2">
            <div class="ep-field">
              <label class="ep-lbl" for="ep-threads">Threads</label>
              <select class="ep-sel" id="ep-threads">
                <option value="1" ${settings.threads === 1 ? 'selected' : ''}>1 Thread</option>
                <option value="2" ${settings.threads === 2 ? 'selected' : ''}>2 Threads</option>
                <option value="3" ${settings.threads === 3 ? 'selected' : ''}>3 Threads</option>
                <option value="4" ${settings.threads === 4 ? 'selected' : ''}>4 Threads</option>
              </select>
            </div>
            <div class="ep-field">
              <label class="ep-lbl" for="ep-hash">Hash (MB)</label>
              <input type="number" inputmode="numeric" class="ep-inp" id="ep-hash"
                     min="${Core.LIMITS.hash.min}" max="${Core.LIMITS.hash.max}" value="${settings.hash}">
              <div class="ep-err" id="ep-hash-err"></div>
            </div>
          </div>

          <div class="ep-field">
            <label class="ep-lbl" for="ep-multipv">Candidate Lines (MultiPV) <b>${Core.LIMITS.multiPv.min}–${Core.LIMITS.multiPv.max}</b></label>
            <input type="number" inputmode="numeric" class="ep-inp" id="ep-multipv"
                   min="${Core.LIMITS.multiPv.min}" max="${Core.LIMITS.multiPv.max}" value="${settings.multiPv}">
            <div class="ep-err" id="ep-multipv-err"></div>
          </div>

          <div class="ep-field">
            <label class="ep-lbl" for="ep-theme-sel">Theme</label>
            <select class="ep-sel" id="ep-theme-sel">
              <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Dark</option>
              <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Light</option>
              <option value="auto" ${settings.theme === 'auto' ? 'selected' : ''}>System Auto</option>
            </select>
          </div>

          <label class="ep-toggle-row">
            <span>Auto-Start on Board Detected</span>
            <input type="checkbox" id="ep-autostart" ${settings.autoStart ? 'checked' : ''}>
          </label>
          <label class="ep-toggle-row">
            <span>Opponent Threat Arrow</span>
            <input type="checkbox" id="ep-showthr" ${settings.showThreat ? 'checked' : ''}>
          </label>
          <label class="ep-toggle-row">
            <span>Show Engine #1 Alt Arrow</span>
            <input type="checkbox" id="ep-showeng" ${settings.showEngineLine ? 'checked' : ''}>
          </label>
        </div>

        <!-- Style Tab (Personality Selection Cards) -->
        <div class="ep-sb-pane" id="ep-pane-style">
          <div class="ep-style-grid" id="ep-style-grid">
            ${buildStyleCardsHtml()}
          </div>
        </div>

        <!-- About Tab -->
        <div class="ep-sb-pane" id="ep-pane-about">
          <div class="ep-about-sec">EvalPulse v3.5</div>
          <div class="ep-rs" style="margin-bottom:8px;">
            Unified ARM64 Stockfish 19 sidebar for Chess.com, Lichess, and TakeTakeTake. No autoplay, no Review mode, and no human-mimicking timing or blunder simulation.
          </div>

          <div class="ep-about-sec">Arrow Legend</div>
          <ul class="ep-about-list">
            <li><span class="ep-swatch" style="background:#22d3ee;"></span><b>Cyan:</b> Recommended move for selected style</li>
            <li><span class="ep-swatch" style="background:#10b981;"></span><b>Emerald:</b> Stockfish #1 engine line</li>
            <li><span class="ep-swatch" style="background:#fb7185;"></span><b>Rose dashed:</b> Opponent threat / reply (visible on both turns)</li>
            <li><span class="ep-promo-pill" style="padding:1px 4px;font-size:9px;margin-right:4px;">=N</span><b>Badge:</b> Explicit promotion piece (Q, R, B, N)</li>
          </ul>

          <div class="ep-about-sec">Detected Platform</div>
          <div class="ep-rs">${ADAPTER.name} (${HOST || 'local'})</div>
        </div>
      </div>

      <div class="ep-sb-ftr">
        <span>${ADAPTER.name} · Stockfish 19</span>
        <span>v3.5.0</span>
      </div>
    </aside>
  `;
  document.body.appendChild(root);

  const $ = id => document.getElementById(id);

  // =========================================================================
  // Theme, Sidebar & UI Helpers
  // =========================================================================
  function applyTheme() {
    let useLight = settings.theme === 'light';
    if (settings.theme === 'auto' && window.matchMedia) {
      useLight = window.matchMedia('(prefers-color-scheme: light)').matches;
    }
    root.classList.toggle('ep-theme-light', useLight);
    const sel = $('ep-theme-sel');
    if (sel && sel.value !== settings.theme) sel.value = settings.theme;
  }

  function setSidebarOpen(open) {
    sidebarOpen = Boolean(open);
    $('ep-sidebar').classList.toggle('open', sidebarOpen);
    $('ep-scrim').classList.toggle('open', sidebarOpen);
    $('ep-edge-btn').classList.toggle('hidden', sidebarOpen);
  }

  function setTab(tabName) {
    settings.activeTab = ['analyze', 'engine', 'style', 'about'].includes(tabName) ? tabName : 'analyze';
    root.querySelectorAll('.ep-sb-tab').forEach(b => {
      b.classList.toggle('act', b.dataset.t === settings.activeTab);
    });
    root.querySelectorAll('.ep-sb-pane').forEach(p => {
      p.classList.toggle('act', p.id === `ep-pane-${settings.activeTab}`);
    });
    saveSettings();
  }

  function updateSummaryLabels() {
    const p = Core.getPersonality(settings.style);
    const sLbl = $('ep-active-style-lbl');
    if (sLbl) sLbl.textContent = p.name;
    const tLbl = $('ep-active-target-lbl');
    if (tLbl) {
      const eloStr = settings.isMaxElo ? 'Max' : `${settings.elo} Elo`;
      tLbl.textContent = `${eloStr} · d${settings.depth}`;
    }
    const eloTag = $('ep-elo-tag');
    if (eloTag) eloTag.textContent = settings.isMaxElo ? 'MAX' : '3200=Max';
  }

  function showToast(msg) {
    const el = $('ep-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('vis');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('vis'), 3200);
  }

  function updateTurnBadge(state) {
    const badge = $('ep-turn');
    const txt = $('ep-turn-txt');
    const turnDot = $('ep-turn-dot');
    const edgeDot = $('ep-edge-dot');
    if (!badge || !txt) return;

    badge.classList.remove('you', 'opp');
    turnDot.classList.remove('you', 'opp', 'pulse');
    edgeDot.classList.remove('you', 'opp', 'pulse');

    if (state === 'you') {
      badge.classList.add('you');
      turnDot.classList.add('you');
      edgeDot.classList.add('you');
      if (running) { turnDot.classList.add('pulse'); edgeDot.classList.add('pulse'); }
      txt.textContent = 'Your turn';
    } else if (state === 'opp') {
      badge.classList.add('opp');
      turnDot.classList.add('opp');
      edgeDot.classList.add('opp');
      if (running) { turnDot.classList.add('pulse'); edgeDot.classList.add('pulse'); }
      txt.textContent = 'Opponent';
    } else {
      txt.textContent = 'Idle';
    }
  }

  function updateEvalBar(whiteCp, mate) {
    const fill = $('ep-eval-fill');
    const evEl = $('ep-ev');
    if (!fill || !evEl) return;

    let pct = 50;
    if (mate !== null && mate !== undefined) {
      pct = whiteCp >= 0 ? 100 : 0;
    } else {
      const clamped = Math.max(-800, Math.min(800, whiteCp));
      pct = Math.max(4, Math.min(96, 50 + (clamped / 800) * 46));
    }
    fill.style.width = `${pct.toFixed(1)}%`;

    evEl.classList.remove('pos', 'neg');
    let barColor = 'var(--ep-cyan)';
    if (whiteCp > 80) {
      evEl.classList.add('pos');
      barColor = 'var(--ep-mint)';
    } else if (whiteCp < -80) {
      evEl.classList.add('neg');
      barColor = 'var(--ep-rose)';
    }
    fill.style.background = barColor;
  }

  function updateDiagLine() {
    const el = $('ep-diag');
    if (!el) return;
    if (!lastDepth) { el.textContent = ''; return; }
    const npsTxt = lastNps >= 1000 ? `${Math.round(lastNps / 1000)}k nps` : `${lastNps} nps`;
    el.textContent = `d${lastDepth} · ${npsTxt}`;
  }

  function updatePromoPill(uci) {
    const pill = $('ep-promo-pill');
    if (!pill) return;
    const p = Core.parseUciMove(uci);
    if (p && p.isPromotion) {
      pill.textContent = `=${p.promoSymbol} ${p.promoName}`;
      pill.style.display = 'inline-flex';
    } else {
      pill.style.display = 'none';
    }
  }

  function renderCandidateLines(list) {
    const box = $('ep-lines');
    if (!box) return;
    if (!list || list.length <= 1) {
      box.classList.remove('vis');
      box.innerHTML = '';
      return;
    }
    box.classList.add('vis');
    box.innerHTML = list.slice(0, settings.multiPv).map(c => {
      const wcp = currentSide === 'b' ? -c.cp : c.cp;
      const ev = Core.formatEval(wcp, c.mate);
      const mv = Core.formatMoveDisplay(c.move, false);
      return `<div class="ep-line-item"><span>${mv}</span><span class="ep-line-ev">${ev}</span></div>`;
    }).join('');
  }

  // =========================================================================
  // SVG Arrow Overlay (with Promotion/Underpromotion Badges)
  // =========================================================================
  function clearArrows() {
    document.querySelectorAll('#ep-arrow-svg').forEach(el => el.remove());
    activeArrows = { primary: null, engineTop: null, threat: null, flipped: false };
  }

  function drawArrows(primary, engineTop, threat, flipped) {
    document.querySelectorAll('#ep-arrow-svg').forEach(el => el.remove());
    activeArrows = { primary, engineTop, threat, flipped };

    const board = ADAPTER.getBoard();
    if (!board) return;
    if (!primary && !engineTop && !(settings.showThreat && threat)) return;

    // Ensure board establishes positioning context for absolute SVG
    const pos = window.getComputedStyle(board).position;
    if (pos === 'static') {
      board.style.position = 'relative';
    }

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.id = 'ep-arrow-svg';
    svg.setAttribute('viewBox', '0 0 800 800');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = `<defs>
      <marker id="ep-arr-c" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="#22d3ee"/></marker>
      <marker id="ep-arr-m" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="#10b981"/></marker>
      <marker id="ep-arr-r" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="#fb7185"/></marker>
    </defs>`;

    function addArrow(uci, color, markerId, width, dashed) {
      const c = Core.computeArrowCoords(uci, flipped);
      if (!c) return;
      const line = document.createElementNS(svgNS, 'line');
      line.setAttribute('x1', c.x1.toFixed(1));
      line.setAttribute('y1', c.y1.toFixed(1));
      line.setAttribute('x2', c.x2.toFixed(1));
      line.setAttribute('y2', c.y2.toFixed(1));
      line.setAttribute('stroke', color);
      line.setAttribute('stroke-width', String(width));
      line.setAttribute('stroke-linecap', 'round');
      if (dashed) line.setAttribute('stroke-dasharray', '16 14');
      line.setAttribute('marker-end', `url(#${markerId})`);
      svg.appendChild(line);

      if (c.isPromotion && c.promoSymbol) {
        const badgeG = document.createElementNS(svgNS, 'g');
        const bx = c.txCenter + 22;
        const by = c.tyCenter - 22;
        const rect = document.createElementNS(svgNS, 'rect');
        rect.setAttribute('x', (bx - 16).toFixed(1));
        rect.setAttribute('y', (by - 14).toFixed(1));
        rect.setAttribute('width', '32');
        rect.setAttribute('height', '26');
        rect.setAttribute('rx', '6');
        rect.setAttribute('fill', '#0f172a');
        rect.setAttribute('stroke', color);
        rect.setAttribute('stroke-width', '3');
        const txt = document.createElementNS(svgNS, 'text');
        txt.setAttribute('x', bx.toFixed(1));
        txt.setAttribute('y', (by + 5).toFixed(1));
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('fill', '#fbbf24');
        txt.setAttribute('font-family', 'ui-monospace, monospace');
        txt.setAttribute('font-size', '18');
        txt.setAttribute('font-weight', '800');
        txt.textContent = c.promoSymbol;
        badgeG.appendChild(rect);
        badgeG.appendChild(txt);
        svg.appendChild(badgeG);
      }
    }

    if (settings.showEngineLine && engineTop && engineTop !== primary) {
      addArrow(engineTop, '#10b981', 'ep-arr-m', 11, false);
    }
    if (settings.showThreat && threat) {
      addArrow(threat, '#fb7185', 'ep-arr-r', 10, true);
    }
    if (primary) {
      addArrow(primary, '#22d3ee', 'ep-arr-c', 16, false);
    }

    board.appendChild(svg);
  }

  // =========================================================================
  // Analysis Rendering & Engine Line Streaming
  // =========================================================================
  function renderAnalysis(list, isFinal) {
    if (!list || !list.length) return;
    lastCandidates = list;
    const top = list[0];
    const whiteCp = currentSide === 'b' ? -top.cp : top.cp;
    const evStr = Core.formatEval(whiteCp, top.mate);
    const flipped = playerColor === 'b';

    $('ep-ev').textContent = evStr;
    updateEvalBar(whiteCp, top.mate);
    updateDiagLine();
    renderCandidateLines(list);

    if (currentSide === playerColor) {
      updateTurnBadge('you');
      const g = prevGrid || (ADAPTER.getBoard() ? ADAPTER.getGrid(ADAPTER.getBoard()) : null);
      const picked = Core.pickPersonalityMove(list, g, settings.style, playerColor);
      if (!picked) return;
      const chosen = picked.cand;
      const parsed = Core.parseUciMove(chosen.move);

      $('ep-mv').textContent = Core.formatMoveDisplay(chosen.move, false);
      updatePromoPill(chosen.move);
      $('ep-rs').textContent = isFinal
        ? `${picked.note} · ${parsed ? parsed.uci : chosen.move}`
        : `Refining · ${parsed ? parsed.uci : chosen.move}`;

      const threatMove = chosen.reply || predictedReply || null;
      lastThreatMove = threatMove;
      $('ep-th').textContent = (settings.showThreat && threatMove)
        ? `Threat: ${Core.formatMoveDisplay(threatMove, false)}`
        : '';

      drawArrows(chosen.move, top.move, threatMove, flipped);
    } else {
      // Opponent's turn: keep threat arrow visible using the opponent's best engine move!
      updateTurnBadge('opp');
      const oppThreat = top.move || predictedReply || lastThreatMove || null;
      lastThreatMove = oppThreat;

      $('ep-mv').textContent = 'Opponent turn';
      updatePromoPill(null);
      $('ep-rs').textContent = oppThreat
        ? `Opponent threat: ${Core.formatMoveDisplay(oppThreat, true)}`
        : 'Waiting for opponent move...';
      $('ep-th').textContent = (settings.showThreat && oppThreat)
        ? `Threat: ${Core.formatMoveDisplay(oppThreat, false)}`
        : '';

      drawArrows(null, null, oppThreat, flipped);
    }
  }

  window.onNativeSfLine = function(line, reqId) {
    if (!running || typeof line !== 'string') return;
    if (typeof reqId === 'number' && reqId > 0 && reqId !== currentRequestId) {
      return;
    }

    if (line.startsWith('info ') && line.includes(' pv ')) {
      const mpv = parseInt((line.match(/\bmultipv (\d+)/) || [])[1] || '1', 10);
      const pv = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)(?:\s+([a-h][1-8][a-h][1-8][qrbn]?))?/i);
      const cpM = line.match(/\bscore cp (-?\d+)/);
      const mtM = line.match(/\bscore mate (-?\d+)/);
      const dpM = line.match(/\bdepth (\d+)/);
      const npsM = line.match(/\bnps (\d+)/);
      if (dpM) lastDepth = parseInt(dpM[1], 10);
      if (npsM) lastNps = parseInt(npsM[1], 10);

      if (pv) {
        const move = pv[1].toLowerCase();
        const reply = pv[2] ? pv[2].toLowerCase() : null;
        const mate = mtM ? parseInt(mtM[1], 10) : null;
        const cp = mate !== null
          ? (mate > 0 ? 10000 - mate : -10000 - mate)
          : (cpM ? parseInt(cpM[1], 10) : 0);

        pvCandidates[mpv] = { move, reply, cp, mate };
        if (mpv === 1) predictedReply = reply;

        const now = Date.now();
        if (lastDepth >= 6 && now - lastLiveRenderTs > 85) {
          lastLiveRenderTs = now;
          const list = Object.keys(pvCandidates).map(Number).sort((a, b) => a - b).map(k => pvCandidates[k]);
          renderAnalysis(list, false);
        }
      }
    } else if (line.startsWith('bestmove')) {
      const list = Object.keys(pvCandidates).map(Number).sort((a, b) => a - b).map(k => pvCandidates[k]);
      pvCandidates = {};
      if (list.length > 0) {
        renderAnalysis(list, true);
      }
    }
  };

  // =========================================================================
  // Turn Detection, Sync & Observers
  // =========================================================================
  function resolveTurn(board, oldG, newG, fallback) {
    if (Core.gridToPlacement(newG) === Core.START_PLACEMENT) return 'w';
    if (oldG) {
      const diff = Core.diffGrids(oldG, newG);
      if (diff.addedColors.length === 1) {
        return diff.addedColors[0] === 'w' ? 'b' : 'w';
      }
    }
    const hlSide = ADAPTER.detectTurnFromHighlights(board, newG);
    if (hlSide) return hlSide;
    const clkSide = ADAPTER.detectActiveClockSide(playerColor);
    if (clkSide) return clkSide;
    return fallback;
  }

  function attachBoardObservers(board) {
    if (observedBoard === board) return;
    boardObserver?.disconnect();
    resizeObserver?.disconnect();
    observedBoard = board;

    boardObserver = new MutationObserver(mutations => {
      const onlyOwnOverlay = mutations.every(m => {
        if (m.target && m.target.id === 'ep-arrow-svg') return true;
        if (m.target && m.target.closest && m.target.closest('#ep-arrow-svg')) return true;
        const nodes = [...m.addedNodes, ...m.removedNodes];
        return nodes.length > 0 && nodes.every(n => n.id === 'ep-arrow-svg');
      });
      if (onlyOwnOverlay) return;

      if ((activeArrows.primary || activeArrows.threat) && !document.getElementById('ep-arrow-svg')) {
        drawArrows(activeArrows.primary, activeArrows.engineTop, activeArrows.threat, activeArrows.flipped);
      }
      scheduleSync();
    });
    boardObserver.observe(board, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style']
    });

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (!running) return;
        if (activeArrows.primary || activeArrows.threat) {
          drawArrows(activeArrows.primary, activeArrows.engineTop, activeArrows.threat, activeArrows.flipped);
        }
        if (SITE === 'lichess.org' || SITE === 'taketaketake.com') {
          scheduleSync();
        }
      });
      resizeObserver.observe(board);
    }
  }

  function syncBoardState(force) {
    if (!running) return;
    const board = ADAPTER.getBoard();
    if (!board) return;

    attachBoardObservers(board);

    const newPlayerColor = ADAPTER.isFlipped(board) ? 'b' : 'w';
    const orientationChanged = newPlayerColor !== playerColor;
    playerColor = newPlayerColor;

    const ng = ADAPTER.getGrid(board);
    if (!ng) return;
    const np = Core.gridToPlacement(ng);

    if (!force && !orientationChanged && np === lastPlacement) {
      const clkSide = ADAPTER.detectActiveClockSide(playerColor);
      if (clkSide && clkSide !== currentSide) {
        currentSide = clkSide;
        updateTurnBadge(currentSide === playerColor ? 'you' : 'opp');
        pvCandidates = {};
        lastDepth = 0;
        nativeAnalyze(Core.buildFen(ng, currentSide, fenState));
      }
      return;
    }

    if (np === Core.START_PLACEMENT) {
      fenState = Core.createInitialFenState();
      currentSide = 'w';
      lastThreatMove = null;
    } else {
      const nextSide = resolveTurn(
        board,
        prevGrid,
        ng,
        force ? playerColor : (currentSide === 'w' ? 'b' : 'w')
      );
      if (np !== lastPlacement) {
        fenState = Core.updateFenStateFromDiff(fenState, prevGrid, ng, nextSide);
      }
      currentSide = nextSide;
    }

    prevGrid = ng;
    lastPlacement = np;
    updateTurnBadge(currentSide === playerColor ? 'you' : 'opp');

    clearArrows();
    pvCandidates = {};
    lastCandidates = [];
    lastDepth = 0;
    lastLiveRenderTs = 0;

    if (currentSide === playerColor) {
      $('ep-mv').textContent = 'Analyzing...';
      updatePromoPill(null);
    } else {
      $('ep-mv').textContent = 'Opponent turn';
      updatePromoPill(null);
      $('ep-rs').textContent = 'Evaluating opponent threats...';
    }

    nativeAnalyze(Core.buildFen(ng, currentSide, fenState));
  }

  function scheduleSync() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      clearTimeout(maxWaitTimer);
      maxWaitTimer = null;
      syncBoardState(false);
    }, 35);

    if (!maxWaitTimer) {
      maxWaitTimer = setTimeout(() => {
        clearTimeout(debounceTimer);
        maxWaitTimer = null;
        syncBoardState(false);
      }, 90);
    }
  }

  function startEngineSession() {
    const board = ADAPTER.getBoard();
    if (!board) return false;
    running = true;

    const btn = $('ep-start');
    btn.innerHTML = `${ICON_STOP}<span>Stop Analysis</span>`;
    btn.classList.add('stop');

    playerColor = ADAPTER.isFlipped(board) ? 'b' : 'w';
    fenState = Core.createInitialFenState();
    prevGrid = null;
    lastPlacement = '';
    lastThreatMove = null;
    observedBoard = null;

    syncBoardState(true);

    clearInterval(pollTimer);
    pollTimer = setInterval(() => syncBoardState(false), 400);
    return true;
  }

  function stopEngineSession() {
    running = false;
    clearTimeout(debounceTimer);
    clearTimeout(maxWaitTimer);
    maxWaitTimer = null;
    clearInterval(pollTimer);
    boardObserver?.disconnect();
    resizeObserver?.disconnect();
    observedBoard = null;
    nativeStop();
    clearArrows();
    lastCandidates = [];
    pvCandidates = {};
    lastThreatMove = null;
    lastDepth = 0;
    updateDiagLine();
    renderCandidateLines([]);
    updatePromoPill(null);

    const btn = $('ep-start');
    btn.innerHTML = `${ICON_PLAY}<span>Start Analysis</span>`;
    btn.classList.remove('stop');
    updateTurnBadge('idle');
    $('ep-mv').textContent = 'Stopped';
    $('ep-rs').textContent = 'Analysis paused. Tap Start to resume.';
    $('ep-th').textContent = '';
  }

  // =========================================================================
  // Event Binding
  // =========================================================================
  $('ep-edge-btn').onclick = () => setSidebarOpen(true);
  $('ep-close-btn').onclick = () => setSidebarOpen(false);
  $('ep-scrim').onclick = () => setSidebarOpen(false);

  $('ep-theme-btn').onclick = () => {
    settings.theme = root.classList.contains('ep-theme-light') ? 'dark' : 'light';
    applyTheme();
    saveSettings();
  };

  root.querySelectorAll('.ep-sb-tab').forEach(btn => {
    btn.onclick = () => setTab(btn.dataset.t);
  });

  $('ep-start').onclick = () => {
    if (running) {
      stopEngineSession();
    } else if (!startEngineSession()) {
      showToast(`Open a live board on ${ADAPTER.name} first.`);
    }
  };

  // Numerical Input Validation Helpers
  function bindNumericInput(id, errId, field, onCommit) {
    const inp = $(id);
    const err = $(errId);
    if (!inp) return;

    function validate(commit) {
      const res = Core.validateNumericField(field, inp.value);
      inp.classList.toggle('invalid', !res.valid);
      if (err) err.textContent = res.valid ? '' : res.error;
      if (commit) {
        inp.value = String(res.value);
        inp.classList.remove('invalid');
        if (err) err.textContent = '';
        onCommit(res.value);
        saveSettings();
        updateSummaryLabels();
      }
    }

    inp.addEventListener('input', () => validate(false));
    inp.addEventListener('change', () => validate(true));
    inp.addEventListener('blur', () => validate(true));
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        validate(true);
        inp.blur();
      }
    });
  }

  bindNumericInput('ep-elo', 'ep-elo-err', 'elo', val => {
    settings.isMaxElo = val >= Core.LIMITS.elo.max;
    settings.elo = val;
    if (running) syncBoardState(true);
  });

  bindNumericInput('ep-dep', 'ep-dep-err', 'depth', val => {
    settings.depth = val;
    if (running) syncBoardState(true);
  });

  bindNumericInput('ep-hash', 'ep-hash-err', 'hash', val => {
    settings.hash = val;
    nativeSetOption('Hash', val);
  });

  bindNumericInput('ep-multipv', 'ep-multipv-err', 'multiPv', val => {
    settings.multiPv = val;
    nativeSetOption('MultiPV', val);
    if (running) syncBoardState(true);
  });

  $('ep-threads').onchange = e => {
    settings.threads = Core.clampInt(e.target.value, Core.LIMITS.threads.min, Core.LIMITS.threads.max, 2);
    saveSettings();
    nativeSetOption('Threads', settings.threads);
  };

  $('ep-theme-sel').onchange = e => {
    settings.theme = e.target.value;
    applyTheme();
    saveSettings();
  };

  $('ep-autostart').onchange = e => {
    settings.autoStart = e.target.checked;
    saveSettings();
  };

  $('ep-showthr').onchange = e => {
    settings.showThreat = e.target.checked;
    saveSettings();
    if (lastCandidates.length > 0) {
      renderAnalysis(lastCandidates, true);
    } else if (activeArrows.primary || activeArrows.threat) {
      drawArrows(activeArrows.primary, activeArrows.engineTop, activeArrows.threat, activeArrows.flipped);
    }
  };

  $('ep-showeng').onchange = e => {
    settings.showEngineLine = e.target.checked;
    saveSettings();
    if (activeArrows.primary || activeArrows.threat) {
      drawArrows(activeArrows.primary, activeArrows.engineTop, activeArrows.threat, activeArrows.flipped);
    }
  };

  // Personality Selection (instant re-ranking, no engine restart!)
  $('ep-style-grid').addEventListener('click', e => {
    const card = e.target.closest('.ep-style-card');
    if (!card) return;
    const styleId = card.dataset.style;
    if (!styleId || styleId === settings.style) return;
    settings.style = styleId;
    saveSettings();
    updateSummaryLabels();

    root.querySelectorAll('.ep-style-card').forEach(c => {
      const act = c.dataset.style === styleId;
      c.classList.toggle('act', act);
      const p = Core.getPersonality(c.dataset.style);
      const tagEl = c.querySelector('.ep-style-tag');
      if (tagEl) tagEl.textContent = act ? 'Selected' : p.tag;
    });

    if (lastCandidates.length > 0) {
      renderAnalysis(lastCandidates, true);
    }
  });

  if (window.matchMedia) {
    themeMq = window.matchMedia('(prefers-color-scheme: light)');
    const onThemeChange = () => { if (settings.theme === 'auto') applyTheme(); };
    if (themeMq.addEventListener) themeMq.addEventListener('change', onThemeChange);
  }

  // Cleanup hook when tab switches or page unloads
  window.__epStopSession = stopEngineSession;
  window.addEventListener('beforeunload', () => {
    stopEngineSession();
    clearInterval(autoStartTimer);
  });

  // Initial state sync
  applyTheme();
  setTab(settings.activeTab);
  updateSummaryLabels();

  autoStartTimer = setInterval(() => {
    if (settings.autoStart && !running) {
      const board = ADAPTER.getBoard();
      if (board && ADAPTER.getGrid(board)) {
        startEngineSession();
      }
    }
  }, 1400);
})();
