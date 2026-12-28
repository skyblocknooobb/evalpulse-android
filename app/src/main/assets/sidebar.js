(function() {
  'use strict';

  if (window.__epV400Injected) return;
  const Core = window.EvalPulseCore;
  if (!Core) return;
  window.__epV400Injected = true;

  // =========================================================================
  // Platform Detection & Multi-Site Board Adapters
  // =========================================================================
  const HOST = (window.location.hostname || '').toLowerCase();

  function hostMatches(host, domain) {
    const h = String(host || '').toLowerCase();
    const d = String(domain || '').toLowerCase();
    return Boolean(h && d && (h === d || h.endsWith('.' + d)));
  }

  function detectSite() {
    if (hostMatches(HOST, 'chess.com')) return 'chess.com';
    if (hostMatches(HOST, 'lichess.org')) return 'lichess.org';
    if (hostMatches(HOST, 'taketaketake.com')) return 'taketaketake.com';
    return 'generic';
  }

  const SITE = detectSite();
  const STORE = 'evalpulse_v35_cfg';
  const LEGACY_STORES = ['evalpulse_v311_overlay_cfg', 'evalpulse_v27_cfg', 'evalpulse_v26_cfg'];

  function loadRawConfig() {
    try {
      if (!IS_EXT_SHIM && window.NativeStockfish && typeof window.NativeStockfish.getGlobalConfig === 'function') {
        const nativeRaw = window.NativeStockfish.getGlobalConfig();
        if (nativeRaw && nativeRaw.length > 2) {
          return JSON.parse(nativeRaw);
        }
      }
    } catch {}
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

  const IS_EXT_SHIM = Boolean(window.NativeStockfish && window.NativeStockfish.__isExtensionShim);
  const ENGINE_LABEL = IS_EXT_SHIM ? 'Stockfish 16 WASM' : 'Stockfish 19';
  const rawCfg = loadRawConfig();
  if (IS_EXT_SHIM) {
    if (rawCfg.depth === undefined) rawCfg.depth = 18;
    if (rawCfg.hash === undefined) rawCfg.hash = 128;
    rawCfg.threads = 1;
  }
  let settings = Core.validateSettings(rawCfg);

  function loadGlobalAppearanceFromNative() {
    if (IS_EXT_SHIM || !window.NativeStockfish) return;
    try {
      if (typeof window.NativeStockfish.getGlassMode === 'function') {
        settings.glassMode = Boolean(window.NativeStockfish.getGlassMode());
      }
      if (typeof window.NativeStockfish.getTheme === 'function') {
        const t = String(window.NativeStockfish.getTheme() || '');
        if (t === 'dark' || t === 'light' || t === 'auto') settings.theme = t;
      }
    } catch (_) {}
  }
  loadGlobalAppearanceFromNative();
  let sidebarOpen = false;

  // Runtime session state
  let running = false;
  let searching = false;
  let playerColor = 'w';
  let currentSide = 'w';
  let prevGrid = null;
  let lastPlacement = '';
  let fenState = Core.createInitialFenState();
  let lastCandidates = [];
  let pvCandidates = {};
  let predictedReply = null;
  let lastThreatMove = null;
  let activeArrows = { primary: null, engineTop: null, threat: null, flipped: false, forcedMateSteps: null, maxBest: null, premoveMove: null, forcedMateStartNum: 2 };
  let currentRequestId = 0;
  let lastLiveRenderTs = 0;
  let lastDepth = 0;
  let lastNps = 0;
  let lastFen = '';
  let evalHistory = [];

  let cachedBoard = null;
  let cachedMoveListEl = null;
  let manualFlipOverride = null;
  let manualFlipGameKey = null;
  let lastOpeningName = '';
  let lastOpeningStyle = '';
  let lastOpeningBookHint = '';
  let lastOpeningNextMoves = [];
  let lastMoveListRaw = '';
  let lastParsedMoves = [];

  function getActiveManualFlip() {
    if (manualFlipOverride === null) return null;
    if (manualFlipGameKey !== null && window.location.pathname !== manualFlipGameKey) {
      manualFlipOverride = null;
      manualFlipGameKey = null;
      autoDetectedTttFlip = null;
      lastMoveListRaw = '';
      lastParsedMoves = [];
      lastOpeningName = '';
      lastOpeningStyle = '';
      lastOpeningBookHint = '';
      lastOpeningNextMoves = [];
      return null;
    }
    return manualFlipOverride;
  }
  let autoDetectedTttFlip = null;
  let lastTttOrientDebug = null;
  let lastSanState = null;
  let boardObserver = null;
  let resizeObserver = null;
  let observedBoard = null;
  let debounceTimer = null;
  let maxWaitTimer = null;
  let pollTimer = null;
  let autoStartTimer = null;
  let toastTimer = null;
  let themeMq = null;
  let lastArrowRenderKey = '';

  function saveSettings() {
    const json = JSON.stringify({
      elo: settings.elo,
      isMaxElo: settings.isMaxElo,
      eloFluctuate: settings.eloFluctuate,
      eloMin: settings.eloMin,
      eloMax: settings.eloMax,
      depth: settings.depth,
      threads: settings.threads,
      hash: settings.hash,
      multiPv: settings.multiPv,
      style: settings.style,
      customAggression: settings.customAggression,
      customSimplification: settings.customSimplification,
      adaptiveDepth: settings.adaptiveDepth,
      adaptiveDepthSec: settings.adaptiveDepthSec,
      adaptiveDepthLevel: settings.adaptiveDepthLevel,
      theme: settings.theme,
      activeTab: settings.activeTab,
      showThreat: settings.showThreat,
      showEngineLine: settings.showEngineLine,
      showPremoveArrow: settings.showPremoveArrow,
      premoveSource: settings.premoveSource,
      showPillReadout: settings.showPillReadout,
      altArrowSource: settings.altArrowSource,
      showMaxBestArrow: settings.showMaxBestArrow,
      arrowColors: getArrowColors(),
      glassMode: settings.glassMode,
      pillTopPct: settings.pillTopPct,
      sitePrefs: Object.assign({}, settings.sitePrefs || {}, {
        [SITE]: Object.assign({}, (settings.sitePrefs && settings.sitePrefs[SITE]) || {}, { pillTopPct: settings.pillTopPct })
      }),
      autoStart: settings.autoStart
    });
    try {
      if (!IS_EXT_SHIM && window.NativeStockfish && typeof window.NativeStockfish.setGlobalConfig === 'function') {
        window.NativeStockfish.setGlobalConfig(json);
      }
    } catch {}
    try {
      localStorage.setItem(STORE, json);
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

  let activeRolledElo = null;
  let maxPassRequestId = 0;
  let maxPassFen = '';
  let lastMaxBestMove = null;
  let premovePassRequestId = 0;
  let premovePassFen = '';
  let premovePassBaseFen = '';
  let premovePassGrid = null;
  let premovePassEpSquare = null;
  let premovePassCandidates = {};
  let lastPremoveMove = null;

  function getArrowColors() {
    return Core.sanitizeArrowColors ? Core.sanitizeArrowColors(settings.arrowColors) : {
      primary: '#30D158',
      alt: '#F5A623',
      maxBest: '#0A84FF',
      threat: '#FF453A',
      mate: '#FFD60A',
      premove: '#64D2FF'
    };
  }

  function getEffectiveElo(rollNew = false) {
    if (settings.eloFluctuate && !settings.isMaxElo) {
      if (rollNew || activeRolledElo === null) {
        activeRolledElo = Core.rollEloInRange(settings.eloMin, settings.eloMax);
      }
      return activeRolledElo;
    }
    activeRolledElo = null;
    return settings.isMaxElo ? 3200 : settings.elo;
  }

  let searchWatchdogTimer = null;
  let watchdogRetries = 0;

  function clearSearchWatchdog() {
    if (searchWatchdogTimer !== null) {
      clearTimeout(searchWatchdogTimer);
      searchWatchdogTimer = null;
    }
  }

  function armSearchWatchdog(timeoutMs = 15000) {
    clearSearchWatchdog();
    searchWatchdogTimer = setTimeout(() => {
      searchWatchdogTimer = null;
      if (!running || !searching) return;
      setSearchingState(false);
      maxPassRequestId = 0;
      premovePassRequestId = 0;
      if (watchdogRetries < 1) {
        watchdogRetries++;
        showToast('Engine timed out — retrying…');
        const rs = $('ep-rs');
        if (rs) rs.textContent = 'Engine timed out — retrying…';
        syncBoardState(true);
      } else {
        watchdogRetries = 0;
        showToast('Engine search timed out.');
        const rs = $('ep-rs');
        if (rs) rs.textContent = 'Engine search timed out. Tap Stop/Start to retry.';
      }
    }, timeoutMs);
  }

  function parseClockTextToSec(txt) {
    const s = String(txt || '').trim();
    if (!s) return null;
    // Matches hh:mm:ss, mm:ss, or mm:ss.d
    const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.\d+)?$/);
    if (!m) return null;
    const h = m[1] ? Number(m[1]) : 0;
    const min = Number(m[2]);
    const sec = Number(m[3]);
    if (!Number.isFinite(h) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
    return h * 3600 + min * 60 + sec;
  }

  function readPlayerClockSeconds() {
    try {
      if (SITE === 'chess.com') {
        const el = document.querySelector('.clock-bottom .clock-time-monospace, .clock-player-turn.clock-bottom .clock-time-monospace');
        if (el) return parseClockTextToSec(el.textContent);
      } else if (SITE === 'lichess.org') {
        const el = document.querySelector('.rclock-bottom .time');
        if (el) return parseClockTextToSec(el.textContent);
      } else if (SITE === 'taketaketake.com') {
        // Scan compact clock text nodes (e.g. "09:23") outside our sidebar; pick bottom-most visible clock
        const candidates = [];
        const nodes = document.querySelectorAll('span, div, time');
        for (let i = 0; i < nodes.length; i++) {
          const el = nodes[i];
          if (el.children && el.children.length > 0) continue;
          if (el.closest && el.closest('.ep-root')) continue;
          const txt = (el.textContent || '').trim();
          if (txt.length > 10) continue;
          const sec = parseClockTextToSec(txt);
          if (sec === null) continue;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;
          candidates.push({ sec, top: rect.top });
        }
        if (candidates.length) {
          candidates.sort((a, b) => b.top - a.top);
          return candidates[0].sec;
        }
      }
    } catch {}
    return null;
  }

  function getEffectiveDepth() {
    if (!settings.adaptiveDepth) return { depth: settings.depth, adaptive: false, clockSec: null };
    const clockSec = readPlayerClockSeconds();
    if (clockSec !== null && clockSec <= settings.adaptiveDepthSec) {
      return { depth: Math.min(settings.depth, settings.adaptiveDepthLevel), adaptive: true, clockSec };
    }
    return { depth: settings.depth, adaptive: false, clockSec };
  }

  function nativeAnalyze(fen) {
    setSearchingState(true);
    const isOppTurn = (typeof currentSide !== 'undefined' && typeof playerColor !== 'undefined' && currentSide !== playerColor);
    // Only roll a new fluctuating Elo on the player's turn; opponent turn always calculates at 3200 (Max)
    const playerElo = getEffectiveElo(!isOppTurn);
    const engineElo = isOppTurn ? 3200 : playerElo;
    const engineMax = isOppTurn ? true : Boolean(settings.isMaxElo);
    const depInfo = getEffectiveDepth();
    updateSummaryLabels();
    try {
      if (hasNativeBridge() && window.NativeStockfish.analyze) {
        const ret = window.NativeStockfish.analyze(
          fen,
          engineElo,
          depInfo.depth,
          settings.multiPv,
          IS_EXT_SHIM ? 1 : settings.threads,
          settings.hash,
          engineMax
        );
        if (typeof ret === 'number' && ret > 0) {
          currentRequestId = ret;
          armSearchWatchdog(15000);
        } else if (IS_EXT_SHIM) {
          clearSearchWatchdog();
          const wErr = (window.NativeStockfish.getError && window.NativeStockfish.getError()) || 'WASM worker failed to start (check stockfish/stockfish.js)';
          setSearchingState(false);
          $('ep-rs').textContent = wErr;
          showToast(wErr);
        } else {
          clearSearchWatchdog();
          currentRequestId++;
        }
        return currentRequestId;
      }
    } catch {}
    clearSearchWatchdog();
    currentRequestId++;
    return currentRequestId;
  }

  function nativeStop() {
    clearSearchWatchdog();
    watchdogRetries = 0;
    setSearchingState(false);
    currentRequestId++;
    try {
      if (hasNativeBridge() && window.NativeStockfish.stop) {
        window.NativeStockfish.stop();
      }
    } catch {}
  }

  // =========================================================================
  // Board Adapters (Chess.com, Lichess, TakeTakeTake with cached lookup)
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
    const tid = (el.getAttribute && el.getAttribute('data-testid')) || '';
    if (tid) {
      const m = tid.match(/(?:^|[-_])([wb])([prnbqk])(?:$|[-_])/i);
      if (m) return m[1].toLowerCase() === 'b' ? m[2].toLowerCase() : m[2].toUpperCase();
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
      const mFlip = getActiveManualFlip();
      if (mFlip !== null) return mFlip;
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
      const mFlip = getActiveManualFlip();
      if (mFlip !== null) return mFlip;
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

  // --- TakeTakeTake / Generic Multi-Strategy Adapter (cached for speed) ---
  const BOARD_SELECTORS = [
    'wc-chess-board',
    'cg-board',
    '[data-board]',
    '[data-testid*="board" i]',
    '[class*="chessboard" i]',
    '[class*="chess-board" i]'
  ];

  function queryBoardInRoot(searchRoot) {
    for (const sel of BOARD_SELECTORS) {
      const list = searchRoot.querySelectorAll(sel);
      for (const el of list) {
        const tag = el.tagName ? el.tagName.toLowerCase() : '';
        if (tag === 'html' || tag === 'body') continue;
        if (el.id && el.id.startsWith('ep-')) continue;
        return el;
      }
    }
    return null;
  }

  function findTakeTakeTakeMoveListEl() {
    if (cachedMoveListEl && cachedMoveListEl.isConnected) {
      const txt = (cachedMoveListEl.innerText || '');
      const cachedCount = Core.parseMoveListText(txt).length;
      // Only reuse cached element if it has moved beyond a single move-1 row (prevents freezing at ply 1-2!)
      // and isn't missing newer moves in its parent container.
      const parentTxt = (cachedMoveListEl.parentElement && cachedMoveListEl.parentElement.innerText) || '';
      const parentCount = parentTxt && parentTxt.length <= 6000 ? Core.parseMoveListText(parentTxt).length : cachedCount;
      if (cachedCount >= 3 && parentCount <= cachedCount) {
        return cachedMoveListEl;
      }
    }
    cachedMoveListEl = null;

    // Pick the container with the MOST parsed SAN moves (breaking ties by smallest text length)
    // so we never lock onto an individual "1 e4 d5" row instead of the full move list.
    let bestEl = null;
    let bestCount = 0;
    let bestLen = Infinity;
    for (const el of document.querySelectorAll('div, ol, ul, section')) {
      if (el.id && el.id.startsWith('ep-')) continue;
      if (el.closest && el.closest('#ep-v35-root')) continue;
      const txt = (el.innerText || '').trim();
      if (txt.length < 4 || txt.length > 6000) continue;
      if (!/(?:^|\s)1\.?\s+(?:O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8])/.test(txt)) continue;
      const count = Core.parseMoveListText(txt).length;
      if (count > bestCount || (count === bestCount && txt.length < bestLen)) {
        bestCount = count;
        bestLen = txt.length;
        bestEl = el;
      }
    }
    cachedMoveListEl = bestEl;
    return bestEl;
  }

  const TakeTakeTakeAdapter = {
    name: 'TakeTakeTake',
    getBoard() {
      if (cachedBoard && cachedBoard.isConnected) return cachedBoard;
      cachedBoard = null;

      // Prefer TakeTakeTake's square board canvas wrapper (prefers largest visible WebGL/square canvas >= 150x150)
      let bestCanvas = null;
      let bestArea = 0;
      for (const c of document.querySelectorAll('canvas')) {
        if (c.id && c.id.startsWith('ep-')) continue;
        const r = c.getBoundingClientRect();
        if (r.width >= 150 && r.height >= 150 && Math.abs(r.width - r.height) < 24) {
          const score = r.width * r.height + (c.__epIsWebGL ? 1e6 : 0);
          if (score > bestArea) {
            bestArea = score;
            bestCanvas = c;
          }
        }
      }
      if (bestCanvas) {
        const parent = bestCanvas.parentElement;
        cachedBoard = (parent && parent.children && parent.children.length <= 4) ? parent : bestCanvas;
        return cachedBoard;
      }
      const fallback = queryBoardInRoot(document);
      if (fallback) cachedBoard = fallback;
      return fallback;
    },
    isFlipped(board) {
      // Manual Board ⇄ button always wins when user overrides
      const mFlip = getActiveManualFlip();
      if (mFlip !== null) return mFlip;
      if (!board) return false;

      // 1. DOM attribute/class check first
      if (board.classList.contains('flipped') || board.classList.contains('orientation-black')) return true;
      const wrap = board.closest('[data-orientation], [data-perspective], .cg-wrap, .board-layout-main');
      if (wrap) {
        if (wrap.classList.contains('orientation-black') || wrap.classList.contains('flipped')) return true;
        const ori = (wrap.getAttribute('data-orientation') || wrap.getAttribute('data-perspective') || '').toLowerCase();
        if (ori === 'black') return true;
        if (ori === 'white') return false;
      }

      // 2. Cached one-shot canvas luminance result
      if (autoDetectedTttFlip !== null) return autoDetectedTttFlip;

      // 3. One-shot brightness check on early moves (top 2 ranks vs bottom 2 ranks)
      // Uses offscreen 64x64 drawImage first so WebGL & DPR-scaled canvases also work.
      const ply = lastSanState ? lastSanState.plyCount : 0;
      const canvas = board.tagName.toLowerCase() === 'canvas' ? board : board.querySelector('canvas');
      if (canvas && ply <= 12) {
        const avgLum = data => {
          let sum = 0;
          let count = 0;
          for (let i = 0; i < data.length; i += 16) {
            sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            count++;
          }
          return count ? sum / count : 0;
        };
        let topAvg = null;
        let botAvg = null;
        let method = 'none';
        let errMsg = null;
        // Method A: Offscreen 2D drawImage (supports WebGL & 2D canvases)
        try {
          const tmp = document.createElement('canvas');
          tmp.width = 64;
          tmp.height = 64;
          const tctx = tmp.getContext('2d', { willReadFrequently: true });
          if (tctx && canvas.width >= 32 && canvas.height >= 32) {
            tctx.drawImage(canvas, 0, 0, 64, 64);
            const topData = tctx.getImageData(0, 0, 64, 16).data;
            const botData = tctx.getImageData(0, 48, 64, 16).data;
            topAvg = avgLum(topData);
            botAvg = avgLum(botData);
            method = 'offscreen';
          }
        } catch (e) {
          errMsg = String(e && e.message || e);
        }
        // Method B: Direct 2D canvas readback fallback (only on genuine 2D canvases, never on WebGL)
        if ((topAvg === null || Math.abs(botAvg - topAvg) < 1) && !canvas.__epIsWebGL) {
          try {
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            const w = canvas.width;
            const h = canvas.height;
            if (ctx && w >= 64 && h >= 64) {
              const bandH = Math.floor(h * 0.25);
              const topData = ctx.getImageData(0, 0, w, bandH).data;
              const botData = ctx.getImageData(0, h - bandH, w, bandH).data;
              topAvg = avgLum(topData);
              botAvg = avgLum(botData);
              method = 'direct2d';
              errMsg = null;
            }
          } catch (e) {
            errMsg = errMsg || String(e && e.message || e);
          }
        }
        const side = (topAvg !== null && botAvg !== null)
          ? Core.detectOrientationFromLuminance(topAvg, botAvg, 3)
          : null;
        lastTttOrientDebug = {
          method,
          ply,
          canvasSize: `${canvas.width}x${canvas.height}`,
          glPreserved: Boolean(window.__epWebGlPreserved),
          topAvg: topAvg !== null ? Number(topAvg.toFixed(2)) : null,
          botAvg: botAvg !== null ? Number(botAvg.toFixed(2)) : null,
          side,
          error: errMsg
        };
        if (side === 'b' || side === 'w') {
          autoDetectedTttFlip = (side === 'b');
          return autoDetectedTttFlip;
        }
      }
      return false;
    },
    getGrid(board) {
      if (!board) return null;
      const tag = board.tagName.toLowerCase();
      if (tag === 'wc-chess-board') return ChessComAdapter.getGrid(board);
      if (tag === 'cg-board') return LichessAdapter.getGrid(board);

      // Replay SAN move list from DOM (TakeTakeTake uses <canvas> with no DOM piece nodes)
      const mlEl = findTakeTakeTakeMoveListEl();
      if (mlEl) {
        const moves = Core.parseMoveListText(mlEl.innerText || '');
        if (moves.length > 0) {
          lastSanState = Core.replaySanMoves(moves);
          return lastSanState.grid;
        }
      }
      // At move 0 (before first move on a live game canvas)
      lastSanState = Core.replaySanMoves([]);
      return board.querySelector('canvas') ? lastSanState.grid : null;
    },
    detectTurnFromHighlights() {
      if (lastSanState) return lastSanState.side;
      return null;
    },
    detectActiveClockSide(pColor) {
      if (lastSanState) return lastSanState.side;
      return ChessComAdapter.detectActiveClockSide(pColor) || LichessAdapter.detectActiveClockSide(pColor);
    }
  };

  const ADAPTER = SITE === 'chess.com'
    ? ChessComAdapter
    : SITE === 'lichess.org'
      ? LichessAdapter
      : TakeTakeTakeAdapter;

  // On-demand DOM Diagnostic helper (zero runtime cost during gameplay!)
  function runDomDiagnostic() {
    const report = {
      site: SITE,
      url: window.location.pathname,
      adapterMatch: null,
      counts: {
        wcChessBoard: document.querySelectorAll('wc-chess-board').length,
        cgBoard: document.querySelectorAll('cg-board').length,
        canvas: document.querySelectorAll('canvas').length,
        iframe: document.querySelectorAll('iframe').length,
        dataBoard: document.querySelectorAll('[data-board]').length,
        dataSquare: document.querySelectorAll('[data-square]').length,
        dataPiece: document.querySelectorAll('[data-piece]').length,
        svg: document.querySelectorAll('svg').length,
        openShadowHosts: 0
      },
      boardCandidates: [],
      pieceSample: []
    };

    if (SITE === 'taketaketake.com') {
      let fiberHint = null;
      try {
        const probeEl = ADAPTER.getBoard();
        const nodes = [];
        if (probeEl) {
          nodes.push(probeEl);
          const cv = probeEl.querySelector && probeEl.querySelector('canvas');
          if (cv) nodes.push(cv);
          if (probeEl.parentElement) nodes.push(probeEl.parentElement);
        }
        const hits = [];
        for (const el of nodes) {
          for (const k of Object.keys(el)) {
            if (k.startsWith('__reactProps$') || k.startsWith('__reactFiber$')) {
              const obj = el[k];
              if (!obj || typeof obj !== 'object') continue;
              const src = k.startsWith('__reactFiber$') ? (obj.memoizedProps || {}) : obj;
              for (const prop of Object.keys(src)) {
                if (/orient|flip|color|side|perspect/i.test(prop)) {
                  const val = src[prop];
                  if (typeof val === 'string' || typeof val === 'boolean' || typeof val === 'number') {
                    hits.push(`${prop}=${String(val).slice(0, 24)}`);
                  }
                }
              }
            }
          }
        }
        fiberHint = hits.slice(0, 8);
      } catch {}
      report.tttOrient = {
        playerColor,
        manualFlipOverride: getActiveManualFlip(),
        manualFlipGameKey,
        autoDetectedTttFlip,
        probe: lastTttOrientDebug,
        fiberHint
      };
    }
    const match = ADAPTER.getBoard();
    if (match) {
      report.adapterMatch = {
        tag: match.tagName.toLowerCase(),
        cls: (typeof match.className === 'string' ? match.className : '').slice(0, 120),
        dataAttrs: [...match.attributes].filter(a => a.name.startsWith('data-')).map(a => `${a.name}=${a.value.slice(0, 30)}`)
      };
    }

    document.querySelectorAll('*').forEach(el => {
      if (el.shadowRoot) report.counts.openShadowHosts++;
    });

    const seen = new Set();
    const sel = '[class*="board" i], [data-testid*="board" i], [data-board], canvas';
    for (const el of document.querySelectorAll(sel)) {
      if (el.id && el.id.startsWith('ep-')) continue;
      if (el.closest && el.closest('#ep-v35-root')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 120) continue;
      const sig = `${el.tagName}|${typeof el.className === 'string' ? el.className.slice(0, 80) : ''}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      report.boardCandidates.push({
        tag: el.tagName.toLowerCase(),
        size: `${Math.round(r.width)}x${Math.round(r.height)}`,
        cls: (typeof el.className === 'string' ? el.className : '').slice(0, 100),
        testid: el.getAttribute('data-testid') || undefined
      });
      if (report.boardCandidates.length >= 6) break;
    }

    for (const el of document.querySelectorAll('[data-piece], [data-testid*="piece" i], .piece, piece')) {
      if (el.closest && el.closest('#ep-v35-root')) continue;
      report.pieceSample.push({
        tag: el.tagName.toLowerCase(),
        cls: (typeof el.className === 'string' ? el.className : '').slice(0, 80),
        dataPiece: el.getAttribute('data-piece') || undefined,
        dataSquare: el.getAttribute('data-square') || undefined,
        testid: el.getAttribute('data-testid') || undefined
      });
      if (report.pieceSample.length >= 4) break;
    }

    // Scan for SAN move list containers (helps support canvas-based sites like TakeTakeTake)
    report.moveListCandidates = [];
    const sanRe = /\b(?:O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)\b/g;
    for (const el of document.querySelectorAll('ol, ul, [class*="move" i], [data-testid*="move" i], div')) {
      if (el.closest && el.closest('#ep-v35-root')) continue;
      if (el.children.length < 2 || el.children.length > 180) continue;
      const txt = (el.innerText || '').trim();
      if (txt.length < 6 || txt.length > 2500) continue;
      const matches = txt.match(sanRe) || [];
      if (matches.length >= 4) {
        report.moveListCandidates.push({
          tag: el.tagName.toLowerCase(),
          cls: (typeof el.className === 'string' ? el.className : '').slice(0, 90),
          childCount: el.children.length,
          sample: txt.replace(/\s+/g, ' ').slice(0, 140)
        });
        if (report.moveListCandidates.length >= 4) break;
      }
    }

    return JSON.stringify(report, null, 2);
  }

  // =========================================================================
  // Styles (v3.3 Sidebar Aesthetic + Light/Dark Themes + Subtle Animations)
  // =========================================================================
  // Load bundled Inter variable font (SIL OFL) when available (extension or Android asset)
  try {
    if (typeof FontFace === 'function' && window.__epFontUrl) {
      const interFace = new FontFace('Inter', `url("${window.__epFontUrl}") format("woff2")`, {
        weight: '100 900',
        style: 'normal',
        display: 'swap'
      });
      interFace.load().then(loaded => {
        if (document.fonts && loaded) document.fonts.add(loaded);
      }).catch(() => {});
    }
  } catch (_) {}

  const css = document.createElement('style');
  css.id = 'ep-v400-style';
  css.textContent = `
    .ep-root, .ep-root * {
      box-sizing: border-box;
      -webkit-tap-highlight-color: transparent;
    }

    /* Apple Human Interface Guidelines inspired Dark Mode (systemBackground + systemGreen) */
    .ep-root {
      --ep-bg: #0e0e10;
      --ep-bar: #0e0e10;
      --ep-card: #1c1c1e;
      --ep-card-hover: #2c2c2e;
      --ep-border: rgba(84, 84, 88, 0.52);
      --ep-border-strong: rgba(142, 142, 147, 0.45);
      --ep-cyan: #30d158;
      --ep-cyan-soft: rgba(48, 209, 88, 0.15);
      --ep-mint: #30d158;
      --ep-mint-soft: rgba(48, 209, 88, 0.14);
      --ep-rose: #ff453a;
      --ep-rose-soft: rgba(255, 69, 58, 0.14);
      --ep-amber: #ffd60a;
      --ep-amber-soft: rgba(255, 214, 10, 0.14);
      --ep-text: #f5f5f7;
      --ep-sec: #c7c7cc;
      --ep-muted: #8e8e93;
      --ep-scrim: rgba(0, 0, 0, 0.44);
      --ep-shadow: -8px 0 28px rgba(0, 0, 0, 0.48);
      --ep-font: 'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif;
      --ep-mono: ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace;
      font-family: var(--ep-font);
      font-variant-numeric: tabular-nums;
      -webkit-font-smoothing: antialiased;
      color: var(--ep-text);
    }

    /* Apple HIG Light Mode (systemGroupedBackground + accessible green) */
    .ep-root.ep-theme-light {
      --ep-bg: #f2f2f7;
      --ep-bar: #f9f9fb;
      --ep-card: #ffffff;
      --ep-card-hover: #e5e5ea;
      --ep-border: rgba(60, 60, 67, 0.18);
      --ep-border-strong: rgba(60, 60, 67, 0.28);
      --ep-cyan: #248a3d;
      --ep-cyan-soft: rgba(52, 199, 89, 0.14);
      --ep-mint: #248a3d;
      --ep-mint-soft: rgba(52, 199, 89, 0.14);
      --ep-rose: #d70015;
      --ep-rose-soft: rgba(255, 59, 48, 0.12);
      --ep-amber: #b25000;
      --ep-amber-soft: rgba(255, 204, 0, 0.18);
      --ep-text: #000000;
      --ep-sec: #3c3c43;
      --ep-muted: #636366;
      --ep-scrim: rgba(0, 0, 0, 0.22);
      --ep-shadow: -8px 0 26px rgba(0, 0, 0, 0.12);
    }

    /* Optional Apple HIG Frosted Glass material system (OFF = Matte default) */
    .ep-root.ep-glass {
      --ep-scrim: rgba(0, 0, 0, 0.14);
    }
    .ep-root.ep-glass .ep-sidebar,
    .ep-root.ep-glass .ep-edge-btn {
      background: linear-gradient(155deg, rgba(44, 44, 48, 0.64) 0%, rgba(20, 20, 22, 0.56) 100%);
      -webkit-backdrop-filter: blur(28px) saturate(180%);
      backdrop-filter: blur(28px) saturate(180%);
      border-color: rgba(255, 255, 255, 0.22);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24), inset 1px 0 0 rgba(255, 255, 255, 0.08), -12px 0 32px rgba(0, 0, 0, 0.36);
    }
    .ep-root.ep-glass .ep-edge-btn:hover,
    .ep-root.ep-glass .ep-icon-btn:hover {
      background: rgba(255, 255, 255, 0.14);
    }
    .ep-root.ep-glass .ep-sb-hdr,
    .ep-root.ep-glass .ep-sb-ftr {
      background: rgba(28, 28, 30, 0.44);
      border-color: rgba(255, 255, 255, 0.14);
    }
    /* Elevated frosted cards, fields, toggle rows, and controls */
    .ep-root.ep-glass .ep-card,
    .ep-root.ep-glass .ep-field,
    .ep-root.ep-glass .ep-toggle-row,
    .ep-root.ep-glass .ep-style-card,
    .ep-root.ep-glass .ep-board-status,
    .ep-root.ep-glass .ep-sec-btn {
      background: rgba(255, 255, 255, 0.07);
      border-color: rgba(255, 255, 255, 0.14);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.10);
    }
    .ep-root.ep-glass .ep-style-card:hover,
    .ep-root.ep-glass .ep-sec-btn:hover,
    .ep-root.ep-glass .ep-flip-btn:hover,
    .ep-root.ep-glass .ep-reload-btn:hover,
    .ep-root.ep-glass .ep-mini-btn:hover,
    .ep-root.ep-glass .ep-chip:hover {
      background: rgba(255, 255, 255, 0.13);
      border-color: rgba(255, 255, 255, 0.24);
    }
    /* Recessed frosted wells, inputs, badges, and sub-items (no solid black slabs) */
    .ep-root.ep-glass .ep-pos-stat,
    .ep-root.ep-glass .ep-fen-row,
    .ep-root.ep-glass .ep-line-item,
    .ep-root.ep-glass .ep-hist-item,
    .ep-root.ep-glass .ep-inp,
    .ep-root.ep-glass .ep-sel,
    .ep-root.ep-glass .ep-style-tag,
    .ep-root.ep-glass .ep-diag-pre,
    .ep-root.ep-glass .ep-turn-badge,
    .ep-root.ep-glass .ep-chip,
    .ep-root.ep-glass .ep-mini-btn,
    .ep-root.ep-glass .ep-flip-btn,
    .ep-root.ep-glass .ep-reload-btn,
    .ep-root.ep-glass #ep-orient-btn {
      background: rgba(255, 255, 255, 0.08);
      border-color: rgba(255, 255, 255, 0.16);
    }
    .ep-root.ep-glass .ep-inp:focus,
    .ep-root.ep-glass .ep-sel:focus {
      background: rgba(255, 255, 255, 0.12);
      border-color: rgba(48, 209, 88, 0.65);
      box-shadow: 0 0 0 2px rgba(48, 209, 88, 0.25);
    }
    .ep-root.ep-glass .ep-sel option {
      background: #1C1C1E;
      color: #F5F5F7;
    }
    .ep-root.ep-glass .ep-inp:disabled {
      opacity: 0.42;
      cursor: not-allowed;
    }
    .ep-root.ep-glass .ep-chip.act,
    .ep-root.ep-glass .ep-style-card.act {
      background: rgba(48, 209, 88, 0.22);
      border-color: rgba(48, 209, 88, 0.55);
    }
    .ep-root.ep-glass .ep-style-card.act .ep-style-tag {
      background: rgba(48, 209, 88, 0.85);
      color: #0E0E10;
    }
    .ep-root.ep-glass .ep-board-status.ok { background: rgba(48, 209, 88, 0.16); border-color: rgba(48, 209, 88, 0.42); }
    .ep-root.ep-glass .ep-board-status.warn { background: rgba(255, 214, 10, 0.15); border-color: rgba(255, 214, 10, 0.40); }
    .ep-root.ep-glass .ep-board-status.miss,
    .ep-root.ep-glass .ep-toast,
    .ep-root.ep-glass .ep-cta.stop { background: rgba(255, 69, 58, 0.18); border-color: rgba(255, 69, 58, 0.45); }

    /* Light Theme Frosted Glass */
    .ep-root.ep-glass.ep-theme-light {
      --ep-scrim: rgba(0, 0, 0, 0.08);
    }
    .ep-root.ep-glass.ep-theme-light .ep-sidebar,
    .ep-root.ep-glass.ep-theme-light .ep-edge-btn {
      background: linear-gradient(155deg, rgba(255, 255, 255, 0.72) 0%, rgba(242, 242, 247, 0.62) 100%);
      border-color: rgba(255, 255, 255, 0.78);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.92), -10px 0 28px rgba(0, 0, 0, 0.12);
    }
    .ep-root.ep-glass.ep-theme-light .ep-edge-btn:hover,
    .ep-root.ep-glass.ep-theme-light .ep-icon-btn:hover {
      background: rgba(0, 0, 0, 0.06);
    }
    .ep-root.ep-glass.ep-theme-light .ep-sb-hdr,
    .ep-root.ep-glass.ep-theme-light .ep-sb-ftr {
      background: rgba(255, 255, 255, 0.50);
      border-color: rgba(0, 0, 0, 0.08);
    }
    .ep-root.ep-glass.ep-theme-light .ep-card,
    .ep-root.ep-glass.ep-theme-light .ep-field,
    .ep-root.ep-glass.ep-theme-light .ep-toggle-row,
    .ep-root.ep-glass.ep-theme-light .ep-style-card,
    .ep-root.ep-glass.ep-theme-light .ep-board-status,
    .ep-root.ep-glass.ep-theme-light .ep-sec-btn {
      background: rgba(255, 255, 255, 0.56);
      border-color: rgba(255, 255, 255, 0.76);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.85), 0 1px 2px rgba(0, 0, 0, 0.04);
    }
    .ep-root.ep-glass.ep-theme-light .ep-style-card:hover,
    .ep-root.ep-glass.ep-theme-light .ep-sec-btn:hover,
    .ep-root.ep-glass.ep-theme-light .ep-flip-btn:hover,
    .ep-root.ep-glass.ep-theme-light .ep-reload-btn:hover,
    .ep-root.ep-glass.ep-theme-light .ep-mini-btn:hover,
    .ep-root.ep-glass.ep-theme-light .ep-chip:hover {
      background: rgba(255, 255, 255, 0.78);
      border-color: rgba(0, 0, 0, 0.16);
    }
    .ep-root.ep-glass.ep-theme-light .ep-pos-stat,
    .ep-root.ep-glass.ep-theme-light .ep-fen-row,
    .ep-root.ep-glass.ep-theme-light .ep-line-item,
    .ep-root.ep-glass.ep-theme-light .ep-hist-item,
    .ep-root.ep-glass.ep-theme-light .ep-inp,
    .ep-root.ep-glass.ep-theme-light .ep-sel,
    .ep-root.ep-glass.ep-theme-light .ep-style-tag,
    .ep-root.ep-glass.ep-theme-light .ep-diag-pre,
    .ep-root.ep-glass.ep-theme-light .ep-turn-badge,
    .ep-root.ep-glass.ep-theme-light .ep-chip,
    .ep-root.ep-glass.ep-theme-light .ep-mini-btn,
    .ep-root.ep-glass.ep-theme-light .ep-flip-btn,
    .ep-root.ep-glass.ep-theme-light .ep-reload-btn,
    .ep-root.ep-glass.ep-theme-light #ep-orient-btn {
      background: rgba(255, 255, 255, 0.66);
      border-color: rgba(0, 0, 0, 0.10);
    }
    .ep-root.ep-glass.ep-theme-light .ep-inp:focus,
    .ep-root.ep-glass.ep-theme-light .ep-sel:focus {
      background: rgba(255, 255, 255, 0.90);
      border-color: rgba(36, 138, 61, 0.65);
      box-shadow: 0 0 0 2px rgba(36, 138, 61, 0.22);
    }
    .ep-root.ep-glass.ep-theme-light .ep-sel option {
      background: #FFFFFF;
      color: #1C1C1E;
    }
    .ep-root.ep-glass.ep-theme-light .ep-chip.act,
    .ep-root.ep-glass.ep-theme-light .ep-style-card.act {
      background: rgba(36, 138, 61, 0.16);
      border-color: rgba(36, 138, 61, 0.45);
    }
    .ep-root.ep-glass.ep-theme-light .ep-style-card.act .ep-style-tag {
      background: rgba(36, 138, 61, 0.92);
      color: #FFFFFF;
    }
    .ep-root.ep-glass.ep-theme-light .ep-board-status.ok { background: rgba(36, 138, 61, 0.12); border-color: rgba(36, 138, 61, 0.35); }
    .ep-root.ep-glass.ep-theme-light .ep-board-status.warn { background: rgba(201, 138, 0, 0.14); border-color: rgba(201, 138, 0, 0.36); }
    .ep-root.ep-glass.ep-theme-light .ep-board-status.miss,
    .ep-root.ep-glass.ep-theme-light .ep-toast,
    .ep-root.ep-glass.ep-theme-light .ep-cta.stop { background: rgba(215, 0, 21, 0.12); border-color: rgba(215, 0, 21, 0.35); }
    /* Apple HIG Color Well card for customizable arrow colors */
    .ep-color-card {
      background: var(--ep-card);
      border: 1px solid var(--ep-border);
      border-radius: 10px;
      padding: 10px;
      margin-bottom: 8px;
    }
    .ep-color-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
      font-size: 11px;
      font-weight: 600;
      color: var(--ep-text);
    }
    .ep-color-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 0;
      border-top: 1px solid var(--ep-border);
      font-size: 11.5px;
      color: var(--ep-text);
    }
    .ep-color-row:first-of-type { border-top: 0; }
    .ep-color-ctrl {
      display: flex;
      align-items: center;
      gap: 7px;
    }
    .ep-color-hex {
      font-family: var(--ep-mono);
      font-size: 10.5px;
      color: var(--ep-muted);
      letter-spacing: 0.02em;
    }
    .ep-color-well {
      -webkit-appearance: none;
      appearance: none;
      width: 24px;
      height: 24px;
      padding: 0;
      border: 1.5px solid rgba(255, 255, 255, 0.28);
      border-radius: 50%;
      background: transparent;
      cursor: pointer;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28), inset 0 0 0 1px rgba(0, 0, 0, 0.16);
      overflow: hidden;
    }
    .ep-color-well::-webkit-color-swatch-wrapper { padding: 0; }
    .ep-color-well::-webkit-color-swatch { border: 0; border-radius: 50%; }
    .ep-color-well::-moz-color-swatch { border: 0; border-radius: 50%; }
    .ep-theme-light .ep-color-well {
      border-color: rgba(0, 0, 0, 0.22);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12), inset 0 0 0 1px rgba(255, 255, 255, 0.45);
    }
    .ep-root.ep-glass .ep-color-card {
      background: rgba(255, 255, 255, 0.07);
      border-color: rgba(255, 255, 255, 0.14);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.10);
    }
    .ep-root.ep-glass .ep-color-row { border-top-color: rgba(255, 255, 255, 0.10); }
    .ep-root.ep-glass.ep-theme-light .ep-color-card {
      background: rgba(255, 255, 255, 0.56);
      border-color: rgba(255, 255, 255, 0.76);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.85), 0 1px 2px rgba(0, 0, 0, 0.04);
    }
    .ep-root.ep-glass.ep-theme-light .ep-color-row { border-top-color: rgba(0, 0, 0, 0.08); }
    @media (prefers-reduced-transparency: reduce) {
      .ep-root.ep-glass .ep-color-card { background: var(--ep-card); }
    }
    /* Subtle disabled state outside glass mode too */
    .ep-inp:disabled { opacity: 0.45; cursor: not-allowed; }
    .ep-fluct-row { transition: opacity 0.18s ease; }
    .ep-fluct-row.off { opacity: 0.55; }

    @media (prefers-reduced-transparency: reduce) {
      .ep-root.ep-glass .ep-sidebar,
      .ep-root.ep-glass .ep-edge-btn,
      .ep-root.ep-glass .ep-sb-hdr,
      .ep-root.ep-glass .ep-sb-ftr,
      .ep-root.ep-glass .ep-card,
      .ep-root.ep-glass .ep-field,
      .ep-root.ep-glass .ep-toggle-row,
      .ep-root.ep-glass .ep-style-card,
      .ep-root.ep-glass .ep-board-status,
      .ep-root.ep-glass .ep-sec-btn {
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
        background: var(--ep-card);
      }
      .ep-root.ep-glass .ep-sidebar,
      .ep-root.ep-glass .ep-edge-btn {
        background: var(--ep-bg);
      }
    }

    /* Vertical floating EP pill inset 10px off the right edge to avoid Android back gesture */
    .ep-edge-btn {
      position: fixed;
      right: 10px;
      top: 50%;
      transform: translateY(-50%);
      z-index: 999990;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      gap: 7px;
      padding: 10px 7px;
      min-width: 36px;
      border: 1px solid var(--ep-border-strong);
      border-radius: 14px;
      background: var(--ep-bar);
      color: var(--ep-text);
      font-family: var(--ep-font);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.03em;
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      box-shadow: -2px 2px 10px rgba(0, 0, 0, 0.28);
      transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), background 0.18s ease, opacity 0.2s ease, top 0.18s ease;
    }
    .ep-edge-btn.dragging {
      cursor: grabbing;
      transition: background 0.18s ease, opacity 0.18s ease;
      transform: translateY(-50%) scale(1.03);
    }
    .ep-edge-btn:hover { background: var(--ep-card); }
    .ep-edge-btn.hidden { opacity: 0; pointer-events: none; transform: translate(100%, -50%); }

    /* Fixed bottom-right button when running as PC/Firefox extension */
    .ep-edge-btn.ep-ext-fab {
      top: auto !important;
      bottom: 18px !important;
      right: 18px !important;
      transform: none !important;
      flex-direction: row;
      padding: 9px 12px;
      border: 1px solid var(--ep-border-strong);
      border-radius: 10px;
      cursor: pointer;
      touch-action: manipulation;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);
    }
    .ep-edge-btn.ep-ext-fab.hidden { opacity: 0; pointer-events: none; transform: translateY(12px) !important; }

    .ep-edge-readout { display: none !important; }
    .ep-pill-act {
      background: transparent;
      border: 0;
      padding: 2px 3px;
      margin: 0;
      color: var(--ep-muted);
      font-family: var(--ep-mono);
      font-size: 12px;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 4px;
      touch-action: manipulation;
    }
    .ep-pill-act:active { opacity: 0.6; transform: scale(0.92); }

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
      box-shadow: 0 0 0 2px var(--ep-mint-soft);
    }
    .ep-dot.opp {
      background: var(--ep-rose);
      box-shadow: 0 0 0 2px var(--ep-rose-soft);
    }
    .ep-dot.pulse {
      animation: epPulse 1.3s ease-in-out infinite;
    }
    @keyframes epPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.82); }
    }

    /* Scrim + Right-Hand Sidebar Drawer */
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
      width: min(334px, 88vw);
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
      transition: background 0.15s ease, color 0.15s ease, transform 0.12s ease;
    }
    .ep-icon-btn:hover { background: var(--ep-card); color: var(--ep-text); }
    .ep-icon-btn:active { transform: scale(0.92); }

    /* Tabs with sliding indicator underline */
    .ep-sb-tabs {
      position: relative;
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 0;
      padding: 7px 10px 9px;
      border-bottom: 1px solid var(--ep-border);
      flex-shrink: 0;
    }
    .ep-sb-tab {
      position: relative;
      z-index: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      text-align: center;
      border: none;
      outline: none;
      -webkit-tap-highlight-color: transparent;
      background: transparent;
      color: var(--ep-muted);
      font-family: var(--ep-font);
      font-size: 11px;
      font-weight: 700;
      padding: 6px 4px;
      border-radius: 7px;
      cursor: pointer;
      transition: color 0.18s ease;
    }
    .ep-sb-tab:hover { color: var(--ep-text); }
    .ep-sb-tab:focus-visible { box-shadow: inset 0 0 0 1.5px var(--ep-cyan); }
    .ep-sb-tab.act { color: var(--ep-cyan); }
    .ep-tab-indicator {
      position: absolute;
      bottom: 2px;
      left: 10px;
      width: calc((100% - 20px) / 4);
      height: 2.5px;
      border-radius: 2px;
      background: var(--ep-cyan);
      transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
      pointer-events: none;
    }

    .ep-sb-body {
      flex: 1;
      overflow-y: auto;
      padding: 11px 12px 22px;
    }
    .ep-sb-pane { display: none; }
    .ep-sb-pane.act {
      display: block;
      animation: epFadeIn 0.2s cubic-bezier(0.22, 1, 0.36, 1);
    }
    @keyframes epFadeIn {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }

    /* Live Board Status Pill */
    .ep-board-status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 9px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 700;
      margin-bottom: 8px;
      background: var(--ep-card);
      border: 1px solid var(--ep-border);
      color: var(--ep-muted);
      transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease;
    }
    .ep-board-status.ok {
      background: var(--ep-mint-soft);
      border-color: rgba(16, 185, 129, 0.35);
      color: var(--ep-mint);
    }
    .ep-board-status.warn {
      background: var(--ep-amber-soft);
      border-color: rgba(251, 191, 36, 0.35);
      color: var(--ep-amber);
    }
    .ep-board-status.miss {
      background: var(--ep-rose-soft);
      border-color: rgba(251, 113, 133, 0.30);
      color: var(--ep-rose);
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
    .ep-toast.vis { display: block; animation: epFadeIn 0.16s ease; }

    .ep-action-row {
      display: flex;
      align-items: center;
      gap: 6px;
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
    .ep-cta:active { transform: scale(0.96); }
    .ep-cta.stop {
      background: var(--ep-rose-soft);
      color: var(--ep-rose);
      border: 1px solid rgba(251, 113, 133, 0.35);
    }

    .ep-reload-btn {
      height: 36px;
      width: 36px;
      flex-shrink: 0;
      border-radius: 9px;
      border: 1px solid var(--ep-border);
      background: var(--ep-card);
      color: var(--ep-text);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background 0.15s ease, transform 0.15s ease, border-color 0.15s ease;
    }
    .ep-reload-btn:hover { background: var(--ep-card-hover); border-color: var(--ep-border-strong); }
    .ep-reload-btn:active { transform: scale(0.92); }
    .ep-reload-btn.spin svg { animation: epSpin 0.45s ease; }
    .ep-flip-btn {
      height: 36px;
      padding: 0 10px;
      flex-shrink: 0;
      border-radius: 8px;
      border: 1px solid var(--ep-border-strong);
      background: var(--ep-card);
      color: var(--ep-text);
      font-family: var(--ep-mono);
      font-size: 13px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background 0.15s ease, transform 0.15s ease;
    }
    .ep-flip-btn:hover { background: var(--ep-card-hover); }
    .ep-flip-btn:active { transform: scale(0.92); }
    #ep-orient-btn {
      border-color: var(--ep-border);
      background: var(--ep-card);
    }
    #ep-orient-btn .ep-pos-k { color: var(--ep-muted); }
    @keyframes epSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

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
      position: relative;
      width: 100%;
      height: 5px;
      border-radius: 3px;
      background: rgba(0, 0, 0, 0.25);
      overflow: hidden;
      margin-bottom: 7px;
    }
    .ep-root.ep-theme-light .ep-eval-track { background: rgba(15, 23, 42, 0.12); }
    .ep-eval-track.searching::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.38), transparent);
      transform: translateX(-100%);
      animation: epShimmer 1.25s ease-in-out infinite;
    }
    @keyframes epShimmer {
      100% { transform: translateX(100%); }
    }
    .ep-eval-fill {
      height: 100%;
      width: 50%;
      background: var(--ep-cyan);
      transition: width 0.24s cubic-bezier(0.22, 1, 0.36, 1), background 0.2s ease;
    }

    .ep-rs { font-size: 11.5px; color: var(--ep-sec); margin-bottom: 4px; line-height: 1.38; }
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

    /* v3.9.1 Analyze QoL Cards */
    .ep-pos-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 5px;
      margin-bottom: 7px;
    }
    .ep-pos-stat {
      background: var(--ep-bg);
      border: 1px solid var(--ep-border);
      border-radius: 7px;
      padding: 5px 6px;
      text-align: center;
    }
    .ep-pos-k { font-size: 9px; font-weight: 700; text-transform: uppercase; color: var(--ep-muted); letter-spacing: 0.04em; }
    .ep-pos-v { font-family: var(--ep-mono); font-size: 11px; font-weight: 700; color: var(--ep-text); margin-top: 1px; }
    .ep-mat-bar {
      height: 4px;
      border-radius: 2px;
      background: rgba(148, 163, 184, 0.25);
      overflow: hidden;
      margin: 5px 0 7px;
    }
    .ep-mat-fill { height: 100%; width: 50%; background: var(--ep-text); transition: width 0.2s ease; }
    .ep-fen-row {
      display: flex;
      align-items: center;
      gap: 6px;
      background: var(--ep-bg);
      border: 1px solid var(--ep-border);
      border-radius: 7px;
      padding: 4px 7px;
    }
    .ep-fen-txt {
      flex: 1;
      font-family: var(--ep-mono);
      font-size: 9.5px;
      color: var(--ep-sec);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ep-mini-btn {
      border: 1px solid var(--ep-border-strong);
      border-radius: 6px;
      background: var(--ep-card);
      color: var(--ep-cyan);
      font-family: var(--ep-font);
      font-size: 10px;
      font-weight: 700;
      padding: 3px 8px;
      cursor: pointer;
      flex-shrink: 0;
      transition: background 0.14s ease, transform 0.12s ease;
    }
    .ep-mini-btn:active { transform: scale(0.95); }
    .ep-chip-row {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 5px;
      margin-bottom: 9px;
    }
    .ep-chip-row.c3 { grid-template-columns: repeat(3, 1fr); }
    .ep-chip {
      height: 30px;
      border: 1px solid var(--ep-border);
      border-radius: 7px;
      background: var(--ep-card);
      color: var(--ep-muted);
      font-family: var(--ep-mono);
      font-size: 10.5px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
    }
    .ep-chip:active { transform: scale(0.95); }
    .ep-chip.act {
      background: var(--ep-cyan-soft);
      border-color: var(--ep-cyan);
      color: var(--ep-cyan);
    }
    .ep-eval-strip {
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      gap: 5px;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      box-sizing: border-box;
      overflow-x: auto;
      overflow-y: hidden;
      -webkit-overflow-scrolling: touch;
      padding: 2px 1px 7px;
      margin-bottom: 6px;
      border-bottom: 1px solid rgba(255,255,255,0.08);
      scrollbar-width: none;
    }
    .ep-eval-strip::-webkit-scrollbar { display: none; }
    .ep-eval-pill {
      flex: 0 0 auto;
      font-family: var(--ep-mono);
      font-size: 10.5px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      line-height: 1.25;
      padding: 3px 7px;
      border-radius: 7px;
      background: rgba(255,255,255,0.08);
      border: 1px solid rgba(255,255,255,0.08);
      color: var(--ep-text);
      white-space: nowrap;
    }
    .ep-eval-pill.pos { background: rgba(48,209,88,0.16); border-color: rgba(48,209,88,0.32); color: #7CF29A; }
    .ep-eval-pill.neg { background: rgba(255,69,58,0.16); border-color: rgba(255,69,58,0.32); color: #FF8E87; }
    .ep-eval-pill.mate { background: rgba(255,214,10,0.18); border-color: rgba(255,214,10,0.38); color: #FFE066; }
    .ep-eval-pill.latest { border-color: rgba(255,255,255,0.45); box-shadow: 0 0 0 1px rgba(255,255,255,0.18); }
    .ep-custom-card {
      margin-top: 8px;
      padding: 10px;
      border-radius: 10px;
      background: rgba(255,255,255,0.04);
      border: 1px solid rgba(255,255,255,0.1);
    }
    .ep-hist-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      max-height: 150px;
      overflow-y: auto;
    }
    .ep-hist-empty { font-size: 10.5px; color: var(--ep-muted); }
    .ep-hist-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 7px;
      border-radius: 6px;
      background: var(--ep-bg);
      font-family: var(--ep-mono);
      font-size: 10.5px;
      color: var(--ep-sec);
    }
    .ep-hist-ev { font-weight: 700; color: var(--ep-cyan); }
    .ep-hist-ev.pos { color: var(--ep-mint); }
    .ep-hist-ev.neg { color: var(--ep-rose); }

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
      transition: background 0.15s ease;
    }
    .ep-toggle-row:active { transform: scale(0.99); }
    .ep-toggle-row input {
      accent-color: #30D158;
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
      transition: border-color 0.16s ease, background 0.16s ease, transform 0.12s ease;
    }
    .ep-style-card:hover { background: var(--ep-card-hover); }
    .ep-style-card:active { transform: scale(0.98); }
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

    /* About & Diagnostics */
    .ep-about-sec {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ep-cyan);
      margin: 12px 0 5px;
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
      line-height: 1.35;
    }
    .ep-swatch {
      display: inline-block;
      width: 12px;
      height: 3px;
      border-radius: 2px;
      vertical-align: middle;
      margin-right: 6px;
    }
    .ep-sec-btn {
      width: 100%;
      height: 34px;
      border: 1px solid var(--ep-border-strong);
      border-radius: 8px;
      background: var(--ep-card);
      color: var(--ep-cyan);
      font-family: var(--ep-font);
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s ease, transform 0.12s ease;
      margin-top: 4px;
    }
    .ep-sec-btn:hover { background: var(--ep-card-hover); }
    .ep-sec-btn:active { transform: scale(0.98); }
    .ep-diag-pre {
      display: none;
      margin-top: 7px;
      padding: 8px;
      border-radius: 8px;
      background: var(--ep-bg);
      border: 1px solid var(--ep-border);
      color: var(--ep-sec);
      font-family: var(--ep-mono);
      font-size: 9.5px;
      line-height: 1.35;
      max-height: 160px;
      overflow: auto;
      white-space: pre-wrap;
      word-break: break-word;
      user-select: text;
      -webkit-user-select: text;
    }
    .ep-diag-pre.vis { display: block; }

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
      will-change: transform, opacity;
      transform: translateZ(0);
      animation: epArrowIn 0.18s ease;
    }
    @keyframes epArrowIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    @media (prefers-reduced-motion: reduce) {
      .ep-sidebar, .ep-scrim, .ep-edge-btn, .ep-eval-fill, .ep-tab-indicator, .ep-sb-pane.act, #ep-arrow-svg {
        transition: none !important;
        animation: none !important;
      }
      .ep-dot.pulse, .ep-eval-track.searching::after, .ep-reload-btn.spin svg {
        animation: none !important;
      }
    }
  `;
  document.head.appendChild(css);

  // =========================================================================
  // DOM Construction
  // =========================================================================
  const ICON_PLAY = `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
  const ICON_STOP = `<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`;
  const ICON_RELOAD = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>`;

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
    <div role="button" tabindex="0" class="ep-edge-btn${IS_EXT_SHIM ? ' ep-ext-fab' : ''}" id="ep-edge-btn" aria-label="Open EvalPulse Sidebar">
      <span class="ep-dot" id="ep-edge-dot"></span>
      <span>EP</span>
      <span class="ep-edge-readout" id="ep-edge-readout"></span>
      <button type="button" class="ep-pill-act" id="ep-pill-flip" title="Flip board orientation" aria-label="Flip board orientation">⇄</button>
      <button type="button" class="ep-pill-act" id="ep-pill-reset" title="Re-sync board" aria-label="Re-sync board">↻</button>
    </div>

    <div class="ep-scrim" id="ep-scrim"></div>

    <aside class="ep-sidebar" id="ep-sidebar" role="complementary" aria-label="EvalPulse Sidebar">
      <div class="ep-sb-hdr">
        <div class="ep-brand">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
            <path d="M2 13h4l2-5 3 10 3-13 2 8h6" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ep-cyan)"/>
          </svg>
          <span>Eval<span class="ep-brand-acc">Pulse</span></span>
          <span class="ep-ver">v4.1.5</span>
        </div>
        <div class="ep-hdr-actions">
          <button type="button" class="ep-icon-btn" id="ep-theme-btn" title="Toggle theme" aria-label="Toggle theme">◐</button>
          <button type="button" class="ep-icon-btn" id="ep-close-btn" title="Close sidebar" aria-label="Close sidebar">×</button>
        </div>
      </div>

      <div class="ep-sb-tabs" id="ep-sb-tabs">
        <button type="button" class="ep-sb-tab" data-t="analyze">Analyze</button>
        <button type="button" class="ep-sb-tab" data-t="engine">Engine</button>
        <button type="button" class="ep-sb-tab" data-t="style">Style</button>
        <button type="button" class="ep-sb-tab" data-t="about">About</button>
        <span class="ep-tab-indicator" id="ep-tab-indicator"></span>
      </div>

      <div class="ep-sb-body">
        <!-- Analyze Tab -->
        <div class="ep-sb-pane" id="ep-pane-analyze">
          <div class="ep-board-status" id="ep-board-status">
            <span class="ep-dot" id="ep-board-dot"></span>
            <span id="ep-board-status-txt">Checking board…</span>
          </div>

          <div class="ep-toast" id="ep-toast"></div>

          <div class="ep-action-row">
            <button type="button" class="ep-cta" id="ep-start">${ICON_PLAY}<span>Start Analysis</span></button>
            <button type="button" class="ep-reload-btn" id="ep-reload-btn" title="Re-sync / reload board" aria-label="Re-sync board">${ICON_RELOAD}</button>
            <button type="button" class="ep-flip-btn" id="ep-header-flip-btn" title="Flip board orientation (White / Black)" aria-label="Flip board orientation">⇄</button>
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
            <div class="ep-eval-track" id="ep-eval-track"><div class="ep-eval-fill" id="ep-eval-fill"></div></div>
            <div class="ep-rs" id="ep-rs">Open a board on ${ADAPTER.name} to begin.</div>
            <div class="ep-meta-row">
              <div class="ep-th" id="ep-th"></div>
              <div class="ep-diag" id="ep-diag"></div>
            </div>
            <div class="ep-lines" id="ep-lines"></div>
          </div>

          <div class="ep-card" style="display:flex;justify-content:space-between;align-items:center;font-size:11px;padding:8px 11px;">
            <span style="color:var(--ep-muted);">Style · <strong id="ep-active-style-lbl" style="color:var(--ep-cyan);">Engine Best</strong></span>
            <span id="ep-active-target-lbl" style="font-family:var(--ep-mono);font-weight:700;">1600 Elo · d14</span>
          </div>

          <!-- Compact Position Info + Material Balance -->
          <div class="ep-card">
            <div class="ep-pos-grid">
              <div class="ep-pos-stat">
                <div class="ep-pos-k">Turn</div>
                <div class="ep-pos-v" id="ep-pos-turn">—</div>
              </div>
              <div class="ep-pos-stat">
                <div class="ep-pos-k">Move</div>
                <div class="ep-pos-v" id="ep-pos-move">—</div>
              </div>
              <div class="ep-pos-stat" id="ep-orient-btn" style="cursor:pointer;" title="Tap to flip arrow orientation">
                <div class="ep-pos-k">Board ⇄</div>
                <div class="ep-pos-v" id="ep-pos-orient">—</div>
              </div>
            </div>
            <div style="display:flex;justify-content:space-between;gap:8px;font-size:10.5px;color:var(--ep-muted);margin-bottom:2px;">
              <span style="flex-shrink:0;">Opening</span>
              <strong id="ep-opening-txt" style="color:var(--ep-cyan);text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">—</strong>
            </div>
            <div id="ep-opening-style" style="font-size:9.5px;color:var(--ep-muted);text-align:right;margin-bottom:2px;min-height:11px;"></div>
            <div id="ep-opening-book" style="font-family:var(--ep-mono);font-size:9.5px;color:var(--ep-cyan);text-align:right;margin-bottom:5px;min-height:11px;"></div>
            <div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--ep-muted);">
              <span>Material</span>
              <strong id="ep-mat-lbl" style="font-family:var(--ep-mono);color:var(--ep-text);">Even</strong>
            </div>
            <div class="ep-mat-bar"><div class="ep-mat-fill" id="ep-mat-fill"></div></div>
            <div class="ep-fen-row">
              <span class="ep-fen-txt" id="ep-fen-txt">No FEN yet</span>
              <button type="button" class="ep-mini-btn" id="ep-copy-pgn">Copy PGN</button>
              <button type="button" class="ep-mini-btn" id="ep-copy-fen">Copy FEN</button>
            </div>
          </div>

          <!-- Quick Strength Presets -->
          <div class="ep-chip-row" id="ep-elo-presets">
            <button type="button" class="ep-chip" data-elo="800">800</button>
            <button type="button" class="ep-chip" data-elo="1200">1200</button>
            <button type="button" class="ep-chip" data-elo="1500">1500</button>
            <button type="button" class="ep-chip" data-elo="1800">1800</button>
            <button type="button" class="ep-chip" data-elo="2100">2100</button>
            <button type="button" class="ep-chip" data-elo="2400">2400</button>
            <button type="button" class="ep-chip" data-elo="2800">2800</button>
            <button type="button" class="ep-chip" data-elo="3200">Max</button>
          </div>

          <!-- Quick Toggles -->
          <div class="ep-chip-row c3">
            <button type="button" class="ep-chip" id="ep-qt-thr">Threat</button>
            <button type="button" class="ep-chip" id="ep-qt-eng">Alt #1</button>
            <button type="button" class="ep-chip" id="ep-qt-max">3200 Alt</button>
          </div>

          <!-- Recent Eval Log -->
          <div class="ep-card" style="min-width:0;max-width:100%;overflow:hidden;">
            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--ep-muted);margin-bottom:6px;">Recent Eval Log</div>
            <div class="ep-eval-strip" id="ep-eval-strip"></div>
            <div class="ep-hist-list" id="ep-hist-list">
              <div class="ep-hist-empty">Start analysis to track eval shifts.</div>
            </div>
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

          <label class="ep-toggle-row">
            <span>Fluctuate Elo Range (Exact)</span>
            <input type="checkbox" id="ep-elo-fluctuate" ${settings.eloFluctuate ? 'checked' : ''}>
          </label>
          <div class="ep-grid-2 ep-fluct-row ${settings.eloFluctuate ? '' : 'off'}" id="ep-fluct-row">
            <div class="ep-field">
              <label class="ep-lbl" for="ep-elo-min">Min Elo <b>${Core.LIMITS.elo.min}–${Core.LIMITS.elo.max}</b></label>
              <input type="number" inputmode="numeric" class="ep-inp" id="ep-elo-min"
                     min="${Core.LIMITS.elo.min}" max="${Core.LIMITS.elo.max}" step="1" value="${settings.eloMin}"
                     ${settings.eloFluctuate ? '' : 'disabled'}>
              <div class="ep-err" id="ep-elo-min-err"></div>
            </div>
            <div class="ep-field">
              <label class="ep-lbl" for="ep-elo-max">Max Elo <b>${Core.LIMITS.elo.min}–${Core.LIMITS.elo.max}</b></label>
              <input type="number" inputmode="numeric" class="ep-inp" id="ep-elo-max"
                     min="${Core.LIMITS.elo.min}" max="${Core.LIMITS.elo.max}" step="1" value="${settings.eloMax}"
                     ${settings.eloFluctuate ? '' : 'disabled'}>
              <div class="ep-err" id="ep-elo-max-err"></div>
            </div>
          </div>

          <div class="ep-grid-2">
            <div class="ep-field">
              <label class="ep-lbl" for="ep-threads">Threads</label>
              ${IS_EXT_SHIM
                ? '<div class="ep-inp" style="display:flex;align-items:center;opacity:0.78;cursor:default;">1 (WASM)</div>'
                : `<select class="ep-sel" id="ep-threads">
                <option value="1" ${settings.threads === 1 ? 'selected' : ''}>1 Thread</option>
                <option value="2" ${settings.threads === 2 ? 'selected' : ''}>2 Threads</option>
                <option value="3" ${settings.threads === 3 ? 'selected' : ''}>3 Threads</option>
                <option value="4" ${settings.threads === 4 ? 'selected' : ''}>4 Threads</option>
                <option value="6" ${settings.threads === 6 ? 'selected' : ''}>6 Threads</option>
                <option value="8" ${settings.threads === 8 ? 'selected' : ''}>8 Threads</option>
              </select>`}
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

          <label class="ep-toggle-row">
            <span>Frosted Glass UI</span>
            <input type="checkbox" id="ep-glass-mode" ${settings.glassMode ? 'checked' : ''}>
          </label>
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
          <label class="ep-toggle-row">
            <span>Premove Arrow (Opponent Turn Only)</span>
            <input type="checkbox" id="ep-showpremove" ${settings.showPremoveArrow ? 'checked' : ''}>
          </label>
          <label class="ep-toggle-row" for="ep-adaptive-depth">
            <span>Adaptive Depth (Time Trouble)</span>
            <input type="checkbox" id="ep-adaptive-depth" ${settings.adaptiveDepth ? 'checked' : ''}>
          </label>
          <div class="ep-grid2" id="ep-adaptive-opts" style="${settings.adaptiveDepth ? '' : 'opacity:0.55;'}">
            <div class="ep-field">
              <label class="ep-lbl" for="ep-adaptive-sec">Trigger Under (sec)</label>
              <input type="number" class="ep-inp" id="ep-adaptive-sec" min="5" max="180" value="${settings.adaptiveDepthSec}">
            </div>
            <div class="ep-field">
              <label class="ep-lbl" for="ep-adaptive-level">Time-Trouble Depth</label>
              <input type="number" class="ep-inp" id="ep-adaptive-level" min="4" max="14" value="${settings.adaptiveDepthLevel}">
            </div>
          </div>
          <div class="ep-field">
            <label class="ep-lbl" for="ep-premove-source">Premove Arrow Source</label>
            <select class="ep-sel" id="ep-premove-source">
              <option value="max" ${settings.premoveSource === 'max' ? 'selected' : ''}>3200 (Best)</option>
              <option value="personality" ${settings.premoveSource === 'personality' ? 'selected' : ''}>Active Elo / Personality</option>
            </select>
          </div>
          <div class="ep-field">
            <label class="ep-lbl" for="ep-alt-source">Alt #1 Arrow Source</label>
            <select class="ep-sel" id="ep-alt-source">
              <option value="active" ${settings.altArrowSource === 'active' ? 'selected' : ''}>Active Elo</option>
              <option value="max" ${settings.altArrowSource === 'max' ? 'selected' : ''}>3200 (Max)</option>
            </select>
          </div>

          <div class="ep-color-card" id="ep-arrow-colors-card">
            <div class="ep-color-hdr">
              <span>Arrow Colors</span>
              <button type="button" class="ep-mini-btn" id="ep-arrow-reset" style="padding:3px 8px;font-size:10px;">Reset</button>
            </div>
            <div class="ep-color-row">
              <span>Primary Move</span>
              <div class="ep-color-ctrl">
                <span class="ep-color-hex" id="ep-hex-primary">${getArrowColors().primary}</span>
                <input type="color" class="ep-color-well" id="ep-col-primary" value="${getArrowColors().primary}" aria-label="Primary move arrow color">
              </div>
            </div>
            <div class="ep-color-row">
              <span>Alt #1 / Engine Line</span>
              <div class="ep-color-ctrl">
                <span class="ep-color-hex" id="ep-hex-alt">${getArrowColors().alt}</span>
                <input type="color" class="ep-color-well" id="ep-col-alt" value="${getArrowColors().alt}" aria-label="Alt 1 arrow color">
              </div>
            </div>
            <div class="ep-color-row">
              <span>Opponent Threat</span>
              <div class="ep-color-ctrl">
                <span class="ep-color-hex" id="ep-hex-threat">${getArrowColors().threat}</span>
                <input type="color" class="ep-color-well" id="ep-col-threat" value="${getArrowColors().threat}" aria-label="Opponent threat arrow color">
              </div>
            </div>
            <div class="ep-color-row">
              <span>Forced Mate Premove</span>
              <div class="ep-color-ctrl">
                <span class="ep-color-hex" id="ep-hex-mate">${getArrowColors().mate}</span>
                <input type="color" class="ep-color-well" id="ep-col-mate" value="${getArrowColors().mate}" aria-label="Forced mate arrow color">
              </div>
            </div>
            <div class="ep-color-row">
              <span>Expected Premove</span>
              <div class="ep-color-ctrl">
                <span class="ep-color-hex" id="ep-hex-premove">${getArrowColors().premove}</span>
                <input type="color" class="ep-color-well" id="ep-col-premove" value="${getArrowColors().premove}" aria-label="Expected premove arrow color">
              </div>
            </div>
          </div>
        </div>

        <!-- Style Tab (Personality Selection Cards) -->
        <div class="ep-sb-pane" id="ep-pane-style">
          <div class="ep-style-grid" id="ep-style-grid">
            ${buildStyleCardsHtml()}
          </div>
          <div class="ep-custom-card" id="ep-custom-sliders">
            <div class="ep-grid2">
              <div class="ep-field">
                <label class="ep-lbl" for="ep-agg-inp">Aggression / Risk <span class="ep-range">1–100</span></label>
                <input type="number" class="ep-inp" id="ep-agg-inp" min="1" max="100" inputmode="numeric" value="${settings.customAggression}">
              </div>
              <div class="ep-field">
                <label class="ep-lbl" for="ep-simp-inp">Simplification <span class="ep-range">1–100</span></label>
                <input type="number" class="ep-inp" id="ep-simp-inp" min="1" max="100" inputmode="numeric" value="${settings.customSimplification}">
              </div>
            </div>
          </div>
        </div>

        <!-- About Tab -->
        <div class="ep-sb-pane" id="ep-pane-about">
          <div class="ep-about-sec">EvalPulse v4.1.5</div>
          <div class="ep-rs" style="margin-bottom:6px;">
            Unified ${ENGINE_LABEL} sidebar for Chess.com, Lichess, and TakeTakeTake. Free, open-source, and offline-first.
          </div>

          <div class="ep-about-sec">Engine Settings Guide</div>
          <ul class="ep-about-list">
            <li><b>Elo (800–3200):</b> Caps Stockfish's playing strength. Setting <b>3200</b> disables strength limiting (Max). Below 1320 uses Skill Level + node limits.</li>
            <li><b>Depth (1–30):</b> How many plies (half-moves) ahead Stockfish tries to search. Higher depth finds deeper tactics but takes longer. Mobile sweet spot: <b>12–16</b>.</li>
            <li><b>Threads (1–8):</b> Number of CPU cores used (locked to <b>1</b> on PC Extension WASM). More threads search faster but use more battery and heat. Recommended on Android: <b>2–4</b>.</li>
            <li><b>Hash (16–512 MB):</b> Memory for Stockfish's transposition table so it remembers positions it already analyzed. Recommended: <b>64 MB</b> (Android) / <b>128 MB</b> (PC Extension).</li>
            <li><b>MultiPV (1–6):</b> How many top candidate moves are calculated at once. Set <b>1</b> for maximum speed, <b>3</b> for balanced variety, or <b>5–6</b> for stronger personality choice (slower on mobile).</li>
            <li><b>Depth 18+ &amp; 3200 Alt:</b> At <b>Depth 18+</b>, iterative deepening takes exponentially longer on mobile CPUs, so closely ranked moves can oscillate/flicker as each new ply finishes. Enabling <b>3200 Alt</b> also triggers a second sequential search pass (capped at Depth 16) after your active-Elo search completes. Recommended <b>Mobile (Android):</b> <b>Depth 12–16</b>, <b>Threads = 2</b>, <b>Hash = 64–128 MB</b>. Recommended <b>PC Extension (WASM):</b> <b>Depth 16–20</b>, <b>Threads = 1 (locked)</b>, <b>Hash = 128–256 MB</b>.</li>
          </ul>

          <div class="ep-about-sec">Fluctuate Elo Legend</div>
          <ul class="ep-about-list">
            <li><b>Exact Range:</b> Rolls any whole integer inside your <b>Min–Max</b> Elo inputs (e.g. <code>1834</code>, <code>1932</code>), not just round hundreds.</li>
            <li><b>Your Turn Only:</b> Your rolled Elo stays locked during the opponent's turn and only rolls a new number when it becomes your turn again.</li>
            <li><b>Opponent Strength:</b> The opponent's turn always calculates at <b>3200 (Max)</b> so threat arrows and forced-mate replies use full Stockfish strength.</li>
            <li><b>Engine Limit:</b> ${ENGINE_LABEL}'s <code>UCI_Elo</code> accepts exact integers inside <b>1320–3190</b>. Below 1320, Stockfish clamps to 1320 while style selection continues scaling lower.</li>
          </ul>

          <div class="ep-about-sec">Custom Style Inputs</div>
          <ul class="ep-about-list">
            <li><b>Aggression / Risk (1–100):</b> Higher values favor king-zone attacks, captures, checks, sacrifices, and forward pushes—and widen the allowed Elo gap multiplier (<b>0.80×</b> at 0 up to <b>1.60×</b> at 100).</li>
            <li><b>Simplification (1–100):</b> Higher values favor calm positional moves, safe piece trades (especially when ahead), castling, and king safety while lowering risk tolerance for loose sacrifices.</li>
            <li><b>Auto-Switch:</b> Editing either input (auto-clamped to 1–100) automatically selects the <b>Custom Style</b> preset and re-runs active analysis.</li>
          </ul>

          <div class="ep-about-sec">Adaptive Depth (Time Trouble)</div>
          <ul class="ep-about-list">
            <li><b>Toggle &amp; Threshold:</b> When enabled, EvalPulse watches your visible game clock on <b>Chess.com</b>, <b>Lichess</b>, and <b>TakeTakeTake</b>. Once your remaining time drops at or below <b>Trigger Under (sec)</b> (5–180s), it caps search depth to <b>Time-Trouble Depth</b> (4–14).</li>
            <li><b>Automatic Restore:</b> Above the threshold (or when no visible clock is found), it uses your normal <b>Depth</b> setting.</li>
          </ul>

          <div class="ep-about-sec">Arrow Legend</div>
          <ul class="ep-about-list">
            <li><span class="ep-swatch" id="ep-sw-primary" style="background:${getArrowColors().primary};"></span><b>Primary:</b> Recommended move for selected style</li>
            <li><span class="ep-swatch" id="ep-sw-alt" style="background:${getArrowColors().alt};"></span><b>Alt #1:</b> ${ENGINE_LABEL} #1 line (Active Elo or 3200 Max) — hidden when identical to Primary</li>
            <li><span class="ep-swatch" id="ep-sw-threat" style="background:${getArrowColors().threat};"></span><b>Threat (dashed):</b> Opponent threat / reply</li>
            <li><span class="ep-swatch" id="ep-sw-mate" style="background:${getArrowColors().mate};"></span><b>Forced Mate (numbered dashed):</b> Strictly forced mate premove sequence (only when opponent has 1 legal reply)</li>
            <li><span class="ep-swatch" id="ep-sw-premove" style="background:${getArrowColors().premove};"></span><b>Premove Arrow (dashed P):</b> Opponent-turn-only expected reply to the opponent's predicted move (<b>3200 Best</b> or full <b>Active Elo / Personality</b> pass, toggleable in Engine tab — not guaranteed)</li>
            <li><span class="ep-promo-pill" style="padding:1px 4px;font-size:9px;margin-right:4px;">=N</span><b>Badge:</b> Explicit promotion piece (Q, R, B, N)</li>
          </ul>

          <div class="ep-about-sec">Board DOM Diagnostic</div>
          <div class="ep-rs" style="font-size:10.5px;">
            Only runs when you tap the button below (zero cost during play). Copies detected board/piece markup to help tune site adapters like TakeTakeTake.
          </div>
          <button type="button" class="ep-sec-btn" id="ep-diag-btn">Inspect &amp; Copy Board DOM</button>
          <div style="display:flex;gap:6px;margin-top:8px;">
            <button type="button" class="ep-sec-btn" id="ep-export-cfg-btn" style="flex:1;">Export Settings</button>
            <button type="button" class="ep-sec-btn" id="ep-import-cfg-btn" style="flex:1;">Import Settings</button>
          </div>
          <pre class="ep-diag-pre" id="ep-diag-out"></pre>
        </div>
      </div>

      <div class="ep-sb-ftr">
        <span>${ADAPTER.name} · ${ENGINE_LABEL}</span>
        <span>v4.1.5</span>
      </div>
    </aside>
  `;
  document.body.appendChild(root);

  const $ = id => document.getElementById(id);

  // =========================================================================
  // Theme, Pill Positioning, Status & UI Helpers
  // =========================================================================
  function syncGlassModeToNative(pushToNative) {
    const enabled = Boolean(settings.glassMode);
    if (pushToNative && !IS_EXT_SHIM && window.NativeStockfish) {
      try {
        if (typeof window.NativeStockfish.setGlassMode === 'function') {
          window.NativeStockfish.setGlassMode(enabled);
        }
        if (typeof window.NativeStockfish.setTheme === 'function') {
          window.NativeStockfish.setTheme(settings.theme || 'dark');
        }
      } catch (_) {}
    }
    let padStyle = document.getElementById('ep-glass-pad');
    if (enabled && !IS_EXT_SHIM) {
      if (!padStyle) {
        padStyle = document.createElement('style');
        padStyle.id = 'ep-glass-pad';
        padStyle.textContent = 'body { padding-bottom: 72px !important; }';
        (document.head || document.documentElement).appendChild(padStyle);
      }
    } else if (padStyle) {
      padStyle.remove();
    }
  }

  function applyTheme(pushToNative) {
    let useLight = settings.theme === 'light';
    if (settings.theme === 'auto' && window.matchMedia) {
      useLight = window.matchMedia('(prefers-color-scheme: light)').matches;
    }
    root.classList.toggle('ep-theme-light', useLight);
    root.classList.toggle('ep-glass', Boolean(settings.glassMode));
    syncGlassModeToNative(Boolean(pushToNative));
  }

  window.__epSyncGlobalAppearance = function () {
    loadGlobalAppearanceFromNative();
    const g = $('ep-glass-mode');
    if (g) g.checked = Boolean(settings.glassMode);
    applyTheme(false);
  };

  window.__epSyncGlobalSettings = function () {
    if (IS_EXT_SHIM || !window.NativeStockfish || typeof window.NativeStockfish.getGlobalConfig !== 'function') return;
    try {
      const nativeRaw = window.NativeStockfish.getGlobalConfig();
      if (!nativeRaw || nativeRaw.length <= 2) return;
      settings = Core.validateSettings(JSON.parse(nativeRaw));
      loadGlobalAppearanceFromNative();
      syncControlsFromSettings();
    } catch (_) {}
  };

  function getSitePillTopPct() {
    const sp = settings.sitePrefs && settings.sitePrefs[SITE];
    if (sp && Number.isFinite(sp.pillTopPct)) return sp.pillTopPct;
    return settings.pillTopPct;
  }

  function applyPillPos() {
    const btn = $('ep-edge-btn');
    if (!btn) return;
    btn.style.top = `${getSitePillTopPct()}%`;
  }

  let pendingPillText = null;
  let pillRafId = 0;
  function setPillReadout(text) {
    pendingPillText = text;
    if (pillRafId) return;
    pillRafId = requestAnimationFrame(() => {
      pillRafId = 0;
      const el = $('ep-edge-readout');
      if (!el) return;
      const show = Boolean(settings.showPillReadout && running && pendingPillText);
      el.textContent = show ? pendingPillText : '';
      el.classList.toggle('vis', show);
    });
  }

  function setSearchingState(isSearching) {
    searching = Boolean(isSearching);
    const track = $('ep-eval-track');
    if (track) track.classList.toggle('searching', searching && running);
  }

  function updateBoardStatus() {
    const badge = $('ep-board-status');
    const txt = $('ep-board-status-txt');
    const dot = $('ep-board-dot');
    if (!badge || !txt || !dot) return;

    badge.classList.remove('ok', 'warn', 'miss');
    dot.classList.remove('you', 'opp', 'pulse');

    const board = ADAPTER.getBoard();
    if (board) {
      const grid = ADAPTER.getGrid(board);
      if (grid) {
        badge.classList.add('ok');
        dot.classList.add('you');
        txt.textContent = SITE === 'taketaketake.com' && lastSanState ? `Move-list synced (${lastSanState.plyCount} ply)` : `Board detected (${ADAPTER.name})`;
      } else {
        badge.classList.add('warn');
        txt.textContent = `Board found, waiting for pieces…`;
      }
      return;
    }

    const canvasCount = document.querySelectorAll('canvas').length;
    const iframeCount = document.querySelectorAll('iframe').length;
    if (SITE === 'taketaketake.com' && canvasCount > 0) {
      badge.classList.add('warn');
      txt.textContent = `Canvas board detected (DOM pieces unavailable)`;
    } else if (canvasCount > 0 || iframeCount > 0) {
      badge.classList.add('warn');
      txt.textContent = `No DOM board (${canvasCount} canvas, ${iframeCount} iframe)`;
    } else {
      badge.classList.add('miss');
      txt.textContent = `No live board found on ${ADAPTER.name}`;
    }
  }

  function setSidebarOpen(open) {
    sidebarOpen = Boolean(open);
    $('ep-sidebar').classList.toggle('open', sidebarOpen);
    $('ep-scrim').classList.toggle('open', sidebarOpen);
    $('ep-edge-btn').classList.toggle('hidden', sidebarOpen);
    if (sidebarOpen) updateBoardStatus();
  }

  const TAB_ORDER = ['analyze', 'engine', 'style', 'about'];
  function setTab(tabName) {
    settings.activeTab = TAB_ORDER.includes(tabName) ? tabName : 'analyze';
    root.querySelectorAll('.ep-sb-tab').forEach(b => {
      b.classList.toggle('act', b.dataset.t === settings.activeTab);
    });
    root.querySelectorAll('.ep-sb-pane').forEach(p => {
      p.classList.toggle('act', p.id === `ep-pane-${settings.activeTab}`);
    });
    const idx = TAB_ORDER.indexOf(settings.activeTab);
    const indicator = $('ep-tab-indicator');
    if (indicator) indicator.style.transform = `translateX(${idx * 100}%)`;
    if (settings.activeTab === 'analyze') updateBoardStatus();
    saveSettings();
  }

  function updateQuickChips() {
    $('ep-qt-thr')?.classList.toggle('act', settings.showThreat);
    $('ep-qt-eng')?.classList.toggle('act', settings.showEngineLine);
    $('ep-qt-max')?.classList.toggle('act', settings.altArrowSource === 'max');
    const activeElo = settings.isMaxElo ? 3200 : settings.elo;
    document.querySelectorAll('#ep-elo-presets .ep-chip').forEach(btn => {
      btn.classList.toggle('act', parseInt(btn.dataset.elo, 10) === activeElo);
    });
  }

  function updatePositionInfo(grid, fen) {
    const turnEl = $('ep-pos-turn');
    const moveEl = $('ep-pos-move');
    const orientEl = $('ep-pos-orient');
    const matLbl = $('ep-mat-lbl');
    const matFill = $('ep-mat-fill');
    const fenEl = $('ep-fen-txt');
    const openEl = $('ep-opening-txt');
    const styleEl = $('ep-opening-style');
    const bookEl = $('ep-opening-book');
    if (!grid && !fen) {
      lastMoveListRaw = '';
      lastParsedMoves = [];
      lastOpeningName = '';
      lastOpeningStyle = '';
      lastOpeningNextMoves = [];
      lastOpeningBookHint = '';
      if (turnEl) turnEl.textContent = '—';
      if (moveEl) moveEl.textContent = '—';
      if (orientEl) orientEl.textContent = '—';
      if (fenEl) fenEl.textContent = 'No FEN yet';
      if (openEl) openEl.textContent = '—';
      if (styleEl) styleEl.textContent = '';
      if (bookEl) bookEl.textContent = '';
      if (matLbl) matLbl.textContent = 'Even';
      if (matFill) {
        matFill.style.width = '50%';
        matFill.style.background = '#8E8E93';
      }
      return;
    }
    if (turnEl) turnEl.textContent = grid ? (currentSide === 'w' ? 'White' : 'Black') : '—';
    if (moveEl) moveEl.textContent = grid ? `#${fenState.fullMoveNumber}` : '—';
    if (orientEl) orientEl.textContent = grid ? (playerColor === 'w' ? 'White' : 'Black') : '—';
    if (fenEl) fenEl.textContent = fen || 'No FEN yet';
    if (openEl && (Core.detectOpeningInfo || Core.detectOpeningName)) {
      let rawText = '';
      if (SITE === 'taketaketake.com') {
        const mlEl = findTakeTakeTakeMoveListEl();
        if (mlEl) rawText = mlEl.innerText || '';
      } else if (SITE === 'chess.com') {
        const mvEl = document.querySelector('wc-simple-move-list, .move-list-wrapper, vertical-move-list');
        if (mvEl) rawText = mvEl.innerText || '';
      } else if (SITE === 'lichess.org') {
        const mvEl = document.querySelector('l4x, .moves');
        if (mvEl) rawText = mvEl.innerText || '';
      }
      if (rawText && rawText !== lastMoveListRaw) {
        lastMoveListRaw = rawText;
        lastParsedMoves = Core.parseMoveListText(rawText);
        const info = Core.detectOpeningInfo
          ? Core.detectOpeningInfo(lastParsedMoves)
          : { name: Core.detectOpeningName(lastParsedMoves), style: '' };
        if (info && info.name) {
          lastOpeningName = info.name;
          lastOpeningStyle = info.style || '';
          if (info.nextMoves && info.nextMoves.length > 0) {
            lastOpeningNextMoves = info.nextMoves.slice();
            lastOpeningBookHint = `Book: ${info.nextMoves.join(' · ')}`;
          } else {
            lastOpeningNextMoves = [];
            lastOpeningBookHint = '';
          }
        } else {
          lastOpeningName = '';
          lastOpeningStyle = '';
          lastOpeningNextMoves = [];
          lastOpeningBookHint = '';
        }
      } else if (fen && fen.startsWith(Core.START_PLACEMENT)) {
        lastMoveListRaw = '';
        lastParsedMoves = [];
        lastOpeningName = '';
        lastOpeningStyle = '';
        lastOpeningNextMoves = [];
        lastOpeningBookHint = '';
      }
      openEl.textContent = lastOpeningName || '—';
      if (styleEl) styleEl.textContent = lastOpeningStyle || '';
      if (bookEl) bookEl.textContent = lastOpeningBookHint || '';
    }
    if (grid && Core.computeMaterialBalance) {
      const m = Core.computeMaterialBalance(grid);
      if (matLbl) matLbl.textContent = m.label;
      if (matFill) {
        const pct = Math.max(12, Math.min(88, 50 + m.diff * 4.5));
        matFill.style.width = `${pct.toFixed(1)}%`;
      }
    }
  }

  function recordEvalHistory(label, evStr, whiteCp) {
    if (!label) return;
    const last = evalHistory[0];
    if (last && last.label === label) {
      last.evStr = evStr;
      last.whiteCp = whiteCp;
    } else {
      evalHistory.unshift({ label, evStr, whiteCp });
      if (evalHistory.length > 12) evalHistory.pop();
    }
    const strip = $('ep-eval-strip');
    if (strip) {
      if (!evalHistory.length) {
        strip.innerHTML = '';
        strip.style.display = 'none';
      } else {
        strip.style.display = 'flex';
        strip.innerHTML = evalHistory.slice(0, 12).map((item, idx) => {
          const isMate = /^[-+]?M/i.test(String(item.evStr || ''));
          const cls = isMate ? ' mate' : (item.whiteCp > 80 ? ' pos' : (item.whiteCp < -80 ? ' neg' : ''));
          const latest = idx === 0 ? ' latest' : '';
          return `<span class="ep-eval-pill${cls}${latest}">${item.evStr}</span>`;
        }).join('');
      }
    }
    const box = $('ep-hist-list');
    if (!box) return;
    if (!evalHistory.length) {
      box.innerHTML = '<div class="ep-hist-empty">Start analysis to track eval shifts.</div>';
      return;
    }
    box.innerHTML = evalHistory.slice(0, 6).map(item => {
      const cls = item.whiteCp > 80 ? ' pos' : (item.whiteCp < -80 ? ' neg' : '');
      return `<div class="ep-hist-item"><span>${item.label}</span><span class="ep-hist-ev${cls}">${item.evStr}</span></div>`;
    }).join('');
  }

  function updateSummaryLabels() {
    const p = Core.getPersonality(settings.style);
    const sLbl = $('ep-active-style-lbl');
    if (sLbl) sLbl.textContent = p.name;
    const tLbl = $('ep-active-target-lbl');
    if (tLbl) {
      let eloStr;
      if (settings.isMaxElo) {
        eloStr = 'Max';
      } else if (settings.eloFluctuate) {
        const shown = activeRolledElo !== null ? activeRolledElo : `${settings.eloMin}–${settings.eloMax}`;
        eloStr = `${shown} Elo (${settings.eloMin}–${settings.eloMax})`;
      } else {
        eloStr = `${settings.elo} Elo`;
      }
      tLbl.textContent = `${eloStr} · d${settings.depth}`;
    }
    const eloTag = $('ep-elo-tag');
    if (eloTag) eloTag.textContent = settings.isMaxElo ? 'MAX' : (settings.eloFluctuate ? 'FLUCT' : '3200=Max');
    updateQuickChips();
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

  let evalBarRafId = 0;
  let pendingEvalBar = null;
  function updateEvalBar(whiteCp, mate) {
    pendingEvalBar = { whiteCp, mate };
    if (evalBarRafId) return;
    evalBarRafId = requestAnimationFrame(() => {
      evalBarRafId = 0;
      const payload = pendingEvalBar;
      if (!payload) return;
      _applyEvalBar(payload.whiteCp, payload.mate);
    });
  }
  function _applyEvalBar(whiteCp, mate) {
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
    activeArrows = { primary: null, engineTop: null, threat: null, flipped: false, forcedMateSteps: null, maxBest: null, premoveMove: null, forcedMateStartNum: 2 };
    lastArrowRenderKey = '';
    maxPassRequestId = 0;
    maxPassFen = '';
    lastMaxBestMove = null;
    premovePassRequestId = 0;
    premovePassFen = '';
    premovePassBaseFen = '';
    premovePassGrid = null;
    premovePassEpSquare = null;
    premovePassCandidates = {};
    lastPremoveMove = null;
    predictedReply = null;
  }

  function drawArrows(primary, engineTop, threat, flipped, forcedMateSteps, maxBest, premoveMove, forcedMateStartNum) {
    const col = getArrowColors();
    const colorKey = `${col.primary},${col.alt},${col.maxBest},${col.threat},${col.mate},${col.premove}`;
    const mateKey = (forcedMateSteps && forcedMateSteps.length > 0) ? forcedMateSteps.join(',') : '';
    const mateStart = Number.isFinite(forcedMateStartNum) ? forcedMateStartNum : 2;
    const pmMove = (currentSide !== playerColor && settings.showPremoveArrow && premoveMove) ? premoveMove : '';
    const maxArrowMove = (settings.showMaxBestArrow && maxBest) ? maxBest : '';
    const renderKey = `${primary || ''}|${engineTop || ''}|${settings.showThreat ? (threat || '') : ''}|${settings.showEngineLine ? 1 : 0}|${maxArrowMove}|${flipped ? 1 : 0}|${mateKey}|${mateStart}|${pmMove}|${colorKey}`;
    const existing = document.getElementById('ep-arrow-svg');
    if (existing && renderKey === lastArrowRenderKey) return;

    document.querySelectorAll('#ep-arrow-svg').forEach(el => el.remove());
    activeArrows = {
      primary,
      engineTop,
      threat,
      flipped,
      forcedMateSteps: forcedMateSteps || null,
      maxBest: maxBest || null,
      premoveMove: premoveMove || null,
      forcedMateStartNum: mateStart
    };
    lastArrowRenderKey = renderKey;

    const board = ADAPTER.getBoard();
    if (!board) return;
    if (!primary && !engineTop && !maxArrowMove && !pmMove && !(settings.showThreat && threat) && !(forcedMateSteps && forcedMateSteps.length > 0)) return;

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
      <marker id="ep-arr-c" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="${col.primary}" stroke="rgba(14,14,16,0.78)" stroke-width="0.45" stroke-linejoin="round"/></marker>
      <marker id="ep-arr-m" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="${col.alt}" stroke="rgba(14,14,16,0.78)" stroke-width="0.45" stroke-linejoin="round"/></marker>
      <marker id="ep-arr-b" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="${col.maxBest}" stroke="rgba(14,14,16,0.78)" stroke-width="0.45" stroke-linejoin="round"/></marker>
      <marker id="ep-arr-r" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="${col.threat}" stroke="rgba(14,14,16,0.78)" stroke-width="0.45" stroke-linejoin="round"/></marker>
      <marker id="ep-arr-p" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="${col.mate}" stroke="rgba(14,14,16,0.78)" stroke-width="0.45" stroke-linejoin="round"/></marker>
      <marker id="ep-arr-pm" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto"><polygon points="0 0,4 2,0 4" fill="${col.premove}" stroke="rgba(14,14,16,0.78)" stroke-width="0.45" stroke-linejoin="round"/></marker>
    </defs>`;

    function addArrow(uci, color, markerId, width, dashed, opacity, casing) {
      const c = Core.computeArrowCoords(uci, flipped);
      if (!c) return null;
      const dAttr = c.pathD || `M ${c.x1.toFixed(1)} ${c.y1.toFixed(1)} L ${c.x2.toFixed(1)} ${c.y2.toFixed(1)}`;
      // Thin dark outer outline on all arrows (straight & L-shaped knight paths)
      if (casing !== false) {
        const bgPath = document.createElementNS(svgNS, 'path');
        bgPath.setAttribute('d', dAttr);
        bgPath.setAttribute('fill', 'none');
        bgPath.setAttribute('stroke', 'rgba(14, 14, 16, 0.72)');
        bgPath.setAttribute('stroke-width', String(width + 4));
        bgPath.setAttribute('stroke-linecap', 'round');
        bgPath.setAttribute('stroke-linejoin', 'round');
        if (dashed) bgPath.setAttribute('stroke-dasharray', '14 12');
        svg.appendChild(bgPath);
      }
      const line = document.createElementNS(svgNS, 'path');
      line.setAttribute('d', dAttr);
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', color);
      line.setAttribute('stroke-width', String(width));
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-linejoin', 'round');
      if (opacity != null) line.setAttribute('stroke-opacity', String(opacity));
      if (dashed) line.setAttribute('stroke-dasharray', '14 12');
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
        rect.setAttribute('fill', '#181818');
        rect.setAttribute('stroke', color);
        rect.setAttribute('stroke-width', '3');
        const txt = document.createElementNS(svgNS, 'text');
        txt.setAttribute('x', bx.toFixed(1));
        txt.setAttribute('y', (by + 5).toFixed(1));
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('fill', '#FFD60A');
        txt.setAttribute('font-family', 'ui-monospace, monospace');
        txt.setAttribute('font-size', '18');
        txt.setAttribute('font-weight', '800');
        txt.textContent = c.promoSymbol;
        badgeG.appendChild(rect);
        badgeG.appendChild(txt);
        svg.appendChild(badgeG);
      }
      return c;
    }

    // Strictly forced-only mate premove follow-up arrows (opponent has 1 legal reply)
    if (forcedMateSteps && forcedMateSteps.length > 0) {
      for (let i = 0; i < forcedMateSteps.length; i++) {
        const stepNum = i + mateStart;
        const mc = addArrow(forcedMateSteps[i], col.mate, 'ep-arr-p', 8, true, 0.80, true);
        if (mc) {
          const cg = document.createElementNS(svgNS, 'g');
          const circ = document.createElementNS(svgNS, 'circle');
          circ.setAttribute('cx', mc.x1.toFixed(1));
          circ.setAttribute('cy', mc.y1.toFixed(1));
          circ.setAttribute('r', '15');
          circ.setAttribute('fill', '#141416');
          circ.setAttribute('stroke', col.mate);
          circ.setAttribute('stroke-width', '2.5');
          const lbl = document.createElementNS(svgNS, 'text');
          lbl.setAttribute('x', mc.x1.toFixed(1));
          lbl.setAttribute('y', (mc.y1 + 5.5).toFixed(1));
          lbl.setAttribute('text-anchor', 'middle');
          lbl.setAttribute('fill', col.mate);
          lbl.setAttribute('font-family', 'ui-monospace, monospace');
          lbl.setAttribute('font-size', '15');
          lbl.setAttribute('font-weight', '800');
          lbl.textContent = String(stepNum);
          cg.appendChild(circ);
          cg.appendChild(lbl);
          svg.appendChild(cg);
        }
      }
    }

    const oppSide = currentSide === 'w' ? 'b' : 'w';
    const ownOk = (uci) => (!prevGrid || !Core.isMoveOwnedBySide || Core.isMoveOwnedBySide(prevGrid, uci, currentSide));
    const threatExpectedSide = (currentSide === playerColor) ? oppSide : currentSide;
    const threatOk = (uci) => (!prevGrid || !Core.isMoveOwnedBySide || Core.isMoveOwnedBySide(prevGrid, uci, threatExpectedSide));
    const safePrimary = (primary && ownOk(primary)) ? primary : null;
    const rawAlt = (settings.altArrowSource === 'max' && maxBest) ? maxBest : engineTop;
    const resolvedAlt = (rawAlt && ownOk(rawAlt)) ? rawAlt : null;
    if (settings.showEngineLine && resolvedAlt && resolvedAlt !== safePrimary) {
      addArrow(resolvedAlt, col.alt, 'ep-arr-m', 12, false, 0.95, true);
    }
    if (settings.showThreat && threat && threat !== safePrimary && threat !== resolvedAlt && threatOk(threat)) {
      addArrow(threat, col.threat, 'ep-arr-r', 9, true, 0.94, true);
    }
    const mateSet = new Set(forcedMateSteps || []);
    if (pmMove && pmMove !== safePrimary && pmMove !== resolvedAlt && pmMove !== threat && !mateSet.has(pmMove)) {
      const pc = addArrow(pmMove, col.premove, 'ep-arr-pm', 8, true, 0.86, true);
      if (pc) {
        const pg = document.createElementNS(svgNS, 'g');
        const circ = document.createElementNS(svgNS, 'circle');
        circ.setAttribute('cx', pc.x1.toFixed(1));
        circ.setAttribute('cy', pc.y1.toFixed(1));
        circ.setAttribute('r', '14');
        circ.setAttribute('fill', '#141416');
        circ.setAttribute('stroke', col.premove);
        circ.setAttribute('stroke-width', '2.5');
        const lbl = document.createElementNS(svgNS, 'text');
        lbl.setAttribute('x', pc.x1.toFixed(1));
        lbl.setAttribute('y', (pc.y1 + 5).toFixed(1));
        lbl.setAttribute('text-anchor', 'middle');
        lbl.setAttribute('fill', col.premove);
        lbl.setAttribute('font-family', 'ui-monospace, monospace');
        lbl.setAttribute('font-size', '14');
        lbl.setAttribute('font-weight', '800');
        lbl.textContent = 'P';
        pg.appendChild(circ);
        pg.appendChild(lbl);
        svg.appendChild(pg);
      }
    }
    if (safePrimary) {
      addArrow(safePrimary, col.primary, 'ep-arr-c', 15, false, 0.96, true);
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

    if (isFinal) {
      const sideTag = currentSide === 'w' ? 'W' : 'B';
      const mvShort = Core.formatMoveDisplay(top.move, false).replace(' → ', '→');
      recordEvalHistory(`${fenState.fullMoveNumber}. ${sideTag} · ${mvShort}`, evStr, whiteCp);
    }

    const curGrid = prevGrid || (ADAPTER.getBoard() ? ADAPTER.getGrid(ADAPTER.getBoard()) : null);
    const mateOpts = { epSquare: fenState.epSquare, castling: fenState.castling };

    if (currentSide === playerColor) {
      updateTurnBadge('you');
      const g = curGrid;
      // Prefer verified opening book theory (and user's preferred opening) while in book; fallback to personality
      const bookPick = (Core.pickBookVerifiedCandidate && lastParsedMoves.length <= 24)
        ? Core.pickBookVerifiedCandidate(
            list, g, lastOpeningNextMoves,
            30,
            settings.style, lastOpeningName || '',
            { sideToMove: currentSide, moves: lastParsedMoves }
          )
        : null;
      const picked = bookPick
        ? { cand: bookPick.cand, note: `Book Theory: ${bookPick.bookSan}` }
        : Core.pickPersonalityMove(list, g, settings.style, playerColor, getEffectiveElo(false), { epSquare: fenState.epSquare, sideToMove: currentSide, customAggression: settings.customAggression, customSimplification: settings.customSimplification });
      if (!picked) return;
      const chosen = picked.cand;
      const parsed = Core.parseUciMove(chosen.move);

      const chosenPv = (Array.isArray(chosen.pvLine) && chosen.pvLine.length > 0) ? chosen.pvLine : top.pvLine;
      const chosenMate = (chosen.mate !== undefined && chosen.mate !== null) ? chosen.mate : top.mate;
      const isPlayerForcedMate = chosenMate !== null && chosenMate > 0 && Array.isArray(chosenPv) && chosenPv.length > 2;
      const forcedMateSteps = (isPlayerForcedMate && Core.getForcedMatePremoveSteps)
        ? Core.getForcedMatePremoveSteps(g, chosenPv, playerColor, currentSide, mateOpts)
        : [];
      const suggestedPremove = null;

      const compactMv = Core.formatMoveDisplay(chosen.move, false);
      $('ep-mv').textContent = compactMv;
      updatePromoPill(chosen.move);
      const mateTag = forcedMateSteps.length > 0 ? ` · Forced M${chosenMate}` : '';
      $('ep-rs').textContent = isFinal
        ? `${picked.note}${mateTag} · ${parsed ? parsed.uci : chosen.move}`
        : `Refining${mateTag} · ${parsed ? parsed.uci : chosen.move}`;
      setPillReadout('');

      const threatMove = chosen.reply || predictedReply || null;
      lastThreatMove = threatMove;
      $('ep-th').textContent = (settings.showThreat && threatMove)
        ? `Threat: ${Core.formatMoveDisplay(threatMove, false)}`
        : '';

      const maxBestForDraw = settings.isMaxElo ? top.move : lastMaxBestMove;
      drawArrows(chosen.move, top.move, threatMove, flipped, forcedMateSteps, maxBestForDraw, null, 2);
    } else {
      updateTurnBadge('opp');
      const oppThreat = top.move || predictedReply || lastThreatMove || null;
      lastThreatMove = oppThreat;
      const isPlayerForcedMate = top.mate !== null && top.mate < 0 && Array.isArray(top.pvLine) && top.pvLine.length >= 2;
      const forcedMateSteps = (isPlayerForcedMate && Core.getForcedMatePremoveSteps)
        ? Core.getForcedMatePremoveSteps(curGrid, top.pvLine, playerColor, currentSide, mateOpts)
        : [];
      let suggestedPremove = null;
      if (isFinal && settings.showPremoveArrow && forcedMateSteps.length === 0) {
        if (settings.premoveSource === 'personality') {
          suggestedPremove = lastPremoveMove || null;
        } else if (Core.getSuggestedPremoveMove) {
          suggestedPremove = Core.getSuggestedPremoveMove(curGrid, top.pvLine, playerColor, currentSide);
        }
      }

      $('ep-mv').textContent = 'Opponent turn';
      updatePromoPill(null);
      const oppMateTag = forcedMateSteps.length > 0 ? ` · Forced reply (M${Math.abs(top.mate)})` : '';
      $('ep-rs').textContent = oppThreat
        ? `Opponent threat: ${Core.formatMoveDisplay(oppThreat, true)}${oppMateTag}`
        : 'Waiting for opponent move...';
      $('ep-th').textContent = (settings.showThreat && oppThreat)
        ? `Threat: ${Core.formatMoveDisplay(oppThreat, false)}`
        : (suggestedPremove ? `Premove: ${Core.formatMoveDisplay(suggestedPremove, false)}` : '');
      setPillReadout('');

      drawArrows(null, null, oppThreat, flipped, forcedMateSteps, null, suggestedPremove, 1);
    }
  }

  window.onNativeSfError = function(errMsg) {
    clearSearchWatchdog();
    watchdogRetries = 0;
    setSearchingState(false);
    maxPassRequestId = 0;
    premovePassRequestId = 0;
    const msg = String(errMsg || `${ENGINE_LABEL} encountered an unexpected error.`);
    const rs = $('ep-rs');
    if (rs) rs.textContent = msg;
    showToast(msg);
  };

  window.onNativeSfLine = function(line, reqId) {
    if (!running || typeof line !== 'string') return;
    if (maxPassRequestId > 0 && reqId === maxPassRequestId) {
      if (line.startsWith('bestmove')) {
        const bmMatch = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/i);
        const finishedFen = maxPassFen;
        maxPassRequestId = 0;
        if (bmMatch && finishedFen === lastFen && currentSide === playerColor) {
          lastMaxBestMove = bmMatch[1].toLowerCase();
          lastArrowRenderKey = '';
          drawArrows(
            activeArrows.primary,
            activeArrows.engineTop,
            activeArrows.threat,
            activeArrows.flipped,
            activeArrows.forcedMateSteps,
            lastMaxBestMove,
            activeArrows.premoveMove,
            activeArrows.forcedMateStartNum
          );
        }
      }
      return;
    }
    if (premovePassRequestId > 0 && reqId === premovePassRequestId) {
      if (line.startsWith('info ') && line.includes(' pv ') && !/\b(?:lowerbound|upperbound)\b/.test(line)) {
        const mpv = parseInt((line.match(/\bmultipv (\d+)/) || [])[1] || '1', 10);
        const pvFull = line.match(/\bpv\s+((?:[a-h][1-8][a-h][1-8][qrbn]?\s*)+)/i);
        const pvTokens = pvFull ? pvFull[1].trim().toLowerCase().split(/\s+/).slice(0, 12) : null;
        if (pvTokens && pvTokens.length) {
          const cpM = line.match(/\bscore cp (-?\d+)/);
          const mtM = line.match(/\bscore mate (-?\d+)/);
          const mate = mtM ? parseInt(mtM[1], 10) : null;
          const cp = mate !== null
            ? (mate > 0 ? 10000 - mate : -10000 - mate)
            : (cpM ? parseInt(cpM[1], 10) : 0);
          premovePassCandidates[mpv] = { move: pvTokens[0], reply: pvTokens[1] || null, cp, mate, pvLine: pvTokens };
        }
      } else if (line.startsWith('bestmove')) {
        const baseFen = premovePassBaseFen;
        const pmGrid = premovePassGrid;
        const pmEp = premovePassEpSquare;
        const pmList = Object.keys(premovePassCandidates).map(Number).sort((a, b) => a - b).map(k => premovePassCandidates[k]);
        premovePassRequestId = 0;
        premovePassCandidates = {};
        if (baseFen === lastFen && currentSide !== playerColor && settings.showPremoveArrow && settings.premoveSource === 'personality' && pmList.length > 0 && pmGrid) {
          const pickedPm = Core.pickPersonalityMove(
            pmList, pmGrid, settings.style, playerColor, getEffectiveElo(false),
            { epSquare: pmEp, sideToMove: playerColor, customAggression: settings.customAggression, customSimplification: settings.customSimplification }
          );
          if (pickedPm && pickedPm.cand && pickedPm.cand.move) {
            lastPremoveMove = pickedPm.cand.move.toLowerCase();
            lastArrowRenderKey = '';
            const thEl = $('ep-th');
            if (thEl && !settings.showThreat) {
              thEl.textContent = `Premove: ${Core.formatMoveDisplay(lastPremoveMove, false)}`;
            }
            drawArrows(
              activeArrows.primary,
              activeArrows.engineTop,
              activeArrows.threat,
              activeArrows.flipped,
              activeArrows.forcedMateSteps,
              activeArrows.maxBest,
              lastPremoveMove,
              activeArrows.forcedMateStartNum
            );
          }
        }
      }
      return;
    }
    if (typeof reqId === 'number' && reqId > 0 && reqId !== currentRequestId) {
      return;
    }

    if (line.startsWith('info ') && line.includes(' pv ')) {
      if (/\b(?:lowerbound|upperbound)\b/.test(line)) return;
      armSearchWatchdog(15000);
      const mpv = parseInt((line.match(/\bmultipv (\d+)/) || [])[1] || '1', 10);
      const pvFull = line.match(/\bpv\s+((?:[a-h][1-8][a-h][1-8][qrbn]?\s*)+)/i);
      const pvTokens = pvFull ? pvFull[1].trim().toLowerCase().split(/\s+/).slice(0, 12) : null;
      const pv = pvTokens && pvTokens.length ? [pvTokens[0], pvTokens[0], pvTokens[1] || null] : null;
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

        pvCandidates[mpv] = { move, reply, cp, mate, pvLine: pvTokens };
        if (mpv === 1) predictedReply = reply;

        const now = Date.now();
        if (lastDepth >= 8 && now - lastLiveRenderTs > 280) {
          lastLiveRenderTs = now;
          const list = Object.keys(pvCandidates).map(Number).sort((a, b) => a - b).map(k => pvCandidates[k]);
          renderAnalysis(list, false);
        }
      }
    } else if (line.startsWith('bestmove')) {
      clearSearchWatchdog();
      watchdogRetries = 0;
      setSearchingState(false);
      const list = Object.keys(pvCandidates).map(Number).sort((a, b) => a - b).map(k => pvCandidates[k]);
      pvCandidates = {};
      if (list.length === 0) {
        const bmMatch = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/i);
        if (bmMatch && prevGrid && (!Core.isMoveOwnedBySide || Core.isMoveOwnedBySide(prevGrid, bmMatch[1].toLowerCase(), currentSide))) {
          const bmMove = bmMatch[1].toLowerCase();
          list.push({ move: bmMove, reply: null, cp: 0, mate: null, pvLine: [bmMove] });
        }
      }
      if (list.length > 0) {
        renderAnalysis(list, true);
      }
      // Fast optional 3200 Elo (Max) best-move arrow pass on player's turn when Elo is capped/fluctuating
      if (settings.showEngineLine && settings.altArrowSource === 'max' && currentSide === playerColor && !settings.isMaxElo && lastFen && hasNativeBridge() && window.NativeStockfish.analyze) {
        try {
          const maxDepth = Math.min(settings.depth, 16);
          const mRet = window.NativeStockfish.analyze(lastFen, 3200, maxDepth, 1, settings.threads, settings.hash, true);
          if (typeof mRet === 'number' && mRet > 0) {
            maxPassRequestId = mRet;
            maxPassFen = lastFen;
          }
        } catch {}
      }
      // Full sequential Active Elo / Personality premove pass on opponent's turn after top.move is finalized
      if (settings.showPremoveArrow && settings.premoveSource === 'personality' && currentSide !== playerColor && list.length > 0 && prevGrid && lastFen && hasNativeBridge() && window.NativeStockfish.analyze) {
        const oppTop = list[0];
        const hasForcedMate = (oppTop.mate !== null && oppTop.mate < 0 && Array.isArray(oppTop.pvLine) && oppTop.pvLine.length >= 2 && Core.getForcedMatePremoveSteps)
          ? Core.getForcedMatePremoveSteps(prevGrid, oppTop.pvLine, playerColor, currentSide, { epSquare: fenState.epSquare, castling: fenState.castling }).length > 0
          : false;
        if (!hasForcedMate && oppTop && oppTop.move) {
          const g1 = Core.applyUciToGrid(prevGrid, oppTop.move);
          if (g1) {
            try {
              const nextSt = Core.updateFenStateFromDiff(fenState, prevGrid, g1, playerColor);
              const postFen = Core.buildFen(g1, playerColor, nextSt);
              const pmElo = getEffectiveElo(false);
              const pmDepth = Math.min(settings.depth, 16);
              const pmRet = window.NativeStockfish.analyze(postFen, pmElo, pmDepth, settings.multiPv, settings.threads, settings.hash, Boolean(settings.isMaxElo));
              if (typeof pmRet === 'number' && pmRet > 0) {
                premovePassRequestId = pmRet;
                premovePassFen = postFen;
                premovePassBaseFen = lastFen;
                premovePassGrid = g1;
                premovePassEpSquare = nextSt ? nextSt.epSquare : null;
                premovePassCandidates = {};
              }
            } catch {}
          }
        }
      }
    }
  };

  // =========================================================================
  // Turn Detection, Sync, SPA Reload Recovery & Observers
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
      if (SITE === 'taketaketake.com') {
        const onlyAttrStyle = mutations.every(m => m.type === 'attributes' && (m.attributeName === 'style' || m.attributeName === 'class'));
        if (onlyAttrStyle) return;
      }

      if ((activeArrows.primary || activeArrows.engineTop || activeArrows.threat || activeArrows.maxBest || activeArrows.premoveMove || (activeArrows.forcedMateSteps && activeArrows.forcedMateSteps.length)) && !document.getElementById('ep-arrow-svg')) {
        redrawActiveArrows();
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
        redrawActiveArrows();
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
    if (!board) {
      updateBoardStatus();
      return;
    }

    attachBoardObservers(board);
    updateBoardStatus();

    const ng = ADAPTER.getGrid(board);
    if (!ng) return;
    const np = Core.gridToPlacement(ng);
    const isFreshStart = (np === Core.START_PLACEMENT);
    const lockTttColor = (SITE === 'taketaketake.com' && getActiveManualFlip() === null && !isFreshStart && lastPlacement !== '' && autoDetectedTttFlip !== null);

    let newPlayerColor = ADAPTER.isFlipped(board) ? 'b' : 'w';
    if (lockTttColor) {
      newPlayerColor = playerColor;
    }
    const orientationChanged = newPlayerColor !== playerColor;
    playerColor = newPlayerColor;

    if (!force && !orientationChanged && np === lastPlacement) {
      const hasSanParity = Boolean(lastSanState && lastSanState.plyCount > 0);
      const clkSide = hasSanParity ? null : ADAPTER.detectActiveClockSide(playerColor);
      if (clkSide && clkSide !== currentSide) {
        currentSide = clkSide;
        updateTurnBadge(currentSide === playerColor ? 'you' : 'opp');
        clearArrows();
        pvCandidates = {};
        lastCandidates = [];
        lastMaxBestMove = null;
        lastThreatMove = null;
        lastDepth = 0;
        lastLiveRenderTs = 0;
        lastFen = Core.buildFen(ng, currentSide, fenState);
        updatePositionInfo(ng, lastFen);
        nativeAnalyze(lastFen);
      }
      return;
    }

    if (SITE === 'taketaketake.com' && lastSanState) {
      fenState = {
        castling: { ...lastSanState.castling },
        epSquare: lastSanState.epSquare,
        halfMoveClock: lastSanState.halfMoveClock,
        fullMoveNumber: lastSanState.fullMoveNumber
      };
      currentSide = lastSanState.side;
      if (np === Core.START_PLACEMENT) { lastThreatMove = null; autoDetectedTttFlip = null; }
    } else if (np === Core.START_PLACEMENT) {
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
    lastThreatMove = null;
    lastDepth = 0;
    lastLiveRenderTs = 0;

    if (currentSide === playerColor) {
      $('ep-mv').textContent = 'Analyzing...';
      updatePromoPill(null);
      setPillReadout('…');
    } else {
      $('ep-mv').textContent = 'Opponent turn';
      updatePromoPill(null);
      $('ep-rs').textContent = 'Evaluating opponent threats...';
      setPillReadout('Opp …');
    }

    lastFen = Core.buildFen(ng, currentSide, fenState);
    updatePositionInfo(ng, lastFen);
    nativeAnalyze(lastFen);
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

  function resyncBoard() {
    const rBtn = $('ep-reload-btn');
    if (rBtn) {
      rBtn.classList.remove('spin');
      void rBtn.offsetWidth;
      rBtn.classList.add('spin');
    }
    cachedBoard = null;
    cachedMoveListEl = null;
    lastSanState = null;
    autoDetectedTttFlip = null;
    observedBoard = null;
    boardObserver?.disconnect();
    resizeObserver?.disconnect();
    clearArrows();
    prevGrid = null;
    lastPlacement = '';
    lastThreatMove = null;
    fenState = Core.createInitialFenState();
    pvCandidates = {};
    lastCandidates = [];
    lastDepth = 0;
    lastFen = '';
    evalHistory = [];
    lastMoveListRaw = '';
    lastParsedMoves = [];
    lastOpeningName = '';
    lastOpeningStyle = '';
    lastOpeningBookHint = '';
    lastOpeningNextMoves = [];
    predictedReply = null;
    updatePositionInfo(null, '');
    const hl = $('ep-hist-list');
    if (hl) hl.innerHTML = '<div class="ep-hist-empty">Start analysis to track eval shifts.</div>';
    updateBoardStatus();

    if (running) {
      const board = ADAPTER.getBoard();
      if (board) {
        syncBoardState(true);
      } else {
        showToast(`No live board found on ${ADAPTER.name}.`);
      }
    } else if (!ADAPTER.getBoard()) {
      showToast(`No live board found on ${ADAPTER.name}.`);
    }
  }

  function startEngineSession() {
    cachedBoard = null;
    const board = ADAPTER.getBoard();
    updateBoardStatus();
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
    setPillReadout('');

    const btn = $('ep-start');
    btn.innerHTML = `${ICON_PLAY}<span>Start Analysis</span>`;
    btn.classList.remove('stop');
    updateTurnBadge('idle');
    $('ep-mv').textContent = 'Stopped';
    $('ep-rs').textContent = 'Analysis paused. Tap Start to resume.';
    $('ep-th').textContent = '';
  }

  // =========================================================================
  // Draggable Right-Edge EP Pill (Reliable Tap vs. Vertical Drag)
  // =========================================================================
  const edgeBtn = $('ep-edge-btn');
  let pillDrag = null;
  let lastTouchOpenTs = 0;

  edgeBtn.addEventListener('pointerdown', e => {
    if (IS_EXT_SHIM) return;
    if (e.target && e.target.closest && e.target.closest('.ep-pill-act')) return;
    const r = edgeBtn.getBoundingClientRect();
    pillDrag = {
      id: e.pointerId,
      startY: e.clientY,
      startTopPx: r.top + r.height / 2,
      startTs: Date.now(),
      moved: false
    };
    edgeBtn.setPointerCapture?.(e.pointerId);
  });

  edgeBtn.addEventListener('pointermove', e => {
    if (!pillDrag || e.pointerId !== pillDrag.id) return;
    const dy = e.clientY - pillDrag.startY;
    const heldMs = Date.now() - pillDrag.startTs;
    // Require >=22px vertical drag (or >=10px after holding >=200ms) so finger taps always open cleanly
    if (!pillDrag.moved && (Math.abs(dy) >= 22 || (heldMs >= 200 && Math.abs(dy) >= 10))) {
      pillDrag.moved = true;
      edgeBtn.classList.add('dragging');
    }
    if (pillDrag.moved) {
      const vh = window.innerHeight || 800;
      const pct = Math.max(12, Math.min(86, ((pillDrag.startTopPx + dy) / vh) * 100));
      settings.pillTopPct = Math.round(pct);
      edgeBtn.style.top = `${settings.pillTopPct}%`;
    }
  });

  function finishPillDrag(e) {
    if (!pillDrag || (e && e.pointerId !== pillDrag.id)) return;
    const wasDrag = pillDrag.moved;
    pillDrag = null;
    edgeBtn.classList.remove('dragging');
    if (wasDrag) {
      saveSettings();
    } else {
      lastTouchOpenTs = Date.now();
      setSidebarOpen(true);
    }
  }
  edgeBtn.addEventListener('pointerup', finishPillDrag);
  edgeBtn.addEventListener('pointercancel', finishPillDrag);
  edgeBtn.addEventListener('click', e => {
    if (e && e.target && e.target.closest && e.target.closest('.ep-pill-act')) return;
    if (Date.now() - lastTouchOpenTs < 400) return;
    setSidebarOpen(true);
  });

  // =========================================================================
  // Event Binding
  // =========================================================================
  $('ep-close-btn').onclick = () => setSidebarOpen(false);
  $('ep-scrim').onclick = () => setSidebarOpen(false);
  $('ep-reload-btn').onclick = () => resyncBoard();
  function flipBoardOrientation() {
    const curFlipped = playerColor === 'b';
    manualFlipOverride = !curFlipped;
    manualFlipGameKey = window.location.pathname;
    playerColor = manualFlipOverride ? 'b' : 'w';
    lastArrowRenderKey = '';
    clearArrows();
    pvCandidates = {};
    lastCandidates = [];
    lastMaxBestMove = null;
    lastThreatMove = null;
    lastDepth = 0;
    lastLiveRenderTs = 0;
    updateTurnBadge(currentSide === playerColor ? 'you' : 'opp');
    if (running) {
      syncBoardState(true);
    } else if (prevGrid) {
      updatePositionInfo(prevGrid, lastFen);
    }
    showToast(`Arrows oriented for ${playerColor === 'w' ? 'White' : 'Black'}`);
  }
  $('ep-orient-btn').onclick = flipBoardOrientation;
  const hdrFlipBtn = $('ep-header-flip-btn');
  if (hdrFlipBtn) hdrFlipBtn.onclick = flipBoardOrientation;
  const pillFlipBtn = $('ep-pill-flip');
  if (pillFlipBtn) {
    pillFlipBtn.addEventListener('pointerdown', e => e.stopPropagation());
    pillFlipBtn.addEventListener('click', e => {
      e.stopPropagation();
      flipBoardOrientation();
    });
  }
  const pillResetBtn = $('ep-pill-reset');
  if (pillResetBtn) {
    pillResetBtn.addEventListener('pointerdown', e => e.stopPropagation());
    pillResetBtn.addEventListener('click', e => {
      e.stopPropagation();
      resyncBoard();
    });
  }

  $('ep-theme-btn').onclick = () => {
    settings.theme = root.classList.contains('ep-theme-light') ? 'dark' : 'light';
    applyTheme(true);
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

  // Board DOM Diagnostic button (on-demand only)
  $('ep-diag-btn').onclick = () => {
    const pre = $('ep-diag-out');
    const btn = $('ep-diag-btn');
    const text = runDomDiagnostic();
    pre.textContent = text;
    pre.classList.add('vis');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        btn.textContent = 'Copied DOM Diagnostic!';
        setTimeout(() => { btn.textContent = 'Inspect & Copy Board DOM'; }, 2200);
      }).catch(() => {
        btn.textContent = 'Diagnostic Ready Below';
        setTimeout(() => { btn.textContent = 'Inspect & Copy Board DOM'; }, 2200);
      });
    } else {
      btn.textContent = 'Diagnostic Ready Below';
      setTimeout(() => { btn.textContent = 'Inspect & Copy Board DOM'; }, 2200);
    }
  };

  // Copy FEN
  const copyPgnBtn = $('ep-copy-pgn');
  if (copyPgnBtn) {
    copyPgnBtn.onclick = () => {
      if (!lastParsedMoves.length) {
        showToast('No moves yet');
        return;
      }
      const pgnParts = [];
      for (let i = 0; i < lastParsedMoves.length; i += 2) {
        const num = Math.floor(i / 2) + 1;
        pgnParts.push(lastParsedMoves[i + 1] ? `${num}. ${lastParsedMoves[i]} ${lastParsedMoves[i + 1]}` : `${num}. ${lastParsedMoves[i]}`);
      }
      const pgn = pgnParts.join(' ');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(pgn).then(() => showToast('PGN copied')).catch(() => showToast('Copy failed'));
      } else {
        showToast('PGN ready');
      }
    };
  }
  $('ep-copy-fen').onclick = () => {
    const btn = $('ep-copy-fen');
    if (!lastFen) { showToast('No FEN available yet.'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lastFen).then(() => {
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = 'Copy FEN'; }, 1800);
      }).catch(() => showToast('Clipboard unavailable.'));
    } else {
      showToast('Clipboard unavailable.');
    }
  };

  // Quick Elo Preset Chips
  $('ep-elo-presets').addEventListener('click', e => {
    const chip = e.target.closest('.ep-chip');
    if (!chip) return;
    const val = parseInt(chip.dataset.elo, 10);
    if (!Number.isFinite(val)) return;
    settings.isMaxElo = val >= Core.LIMITS.elo.max;
    settings.elo = val;
    settings.eloFluctuate = false;
    activeRolledElo = null;
    const fChk = $('ep-elo-fluctuate'); if (fChk) fChk.checked = false;
    const fRow = $('ep-fluct-row'); if (fRow) fRow.classList.add('off');
    const fMin = $('ep-elo-min'); if (fMin) fMin.disabled = true;
    const fMax = $('ep-elo-max'); if (fMax) fMax.disabled = true;
    const eloInp = $('ep-elo');
    if (eloInp) eloInp.value = String(val);
    saveSettings();
    updateSummaryLabels();
    if (running) syncBoardState(true);
  });

  // Quick Toggle Chips (synced with Engine tab checkboxes)
  $('ep-qt-thr').onclick = () => {
    settings.showThreat = !settings.showThreat;
    const chk = $('ep-showthr'); if (chk) chk.checked = settings.showThreat;
    saveSettings(); updateQuickChips();
    lastArrowRenderKey = '';
    if (lastCandidates.length > 0) renderAnalysis(lastCandidates, !searching);
  };
  $('ep-qt-eng').onclick = () => {
    settings.showEngineLine = !settings.showEngineLine;
    const chk = $('ep-showeng'); if (chk) chk.checked = settings.showEngineLine;
    saveSettings(); updateQuickChips();
    redrawActiveArrows();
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

  function syncFluctInputsUi() {
    const on = Boolean(settings.eloFluctuate);
    const fRow = $('ep-fluct-row'); if (fRow) fRow.classList.toggle('off', !on);
    const fMin = $('ep-elo-min'); if (fMin) { fMin.disabled = !on; fMin.value = String(settings.eloMin); }
    const fMax = $('ep-elo-max'); if (fMax) { fMax.disabled = !on; fMax.value = String(settings.eloMax); }
    const fChk = $('ep-elo-fluctuate'); if (fChk) fChk.checked = on;
  }

  bindNumericInput('ep-elo', 'ep-elo-err', 'elo', val => {
    settings.isMaxElo = val >= Core.LIMITS.elo.max;
    settings.elo = val;
    if (settings.eloFluctuate) {
      settings.eloFluctuate = false;
      activeRolledElo = null;
      syncFluctInputsUi();
    }
    if (running) syncBoardState(true);
  });

  bindNumericInput('ep-elo-min', 'ep-elo-min-err', 'elo', val => {
    settings.eloMin = val;
    if (settings.eloMin > settings.eloMax) {
      settings.eloMax = settings.eloMin;
      const mx = $('ep-elo-max'); if (mx) mx.value = String(settings.eloMax);
    }
    activeRolledElo = null;
    if (running) syncBoardState(true);
  });

  bindNumericInput('ep-elo-max', 'ep-elo-max-err', 'elo', val => {
    settings.eloMax = val;
    if (settings.eloMax < settings.eloMin) {
      settings.eloMin = settings.eloMax;
      const mn = $('ep-elo-min'); if (mn) mn.value = String(settings.eloMin);
    }
    activeRolledElo = null;
    if (running) syncBoardState(true);
  });

  const fluctToggle = $('ep-elo-fluctuate');
  if (fluctToggle) {
    fluctToggle.onchange = e => {
      settings.eloFluctuate = Boolean(e.target.checked);
      if (settings.eloFluctuate) {
        settings.isMaxElo = false;
        activeRolledElo = Core.rollEloInRange(settings.eloMin, settings.eloMax);
      } else {
        activeRolledElo = null;
      }
      syncFluctInputsUi();
      saveSettings();
      updateSummaryLabels();
      if (running) syncBoardState(true);
    };
  }

  bindNumericInput('ep-dep', 'ep-dep-err', 'depth', val => {
    settings.depth = val;
    if (running) syncBoardState(true);
  });

  bindNumericInput('ep-hash', 'ep-hash-err', 'hash', val => {
    settings.hash = val;
    nativeSetOption('Hash', val);
    if (running) syncBoardState(true);
  });

  bindNumericInput('ep-multipv', 'ep-multipv-err', 'multiPv', val => {
    settings.multiPv = val;
    nativeSetOption('MultiPV', val);
    if (running) syncBoardState(true);
  });

  const threadsSel = $('ep-threads');
  if (threadsSel) {
    threadsSel.onchange = e => {
      settings.threads = Core.clampInt(e.target.value, Core.LIMITS.threads.min, Core.LIMITS.threads.max, 2);
      saveSettings();
      nativeSetOption('Threads', IS_EXT_SHIM ? 1 : settings.threads);
      if (running) syncBoardState(true);
    };
  }

  $('ep-glass-mode').onchange = e => {
    settings.glassMode = e.target.checked;
    applyTheme(true);
    saveSettings();
  };
  const qtMax = $('ep-qt-max');
  if (qtMax) {
    qtMax.onclick = () => {
      settings.altArrowSource = settings.altArrowSource === 'max' ? 'active' : 'max';
      settings.showMaxBestArrow = settings.altArrowSource === 'max';
      const sel = $('ep-alt-source'); if (sel) sel.value = settings.altArrowSource;
      if (settings.altArrowSource !== 'max') {
        maxPassRequestId = 0;
        lastMaxBestMove = null;
      }
      saveSettings();
      updateQuickChips();
      redrawActiveArrows();
      if (settings.altArrowSource === 'max' && running && currentSide === playerColor && !settings.isMaxElo && lastFen) {
        syncBoardState(true);
      }
    };
  }
  $('ep-autostart').onchange = e => {
    settings.autoStart = e.target.checked;
    saveSettings();
  };

  $('ep-showthr').onchange = e => {
    settings.showThreat = e.target.checked;
    saveSettings();
    updateQuickChips();
    lastArrowRenderKey = '';
    if (lastCandidates.length > 0) {
      renderAnalysis(lastCandidates, !searching);
    } else {
      redrawActiveArrows();
    }
  };

  function syncArrowColorUi() {
    const col = getArrowColors();
    for (const k of ['primary', 'alt', 'maxBest', 'threat', 'mate', 'premove']) {
      const inp = $('ep-col-' + k);
      if (inp && inp.value.toUpperCase() !== col[k]) inp.value = col[k];
      const hex = $('ep-hex-' + k);
      if (hex) hex.textContent = col[k];
      const sw = $('ep-sw-' + k);
      if (sw) sw.style.background = col[k];
    }
  }

  function redrawActiveArrows() {
    lastArrowRenderKey = '';
    if (activeArrows.primary || activeArrows.engineTop || activeArrows.threat || activeArrows.maxBest || activeArrows.premoveMove || (activeArrows.forcedMateSteps && activeArrows.forcedMateSteps.length)) {
      drawArrows(activeArrows.primary, activeArrows.engineTop, activeArrows.threat, activeArrows.flipped, activeArrows.forcedMateSteps, activeArrows.maxBest, activeArrows.premoveMove, activeArrows.forcedMateStartNum);
    }
  }

  $('ep-showeng').onchange = e => {
    settings.showEngineLine = e.target.checked;
    saveSettings();
    updateQuickChips();
    redrawActiveArrows();
  };
  const showPmChk = $('ep-showpremove');
  if (showPmChk) {
    showPmChk.onchange = e => {
      settings.showPremoveArrow = e.target.checked;
      if (!settings.showPremoveArrow) {
        premovePassRequestId = 0;
        lastPremoveMove = null;
      }
      saveSettings();
      if (settings.showPremoveArrow && settings.premoveSource === 'personality' && running && currentSide !== playerColor && lastFen) {
        syncBoardState(true);
      } else if (lastCandidates.length > 0) {
        renderAnalysis(lastCandidates, !searching);
      } else {
        redrawActiveArrows();
      }
    };
  }
  const aggInp = $('ep-agg-inp');
  const simpInp = $('ep-simp-inp');
  const activateCustomStyle = () => {
    if (settings.style !== 'custom') {
      settings.style = 'custom';
      root.querySelectorAll('.ep-style-card').forEach(c => {
        const isAct = c.getAttribute('data-style') === 'custom';
        c.classList.toggle('act', isAct);
        const tagEl = c.querySelector('.ep-style-tag');
        const pObj = Core.PERSONALITIES.find(x => x.id === c.getAttribute('data-style'));
        if (tagEl && pObj) tagEl.textContent = isAct ? 'Selected' : pObj.tag;
      });
    }
  };
  const bindStyleNum = (el, key) => {
    if (!el) return;
    const applyClamp = (forceEmptyToDefault) => {
      const raw = String(el.value || '').trim();
      if (raw === '') {
        if (forceEmptyToDefault) {
          el.value = '1';
          settings[key] = 1;
          activateCustomStyle();
          saveSettings();
          if (running) syncBoardState(true);
        }
        return;
      }
      const num = parseInt(raw, 10);
      if (Number.isNaN(num)) {
        if (forceEmptyToDefault) el.value = String(settings[key] || 50);
        return;
      }
      const clamped = Math.max(1, Math.min(100, num));
      if (num !== clamped) el.value = String(clamped);
      settings[key] = clamped;
      activateCustomStyle();
      saveSettings();
      if (running) syncBoardState(true);
    };
    el.oninput = () => applyClamp(false);
    el.onchange = () => applyClamp(true);
    el.onblur = () => applyClamp(true);
  };
  bindStyleNum(aggInp, 'customAggression');
  bindStyleNum(simpInp, 'customSimplification');

  const adChk = $('ep-adaptive-depth');
  const adOpts = $('ep-adaptive-opts');
  const adSec = $('ep-adaptive-sec');
  const adLvl = $('ep-adaptive-level');
  if (adChk) {
    adChk.onchange = e => {
      settings.adaptiveDepth = Boolean(e.target.checked);
      if (adOpts) adOpts.style.opacity = settings.adaptiveDepth ? '' : '0.55';
      saveSettings();
      if (running) syncBoardState(true);
    };
  }
  if (adSec) {
    adSec.onchange = e => {
      settings.adaptiveDepthSec = Core.clampInt(e.target.value, 5, 180, 30);
      adSec.value = String(settings.adaptiveDepthSec);
      saveSettings();
      if (running) syncBoardState(true);
    };
  }
  if (adLvl) {
    adLvl.onchange = e => {
      settings.adaptiveDepthLevel = Core.clampInt(e.target.value, 4, 14, 8);
      adLvl.value = String(settings.adaptiveDepthLevel);
      saveSettings();
      if (running) syncBoardState(true);
    };
  }

    const pmSourceSel = $('ep-premove-source');
  if (pmSourceSel) {
    pmSourceSel.onchange = e => {
      settings.premoveSource = e.target.value === 'personality' ? 'personality' : 'max';
      premovePassRequestId = 0;
      lastPremoveMove = null;
      saveSettings();
      if (running && currentSide !== playerColor && settings.showPremoveArrow && lastFen) {
        syncBoardState(true);
      } else if (lastCandidates.length > 0) {
        renderAnalysis(lastCandidates, !searching);
      } else {
        redrawActiveArrows();
      }
    };
  }

  const altSourceSel = $('ep-alt-source');
  if (altSourceSel) {
    altSourceSel.onchange = e => {
      settings.altArrowSource = e.target.value === 'max' ? 'max' : 'active';
      settings.showMaxBestArrow = settings.altArrowSource === 'max';
      if (settings.altArrowSource !== 'max') {
        maxPassRequestId = 0;
        lastMaxBestMove = null;
      }
      saveSettings();
      updateQuickChips();
      redrawActiveArrows();
      if (settings.altArrowSource === 'max' && running && currentSide === playerColor && !settings.isMaxElo && lastFen) {
        syncBoardState(true);
      }
    };
  }

  for (const k of ['primary', 'alt', 'maxBest', 'threat', 'mate', 'premove']) {
    const inp = $('ep-col-' + k);
    if (!inp) continue;
    inp.addEventListener('input', e => {
      const val = String(e.target.value || '').toUpperCase();
      if (!/^#[0-9A-F]{6}$/.test(val)) return;
      settings.arrowColors = getArrowColors();
      settings.arrowColors[k] = val;
      syncArrowColorUi();
      saveSettings();
      redrawActiveArrows();
    });
  }

  const resetColorsBtn = $('ep-arrow-reset');
  if (resetColorsBtn) {
    resetColorsBtn.onclick = () => {
      settings.arrowColors = Core.sanitizeArrowColors(null);
      syncArrowColorUi();
      saveSettings();
      redrawActiveArrows();
      showToast('Arrow colors reset');
    };
  }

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
      renderAnalysis(lastCandidates, !searching);
    }
  });

  if (window.matchMedia) {
    themeMq = window.matchMedia('(prefers-color-scheme: light)');
    const onThemeChange = () => { if (settings.theme === 'auto') applyTheme(); };
    if (themeMq.addEventListener) themeMq.addEventListener('change', onThemeChange);
  }

  const exportCfgBtn = $('ep-export-cfg-btn');
  if (exportCfgBtn) {
    exportCfgBtn.onclick = () => {
      const json = JSON.stringify(settings, null, 2);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(json).then(() => showToast('Settings JSON copied')).catch(() => showToast('Copy failed'));
      } else {
        window.prompt('Copy EvalPulse settings JSON:', json);
      }
    };
  }
  function syncControlsFromSettings() {
    const setNumInput = (id, errId, val) => {
      const inp = $(id);
      const err = $(errId);
      if (inp) {
        inp.value = String(val);
        inp.classList.remove('invalid');
      }
      if (err) err.textContent = '';
    };

    setNumInput('ep-elo', 'ep-elo-err', settings.elo);
    setNumInput('ep-dep', 'ep-dep-err', settings.depth);
    setNumInput('ep-hash', 'ep-hash-err', settings.hash);
    setNumInput('ep-multipv', 'ep-multipv-err', settings.multiPv);
    syncFluctInputsUi();

    const tSel = $('ep-threads');
    if (tSel) tSel.value = String(IS_EXT_SHIM ? 1 : settings.threads);

    const setChk = (id, val) => {
      const el = $(id);
      if (el) el.checked = Boolean(val);
    };
    setChk('ep-glass-mode', settings.glassMode);
    setChk('ep-autostart', settings.autoStart);
    setChk('ep-showthr', settings.showThreat);
    setChk('ep-showeng', settings.showEngineLine);
    setChk('ep-showpremove', settings.showPremoveArrow);

    const pmSel = $('ep-premove-source');
    if (pmSel) pmSel.value = settings.premoveSource === 'personality' ? 'personality' : 'max';
        setChk('ep-adaptive-depth', settings.adaptiveDepth);
    const adOptsSync = $('ep-adaptive-opts');
    if (adOptsSync) adOptsSync.style.opacity = settings.adaptiveDepth ? '' : '0.55';
    const adSecSync = $('ep-adaptive-sec');
    if (adSecSync) adSecSync.value = String(settings.adaptiveDepthSec);
    const adLvlSync = $('ep-adaptive-level');
    if (adLvlSync) adLvlSync.value = String(settings.adaptiveDepthLevel);
    const aggSync = $('ep-agg-inp');
    if (aggSync) aggSync.value = String(settings.customAggression);
    const simpSync = $('ep-simp-inp');
    if (simpSync) simpSync.value = String(settings.customSimplification);
        const altSel = $('ep-alt-source');
    if (altSel) altSel.value = settings.altArrowSource === 'max' ? 'max' : 'active';

    root.querySelectorAll('.ep-style-card').forEach(c => {
      const act = c.dataset.style === settings.style;
      c.classList.toggle('act', act);
      const p = Core.getPersonality(c.dataset.style);
      const tagEl = c.querySelector('.ep-style-tag');
      if (tagEl) tagEl.textContent = act ? 'Selected' : p.tag;
    });

    syncArrowColorUi();
    updateQuickChips();
    updateSummaryLabels();
    applyTheme();
    applyPillPos();
    setTab(settings.activeTab);
  }

  const importCfgBtn = $('ep-import-cfg-btn');
  if (importCfgBtn) {
    importCfgBtn.onclick = () => {
      const raw = window.prompt('Paste EvalPulse settings JSON:');
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        settings = Core.validateSettings(parsed);
        if (IS_EXT_SHIM) settings.threads = 1;
        activeRolledElo = settings.eloFluctuate ? Core.rollEloInRange(settings.eloMin, settings.eloMax) : null;
        saveSettings();
        nativeSetOption('Hash', settings.hash);
        nativeSetOption('Threads', IS_EXT_SHIM ? 1 : settings.threads);
        nativeSetOption('MultiPV', settings.multiPv);
        syncControlsFromSettings();
        applyTheme(true);
        if (running) {
          syncBoardState(true);
          redrawActiveArrows();
        }
        showToast('Settings imported');
      } catch {
        showToast('Invalid JSON');
      }
    };
  }

  window.addEventListener('message', ev => {
    if (ev.source !== window) return;
    const msg = ev && ev.data;
    if (!msg || msg.source !== 'evalpulse-popup') return;
    if (msg.action === 'toggle-sidebar') {
      setSidebarOpen(!sidebarOpen);
    } else if (msg.action === 'toggle-analysis') {
      const startBtn = $('ep-start');
      if (startBtn) startBtn.click();
    }
  });

  window.__epOnResume = function() {
    if (!running) return;
    redrawActiveArrows();
    syncBoardState(true);
  };

  window.__epStopSession = stopEngineSession;
  window.addEventListener('beforeunload', () => {
    stopEngineSession();
    clearInterval(autoStartTimer);
  });

  // Initial state sync
  syncControlsFromSettings();

  autoStartTimer = setInterval(() => {
    if (settings.autoStart && !running) {
      const board = ADAPTER.getBoard();
      if (board && ADAPTER.getGrid(board)) {
        startEngineSession();
      }
    }
  }, 1400);
})();
