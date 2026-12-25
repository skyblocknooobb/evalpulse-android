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
    threads: { min: 1, max: 8, def: 2 },
    hash: { min: 16, max: 512, def: 64 },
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

    const rawEloMin = clampInt(src.eloMin, LIMITS.elo.min, LIMITS.elo.max, 1800);
    const rawEloMax = clampInt(src.eloMax, LIMITS.elo.min, LIMITS.elo.max, 2400);
    const eloMin = Math.min(rawEloMin, rawEloMax);
    const eloMax = Math.max(rawEloMin, rawEloMax);
    const eloFluctuate = Boolean(src.eloFluctuate);
    const arrowColors = sanitizeArrowColors(src.arrowColors);

    return {
      elo: isMaxElo ? LIMITS.elo.max : eloInput,
      isMaxElo,
      eloFluctuate,
      eloMin,
      eloMax,
      altArrowSource: src.altArrowSource === 'max' ? 'max' : 'active',
      showMaxBestArrow: Boolean(src.showMaxBestArrow || src.altArrowSource === 'max'),
      arrowColors,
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
      autoStart: Boolean(src.autoStart),
      glassMode: Boolean(src.glassMode),
      sitePrefs: sanitizeSitePrefs(src.sitePrefs)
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
  function pickPersonalityMove(list, grid, style, playerColor, elo) {
    if (!Array.isArray(list) || list.length === 0) return null;
    const top = list[0];
    const p = getPersonality(style);

    if (p.id === 'best' || list.length === 1) {
      return { cand: top, note: `${p.name}: Top line` };
    }

    // Elo-scaled max cp gap: tighter at 2600+, more expressive at club Elo
    const baseMaxGap = getPersonalityMaxGapCp(elo);
    const enemyKingPos = (() => {
      if (!grid) return null;
      const target = playerColor === 'w' ? 'k' : 'K';
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          if (grid[r] && grid[r][f] === target) return { r, f };
        }
      }
      return null;
    })();

    let best = { cand: top, score: top.cp, note: `${p.name}: Top line` };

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
      const targetPc = (grid && grid[tr] && grid[tr][tf]) ? grid[tr][tf].toLowerCase() : null;
      const pieceVals = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
      const isCap = Boolean(targetPc);
      const capVal = targetPc ? (pieceVals[targetPc] || 1) : 0;
      const isFwd = playerColor === 'w' ? (tr < fr) : (tr > fr);
      const isCoreCenter = tf >= 3 && tf <= 4 && tr >= 3 && tr <= 4;
      const isCenter = tf >= 2 && tf <= 5 && tr >= 2 && tr <= 5;
      const isDeep = playerColor === 'w' ? (tr <= 3) : (tr >= 4);
      const isPromo = parsed.isPromotion;
      const isCastle = pc === 'k' && Math.abs(tf - ff) === 2;
      const homeRank = playerColor === 'w' ? 7 : 0;
      const developsMinor = (pc === 'n' || pc === 'b') && fr === homeRank && tr !== homeRank;
      const distToKing = enemyKingPos ? (Math.abs(tr - enemyKingPos.r) + Math.abs(tf - enemyKingPos.f)) : 8;
      const nearEnemyKing = distToKing <= 3;

      let mult = 1.0;
      let bonus = 0;
      let note = '';

      if (p.id === 'tal') {
        mult = 1.65;
        if (drop > baseMaxGap * mult) continue;
        if (isCap) bonus += 48 + capVal * 10;
        if (nearEnemyKing) bonus += 72;
        if (isDeep && isFwd) bonus += 44;
        if (isPromo) bonus += 85;
        if (pc === 'q' || pc === 'n' || pc === 'b') bonus += 20;
        note = nearEnemyKing ? 'Tal: Attacking king zone' : (isCap ? 'Tal: Forcing tactical shot' : 'Tal: Sharp initiative');
      } else if (p.id === 'kasparov') {
        mult = 1.35;
        if (drop > baseMaxGap * mult) continue;
        if (isCoreCenter) bonus += 56;
        else if (isCenter) bonus += 38;
        if (isFwd) bonus += 36;
        if (isCap) bonus += 26 + capVal * 6;
        if (pc === 'r' || pc === 'q' || isPromo) bonus += 28;
        note = isCoreCenter ? 'Kasparov: Central dominance' : 'Kasparov: Dynamic initiative';
      } else if (p.id === 'magnus') {
        mult = 0.95;
        if (drop > baseMaxGap * mult) continue;
        if (isCoreCenter) bonus += 38;
        else if (isCenter) bonus += 26;
        if (!isCap && !isDeep) bonus += 38;
        if (pc === 'k' || pc === 'r' || isCastle) bonus += 42;
        if (developsMinor) bonus += 20;
        note = isCastle ? 'Magnus: King safety first' : 'Magnus: Endgame squeeze';
      } else if (p.id === 'fischer') {
        mult = 0.90;
        if (drop > baseMaxGap * mult) continue;
        if (isCoreCenter) bonus += 58;
        else if (isCenter) bonus += 38;
        if (developsMinor) bonus += 46;
        else if (pc === 'b' || pc === 'n') bonus += 28;
        if (isCastle) bonus += 34;
        note = developsMinor ? 'Fischer: Active development' : 'Fischer: Classical central play';
      } else if (p.id === 'karpov') {
        mult = 1.05;
        if (drop > baseMaxGap * mult) continue;
        if (!isCap) bonus += 54;
        if (isCoreCenter) bonus += 34;
        else if (isCenter) bonus += 24;
        if (isCastle) bonus += 36;
        if (pc === 'p' && !isDeep) bonus += 28;
        if (developsMinor) bonus += 18;
        note = !isCap ? 'Karpov: Prophylactic restriction' : 'Karpov: Clean positional trade';
      } else if (p.id === 'trickster') {
        mult = 1.55;
        if (drop > baseMaxGap * mult) continue;
        if (pc === 'n') bonus += 68;
        if (pc === 'q' || isPromo) bonus += 38;
        if (nearEnemyKing) bonus += 36;
        if (isCap) bonus += 18 + capVal * 4;
        note = pc === 'n' ? 'Trickster: Tricky knight jump' : 'Trickster: Practical complications';
      } else if (p.id === 'bullet') {
        mult = 1.40;
        if (drop > baseMaxGap * mult) continue;
        if (isCap) bonus += 50 + capVal * 8;
        if (isFwd) bonus += 34;
        if (isCastle || isPromo) bonus += 44;
        if (developsMinor) bonus += 20;
        note = 'Bullet: Fast forcing tempo';
      } else {
        mult = 1.15;
        if (drop > baseMaxGap * mult) continue;
        if (isCastle) bonus += 50;
        if (developsMinor) bonus += 42;
        else if (pc === 'n' || pc === 'b') bonus += 24;
        if (isCenter) bonus += 28;
        note = isCastle ? 'Human: Safe castling' : 'Human: Natural development';
      }

      const scored = c.cp + bonus - (i === 0 ? 0 : 4);
      if (scored > best.score) {
        best = { cand: c, score: scored, note };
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
    const df = Math.abs(tx - fx);
    const dr = Math.abs(ty - fy);
    const isKnight = (df === 1 && dr === 2) || (df === 2 && dr === 1);
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 1) return null;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    let sx = x1 + ux * 18;
    let sy = y1 + uy * 18;
    let ex = x2 - ux * 24;
    let ey = y2 - uy * 24;
    let pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;
    let bendX = null;
    let bendY = null;
    if (isKnight) {
      // Take the 2-square leg first, round the corner smoothly, enter target square perpendicularly
      const horizFirst = df === 2;
      bendX = horizFirst ? x2 : x1;
      bendY = horizFirst ? y1 : y2;
      const d1x = Math.sign(bendX - x1);
      const d1y = Math.sign(bendY - y1);
      const d2x = Math.sign(x2 - bendX);
      const d2y = Math.sign(y2 - bendY);
      const r = 18;
      sx = x1 + d1x * 18;
      sy = y1 + d1y * 18;
      const c1x = bendX - d1x * r;
      const c1y = bendY - d1y * r;
      const c2x = bendX + d2x * r;
      const c2y = bendY + d2y * r;
      ex = x2 - d2x * 26;
      ey = y2 - d2y * 26;
      pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${c1x.toFixed(1)} ${c1y.toFixed(1)} Q ${bendX.toFixed(1)} ${bendY.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`;
    }
    return {
      x1: sx,
      y1: sy,
      x2: ex,
      y2: ey,
      txCenter: x2,
      tyCenter: y2,
      isKnight,
      bendX,
      bendY,
      pathD,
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


  // =========================================================================
  // Lightweight SAN Move-List Parser & Replay Engine (for canvas-based sites)
  // =========================================================================
  function createStartGrid() {
    return [
      ['r','n','b','q','k','b','n','r'],
      ['p','p','p','p','p','p','p','p'],
      [null,null,null,null,null,null,null,null],
      [null,null,null,null,null,null,null,null],
      [null,null,null,null,null,null,null,null],
      [null,null,null,null,null,null,null,null],
      ['P','P','P','P','P','P','P','P'],
      ['R','N','B','Q','K','B','N','R']
    ];
  }

  function cloneGrid(grid) {
    return grid.map(row => row.slice());
  }

  function pieceColor(pc) {
    if (!pc) return null;
    return pc === pc.toUpperCase() ? 'w' : 'b';
  }

  function isPathClear(grid, r1, f1, r2, f2) {
    const dr = Math.sign(r2 - r1);
    const df = Math.sign(f2 - f1);
    let r = r1 + dr;
    let f = f1 + df;
    while (r !== r2 || f !== f2) {
      if (grid[r][f] !== null) return false;
      r += dr;
      f += df;
    }
    return true;
  }

  function canPieceReach(grid, r1, f1, r2, f2, pc, epSquare) {
    if (r1 === r2 && f1 === f2) return false;
    const type = pc.toLowerCase();
    const color = pieceColor(pc);
    const target = grid[r2][f2];
    if (target && pieceColor(target) === color) return false;

    const dr = r2 - r1;
    const df = f2 - f1;
    const adr = Math.abs(dr);
    const adf = Math.abs(df);

    if (type === 'p') {
      const dir = color === 'w' ? -1 : 1;
      const startRow = color === 'w' ? 6 : 1;
      // Forward non-capture
      if (df === 0 && !target) {
        if (dr === dir) return true;
        if (r1 === startRow && dr === 2 * dir && !grid[r1 + dir][f1]) return true;
      }
      // Diagonal capture (including en passant)
      if (adf === 1 && dr === dir) {
        if (target && pieceColor(target) !== color) return true;
        if (epSquare && epSquare !== '-') {
          const ef = FILES[epSquare[0]];
          const er = 8 - parseInt(epSquare[1], 10);
          if (r2 === er && f2 === ef) return true;
        }
      }
      return false;
    }
    if (type === 'n') return (adr === 2 && adf === 1) || (adr === 1 && adf === 2);
    if (type === 'b') return adr === adf && isPathClear(grid, r1, f1, r2, f2);
    if (type === 'r') return (dr === 0 || df === 0) && isPathClear(grid, r1, f1, r2, f2);
    if (type === 'q') return (adr === adf || dr === 0 || df === 0) && isPathClear(grid, r1, f1, r2, f2);
    if (type === 'k') return adr <= 1 && adf <= 1;
    return false;
  }

  function isSquareAttacked(grid, tr, tf, byColor) {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const pc = grid[r][f];
        if (!pc || pieceColor(pc) !== byColor) continue;
        const type = pc.toLowerCase();
        if (type === 'p') {
          const dir = byColor === 'w' ? -1 : 1;
          if (r + dir === tr && Math.abs(f - tf) === 1) return true;
        } else if (canPieceReach(grid, r, f, tr, tf, pc, '-')) {
          return true;
        }
      }
    }
    return false;
  }

  function isKingInCheck(grid, color) {
    const kChar = color === 'w' ? 'K' : 'k';
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        if (grid[r][f] === kChar) {
          return isSquareAttacked(grid, r, f, color === 'w' ? 'b' : 'w');
        }
      }
    }
    return false;
  }

  function applySanMove(stateObj, rawSan) {
    const san = String(rawSan || '').trim().replace(/[+#?!]+$/g, '');
    if (!san) return false;
    const { grid, side, castling, epSquare } = stateObj;
    const opp = side === 'w' ? 'b' : 'w';

    // Castling
    if (/^(O-O-O|0-0-0)$/i.test(san)) {
      const row = side === 'w' ? 7 : 0;
      const right = side === 'w' ? castling.Q : castling.q;
      if (!right) return false;
      if (grid[row][4] !== (side === 'w' ? 'K' : 'k')) return false;
      if (grid[row][0] !== (side === 'w' ? 'R' : 'r')) return false;
      if (grid[row][1] || grid[row][2] || grid[row][3]) return false;
      grid[row][4] = null; grid[row][0] = null;
      grid[row][2] = side === 'w' ? 'K' : 'k';
      grid[row][3] = side === 'w' ? 'R' : 'r';
      if (side === 'w') { castling.K = false; castling.Q = false; }
      else { castling.k = false; castling.q = false; }
      stateObj.epSquare = '-';
      stateObj.halfMoveClock += 1;
      if (side === 'b') stateObj.fullMoveNumber += 1;
      stateObj.side = opp;
      return true;
    }
    if (/^(O-O|0-0)$/i.test(san)) {
      const row = side === 'w' ? 7 : 0;
      const right = side === 'w' ? castling.K : castling.k;
      if (!right) return false;
      if (grid[row][4] !== (side === 'w' ? 'K' : 'k')) return false;
      if (grid[row][7] !== (side === 'w' ? 'R' : 'r')) return false;
      if (grid[row][5] || grid[row][6]) return false;
      grid[row][4] = null; grid[row][7] = null;
      grid[row][6] = side === 'w' ? 'K' : 'k';
      grid[row][5] = side === 'w' ? 'R' : 'r';
      if (side === 'w') { castling.K = false; castling.Q = false; }
      else { castling.k = false; castling.q = false; }
      stateObj.epSquare = '-';
      stateObj.halfMoveClock += 1;
      if (side === 'b') stateObj.fullMoveNumber += 1;
      stateObj.side = opp;
      return true;
    }

    const m = san.match(/^([KQRBN])?([a-h])?([1-8])?x?([a-h][1-8])(?:=([QRBN]))?$/);
    if (!m) return false;

    const pLetter = (m[1] || 'P').toLowerCase();
    const disFile = m[2] ? FILES[m[2]] : -1;
    const disRank = m[3] ? (8 - parseInt(m[3], 10)) : -1;
    const toFile = FILES[m[4][0]];
    const toRank = 8 - parseInt(m[4][1], 10);
    const promoChar = m[5] ? (side === 'w' ? m[5].toUpperCase() : m[5].toLowerCase()) : null;
    const wantChar = side === 'w' ? pLetter.toUpperCase() : pLetter;

    let chosen = null;
    for (let r = 0; r < 8; r++) {
      if (disRank !== -1 && r !== disRank) continue;
      for (let f = 0; f < 8; f++) {
        if (disFile !== -1 && f !== disFile) continue;
        if (grid[r][f] !== wantChar) continue;
        if (!canPieceReach(grid, r, f, toRank, toFile, wantChar, epSquare)) continue;

        // Verify move does not leave own king in check
        const test = cloneGrid(grid);
        const isEp = pLetter === 'p' && f !== toFile && !test[toRank][toFile];
        test[toRank][toFile] = promoChar || wantChar;
        test[r][f] = null;
        if (isEp) test[r][toFile] = null;
        if (!isKingInCheck(test, side)) {
          chosen = { r, f, isEp };
          break;
        }
      }
      if (chosen) break;
    }
    if (!chosen) return false;

    const wasCapture = Boolean(grid[toRank][toFile]) || chosen.isEp;
    grid[toRank][toFile] = promoChar || wantChar;
    grid[chosen.r][chosen.f] = null;
    if (chosen.isEp) grid[chosen.r][toFile] = null;

    // Update castling rights
    if (grid[7][4] !== 'K') { castling.K = false; castling.Q = false; }
    if (grid[7][7] !== 'R') castling.K = false;
    if (grid[7][0] !== 'R') castling.Q = false;
    if (grid[0][4] !== 'k') { castling.k = false; castling.q = false; }
    if (grid[0][7] !== 'r') castling.k = false;
    if (grid[0][0] !== 'r') castling.q = false;

    // En passant square
    if (pLetter === 'p' && Math.abs(toRank - chosen.r) === 2) {
      const epR = (chosen.r + toRank) / 2;
      stateObj.epSquare = FILE_CHARS[chosen.f] + String(8 - epR);
    } else {
      stateObj.epSquare = '-';
    }

    stateObj.halfMoveClock = (wasCapture || pLetter === 'p') ? 0 : (stateObj.halfMoveClock + 1);
    if (side === 'b') stateObj.fullMoveNumber += 1;
    stateObj.side = opp;
    return true;
  }

  function parseMoveListText(text) {
    if (typeof text !== 'string') return [];
    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (!cleaned) return [];

    // Prefer starting from the first "1 " or "1." move marker so surrounding UI labels are ignored
    const startMatch = cleaned.match(/(?:^|\s)1\.?\s+(?:O-O-O|O-O|0-0-0|0-0|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8])/);
    const slice = startMatch ? cleaned.slice(startMatch.index).trim() : cleaned;

    const tokenRe = /^(?:O-O-O|O-O|0-0-0|0-0|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#?!]*$/;
    const tokens = slice.split(' ');
    const moves = [];
    for (const raw of tokens) {
      const t = raw.trim();
      if (!t || /^\d+\.+$/.test(t) || /^\d+$/.test(t)) continue;
      if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) break;
      if (tokenRe.test(t)) {
        moves.push(t);
      } else if (moves.length >= 2) {
        // Stop cleanly once trailing UI text begins
        break;
      }
    }
    return moves;
  }

  function replaySanMoves(sanMoves) {
    const st = {
      grid: createStartGrid(),
      side: 'w',
      castling: { K: true, Q: true, k: true, q: true },
      epSquare: '-',
      halfMoveClock: 0,
      fullMoveNumber: 1
    };
    let applied = 0;
    let lastSan = null;
    if (Array.isArray(sanMoves)) {
      for (const san of sanMoves) {
        if (!applySanMove(st, san)) break;
        applied++;
        lastSan = san;
      }
    }
    const fen = buildFen(st.grid, st.side, st);
    return {
      grid: st.grid,
      side: st.side,
      castling: st.castling,
      epSquare: st.epSquare,
      halfMoveClock: st.halfMoveClock,
      fullMoveNumber: st.fullMoveNumber,
      plyCount: applied,
      lastMoveSan: lastSan,
      fen
    };
  }


  // Compact offline ECO opening book (longest exact SAN prefix match)
  const OPENING_BOOK = [
    ['e4', "King's Pawn Opening"],
    ['e4 e5', 'Open Game'],
    ['e4 e5 Nf3', "King's Knight Opening"],
    ['e4 e5 Nf3 Nc6', "King's Knight · Two-Knight Setup"],
    ['e4 e5 Nf3 Nc6 Bb5', 'Ruy Lopez'],
    ['e4 e5 Nf3 Nc6 Bb5 a6', 'Ruy Lopez · Morphy Defense'],
    ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6', 'Ruy Lopez · Morphy Defense'],
    ['e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O', 'Ruy Lopez · Closed'],
    ['e4 e5 Nf3 Nc6 Bb5 a6 Bxc6', 'Ruy Lopez · Exchange Variation'],
    ['e4 e5 Nf3 Nc6 Bb5 Nf6', 'Ruy Lopez · Berlin Defense'],
    ['e4 e5 Nf3 Nc6 Bc4', 'Italian Game'],
    ['e4 e5 Nf3 Nc6 Bc4 Bc5', 'Giuoco Piano'],
    ['e4 e5 Nf3 Nc6 Bc4 Bc5 c3', 'Italian Game · Giuoco Piano'],
    ['e4 e5 Nf3 Nc6 Bc4 Bc5 d3', 'Italian Game · Giuoco Pianissimo'],
    ['e4 e5 Nf3 Nc6 Bc4 Nf6', 'Two Knights Defense'],
    ['e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5', 'Two Knights · Fried Liver Setup'],
    ['e4 e5 Nf3 Nc6 d4', 'Scotch Game'],
    ['e4 e5 Nf3 Nc6 d4 exd4 Nxd4', 'Scotch Game'],
    ['e4 e5 Nf3 Nc6 Nc3', 'Three Knights Opening'],
    ['e4 e5 Nf3 Nc6 Nc3 Nf6', 'Four Knights Game'],
    ['e4 e5 Nf3 Nf6', 'Petrov Defense'],
    ['e4 e5 Nf3 d6', 'Philidor Defense'],
    ['e4 e5 Nf3 f5', 'Latvian Gambit'],
    ['e4 e5 Bc4', "Bishop's Opening"],
    ['e4 e5 Nc3', 'Vienna Game'],
    ['e4 e5 f4', "King's Gambit"],
    ['e4 e5 d4', 'Center Game'],
    ['e4 c5', 'Sicilian Defense'],
    ['e4 c5 Nf3', 'Sicilian Defense · Open Setup'],
    ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3', 'Sicilian Defense · Open'],
    ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', 'Sicilian Defense · Najdorf'],
    ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6', 'Sicilian Defense · Dragon'],
    ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6', 'Sicilian Defense · Classical'],
    ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6', 'Sicilian Defense · Scheveningen'],
    ['e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 e5', 'Sicilian Defense · Sveshnikov'],
    ['e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6', 'Sicilian Defense · Accelerated Dragon'],
    ['e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6', 'Sicilian Defense · Kan'],
    ['e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6', 'Sicilian Defense · Taimanov'],
    ['e4 c5 Nc3', 'Sicilian Defense · Closed'],
    ['e4 c5 c3', 'Sicilian Defense · Alapin'],
    ['e4 c5 d4 cxd4 c3', 'Sicilian Defense · Smith-Morra Gambit'],
    ['e4 e6', 'French Defense'],
    ['e4 e6 d4 d5', 'French Defense'],
    ['e4 e6 d4 d5 Nc3', 'French Defense · Paulsen'],
    ['e4 e6 d4 d5 Nc3 Bb4', 'French Defense · Winawer'],
    ['e4 e6 d4 d5 Nd2', 'French Defense · Tarrasch'],
    ['e4 e6 d4 d5 e5', 'French Defense · Advance'],
    ['e4 e6 d4 d5 exd5 exd5', 'French Defense · Exchange'],
    ['e4 c6', 'Caro-Kann Defense'],
    ['e4 c6 d4 d5', 'Caro-Kann Defense'],
    ['e4 c6 d4 d5 Nc3', 'Caro-Kann Defense · Classical'],
    ['e4 c6 d4 d5 e5', 'Caro-Kann Defense · Advance'],
    ['e4 c6 d4 d5 exd5 cxd5', 'Caro-Kann Defense · Exchange'],
    ['e4 d5', 'Scandinavian Defense'],
    ['e4 d5 exd5 Qxd5', 'Scandinavian Defense · Main Line'],
    ['e4 d6', 'Pirc Defense'],
    ['e4 d6 d4 Nf6 Nc3 g6', 'Pirc Defense · Main Line'],
    ['e4 g6', 'Modern Defense'],
    ['e4 Nf6', 'Alekhine Defense'],
    ['e4 b6', "Owen's Defense"],
    ['d4', "Queen's Pawn Opening"],
    ['d4 d5', 'Closed Game'],
    ['d4 d5 c4', "Queen's Gambit"],
    ['d4 d5 c4 e6', "Queen's Gambit Declined"],
    ['d4 d5 c4 dxc4', "Queen's Gambit Accepted"],
    ['d4 d5 c4 c6', 'Slav Defense'],
    ['d4 d5 c4 c6 Nf3 Nf6 Nc3 e6', 'Semi-Slav Defense'],
    ['d4 d5 Nf3', "Queen's Pawn · Zukertort Setup"],
    ['d4 d5 Bf4', 'London System'],
    ['d4 d5 Nf3 Nf6 Bf4', 'London System'],
    ['d4 d5 Nc3 Nf6 Bf4', 'Jobava London System'],
    ['d4 d5 e3', 'Colle System'],
    ['d4 d5 c3', "Queen's Pawn · Saragossa Setup"],
    ['d4 Nf6', 'Indian Game'],
    ['d4 Nf6 c4', 'Indian Game · c4'],
    ['d4 Nf6 c4 e6', 'Indian Game · East/West'],
    ['d4 Nf6 c4 e6 Nc3 Bb4', 'Nimzo-Indian Defense'],
    ['d4 Nf6 c4 e6 Nf3 b6', "Queen's Indian Defense"],
    ['d4 Nf6 c4 e6 g3', 'Catalan Opening'],
    ['d4 Nf6 c4 g6', "King's Indian / Grünfeld"],
    ['d4 Nf6 c4 g6 Nc3 Bg7', "King's Indian Defense"],
    ['d4 Nf6 c4 g6 Nc3 d5', 'Grünfeld Defense'],
    ['d4 Nf6 c4 c5', 'Benoni Defense'],
    ['d4 Nf6 c4 c5 d5 b5', 'Benko Gambit'],
    ['d4 Nf6 Bf4', 'London System'],
    ['d4 f5', 'Dutch Defense'],
    ['d4 e6', 'Horwitz Defense'],
    ['c4', 'English Opening'],
    ['c4 e5', 'English Opening · Reversed Sicilian'],
    ['c4 c5', 'English Opening · Symmetrical'],
    ['c4 Nf6', 'English Opening · Anglo-Indian'],
    ['Nf3', 'Réti Opening'],
    ['Nf3 d5', 'Réti Opening'],
    ['Nf3 Nf6', 'Réti Opening'],
    ['Nf3 d5 c4', 'Réti Gambit'],
    ['g3', "King's Indian Attack / Benko"],
    ['f4', "Bird's Opening"],
    ['b3', 'Nimzo-Larsen Attack'],
    ['b4', 'Polish (Orangutan) Opening'],
    ['e3', "Van't Kruijs Opening"],
    ['Nc3', 'Dunst Opening'],
    // Deep & popular Caro-Kann lines (including Alien Gambit!)
    ['e4 c6 d4 d5 Nc3 dxe4 Nxe4', 'Caro-Kann Defense · Classical'],
    ['e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5', 'Caro-Kann Defense · Classical'],
    ['e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6', 'Caro-Kann Defense · Tartakower / Modern'],
    ['e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Nxf6+ exf6', 'Caro-Kann Defense · Tartakower'],
    ['e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Nxf6+ gxf6', 'Caro-Kann Defense · Bronstein-Larsen'],
    ['e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5', 'Caro-Kann Defense · Alien Setup'],
    ['e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6', 'Caro-Kann Defense · Alien Setup'],
    ['e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7', 'Caro-Kann Defense · Alien Gambit'],
    ['e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7', 'Caro-Kann Defense · Karpov Variation'],
    ['e4 c6 d4 d5 exd5 cxd5 c4', 'Caro-Kann Defense · Panov Attack'],
    ['e4 c6 d4 d5 f3', 'Caro-Kann Defense · Fantasy Variation'],
    ['e4 c6 d4 d5 e5 Bf5', 'Caro-Kann Defense · Advance'],
    ['e4 c6 d4 d5 e5 Bf5 Nf3', 'Caro-Kann Defense · Advance Short'],
    ['e4 c6 d4 d5 e5 Bf5 h4', 'Caro-Kann Defense · Advance Tal'],
    // Popular gambits & sharp modern variations
    ['e4 e5 Nf3 Nf6 Nxe5 Nc6', 'Stafford Gambit'],
    ['e4 e5 Nc3 Nf6 f4', 'Vienna Gambit'],
    ['e4 e5 Nf3 Nc6 Bc4 Bc5 b4', 'Evans Gambit'],
    ['e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5', 'Two Knights · Main Line'],
    ['e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7', 'Fried Liver Attack'],
    ['e4 c5 Nf3 Nc6 Bb5', 'Sicilian Defense · Rossolimo'],
    ['e4 c5 Nf3 d6 Bb5+', 'Sicilian Defense · Moscow'],
    ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5', 'Sicilian Najdorf · Main Line'],
    ['e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3', 'Sicilian Najdorf · English Attack'],
    ['e4 d5 exd5 Nf6', 'Scandinavian Defense · Modern'],
    ['e4 d5 exd5 Nf6 d4 Bg4', 'Scandinavian Defense · Portuguese'],
    ['d4 e5', 'Englund Gambit'],
    ['d4 d5 Nc3 Nf6 Bf4', 'Jobava London System'],
    ['d4 Nf6 c4 g6 Nc3 Bg7 e4', "King's Indian Defense · Main Line"],
    ['d4 Nf6 c4 e6 Nc3 Bb4 e3', 'Nimzo-Indian · Rubinstein'],
    ['d4 Nf6 c4 e6 Nc3 Bb4 Qc2', 'Nimzo-Indian · Classical'],
    ['d4 Nf6 c4 e6 g3 d5 Bg2', 'Catalan Opening · Main Line'],
    ['d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3', 'Semi-Slav · Meran Setup'],
    ['d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 Bg5', 'Semi-Slav · Botvinnik / Anti-Moscow']
  ];

  const OPENING_MAP = new Map(OPENING_BOOK);

  function normalizeSanToken(tok) {
    return String(tok || '').trim().replace(/[+#!?]+$/g, '');
  }

  function detectOpeningName(moves) {
    if (!Array.isArray(moves) || moves.length === 0) return null;
    const clean = moves.slice(0, 12).map(normalizeSanToken).filter(Boolean);
    let best = null;
    let key = '';
    for (let i = 0; i < clean.length; i++) {
      key = i === 0 ? clean[i] : `${key} ${clean[i]}`;
      const match = OPENING_MAP.get(key);
      if (match) best = match;
    }
    return best;
  }


  function openingStyleBlurb(name) {
    if (!name) return '';
    const n = String(name);
    if (n.includes('Najdorf') || n.includes('Dragon') || n.includes('Sveshnikov') || n.includes('Benko') || n.includes("King's Gambit")) return 'Sharp, tactical counterplay';
    if (n.includes('Sicilian')) return 'Asymmetric, fighting game';
    if (n.includes('London') || n.includes('Colle') || n.includes('Slav')) return 'Solid, systematic structure';
    if (n.includes('Ruy Lopez')) return 'Deep classical strategy';
    if (n.includes('Italian') || n.includes('Scotch') || n.includes('Two Knights')) return 'Rapid central development';
    if (n.includes('French') || n.includes('Caro-Kann')) return 'Resilient pawn structure';
    if (n.includes("King's Indian") || n.includes('Grünfeld') || n.includes('Benoni')) return 'Dynamic counterattacking setup';
    if (n.includes("Queen's Gambit")) return 'Classical space advantage';
    if (n.includes('Nimzo-Indian') || n.includes('Catalan')) return 'Flexible positional pressure';
    if (n.includes('English') || n.includes('Réti')) return 'Hypermodern flank control';
    if (n.includes('Scandinavian') || n.includes('Pirc') || n.includes('Modern') || n.includes('Alekhine')) return 'Unbalancing hypermodern play';
    return 'Standard opening line';
  }

  /**
   * Look up the next expected book move(s) and a short theory continuation
   * from the offline OPENING_BOOK for the current game prefix (first ~12 plies).
   */
  function getOpeningBookMoves(moves, maxSuggestions = 3) {
    if (!Array.isArray(moves) || moves.length === 0 || moves.length >= 12) return { nextMoves: [], line: '' };
    const clean = moves.slice(0, 12).map(normalizeSanToken).filter(Boolean);
    if (!clean.length) return { nextMoves: [], line: '' };
    const prefix = clean.join(' ') + ' ';
    const counts = Object.create(null);
    let sampleLine = null;

    for (let i = 0; i < OPENING_BOOK.length; i++) {
      const k = String(OPENING_BOOK[i][0] || '').trim().split(/\s+/).map(normalizeSanToken).filter(Boolean).join(' ');
      if (!k.startsWith(prefix)) continue;
      const rest = k.slice(prefix.length).trim().split(/\s+/).filter(Boolean);
      if (!rest.length) continue;
      const next = rest[0];
      counts[next] = (counts[next] || 0) + 1;
      if (!sampleLine || rest.length > sampleLine.length) {
        sampleLine = rest;
      }
    }

    const nextMoves = Object.keys(counts)
      .sort((a, b) => counts[b] - counts[a] || a.localeCompare(b))
      .slice(0, Math.max(1, maxSuggestions));
    const line = sampleLine ? sampleLine.slice(0, 4).join(' → ') : '';
    return { nextMoves, line };
  }

  function detectOpeningInfo(moves) {
    const name = detectOpeningName(moves);
    if (!name) return null;
    const book = getOpeningBookMoves(moves, 3);
    return {
      name,
      style: openingStyleBlurb(name),
      nextMoves: book.nextMoves,
      bookLine: book.line
    };
  }


  const DEFAULT_ARROW_COLORS = {
    primary: '#30D158',
    alt: '#F5A623',
    maxBest: '#0A84FF',
    threat: '#FF453A',
    mate: '#FFD60A'
  };

  function sanitizeArrowColors(raw) {
    const out = {
      primary: DEFAULT_ARROW_COLORS.primary,
      alt: DEFAULT_ARROW_COLORS.alt,
      maxBest: DEFAULT_ARROW_COLORS.maxBest,
      threat: DEFAULT_ARROW_COLORS.threat,
      mate: DEFAULT_ARROW_COLORS.mate
    };
    if (!raw || typeof raw !== 'object') return out;
    const hexRe = /^#[0-9a-fA-F]{6}$/;
    for (const k of Object.keys(out)) {
      if (typeof raw[k] === 'string' && hexRe.test(raw[k].trim())) {
        out[k] = raw[k].trim().toUpperCase();
      }
    }
    return out;
  }

  function sanitizeSitePrefs(rawPrefs) {
    const out = {};
    if (!rawPrefs || typeof rawPrefs !== 'object') return out;
    for (const host of ['chess.com', 'lichess.org', 'taketaketake.com']) {
      const entry = rawPrefs[host];
      if (!entry || typeof entry !== 'object') continue;
      const pillTopPct = Number(entry.pillTopPct);
      const arrowOpacity = Number(entry.arrowOpacity);
      out[host] = {
        pillTopPct: Number.isFinite(pillTopPct) ? Math.max(12, Math.min(86, pillTopPct)) : undefined,
        arrowOpacity: Number.isFinite(arrowOpacity) ? Math.max(0.3, Math.min(1, arrowOpacity)) : undefined
      };
    }
    return out;
  }

  function computeAltArrowOpacity(topCp, altCp, topMate, altMate) {
    if (topMate !== null && topMate !== undefined && (altMate === null || altMate === undefined)) {
      return 0.30;
    }
    if (!Number.isFinite(topCp) || !Number.isFinite(altCp)) return 0.65;
    const gap = Math.abs(topCp - altCp);
    if (gap <= 15) return 0.85;
    if (gap >= 250) return 0.28;
    // Linear fade from 0.85 at 15cp gap down to 0.28 at 250cp gap
    const t = (gap - 15) / (250 - 15);
    return Number((0.85 - t * (0.85 - 0.28)).toFixed(2));
  }


  function cloneGrid(grid) {
    return grid.map(row => row.slice());
  }

  function applyUciToGrid(grid, uci) {
    const p = parseUciMove(uci);
    if (!p || !grid) return null;
    const ng = cloneGrid(grid);
    const fr = 7 - p.fromRank;
    const ff = p.fromFile;
    const tr = 7 - p.toRank;
    const tf = p.toFile;
    const pc = ng[fr][ff];
    if (!pc) return null;
    // Handle castling rook shift
    if (pc.toLowerCase() === 'k' && Math.abs(tf - ff) === 2) {
      if (tf === 6) {
        ng[tr][5] = ng[tr][7];
        ng[tr][7] = null;
      } else if (tf === 2) {
        ng[tr][3] = ng[tr][0];
        ng[tr][0] = null;
      }
    }
    // Handle en passant capture
    if (pc.toLowerCase() === 'p' && ff !== tf && !ng[tr][tf]) {
      ng[fr][tf] = null;
    }
    ng[fr][ff] = null;
    if (p.isPromotion && p.promoPiece) {
      ng[tr][tf] = pc === pc.toUpperCase() ? p.promoPiece.toUpperCase() : p.promoPiece.toLowerCase();
    } else {
      ng[tr][tf] = pc;
    }
    return ng;
  }

  function isSquareAttacked(grid, tr, tf, byColor) {
    const isUp = byColor === 'w';
    const pawnChar = isUp ? 'P' : 'p';
    const pawnDir = isUp ? 1 : -1;
    if (tr + pawnDir >= 0 && tr + pawnDir < 8) {
      if (tf - 1 >= 0 && grid[tr + pawnDir][tf - 1] === pawnChar) return true;
      if (tf + 1 < 8 && grid[tr + pawnDir][tf + 1] === pawnChar) return true;
    }
    const nChar = isUp ? 'N' : 'n';
    const nOff = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
    for (let i = 0; i < nOff.length; i++) {
      const r = tr + nOff[i][0], f = tf + nOff[i][1];
      if (r >= 0 && r < 8 && f >= 0 && f < 8 && grid[r][f] === nChar) return true;
    }
    const kChar = isUp ? 'K' : 'k';
    for (let dr = -1; dr <= 1; dr++) {
      for (let df = -1; df <= 1; df++) {
        if (!dr && !df) continue;
        const r = tr + dr, f = tf + df;
        if (r >= 0 && r < 8 && f >= 0 && f < 8 && grid[r][f] === kChar) return true;
      }
    }
    const dirs = [
      [[-1,0],[1,0],[0,-1],[0,1], isUp ? 'R' : 'r', isUp ? 'Q' : 'q'],
      [[-1,-1],[-1,1],[1,-1],[1,1], isUp ? 'B' : 'b', isUp ? 'Q' : 'q']
    ];
    for (let g = 0; g < dirs.length; g++) {
      const entry = dirs[g];
      const p1 = entry[4], p2 = entry[5];
      for (let d = 0; d < 4; d++) {
        const dr = entry[d][0], df = entry[d][1];
        let r = tr + dr, f = tf + df;
        while (r >= 0 && r < 8 && f >= 0 && f < 8) {
          const sq = grid[r][f];
          if (sq) {
            if (sq === p1 || sq === p2) return true;
            break;
          }
          r += dr;
          f += df;
        }
      }
    }
    return false;
  }

  function isKingInCheck(grid, color) {
    const kChar = color === 'w' ? 'K' : 'k';
    const opp = color === 'w' ? 'b' : 'w';
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        if (grid[r][f] === kChar) return isSquareAttacked(grid, r, f, opp);
      }
    }
    return false;
  }

  /**
   * Returns true ONLY if sideToMove has strictly 1 legal move on grid
   * (no alternate king escape, block, or capture).
   */
  function countLegalMoves(grid, sideToMove, cap = 2) {
    if (!grid) return 0;
    const isW = sideToMove === 'w';
    let count = 0;
    const tryMove = (fr, ff, tr, tf) => {
      const target = grid[tr][tf];
      if (target && ((target === target.toUpperCase()) === isW)) return false;
      const ng = cloneGrid(grid);
      ng[tr][tf] = ng[fr][ff];
      ng[fr][ff] = null;
      if (!isKingInCheck(ng, sideToMove)) {
        count++;
        return count >= cap;
      }
      return false;
    };

    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const pc = grid[r][f];
        if (!pc || ((pc === pc.toUpperCase()) !== isW)) continue;
        const low = pc.toLowerCase();
        if (low === 'p') {
          const dir = isW ? -1 : 1;
          const startR = isW ? 6 : 1;
          const nr = r + dir;
          if (nr >= 0 && nr < 8) {
            if (!grid[nr][f]) {
              if (tryMove(r, f, nr, f)) return count;
              if (r === startR && !grid[nr + dir][f]) {
                if (tryMove(r, f, nr + dir, f)) return count;
              }
            }
            for (const df of [-1, 1]) {
              const nf = f + df;
              if (nf >= 0 && nf < 8 && grid[nr][nf] && ((grid[nr][nf] === grid[nr][nf].toUpperCase()) !== isW)) {
                if (tryMove(r, f, nr, nf)) return count;
              }
            }
          }
        } else if (low === 'n') {
          for (const [dr, df] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
            const nr = r + dr, nf = f + df;
            if (nr >= 0 && nr < 8 && nf >= 0 && nf < 8 && tryMove(r, f, nr, nf)) return count;
          }
        } else if (low === 'k') {
          for (let dr = -1; dr <= 1; dr++) {
            for (let df = -1; df <= 1; df++) {
              if (!dr && !df) continue;
              const nr = r + dr, nf = f + df;
              if (nr >= 0 && nr < 8 && nf >= 0 && nf < 8 && tryMove(r, f, nr, nf)) return count;
            }
          }
        } else {
          const dirs = [];
          if (low === 'r' || low === 'q') dirs.push([-1,0],[1,0],[0,-1],[0,1]);
          if (low === 'b' || low === 'q') dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
          for (const [dr, df] of dirs) {
            let nr = r + dr, nf = f + df;
            while (nr >= 0 && nr < 8 && nf >= 0 && nf < 8) {
              const sq = grid[nr][nf];
              if (!sq) {
                if (tryMove(r, f, nr, nf)) return count;
              } else {
                if ((sq === sq.toUpperCase()) !== isW) {
                  if (tryMove(r, f, nr, nf)) return count;
                }
                break;
              }
              nr += dr;
              nf += df;
            }
          }
        }
      }
    }
    return count;
  }

  function getForcedMatePremoveSteps(grid, pvLine, playerColor, sideToMove) {
    if (!grid || !Array.isArray(pvLine) || pvLine.length < 2) return [];
    const oppColor = playerColor === 'w' ? 'b' : 'w';
    const turn = sideToMove || playerColor;
    let cur = cloneGrid(grid);
    const steps = [];

    // Opponent to move: only emit forced premoves if opponent has strictly 1 legal reply right now
    if (turn !== playerColor) {
      if (countLegalMoves(cur, oppColor, 2) !== 1) return [];
      cur = applyUciToGrid(cur, pvLine[0]);
      if (!cur) return [];
      steps.push(pvLine[1]);
      const rest = pvLine.slice(1);
      for (let i = 0; i + 2 < rest.length && steps.length < 3; i += 2) {
        cur = applyUciToGrid(cur, rest[i]);
        if (!cur) break;
        if (countLegalMoves(cur, oppColor, 2) !== 1) break;
        cur = applyUciToGrid(cur, rest[i + 1]);
        if (!cur) break;
        steps.push(rest[i + 2]);
      }
      return steps;
    }

    if (pvLine.length < 3) return [];
    for (let i = 0; i + 2 < pvLine.length && steps.length < 3; i += 2) {
      cur = applyUciToGrid(cur, pvLine[i]);
      if (!cur) break;
      // Only treat the follow-up as a forced premove if opponent has STRICTLY 1 legal move
      if (countLegalMoves(cur, oppColor, 2) !== 1) break;
      cur = applyUciToGrid(cur, pvLine[i + 1]);
      if (!cur) break;
      steps.push(pvLine[i + 2]);
    }
    return steps;
  }

  /**
   * Pick an exact integer Elo within [minElo, maxElo] (inclusive).
   * Optional rng() lets tests verify behavior deterministically.
   */
  function rollEloInRange(minElo, maxElo, rng) {
    const a = clampInt(minElo, LIMITS.elo.min, LIMITS.elo.max, 1800);
    const b = clampInt(maxElo, LIMITS.elo.min, LIMITS.elo.max, 2400);
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    if (lo === hi) return lo;
    const r = typeof rng === 'function' ? rng() : Math.random();
    const clampedR = Math.max(0, Math.min(0.999999999, Number(r) || 0));
    return lo + Math.floor(clampedR * (hi - lo + 1));
  }

  function getPersonalityMaxGapCp(elo) {
    const e = Math.max(600, Math.min(3200, Number(elo) || 1600));
    if (e >= 2600) return 35;
    if (e >= 2200) return 55;
    if (e >= 1800) return 80;
    if (e >= 1400) return 115;
    return 160;
  }

  function detectOrientationFromLuminance(topAvg, bottomAvg, minDelta = 4) {
    if (!Number.isFinite(topAvg) || !Number.isFinite(bottomAvg)) return null;
    const diff = bottomAvg - topAvg;
    if (Math.abs(diff) < minDelta) return null;
    // Brighter bottom ranks -> White at bottom (not flipped).
    // Brighter top ranks -> White at top (flipped, playing Black).
    return diff > 0 ? 'w' : 'b';
  }

  const api = {
    VERSION: '3.8.0',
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
    computeMaterialBalance,
    createStartGrid,
    parseMoveListText,
    replaySanMoves,
    detectOrientationFromLuminance,
    detectOpeningName,
    detectOpeningInfo,
    getOpeningBookMoves,
    computeAltArrowOpacity,
    DEFAULT_ARROW_COLORS,
    sanitizeArrowColors,
    sanitizeSitePrefs,
    applyUciToGrid,
    countLegalMoves,
    getForcedMatePremoveSteps,
    rollEloInRange,
    getPersonalityMaxGapCp
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.EvalPulseCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
