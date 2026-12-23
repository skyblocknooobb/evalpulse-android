(function(root) {
  'use strict';

  const FILES = { a: 0, b: 1, c: 2, d: 3, e: 4, f: 5, g: 6, h: 7 };
  const FILE_CHARS = 'abcdefgh';
  const START_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

  const PROMO_META = {
    q: { code: 'q', symbol: 'Q', name: 'Queen' },
    r: { code: 'r', symbol: 'R', name: 'Rook' },
    b: { code: 'b', symbol: 'B', name: 'Bishop' },
    n: { code: 'n', symbol: 'N', name: 'Knight' }
  };

  const PERSONALITIES = [
    {
      id: 'best',
      name: 'Engine Best',
      tag: 'Pure',
      desc: 'Always picks Stockfish\'s top evaluation line.'
    },
    {
      id: 'human',
      name: 'Human Realistic',
      tag: 'Solid',
      desc: 'Prefers natural piece development and sound moves.'
    },
    {
      id: 'kasparov',
      name: 'Garry Kasparov',
      tag: 'Dynamic',
      desc: 'Favors forcing initiative, activity, and forward pressure.'
    },
    {
      id: 'tal',
      name: 'Mikhail Tal',
      tag: 'Attack',
      desc: 'Prioritizes captures, forward thrusts, and sharp tactics.'
    },
    {
      id: 'magnus',
      name: 'Magnus Positional',
      tag: 'Squeeze',
      desc: 'Patient maneuvering, centralization, and endgame craft.'
    },
    {
      id: 'fischer',
      name: 'Bobby Fischer',
      tag: 'Classical',
      desc: 'Direct central play favoring active bishops and knights.'
    },
    {
      id: 'karpov',
      name: 'Anatoly Karpov',
      tag: 'Control',
      desc: 'Prophylactic restriction and quiet positional precision.'
    },
    {
      id: 'trickster',
      name: 'Trickster / Trap',
      tag: 'Sharp',
      desc: 'Seeks tricky complications with knights and queens.'
    },
    {
      id: 'bullet',
      name: 'Speed / Bullet',
      tag: 'Tempo',
      desc: 'Direct, practical tempo-gaining moves.'
    }
  ];

  const LIMITS = {
    elo: { min: 800, max: 3200, def: 1600 },
    depth: { min: 1, max: 30, def: 14 },
    threads: { min: 1, max: 4, def: 2 },
    hash: { min: 16, max: 256, def: 64 },
    multiPv: { min: 1, max: 4, def: 3 }
  };

  function clampInt(raw, min, max, fallback) {
    const n = typeof raw === 'number' ? raw : parseInt(String(raw ?? '').trim(), 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  function validateNumericField(field, rawValue) {
    const spec = LIMITS[field];
    if (!spec) return { valid: false, value: 0, error: 'Unknown field' };
    const trimmed = String(rawValue ?? '').trim();
    if (trimmed === '' || !/^-?\d+$/.test(trimmed)) {
      return {
        valid: false,
        value: spec.def,
        error: `Enter a whole number (${spec.min}–${spec.max}).`
      };
    }
    const parsed = parseInt(trimmed, 10);
    if (parsed < spec.min) {
      return {
        valid: false,
        value: spec.min,
        error: `Minimum is ${spec.min}. Clamped to ${spec.min}.`
      };
    }
    if (parsed > spec.max) {
      return {
        valid: false,
        value: spec.max,
        error: `Maximum is ${spec.max}. Clamped to ${spec.max}.`
      };
    }
    return { valid: true, value: parsed, error: '' };
  }

  function validateSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const validStyleIds = new Set(PERSONALITIES.map(p => p.id));
    const eloInput = clampInt(src.elo, LIMITS.elo.min, LIMITS.elo.max, LIMITS.elo.def);
    const isMaxElo = Boolean(src.isMaxElo) || eloInput >= LIMITS.elo.max;
    const style = validStyleIds.has(src.style) ? src.style : 'best';
    const theme = ['auto', 'dark', 'light'].includes(src.theme) ? src.theme : 'dark';
    const activeTab = ['analyze', 'engine', 'style', 'about'].includes(src.activeTab)
      ? src.activeTab
      : 'analyze';

    return {
      elo: isMaxElo ? LIMITS.elo.max : eloInput,
      isMaxElo,
      depth: clampInt(src.depth, LIMITS.depth.min, LIMITS.depth.max, LIMITS.depth.def),
      threads: clampInt(src.threads, LIMITS.threads.min, LIMITS.threads.max, LIMITS.threads.def),
      hash: clampInt(src.hash, LIMITS.hash.min, LIMITS.hash.max, LIMITS.hash.def),
      multiPv: clampInt(src.multiPv, LIMITS.multiPv.min, LIMITS.multiPv.max, LIMITS.multiPv.def),
      style,
      theme,
      activeTab,
      showThreat: src.showThreat !== undefined ? Boolean(src.showThreat) : true,
      showEngineLine: src.showEngineLine !== undefined ? Boolean(src.showEngineLine) : true,
      showPillReadout: src.showPillReadout !== undefined ? Boolean(src.showPillReadout) : true,
      pillTopPct: clampInt(src.pillTopPct, 12, 86, 50),
      autoStart: Boolean(src.autoStart)
    };
  }

  /**
   * Parse a 4- or 5-character UCI move string including pawn promotions/underpromotions.
   * Returns null if invalid.
   */
  function parseUciMove(uci) {
    if (typeof uci !== 'string') return null;
    const s = uci.trim().toLowerCase();
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(s)) return null;
    const from = s.slice(0, 2);
    const to = s.slice(2, 4);
    if (from === to) return null;
    const promo = s.length === 5 ? s[4] : null;
    const promoInfo = promo ? PROMO_META[promo] : null;
    return {
      uci: s,
      from,
      to,
      promo,
      isPromotion: Boolean(promoInfo),
      promoSymbol: promoInfo ? promoInfo.symbol : null,
      promoName: promoInfo ? promoInfo.name : null,
      fromFile: FILES[from[0]],
      fromRank: parseInt(from[1], 10) - 1,
      toFile: FILES[to[0]],
      toRank: parseInt(to[1], 10) - 1
    };
  }

  function formatMoveDisplay(uci, includePromoName = true) {
    const p = parseUciMove(uci);
    if (!p) return String(uci || '');
    const base = `${p.from} → ${p.to}`;
    if (!p.isPromotion) return base;
    return includePromoName
      ? `${base} =${p.promoSymbol} (${p.promoName})`
      : `${base}=${p.promoSymbol}`;
  }

  function formatEval(whiteCp, mate) {
    if (mate !== null && mate !== undefined && Number.isFinite(mate)) {
      const n = Math.abs(Math.trunc(mate));
      return (whiteCp ?? mate) >= 0 ? `+M${n}` : `-M${n}`;
    }
    const cp = Number.isFinite(whiteCp) ? whiteCp : 0;
    const val = (cp / 100).toFixed(1);
    return cp > 0 ? `+${val}` : val;
  }

  function gridToPlacement(grid) {
    if (!Array.isArray(grid) || grid.length !== 8) return '';
    return grid.map(row => {
      let s = '';
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const ch = row[f];
        if (ch) {
          if (empty) { s += empty; empty = 0; }
          s += ch;
        } else {
          empty++;
        }
      }
      if (empty) s += empty;
      return s;
    }).join('/');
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

  function createInitialFenState() {
    return {
      castling: { K: true, Q: true, k: true, q: true },
      epSquare: '-',
      halfMoveClock: 0,
      fullMoveNumber: 1
    };
  }

  function updateFenStateFromDiff(state, oldG, newG, nextSide) {
    const next = {
      castling: { ...state.castling },
      epSquare: '-',
      halfMoveClock: state.halfMoveClock,
      fullMoveNumber: state.fullMoveNumber
    };

    if (oldG) {
      const diff = diffGrids(oldG, newG);

      // En passant target square detection
      if (diff.added.length === 1 && diff.removed.length === 1) {
        const src = diff.removed[0];
        const dst = diff.added[0];
        if (src.pc === 'P' && dst.pc === 'P' && src.f === dst.f && src.r === 6 && dst.r === 4) {
          next.epSquare = FILE_CHARS[dst.f] + '3';
        } else if (src.pc === 'p' && dst.pc === 'p' && src.f === dst.f && src.r === 1 && dst.r === 3) {
          next.epSquare = FILE_CHARS[dst.f] + '6';
        }
      }

      const pawnMoved = diff.added.some(x => x.pc === 'P' || x.pc === 'p') ||
                        diff.removed.some(x => x.pc === 'P' || x.pc === 'p');
      if (diff.isCapture || pawnMoved) {
        next.halfMoveClock = 0;
      } else {
        next.halfMoveClock += 1;
      }

      if (nextSide === 'w' && diff.added.length > 0) {
        next.fullMoveNumber += 1;
      }
    }

    // Revoke castling rights whenever king or corner rook is absent from home square
    if (newG[7][4] !== 'K') { next.castling.K = false; next.castling.Q = false; }
    if (newG[7][7] !== 'R') next.castling.K = false;
    if (newG[7][0] !== 'R') next.castling.Q = false;
    if (newG[0][4] !== 'k') { next.castling.k = false; next.castling.q = false; }
    if (newG[0][7] !== 'r') next.castling.k = false;
    if (newG[0][0] !== 'r') next.castling.q = false;

    return next;
  }

  function buildFen(grid, side, state) {
    const st = state || createInitialFenState();
    const c = { ...st.castling };
    if (grid[7][4] !== 'K') { c.K = false; c.Q = false; }
    if (grid[7][7] !== 'R') c.K = false;
    if (grid[7][0] !== 'R') c.Q = false;
    if (grid[0][4] !== 'k') { c.k = false; c.q = false; }
    if (grid[0][7] !== 'r') c.k = false;
    if (grid[0][0] !== 'r') c.q = false;

    let castlingStr = '';
    if (c.K) castlingStr += 'K';
    if (c.Q) castlingStr += 'Q';
    if (c.k) castlingStr += 'k';
    if (c.q) castlingStr += 'q';

    const cleanSide = side === 'b' ? 'b' : 'w';
    return `${gridToPlacement(grid)} ${cleanSide} ${castlingStr || '-'} ${st.epSquare || '-'} ${st.halfMoveClock || 0} ${st.fullMoveNumber || 1}`;
  }

  function getPersonality(id) {
    return PERSONALITIES.find(p => p.id === id) || PERSONALITIES[0];
  }

  /**
   * Deterministic personality move selector (no randomness, no blunder/panic simulation).
   * Preserves full 5-character promotion UCI strings verbatim.
   */
  function pickPersonalityMove(list, grid, style, playerColor) {
    if (!Array.isArray(list) || list.length === 0) return null;
    const top = list[0];
    const p = getPersonality(style);

    if (p.id === 'best' || list.length === 1) {
      return { cand: top, note: `${p.name}: Top line` };
    }

    let best = { cand: top, score: -Infinity, note: `${p.name}: Top line` };

    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const parsed = parseUciMove(c.move);
      if (!parsed) continue;
      const drop = top.cp - c.cp;
      const fr = 7 - parsed.fromRank;
      const tr = 7 - parsed.toRank;
      const ff = parsed.fromFile;
      const tf = parsed.toFile;
      const pc = (grid && grid[fr] && grid[fr][ff] ? grid[fr][ff] : 'p').toLowerCase();
      const isCap = Boolean(grid && grid[tr] && grid[tr][tf]);
      const isFwd = playerColor === 'w' ? (tr < fr) : (tr > fr);
      const isCenter = tf >= 2 && tf <= 5 && tr >= 2 && tr <= 5;
      const isPromo = parsed.isPromotion;

      let bonus = 0;
      let note = '';

      if (p.id === 'kasparov') {
        if (drop > 90) continue;
        if (isFwd) bonus += 35;
        if (isCap || isPromo) bonus += 40;
        if (isCenter) bonus += 25;
        note = 'Kasparov: Dynamic initiative';
      } else if (p.id === 'tal') {
        if (drop > 125) continue;
        if (isCap || isPromo) bonus += 50;
        if (isFwd) bonus += 35;
        if (isCenter) bonus += 25;
        note = 'Tal: Sharp initiative';
      } else if (p.id === 'magnus') {
        if (drop > 65) continue;
        if (pc === 'k' || pc === 'r' || isCenter) bonus += 35;
        note = 'Magnus: Endgame & squeeze';
      } else if (p.id === 'fischer') {
        if (drop > 55) continue;
        if (isCenter) bonus += 40;
        if (pc === 'b' || pc === 'n') bonus += 25;
        note = 'Fischer: Classical central play';
      } else if (p.id === 'karpov') {
        if (drop > 65) continue;
        if (!isCap && isCenter) bonus += 45;
        note = 'Karpov: Prophylactic restriction';
      } else if (p.id === 'trickster') {
        if (drop > 115) continue;
        if (pc === 'n' || pc === 'q' || isPromo) bonus += 45;
        note = 'Trickster: Tactical complications';
      } else if (p.id === 'bullet') {
        if (drop > 95) continue;
        if (isCap || isFwd || isPromo) bonus += 40;
        note = 'Bullet: Practical tempo move';
      } else {
        if (drop > 85) continue;
        if (pc === 'n' || pc === 'b' || isCenter) bonus += 30;
        note = 'Human: Natural development';
      }

      if (c.cp + bonus > best.score) {
        best = { cand: c, score: c.cp + bonus, note };
      }
    }

    return { cand: best.cand, note: best.note };
  }

  function computeArrowCoords(uci, flipped) {
    const p = parseUciMove(uci);
    if (!p) return null;
    let fx = p.fromFile + 1;
    let fy = p.fromRank + 1;
    let tx = p.toFile + 1;
    let ty = p.toRank + 1;
    if (flipped) {
      fx = 9 - fx;
      fy = 9 - fy;
      tx = 9 - tx;
      ty = 9 - ty;
    }
    const x1 = (fx - 0.5) * 100;
    const y1 = (8 - fy + 0.5) * 100;
    const x2 = (tx - 0.5) * 100;
    const y2 = (8 - ty + 0.5) * 100;
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 1) return null;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    return {
      x1: x1 + ux * 18,
      y1: y1 + uy * 18,
      x2: x2 - ux * 24,
      y2: y2 - uy * 24,
      txCenter: x2,
      tyCenter: y2,
      len,
      ux,
      uy,
      promo: p.promo,
      promoSymbol: p.promoSymbol,
      promoName: p.promoName,
      isPromotion: p.isPromotion
    };
  }

  function computeMaterialBalance(grid) {
    if (!Array.isArray(grid) || grid.length !== 8) {
      return { white: 0, black: 0, diff: 0, label: 'Even' };
    }
    const vals = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    let white = 0;
    let black = 0;
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const ch = grid[r][f];
        if (!ch) continue;
        const v = vals[ch.toLowerCase()] || 0;
        if (ch === ch.toUpperCase()) white += v;
        else black += v;
      }
    }
    const diff = white - black;
    const label = diff === 0 ? 'Even' : (diff > 0 ? `White +${diff}` : `Black +${Math.abs(diff)}`);
    return { white, black, diff, label };
  }

  const api = {
    VERSION: '3.5.3',
    START_PLACEMENT,
    PROMO_META,
    PERSONALITIES,
    LIMITS,
    clampInt,
    validateNumericField,
    validateSettings,
    parseUciMove,
    formatMoveDisplay,
    formatEval,
    gridToPlacement,
    diffGrids,
    createInitialFenState,
    updateFenStateFromDiff,
    buildFen,
    getPersonality,
    pickPersonalityMove,
    computeArrowCoords,
    computeMaterialBalance
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.EvalPulseCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
