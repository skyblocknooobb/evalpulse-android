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

  const PREFERRED_WHITE_OPENINGS = [
    { id: 'any', label: 'Any (Personality)', firstMove: null, match: [] },
    { id: 'e4', label: "1. e4 (King's Pawn)", firstMove: 'e4', match: ['e4'] },
    { id: 'd4', label: "1. d4 (Queen's Pawn)", firstMove: 'd4', match: ['d4'] },
    { id: 'c4', label: '1. c4 (English)', firstMove: 'c4', match: ['c4'] },
    { id: 'Nf3', label: '1. Nf3 (Réti)', firstMove: 'Nf3', match: ['Nf3'] },
    { id: 'italian', label: 'Italian Game', firstMove: 'e4', match: ['Italian', 'Giuoco Piano', 'Evans', 'Two Knights'] },
    { id: 'ruy_lopez', label: 'Ruy Lopez', firstMove: 'e4', match: ['Ruy Lopez', 'Spanish'] },
    { id: 'scotch', label: 'Scotch Game', firstMove: 'e4', match: ['Scotch'] },
    { id: 'vienna', label: 'Vienna Game', firstMove: 'e4', match: ['Vienna'] },
    { id: 'london', label: 'London System', firstMove: 'd4', match: ['London'] },
    { id: 'queens_gambit', label: "Queen's Gambit", firstMove: 'd4', match: ["Queen's Gambit"] },
    { id: 'alien_gambit', label: 'Alien / Caro-Kann Gambit', firstMove: 'e4', match: ['Alien', 'Caro-Kann', 'Fantasy'] }
  ];

  const PREFERRED_BLACK_OPENINGS = [
    { id: 'any', label: 'Any (Personality)', match: [] },
    { id: 'caro_kann', label: 'Caro-Kann Defense', match: ['Caro-Kann', 'Alien', 'Martian'] },
    { id: 'sicilian', label: 'Sicilian Defense', match: ['Sicilian'] },
    { id: 'french', label: 'French Defense', match: ['French'] },
    { id: 'scandinavian', label: 'Scandinavian Defense', match: ['Scandinavian'] },
    { id: 'petrov', label: 'Petrov Defense', match: ['Petrov', 'Russian'] },
    { id: 'pirc', label: 'Pirc / Modern Defense', match: ['Pirc', 'Modern'] },
    { id: 'kings_indian', label: "King's Indian Defense", match: ["King's Indian"] },
    { id: 'qgd', label: "Queen's Gambit Declined", match: ["Queen's Gambit Declined", 'QGD'] },
    { id: 'slav', label: 'Slav Defense', match: ['Slav'] }
  ];

  const GAMBIT_NAME_RE = /\b(gambit|alien|stafford|fried liver|halloween|jerome|traxler|lolli|nakhmanson|rousseau|blackburne|englund|budapest|benko|evans|danish|latvian|elephant|urusov|smith-morra|wing|fantasy|bayonet|hillbilly|muzio|king's gambit|scotch gambit|vienna gambit|rasa-studier)\b/i;

  function isGambitOpeningName(name) {
    return GAMBIT_NAME_RE.test(String(name || ''));
  }

  function sanitizePreferredOpenings(rawList, legacySingle, side) {
    const out = [];
    const seen = new Set();
    const pushClean = val => {
      const s = String(val || '').trim();
      if (!s || s === 'any' || seen.has(s)) return;
      seen.add(s);
      out.push(s.slice(0, 120));
    };
    if (Array.isArray(rawList)) {
      for (let i = 0; i < rawList.length && out.length < 40; i++) pushClean(rawList[i]);
    }
    if (!out.length && legacySingle && legacySingle !== 'any') {
      const arr = side === 'b' ? PREFERRED_BLACK_OPENINGS : PREFERRED_WHITE_OPENINGS;
      const spec = arr.find(o => o.id === legacySingle);
      if (spec && spec.id !== 'any') {
        pushClean(spec.label);
      } else {
        pushClean(legacySingle);
      }
    }
    return out;
  }

  let OPENINGS_CATALOG_CACHE = null;
  function getAllOpeningsCatalog() {
    ensureOpeningBookBuilt();
    if (OPENINGS_CATALOG_CACHE) return OPENINGS_CATALOG_CACHE;
    const extraBook = (typeof globalThis !== 'undefined' && Array.isArray(globalThis.EVALPULSE_EXTRA_OPENINGS))
      ? globalThis.EVALPULSE_EXTRA_OPENINGS
      : [];
    const allLines = extraBook.length ? OPENING_BOOK.concat(extraBook) : OPENING_BOOK;
    const byName = new Map();
    for (let i = 0; i < allLines.length; i++) {
      const entry = allLines[i];
      if (!entry || entry.length < 2) continue;
      const moves = String(entry[0] || '').trim();
      const name = String(entry[1] || '').trim();
      if (!moves || !name) continue;
      const firstMove = moves.split(/\s+/)[0] || '';
      const existing = byName.get(name);
      // Keep the shortest canonical move sequence per named opening/variation
      if (!existing || moves.length < existing.moves.length) {
        byName.set(name, {
          name,
          moves,
          firstMove: normalizeSanToken(firstMove),
          isGambit: isGambitOpeningName(name)
        });
      }
    }
    OPENINGS_CATALOG_CACHE = Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
    return OPENINGS_CATALOG_CACHE;
  }

  const VALID_PREF_WHITE = new Set(PREFERRED_WHITE_OPENINGS.map(o => o.id));
  const VALID_PREF_BLACK = new Set(PREFERRED_BLACK_OPENINGS.map(o => o.id));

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
    },
    {
      id: 'custom',
      name: 'Custom Style',
      tag: 'Sliders',
      desc: 'Tuned by your Aggression / Risk and Simplification inputs (1–100).'
    }
  ];

  const LIMITS = {
    elo: { min: 800, max: 3200, def: 1600 },
    depth: { min: 1, max: 30, def: 14 },
    threads: { min: 1, max: 8, def: 2 },
    hash: { min: 16, max: 512, def: 64 },
    multiPv: { min: 1, max: 6, def: 3 }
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
      customAggression: clampInt(src.customAggression, 1, 100, 50),
      customSimplification: clampInt(src.customSimplification, 1, 100, 50),
      adaptiveDepth: Boolean(src.adaptiveDepth),
      adaptiveDepthSec: clampInt(src.adaptiveDepthSec, 5, 180, 30),
      adaptiveDepthLevel: clampInt(src.adaptiveDepthLevel, 4, 14, 8),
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
      showPremoveArrow: src.showPremoveArrow !== undefined ? Boolean(src.showPremoveArrow) : false,
      premoveSource: src.premoveSource === 'personality' ? 'personality' : 'max',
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
  function isMoveOwnedBySide(grid, uci, side) {
    if (!grid || !uci || (side !== 'w' && side !== 'b')) return true;
    const parsed = parseUciMove(uci);
    if (!parsed) return false;
    const fr = 7 - parsed.fromRank;
    const ff = parsed.fromFile;
    const pc = grid[fr] && grid[fr][ff];
    if (!pc) return false;
    const isWhite = pc === pc.toUpperCase();
    return side === 'w' ? isWhite : !isWhite;
  }

  function givesCheckFast(grid, parsed, side) {
    if (!grid || !parsed) return false;
    const fr = 7 - parsed.fromRank;
    const ff = parsed.fromFile;
    const tr = 7 - parsed.toRank;
    const tf = parsed.toFile;
    const pc = grid[fr] && grid[fr][ff];
    if (!pc) return false;
    const sim = grid.map(row => row.slice());
    sim[fr][ff] = null;
    if (pc.toLowerCase() === 'p' && ff !== tf && !sim[tr][tf]) {
      sim[fr][tf] = null; // en passant capture
    }
    let moved = pc;
    if (parsed.isPromotion && parsed.promo) {
      moved = side === 'w' ? parsed.promo.toUpperCase() : parsed.promo.toLowerCase();
    }
    sim[tr][tf] = moved;
    const oppKing = side === 'w' ? 'k' : 'K';
    let kr = -1, kf = -1;
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        if (sim[r][f] === oppKing) { kr = r; kf = f; break; }
      }
      if (kr !== -1) break;
    }
    if (kr === -1) return false;
    const pt = moved.toLowerCase();
    const dr = kr - tr;
    const df = kf - tf;
    if (pt === 'p') {
      const dir = side === 'w' ? -1 : 1;
      return dr === dir && Math.abs(df) === 1;
    }
    if (pt === 'n') {
      return (Math.abs(dr) === 2 && Math.abs(df) === 1) || (Math.abs(dr) === 1 && Math.abs(df) === 2);
    }
    if (pt === 'k') {
      return Math.abs(dr) <= 1 && Math.abs(df) <= 1;
    }
    const isDiag = Math.abs(dr) === Math.abs(df) && dr !== 0;
    const isLine = (dr === 0 || df === 0) && (dr !== 0 || df !== 0);
    if ((pt === 'b' && !isDiag) || (pt === 'r' && !isLine) || (pt === 'q' && !isDiag && !isLine)) {
      return false;
    }
    const sr = Math.sign(dr);
    const sf = Math.sign(df);
    let r = tr + sr;
    let f = tf + sf;
    while (r !== kr || f !== kf) {
      if (sim[r][f]) return false;
      r += sr;
      f += sf;
    }
    return true;
  }

  const PERSONALITY_OPENING_AFFINITY = {
    tal: ['Sicilian', "King's Gambit", 'Alien', 'Evans', 'Danish', 'Fried Liver', 'Stafford', 'Benoni', 'Benko', "King's Indian", 'Alekhine', 'Vienna Gambit', 'Scotch Gambit'],
    kasparov: ['Najdorf', "King's Indian", 'Gr\u00fcnfeld', 'Ruy Lopez', "Queen's Gambit", 'Scotch', 'Scheveningen', 'Sveshnikov', 'Nimzo-Indian'],
    magnus: ['Catalan', 'London', 'Italian', 'English', 'R\u00e9ti', "Queen's Gambit", 'Caro-Kann', 'Berlin', 'Bogo-Indian', "Queen's Indian"],
    fischer: ['Ruy Lopez', 'Najdorf', "King's Indian", 'Italian', "Queen's Gambit", 'Evans', 'French', "King's Gambit"],
    karpov: ['Caro-Kann', "Queen's Gambit Declined", 'Ruy Lopez', 'English', 'Petrov', 'Slav', "Queen's Indian", 'Breyer', 'Zaitsev', 'Flohr'],
    trickster: ['Scandinavian', 'Stafford', 'Alien', 'Vienna', 'Budapest', 'Englund', "King's Gambit", 'Alekhine', 'Danish', 'Trompowsky', 'Fried Liver', 'Smith-Morra'],
    bullet: ['London', 'Scandinavian', 'Vienna', "King's Gambit", 'Sicilian', 'Stafford', 'Fried Liver', 'Trompowsky', 'Dutch', 'Bird'],
    human: ['Italian', 'London', "Queen's Gambit", 'Caro-Kann', 'Ruy Lopez', 'Scotch', 'Slav', 'French']
  };

  function getOpeningAffinityScore(style, openingName, bookSan) {
    if (!style || style === 'best') return 0;
    const keys = PERSONALITY_OPENING_AFFINITY[style];
    if (!keys || !keys.length) return 0;
    const name = String(openingName || '');
    const san = String(bookSan || '');
    let score = 0;
    for (let i = 0; i < keys.length; i++) {
      if (name.includes(keys[i])) score += 3;
    }
    if (style === 'tal' || style === 'trickster' || style === 'bullet') {
      if (/^(c5|d5|f4|g4|b5|f5|e5|g6|Nf6|Bc4|Qh5|Nc6|Bb5)$/.test(san)) score += 1;
    } else if (style === 'karpov' || style === 'magnus') {
      if (/^(c6|e6|d5|c4|Nf3|g3|Bg2|Be2|Bf4|O-O|Re1|c3|d3)$/.test(san)) score += 1;
    } else if (style === 'fischer' || style === 'kasparov') {
      if (/^(e4|c5|d4|Nf3|Nc3|Bb5|Bc4|Be3|Bg5|O-O)$/.test(san)) score += 1;
    }
    return score;
  }

  function pickPersonalityMove(list, grid, style, playerColor, elo, opts) {
    if (!Array.isArray(list) || list.length === 0) return null;
    const top = list[0];
    const p = getPersonality(style);

    if (p.id === 'best' || list.length === 1) {
      return { cand: top, note: `${p.name}: Top line` };
    }

    const side = (opts && (opts.sideToMove === 'w' || opts.sideToMove === 'b')) ? opts.sideToMove : (playerColor === 'b' ? 'b' : 'w');
    const epSquare = (opts && typeof opts.epSquare === 'string' && opts.epSquare !== '-') ? opts.epSquare.toLowerCase() : null;
    // Elo-scaled max cp gap: tighter at 2600+, more expressive at club Elo
    const baseMaxGap = getPersonalityMaxGapCp(elo);
    const enemyKingPos = (() => {
      if (!grid) return null;
      const target = side === 'w' ? 'k' : 'K';
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          if (grid[r] && grid[r][f] === target) return { r, f };
        }
      }
      return null;
    })();

    const matInfo = (grid && computeMaterialBalance) ? computeMaterialBalance(grid) : { diff: 0 };
    const matAhead = side === 'w' ? matInfo.diff : -matInfo.diff;
    let best = { cand: top, score: top.cp, note: `${p.name}: Top line` };

    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const parsed = parseUciMove(c.move);
      if (!parsed) continue;
      const drop = top.cp - c.cp;
      // Never sacrifice a forced mate or walk into forced mate
      if (top.mate !== null && top.mate > 0 && (c.mate === null || c.mate <= 0)) continue;
      if (c.mate !== null && c.mate < 0 && (top.mate === null || top.mate >= 0)) continue;
      const fr = 7 - parsed.fromRank;
      const tr = 7 - parsed.toRank;
      const ff = parsed.fromFile;
      const tf = parsed.toFile;
      const rawPc = (grid && grid[fr] && grid[fr][ff]) ? grid[fr][ff] : null;
      const pc = rawPc ? rawPc.toLowerCase() : '';
      const targetPc = (grid && grid[tr] && grid[tr][tf]) ? grid[tr][tf].toLowerCase() : null;
      const toSq = FILE_CHARS[tf] + (parsed.toRank + 1);
      const isEnPassant = Boolean(pc === 'p' && ff !== tf && !targetPc && (!epSquare || toSq === epSquare));
      const pieceVals = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
      const isCap = Boolean(targetPc) || isEnPassant;
      const capVal = targetPc ? (pieceVals[targetPc] || 1) : (isEnPassant ? 1 : 0);
      const isCheck = grid ? givesCheckFast(grid, parsed, side) : false;
      const isFwd = side === 'w' ? (tr < fr) : (tr > fr);
      const isCoreCenter = tf >= 3 && tf <= 4 && tr >= 3 && tr <= 4;
      const isCenter = tf >= 2 && tf <= 5 && tr >= 2 && tr <= 5;
      const isDeep = side === 'w' ? (tr <= 3) : (tr >= 4);
      const isPromo = parsed.isPromotion;
      const isCastle = pc === 'k' && Math.abs(tf - ff) === 2;
      const homeRank = side === 'w' ? 7 : 0;
      const developsMinor = (pc === 'n' || pc === 'b') && fr === homeRank && tr !== homeRank;
      const distToKing = enemyKingPos ? (Math.abs(tr - enemyKingPos.r) + Math.abs(tf - enemyKingPos.f)) : 8;
      const nearEnemyKing = distToKing <= 3;
      const oppCol = side === 'w' ? 'b' : 'w';
      const movedVal = pc ? (pieceVals[pc] || 1) : 0;
      const simAfter = grid ? applyUciToGrid(grid, c.move) : null;
      const landsAttacked = Boolean(simAfter && isSquareAttacked(simAfter, tr, tf, oppCol));
      const isSacrifice = Boolean(landsAttacked && movedVal >= 3 && movedVal > capVal);

      let mult = 1.0;
      let bonus = 0;
      let note = '';

      if (p.id === 'tal') {
        mult = 1.45;
        if (drop > baseMaxGap * mult) continue;
        if (isSacrifice) bonus += 85;
        if (isCap) bonus += 42 + capVal * 8;
        if (nearEnemyKing) bonus += 74;
        if (isDeep && isFwd) bonus += 42;
        if (isPromo) bonus += 85;
        if (isCheck) bonus += 48;
        if (pc === 'q' || pc === 'n' || pc === 'b') bonus += 18;
        note = isSacrifice ? 'Tal: Sharp sacrifice' : (nearEnemyKing ? 'Tal: Attacking king zone' : (isCheck ? 'Tal: Forcing check' : (isCap ? 'Tal: Forcing tactical shot' : 'Tal: Sharp initiative')));
      } else if (p.id === 'kasparov') {
        mult = 1.30;
        if (drop > baseMaxGap * mult) continue;
        if (isCoreCenter) bonus += 56;
        else if (isCenter) bonus += 38;
        if (isFwd) bonus += 36;
        if (isCap) bonus += 26 + capVal * 6;
        if (isCheck) bonus += 28;
        if (pc === 'r' || pc === 'q' || isPromo) bonus += 28;
        note = isCoreCenter ? 'Kasparov: Central dominance' : 'Kasparov: Dynamic initiative';
      } else if (p.id === 'magnus') {
        mult = 0.85;
        if (drop > baseMaxGap * mult) continue;
        if (isCoreCenter) bonus += 42;
        else if (isCenter) bonus += 26;
        if (isCap && matAhead >= 1 && capVal >= 3) bonus += 56;
        else if (!isCap && !isDeep) bonus += 40;
        if (pc === 'k' || pc === 'r' || isCastle) bonus += 46;
        if (developsMinor) bonus += 20;
        note = (isCap && matAhead >= 1 && capVal >= 3) ? 'Magnus: Simplifying trade' : (isCastle ? 'Magnus: King safety first' : 'Magnus: Endgame squeeze');
      } else if (p.id === 'fischer') {
        mult = 0.85;
        if (drop > baseMaxGap * mult) continue;
        if (isCoreCenter) bonus += 58;
        else if (isCenter) bonus += 38;
        if (developsMinor) bonus += 46;
        else if (pc === 'b' || pc === 'n') bonus += 28;
        if (isCastle) bonus += 34;
        note = developsMinor ? 'Fischer: Active development' : 'Fischer: Classical central play';
      } else if (p.id === 'karpov') {
        mult = 1.00;
        if (drop > baseMaxGap * mult) continue;
        if (!isCap) bonus += 54;
        if (isCoreCenter) bonus += 34;
        else if (isCenter) bonus += 24;
        if (isCastle) bonus += 36;
        if (pc === 'p' && !isDeep) bonus += 28;
        if (developsMinor) bonus += 18;
        note = !isCap ? 'Karpov: Prophylactic restriction' : 'Karpov: Clean positional trade';
      } else if (p.id === 'trickster') {
        mult = 1.45;
        if (drop > baseMaxGap * mult) continue;
        if (isSacrifice) bonus += 54;
        if (pc === 'n') bonus += 68;
        if (pc === 'q' || isPromo) bonus += 38;
        if (nearEnemyKing) bonus += 36;
        if (isCheck) bonus += 28;
        if (isCap) bonus += 18 + capVal * 4;
        note = isSacrifice ? 'Trickster: Tactical bait' : (pc === 'n' ? 'Trickster: Tricky knight jump' : 'Trickster: Practical complications');
      } else if (p.id === 'bullet') {
        mult = 1.30;
        if (drop > baseMaxGap * mult) continue;
        if (isCap) bonus += 50 + capVal * 8;
        if (isCheck) bonus += 32;
        if (isFwd) bonus += 34;
        if (isCastle || isPromo) bonus += 44;
        if (developsMinor) bonus += 20;
        note = 'Bullet: Fast forcing tempo';
      } else if (p.id === 'custom') {
        const agg = Math.max(0, Math.min(100, opts && Number.isFinite(Number(opts.customAggression)) ? Number(opts.customAggression) : 50)) / 100;
        const simp = Math.max(0, Math.min(100, opts && Number.isFinite(Number(opts.customSimplification)) ? Number(opts.customSimplification) : 50)) / 100;
        mult = 0.80 + agg * 0.80;
        if (drop > baseMaxGap * mult) continue;
        if (isSacrifice) bonus += Math.round(90 * agg - 25 * simp);
        if (nearEnemyKing) bonus += Math.round(70 * agg);
        if (isCheck) bonus += Math.round(45 * agg);
        if (isFwd) bonus += Math.round(35 * agg);
        if (isCap) {
          bonus += Math.round((36 + capVal * 6) * agg);
          if (capVal >= 3) bonus += Math.round(48 * simp);
        } else if (!isDeep) {
          bonus += Math.round(42 * simp);
        }
        if (isCastle || pc === 'k') bonus += Math.round(44 * simp);
        if (isCoreCenter) bonus += Math.round(32 + 18 * simp);
        else if (isCenter) bonus += Math.round(18 + 12 * simp);
        if (developsMinor) bonus += Math.round(22 + 12 * simp);
        if (isPromo) bonus += 65;
        bonus = Math.max(0, bonus);
        note = agg >= 0.68
          ? (isSacrifice ? 'Custom: Sharp sacrifice' : (nearEnemyKing ? 'Custom: Aggressive attack' : 'Custom: High-risk initiative'))
          : (simp >= 0.68
              ? (isCap && capVal >= 3 ? 'Custom: Simplifying trade' : (isCastle ? 'Custom: Solid king safety' : 'Custom: Calm positional play'))
              : 'Custom: Balanced style');
      } else {
        mult = 1.10;
        if (drop > baseMaxGap * mult) continue;
        if (isCastle) bonus += 50;
        if (developsMinor) bonus += 42;
        else if (pc === 'n' || pc === 'b') bonus += 24;
        if (isCenter) bonus += 28;
        note = isCastle ? 'Human: Safe castling' : 'Human: Natural development';
      }

      // Proportional 0..1 trait scaling bounded inside allowed Elo gap (prevents huge cp bonuses from swamping eval)
      const effectiveGap = Math.max(15, Math.round(baseMaxGap * mult));
      const clampedTrait = Math.max(0, Math.min(1, bonus / 120));
      const scaledBonus = Math.round(clampedTrait * effectiveGap * 0.78);
      const scored = c.cp + scaledBonus - (i === 0 ? 0 : 4);
      if (scored > best.score) {
        const deltaNote = (i > 0 && drop > 0) ? `${note} (-${drop} cp)` : note;
        best = { cand: c, score: scored, note: deltaNote };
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
    const san = String(rawSan || '').replace(/\be\.p\./gi, '').trim().replace(/[+#?!]+$/g, '');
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
      // Cannot castle out of check, through check (d1/d8), or into check (c1/c8); b1/b8 attacked is allowed
      if (isSquareAttacked(grid, row, 4, opp) ||
          isSquareAttacked(grid, row, 3, opp) ||
          isSquareAttacked(grid, row, 2, opp)) return false;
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
      // Cannot castle out of check, through check (f1/f8), or into check (g1/g8)
      if (isSquareAttacked(grid, row, 4, opp) ||
          isSquareAttacked(grid, row, 5, opp) ||
          isSquareAttacked(grid, row, 6, opp)) return false;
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

  const FIGURINE_TO_SAN = {
    '\u2654': 'K', '\u2655': 'Q', '\u2656': 'R', '\u2657': 'B', '\u2658': 'N',
    '\u265A': 'K', '\u265B': 'Q', '\u265C': 'R', '\u265D': 'B', '\u265E': 'N'
  };

  function parseMoveListText(text) {
    if (typeof text !== 'string') return [];
    const cleaned = text
      .replace(/[\u2654-\u265E]/g, ch => FIGURINE_TO_SAN[ch] || ch)
      .replace(/\be\.p\./gi, ' ')
      .replace(/\s+/g, ' ')
      .replace(/(\d+)\.{3}(?=\S)/g, '$1... ')
      .replace(/(\d+)\.(?!\.)(?=[A-Za-z0-9])/g, '$1. ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return [];

    // Prefer starting from the first "1 " / "1. " / "1... " move marker so surrounding UI labels are ignored
    const startMatch = cleaned.match(/(?:^|\s)1(?:\.\s+|\.\.\.\s+)(?:O-O-O|O-O|0-0-0|0-0|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8])/);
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
    ["e4", "King's Pawn Opening"],
    ["e4 e5", "Open Game"],
    ["e4 e5 Nf3", "King's Knight Opening"],
    ["e4 e5 Nf3 Nc6", "King's Knight \u00b7 Two-Knight Setup"],
    ["e4 e5 Nf3 Nc6 Bb5", "Ruy Lopez"],
    ["e4 e5 Nf3 Nc6 Bb5 a6", "Ruy Lopez \u00b7 Morphy Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6", "Ruy Lopez \u00b7 Morphy Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O", "Ruy Lopez \u00b7 Closed"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Bxc6", "Ruy Lopez \u00b7 Exchange Variation"],
    ["e4 e5 Nf3 Nc6 Bb5 Nf6", "Ruy Lopez \u00b7 Berlin Defense"],
    ["e4 e5 Nf3 Nc6 Bc4", "Italian Game"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5", "Giuoco Piano"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 c3", "Italian Game \u00b7 Giuoco Piano"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 d3", "Italian Game \u00b7 Giuoco Pianissimo"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6", "Two Knights Defense"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5", "Two Knights \u00b7 Fried Liver Setup"],
    ["e4 e5 Nf3 Nc6 d4", "Scotch Game"],
    ["e4 e5 Nf3 Nc6 d4 exd4 Nxd4", "Scotch Game"],
    ["e4 e5 Nf3 Nc6 Nc3", "Three Knights Opening"],
    ["e4 e5 Nf3 Nc6 Nc3 Nf6", "Four Knights Game"],
    ["e4 e5 Nf3 Nf6", "Petrov Defense"],
    ["e4 e5 Nf3 d6", "Philidor Defense"],
    ["e4 e5 Nf3 f5", "Latvian Gambit"],
    ["e4 e5 Bc4", "Bishop's Opening"],
    ["e4 e5 Nc3", "Vienna Game"],
    ["e4 e5 f4", "King's Gambit"],
    ["e4 e5 d4", "Center Game"],
    ["e4 c5", "Sicilian Defense"],
    ["e4 c5 Nf3", "Sicilian Defense \u00b7 Open Setup"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3", "Sicilian Defense \u00b7 Open"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6", "Sicilian Defense \u00b7 Najdorf"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6", "Sicilian Defense \u00b7 Dragon"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6", "Sicilian Defense \u00b7 Classical"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6", "Sicilian Defense \u00b7 Scheveningen"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 e5", "Sicilian Defense \u00b7 Sveshnikov"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6", "Sicilian Defense \u00b7 Accelerated Dragon"],
    ["e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6", "Sicilian Defense \u00b7 Kan"],
    ["e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6", "Sicilian Defense \u00b7 Taimanov"],
    ["e4 c5 Nc3", "Sicilian Defense \u00b7 Closed"],
    ["e4 c5 c3", "Sicilian Defense \u00b7 Alapin"],
    ["e4 c5 d4 cxd4 c3", "Sicilian Defense \u00b7 Smith-Morra Gambit"],
    ["e4 e6", "French Defense"],
    ["e4 e6 d4 d5", "French Defense"],
    ["e4 e6 d4 d5 Nc3", "French Defense \u00b7 Paulsen"],
    ["e4 e6 d4 d5 Nc3 Bb4", "French Defense \u00b7 Winawer"],
    ["e4 e6 d4 d5 Nd2", "French Defense \u00b7 Tarrasch"],
    ["e4 e6 d4 d5 e5", "French Defense \u00b7 Advance"],
    ["e4 e6 d4 d5 exd5 exd5", "French Defense \u00b7 Exchange"],
    ["e4 c6", "Caro-Kann Defense"],
    ["e4 c6 d4 d5", "Caro-Kann Defense"],
    ["e4 c6 d4 d5 Nc3", "Caro-Kann Defense \u00b7 Classical"],
    ["e4 c6 d4 d5 e5", "Caro-Kann Defense \u00b7 Advance"],
    ["e4 c6 d4 d5 exd5 cxd5", "Caro-Kann Defense \u00b7 Exchange"],
    ["e4 d5", "Scandinavian Defense"],
    ["e4 d5 exd5 Qxd5", "Scandinavian Defense \u00b7 Main Line"],
    ["e4 d6", "Pirc Defense"],
    ["e4 d6 d4 Nf6 Nc3 g6", "Pirc Defense \u00b7 Main Line"],
    ["e4 g6", "Modern Defense"],
    ["e4 Nf6", "Alekhine Defense"],
    ["e4 b6", "Owen's Defense"],
    ["d4", "Queen's Pawn Opening"],
    ["d4 d5", "Closed Game"],
    ["d4 d5 c4", "Queen's Gambit"],
    ["d4 d5 c4 e6", "Queen's Gambit Declined"],
    ["d4 d5 c4 dxc4", "Queen's Gambit Accepted"],
    ["d4 d5 c4 c6", "Slav Defense"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 e6", "Semi-Slav Defense"],
    ["d4 d5 Nf3", "Queen's Pawn \u00b7 Zukertort Setup"],
    ["d4 d5 Bf4", "London System"],
    ["d4 d5 Nf3 Nf6 Bf4", "London System"],
    ["d4 d5 Nc3 Nf6 Bf4", "Jobava London System"],
    ["d4 d5 e3", "Colle System"],
    ["d4 d5 c3", "Queen's Pawn \u00b7 Saragossa Setup"],
    ["d4 Nf6", "Indian Game"],
    ["d4 Nf6 c4", "Indian Game \u00b7 c4"],
    ["d4 Nf6 c4 e6", "Indian Game \u00b7 East/West"],
    ["d4 Nf6 c4 e6 Nc3 Bb4", "Nimzo-Indian Defense"],
    ["d4 Nf6 c4 e6 Nf3 b6", "Queen's Indian Defense"],
    ["d4 Nf6 c4 e6 g3", "Catalan Opening"],
    ["d4 Nf6 c4 g6", "King's Indian / Gr\u00fcnfeld"],
    ["d4 Nf6 c4 g6 Nc3 Bg7", "King's Indian Defense"],
    ["d4 Nf6 c4 g6 Nc3 d5", "Gr\u00fcnfeld Defense"],
    ["d4 Nf6 c4 c5", "Benoni Defense"],
    ["d4 Nf6 c4 c5 d5 b5", "Benko Gambit"],
    ["d4 Nf6 Bf4", "London System"],
    ["d4 f5", "Dutch Defense"],
    ["d4 e6", "Horwitz Defense"],
    ["c4", "English Opening"],
    ["c4 e5", "English Opening \u00b7 Reversed Sicilian"],
    ["c4 c5", "English Opening \u00b7 Symmetrical"],
    ["c4 Nf6", "English Opening \u00b7 Anglo-Indian"],
    ["Nf3", "R\u00e9ti Opening"],
    ["Nf3 d5", "R\u00e9ti Opening"],
    ["Nf3 Nf6", "R\u00e9ti Opening"],
    ["Nf3 d5 c4", "R\u00e9ti Gambit"],
    ["g3", "King's Indian Attack / Benko"],
    ["f4", "Bird's Opening"],
    ["b3", "Nimzo-Larsen Attack"],
    ["b4", "Polish (Orangutan) Opening"],
    ["e3", "Van't Kruijs Opening"],
    ["Nc3", "Dunst Opening"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4", "Caro-Kann Defense \u00b7 Classical"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5", "Caro-Kann Defense \u00b7 Classical"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6", "Caro-Kann Defense \u00b7 Tartakower / Modern"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Nxf6+ exf6", "Caro-Kann Defense \u00b7 Tartakower"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Nxf6+ gxf6", "Caro-Kann Defense \u00b7 Bronstein-Larsen"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5", "Caro-Kann Defense \u00b7 Alien Setup"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6", "Caro-Kann Defense \u00b7 Alien Setup"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7", "Caro-Kann Defense \u00b7 Alien Gambit"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7 Kxf7 Bc4+", "Caro-Kann Defense · Alien Gambit"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7 Kxf7 Nf3", "Caro-Kann Defense · Alien Gambit"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3", "Caro-Kann Defense · Classical Mainline"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 e6", "Caro-Kann Defense · Classical"],
    ["e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3", "Caro-Kann Defense · Short Variation"],
    ["e4 c6 d4 d5 e5 Bf5 h4 h5 Bd3 Bxd3 Qxd3 e6", "Caro-Kann Defense · Tal Variation"],
    ["e4 c6 d4 d5 e5 Bf5 Nc3 e6 g4 Bg6 Nge2", "Caro-Kann Defense · Bayonet Attack"],
    ["e4 c6 d4 d5 e5 Bf5 c3 e6", "Caro-Kann Defense · Advance Solid"],
    ["e4 c6 d4 d5 e5 c5", "Caro-Kann Defense · Botvinnik-Carls"],
    ["e4 c6 d4 d5 exd5 cxd5 c4", "Caro-Kann Defense · Panov-Botvinnik Attack"],
    ["e4 c6 d4 d5 exd5 cxd5 Bd3", "Caro-Kann Defense · Exchange Variation"],
    ["e4 c6 d4 d5 exd5 cxd5 c3", "Caro-Kann Defense · Exchange Solid"],
    ["e4 c6 d4 d5 f3 dxe4 fxe4 e5 Nf3 exd4 Bc4", "Caro-Kann Defense · Fantasy Mainline"],
    ["e4 c6 d4 d5 f3 e6", "Caro-Kann Defense · Fantasy Closed"],
    ["e4 c6 d4 d5 Nd2 dxe4 Nxe4", "Caro-Kann Defense · Modern"],
    ["e4 c6 d4 d5 e5 Bf5 Nf3 e6 c3", "Caro-Kann Defense · Advance Classical"],
    ["e4 c6 c4 d5 cxd5 cxd5 exd5 Nf6", "Caro-Kann Defense · Panov Accelerated"],
    ["e4 c6 Ne2", "Caro-Kann Defense · Two Knights"],
    ["e4 c6 Nf3 d5 Nc3", "Caro-Kann Defense · Two Knights Attack"],
    ["e4 c6 Nf3 d5 Nc3 dxe4 Nxe4 Nf6", "Caro-Kann Defense · Two Knights"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 Bf5", "Caro-Kann Defense · Alien Declined"],
    ["e4 c6 d4 d5 e5 Bf5 c4 e6 Nc3", "Caro-Kann Defense · Van der Wiel"],
    ["e4 c6 d4 d5 Nc3 dxe4 f3", "Caro-Kann Defense · Rasa-Studier Gambit"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 h6", "Caro-Kann Defense · Modern h6"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7", "Caro-Kann Defense · Karpov Variation"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Ng5", "Caro-Kann Defense · Karpov Smyslov"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Bc4", "Caro-Kann Defense · Karpov Attack"],
    ["e4 c6 d4 d5 e5 Bf5 Nd2", "Caro-Kann Defense · Short Setup"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7 Kxf7 Nf3 e6", "Caro-Kann Defense · Alien Gambit"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5", "Two Knights Defense · Polerio"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7", "Two Knights Defense · Fried Liver Attack"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 d3", "Italian Game · Two Knights Modern"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3", "Italian Game · Giuoco Pianissimo"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 b4", "Italian Game · Evans Gambit"],
    ["e4 c5 Bc4", "Sicilian Defense · Hillbilly Attack"],
    ["e4 d5 exd5 Qxd5 Nc3 Qa5", "Scandinavian Defense · Main Line"],
    ["e4 d5 exd5 Qxd5 Nc3 Qd6", "Scandinavian Defense · Gubinsky-Melts"],
    ["e4 d5 exd5 Qxd5 Nc3 Qd8", "Scandinavian Defense · Classical Retreat"],
    ["e4 d5 exd5 Nf6", "Scandinavian Defense · Modern Variation"],
    ["e4 e6 d4 d5 Nc3 Nf6", "French Defense · Classical Variation"],
    ["e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3", "French Defense · Advance Variation"],
    ["e4 e5 f4 exf4 Nf3", "King's Gambit Accepted"],
    ["e4 e5 Nc3 Nf6 f4", "Vienna Gambit"],
    ["e4 e5 Nc3 Nc6 Bc4", "Vienna Game · Stanley Variation"],
    ["e4 e5 Nf3 Nf6 Nxe5 Nxe4", "Petrov Defense · Stafford Gambit"],
    ["e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4", "Petrov Defense · Classical"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6", "Caro-Kann Defense · Classical Mainline"],
    ["e4 c6 d4 d5 f3 dxe4 fxe4 e5 Nf3", "Caro-Kann Defense · Fantasy"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 f4", "Caro-Kann Defense · Classical f4"],
    ["d4 Nf6 Bf4 g6 e3 Bg7 Nf3 O-O Be2", "London System · King's Indian Setup"],
    ["d4 d5 c4 e6 Nc3 Nf6 Bg5", "Queen's Gambit Declined · Orthodox"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7 Kxf7 Bc4+ e6", "Caro-Kann Defense · Alien Gambit"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7 Kxf7 Nf3 Kg8", "Caro-Kann Defense · Alien Gambit"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7 Kxf7 Nf3 Be6", "Caro-Kann Defense · Alien Gambit"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7", "Caro-Kann Defense · Classical"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 e5", "Italian Game · Greco Attack"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7 Kxf7 Nf3 c5", "Caro-Kann Defense · Alien Gambit"],
    ["e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 Qb6", "Caro-Kann Defense · Short Qb6"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6", "Ruy Lopez · Closed Main Line"],
    ["e4 c6 d4 d5 e5 Bf5 g4 Bd7", "Caro-Kann Defense · Advance Tal Setup"],
    ["e4 c6 d4 d5 f3", "Caro-Kann Defense \u00b7 Fantasy Variation"],
    ["e4 c6 d4 d5 e5 Bf5", "Caro-Kann Defense \u00b7 Advance"],
    ["e4 c6 d4 d5 e5 Bf5 Nf3", "Caro-Kann Defense \u00b7 Advance Short"],
    ["e4 c6 d4 d5 e5 Bf5 h4", "Caro-Kann Defense \u00b7 Advance Tal"],
    ["e4 e5 Nf3 Nf6 Nxe5 Nc6", "Stafford Gambit"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5", "Two Knights \u00b7 Main Line"],
    ["e4 c5 Nf3 Nc6 Bb5", "Sicilian Defense \u00b7 Rossolimo"],
    ["e4 c5 Nf3 d6 Bb5+", "Sicilian Defense \u00b7 Moscow"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5", "Sicilian Najdorf \u00b7 Main Line"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3", "Sicilian Najdorf \u00b7 English Attack"],
    ["e4 d5 exd5 Nf6 d4 Bg4", "Scandinavian Defense \u00b7 Portuguese"],
    ["d4 e5", "Englund Gambit"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4", "King's Indian Defense \u00b7 Main Line"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 e3", "Nimzo-Indian \u00b7 Rubinstein"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 Qc2", "Nimzo-Indian \u00b7 Classical"],
    ["d4 Nf6 c4 e6 g3 d5 Bg2", "Catalan Opening \u00b7 Main Line"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3", "Semi-Slav \u00b7 Meran Setup"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 Bg5", "Semi-Slav \u00b7 Botvinnik / Anti-Moscow"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7", "Ruy Lopez \u00b7 Closed"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O", "Ruy Lopez \u00b7 Marshall Attack Setup"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5", "Ruy Lopez \u00b7 Marshall Attack"],
    ["e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4", "Ruy Lopez \u00b7 Berlin Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5", "Ruy Lopez \u00b7 Berlin Endgame"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O", "Ruy Lopez \u00b7 Exchange Variation"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5", "Italian Game \u00b7 Evans Gambit Accepted"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+", "Italian Game \u00b7 Giuoco Piano"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3 d6", "Italian Game \u00b7 Giuoco Pianissimo"],
    ["e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6", "Scotch Game \u00b7 Mieses Variation"],
    ["e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5", "Scotch Game \u00b7 Classical"],
    ["e4 e5 Nf3 Nf6 d4 Nxe4 Bd3 d5 Nxe5", "Petrov Defense \u00b7 Steinitz Attack"],
    ["e4 e5 Nc3 Nf6 Bc4 Nxe4", "Vienna Game \u00b7 Frankenstein-Dracula"],
    ["e4 e5 f4 d5", "King's Gambit \u00b7 Falkbeer Countergambit"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2", "Sicilian \u00b7 Najdorf Opocensky"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6", "Sicilian \u00b7 Dragon Yugoslav Attack"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5", "Sicilian Defense \u00b7 Sveshnikov"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6", "Sicilian \u00b7 Sveshnikov Mainline"],
    ["e4 c5 c3 d5 exd5 Qxd5 d4 Nf6 Nf3", "Sicilian \u00b7 Alapin Mainline"],
    ["e4 c5 Nc3 Nc6 f4", "Sicilian \u00b7 Grand Prix Attack"],
    ["e4 c5 Nc3 Nc6 g3", "Sicilian \u00b7 Closed Variation"],
    ["e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3", "French \u00b7 Winawer Mainline"],
    ["e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7", "French \u00b7 Classical Steinitz"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7", "Caro-Kann \u00b7 Classical Mainline"],
    ["e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5", "Caro-Kann \u00b7 Advance Short"],
    ["e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3", "Caro-Kann \u00b7 Exchange"],
    ["e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3", "Caro-Kann \u00b7 Panov Attack"],
    ["e4 c6 d4 d5 f3 dxe4 fxe4 e5", "Caro-Kann \u00b7 Fantasy Mainline"],
    ["d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5", "Queen's Gambit Declined \u00b7 Exchange"],
    ["d4 d5 c4 e6 Nc3 Nf6 Nf3 Be7", "Queen's Gambit Declined \u00b7 Tartakower Setup"],
    ["d4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5", "Queen's Gambit Accepted \u00b7 Mainline"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5", "Slav Defense \u00b7 Mainline"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7 Bd3 dxc4 Bxc4", "Semi-Slav \u00b7 Meran"],
    ["d4 d5 Nf3 Nf6 Bf4 c5 e3 Nc6 c3", "London System \u00b7 Mainline"],
    ["d4 d5 Bg5", "Trompowsky / Pseudo-Trompowsky"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5", "King's Indian \u00b7 Classical"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3", "King's Indian \u00b7 S\u00e4misch"],
    ["d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7", "Gr\u00fcnfeld \u00b7 Exchange"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5", "Nimzo-Indian \u00b7 Rubinstein"],
    ["d4 Nf6 c4 e6 Nf3 Bb4+", "Bogo-Indian Defense"],
    ["d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6", "Benoni Defense \u00b7 Modern"],
    ["d4 Nf6 Bg5", "Trompowsky Attack"],
    ["d4 d5 c4 e5", "Albin Countergambit"],
    ["c4 e5 Nc3 Nf6 Nf3 Nc6 g3", "English Opening \u00b7 Four Knights"],
    ["c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7", "English Opening \u00b7 Symmetrical"],
    ["c4 Nf6 Nc3 e6 e4", "English Opening \u00b7 Flohr-Mikenas"],
    ["Nf3 d5 g3 Nf6 Bg2 c6 O-O", "R\u00e9ti / King's Indian Attack"],
    ["Nf3 d5 c4 d4", "R\u00e9ti Opening \u00b7 Advance"],
    ["e4 d5 exd5 Nf6 d4 Nxd5", "Scandinavian Defense \u00b7 Modern"],
    ["e4 g6 d4 Bg7 Nc3 d6", "Modern Defense"],
    ["e4 Nf6 e5 Nd5 d4 d6", "Alekhine Defense"],
    ["e4 Nf6 e5 Nd5 d4 d6 Nf3", "Alekhine Defense \u00b7 Modern"],
    ["b3 e5 Bb2 Nc6 e3", "Nimzowitsch-Larsen \u00b7 Modern"],
    ["b3 d5 Bb2 Nf6 e3", "Nimzowitsch-Larsen \u00b7 Classical"],
    ["b4 e5 Bb2 Bxb4 Bxe5", "Sokolsky Opening \u00b7 Mainline"],
    ["f4 d5 Nf3 Nf6 e3", "Bird's Opening \u00b7 Classical"],
    ["f4 e5 fxe5 d6 exd6 Bxd6", "From's Gambit"],
    ["g3 d5 Bg2 e5", "Hungarian Opening"],
    ["d3", "Mieses Opening"],
    ["Nf3 d5 g3 c5 Bg2 Nc6 O-O", "King's Indian Attack"],
    ["Nf3 d5 g3 Nf6 Bg2 c6 O-O Bf5", "King's Indian Attack \u00b7 Slav Setup"],
    ["Nf3 d5 c4 e6 b3 Nf6 Bb2", "R\u00e9ti Opening \u00b7 Nimzowitsch-Larsen Setup"],
    ["Nf3 d5 c4 c6 g3 Nf6 Bg2", "R\u00e9ti Opening \u00b7 Slav Setup"],
    ["Nf3 Nf6 c4 g6 Nc3 Bg7 e4", "King's Indian \u00b7 Transposition"],
    ["Nf3 Nf6 c4 e6 g3 d5 Bg2 Be7 O-O O-O", "Catalan \u00b7 R\u00e9ti Move Order"],
    ["Nf3 f5", "Dutch \u00b7 R\u00e9ti Move Order"],
    ["c4 e5 Nc3 Nf6 Nf3 Nc6 e3", "English \u00b7 Four Knights"],
    ["c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5 Bg2", "English \u00b7 Reversed Dragon"],
    ["c4 e5 Nc3 Bb4", "English \u00b7 Reversed Rossolimo"],
    ["c4 e5 Nc3 Nc6 g3 g6 Bg2 Bg7 d3", "English \u00b7 Botvinnik Setup"],
    ["c4 e5 g3 Nf6 Bg2 d5 cxd5 Nxd5 Nc3", "English \u00b7 Reversed Dragon"],
    ["c4 e5 g3 c6", "English \u00b7 Keres / Alapin Setup"],
    ["c4 c5 Nf3 Nf6 g3 d5 cxd5 Nxd5 Bg2", "English \u00b7 Symmetrical Rubinstein"],
    ["c4 c5 Nc3 Nc6 Nf3 Nf6 d4 cxd4 Nxd4", "English \u00b7 Symmetrical Anti-Benoni"],
    ["c4 c5 Nc3 Nf6 g3 d5 cxd5 Nxd5 Bg2 Nc7", "English \u00b7 Symmetrical Mainline"],
    ["c4 e6 Nc3 d5 d4 Nf6", "English \u00b7 Agincourt / QGD Transposition"],
    ["c4 c6", "English \u00b7 Caro-Kann Setup"],
    ["c4 f5", "English \u00b7 Anglo-Dutch"],
    ["c4 g6", "English \u00b7 Anglo-Indian"],
    ["c4 Nf6 Nc3 c5 Nf3 d5 cxd5 Nxd5", "English \u00b7 Symmetrical"],
    ["c4 Nf6 Nc3 g6 e4 d6 d4 Bg7", "King's Indian \u00b7 English Move Order"],
    ["d4 c5", "Old Benoni"],
    ["d4 c5 d5 e5", "Czech Benoni"],
    ["d4 c5 d5 e5 e4 d6", "Czech Benoni \u00b7 Mainline"],
    ["d4 d6 c4 e5", "Old Indian \u00b7 Wade Setup"],
    ["d4 e6 c4 b6", "English Defense"],
    ["d4 g6 c4 Bg7 Nc3 c5 d5 Bxc3+ bxc3", "Benoni \u00b7 Modern Fianchetto"],
    ["d4 f5 c4 Nf6 g3 e6 Bg2 Be7", "Dutch Defense \u00b7 Classical"],
    ["d4 f5 c4 Nf6 g3 g6 Bg2 Bg7 Nf3 O-O", "Dutch Defense \u00b7 Leningrad"],
    ["d4 f5 c4 Nf6 g3 e6 Bg2 d5", "Dutch Defense \u00b7 Stonewall"],
    ["d4 f5 g3 Nf6 Bg2 e6 Nf3 d5 O-O c6", "Dutch Defense \u00b7 Stonewall"],
    ["d4 f5 e4", "Staunton Gambit"],
    ["d4 f5 e4 fxe4 Nc3 Nf6 Bg5", "Staunton Gambit \u00b7 Mainline"],
    ["d4 Nf6 c4 d6", "Old Indian Defense"],
    ["d4 Nf6 c4 d6 Nc3 e5 Nf3 Nbd7", "Old Indian \u00b7 Mainline"],
    ["d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6 e4 g6", "Modern Benoni \u00b7 Mainline"],
    ["d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6 Nf3 g6", "Modern Benoni \u00b7 Fianchetto Setup"],
    ["d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6 e4 g6 f4", "Modern Benoni \u00b7 Four Pawns"],
    ["d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6 e4 g6 Bd3", "Modern Benoni \u00b7 Classical"],
    ["d4 Nf6 c4 c5 d5 b5 cxb5 a6", "Benko Gambit Accepted"],
    ["d4 Nf6 c4 c5 d5 b5 cxb5 a6 bxa6 Bxa6", "Benko Gambit \u00b7 Mainline"],
    ["d4 Nf6 c4 c5 d5 b5 cxb5 a6 b6", "Benko Gambit Declined"],
    ["d4 Nf6 c4 e5", "Budapest Gambit"],
    ["d4 Nf6 c4 e5 dxe5 Ng4", "Budapest Gambit \u00b7 Mainline"],
    ["d4 Nf6 c4 e5 dxe5 Ne4", "Budapest Gambit \u00b7 Fajarowicz"],
    ["e4 b6 d4 Bb7 Bd3", "Owen's Defense \u00b7 Mainline"],
    ["e4 Nc6", "Nimzowitsch Defense"],
    ["e4 Nc6 d4 d5 e5", "Nimzowitsch Defense \u00b7 Scandinavian"],
    ["e4 Nc6 Nf3 d6 d4 Nf6 Nc3", "Nimzowitsch \u00b7 Pirc Transposition"],
    ["e4 a6", "St. George Defense"],
    ["e4 f5", "Fred Defense"],
    ["e4 Nf6 e5 Nd5 d4 d6 c4 Nb6 f4", "Alekhine \u00b7 Four Pawns Attack"],
    ["e4 Nf6 e5 Nd5 d4 d6 c4 Nb6 exd6", "Alekhine \u00b7 Exchange Variation"],
    ["e4 Nf6 e5 Nd5 d4 d6 Nf3 Bg4", "Alekhine \u00b7 Modern Mainline"],
    ["e4 Nf6 e5 Nd5 d4 d6 Nf3 dxe5 Nxe5", "Alekhine \u00b7 Modern"],
    ["e4 Nf6 e5 Nd5 c4 Nb6 c5 Nd5", "Alekhine \u00b7 Chase Variation"],
    ["e4 Nf6 e5 Nd5 Nf3 d6 d4", "Alekhine \u00b7 Modern"],
    ["e4 g6 d4 Bg7 Nc3 d6 f4", "Modern \u00b7 Austrian Attack"],
    ["e4 g6 d4 Bg7 Nf3 d6", "Modern \u00b7 Classical"],
    ["e4 g6 d4 Bg7 c4 d6 Nc3", "Modern \u00b7 Robatsch"],
    ["e4 d6 d4 Nf6 Nc3 g6 f4", "Pirc \u00b7 Austrian Attack"],
    ["e4 d6 d4 Nf6 Nc3 g6 f4 Bg7 Nf3 O-O", "Pirc \u00b7 Austrian Mainline"],
    ["e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O", "Pirc \u00b7 Classical"],
    ["e4 d6 d4 Nf6 Nc3 g6 Be3", "Pirc \u00b7 150 Attack"],
    ["e4 d6 d4 Nf6 Nc3 g6 Bg5", "Pirc \u00b7 Byrne Variation"],
    ["e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3", "Scandinavian \u00b7 Qa5 Mainline"],
    ["e4 d5 exd5 Nf6 d4 Nxd5 Nf3", "Scandinavian \u00b7 Modern Mainline"],
    ["e4 d5 exd5 Nf6 c4", "Scandinavian \u00b7 Icelandic/Panov"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Nf3 Ngf6 Nxf6+ Nxf6", "Caro-Kann \u00b7 Karpov Variation"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Nxf6+ exf6 c3 Bd6", "Caro-Kann \u00b7 Tartakower"],
    ["e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Ng5 h6 Nxf7 Kxf7", "Caro-Kann \u00b7 Alien Gambit"],
    ["e4 c6 d4 d5 e5 Bf5 h4 h5", "Caro-Kann \u00b7 Advance Tal"],
    ["e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 Nc6", "Caro-Kann \u00b7 Panov Mainline"],
    ["e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 g6", "Caro-Kann \u00b7 Panov Fianchetto"],
    ["e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6", "Caro-Kann \u00b7 Exchange Mainline"],
    ["e4 c6 d4 d5 Nd2", "Caro-Kann \u00b7 Classical Move Order"],
    ["e4 c6 Nf3 d5 Nc3 dxe4 Nxe4", "Caro-Kann \u00b7 Two Knights"],
    ["e4 c6 Nf3 d5 Nc3 Bg4", "Caro-Kann \u00b7 Two Knights Bg4"],
    ["e4 c6 c4", "Caro-Kann \u00b7 Accelerated Panov"],
    ["e4 c6 c4 d5 cxd5 cxd5 exd5", "Caro-Kann \u00b7 Accelerated Panov"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4", "Sicilian \u00b7 Najdorf Bg5 Mainline"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4 Qb6", "Sicilian \u00b7 Najdorf Poisoned Pawn"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4 Be7", "Sicilian \u00b7 Najdorf Mainline"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3", "Sicilian \u00b7 Najdorf English Attack"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e6 f3", "Sicilian \u00b7 Najdorf English Attack"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bc4", "Sicilian \u00b7 Najdorf Fischer-Sozin"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5", "Sicilian \u00b7 Najdorf Opocensky"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 h3", "Sicilian \u00b7 Najdorf Adams Attack"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 g3", "Sicilian \u00b7 Najdorf Fianchetto"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6 Bc4", "Sicilian \u00b7 Dragon Yugoslav"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6 O-O-O", "Sicilian \u00b7 Dragon Yugoslav"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be2 Bg7 O-O O-O", "Sicilian \u00b7 Dragon Classical"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 f4", "Sicilian \u00b7 Dragon Levenfish"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6 Bg5", "Sicilian \u00b7 Richter-Rauzer"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6 Bc4", "Sicilian \u00b7 Classical Sozin"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6 Be2", "Sicilian \u00b7 Scheveningen Classical"],
    ["e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6 g4", "Sicilian \u00b7 Keres Attack"],
    ["e4 c5 Nf3 d6 Bb5+ Bd7 Bxd7+ Qxd7", "Sicilian \u00b7 Moscow Mainline"],
    ["e4 c5 Nf3 d6 d4 cxd4 Qxd4", "Sicilian \u00b7 Chekhover"],
    ["e4 c5 Nf3 Nc6 Bb5 g6 O-O Bg7", "Sicilian \u00b7 Rossolimo Fianchetto"],
    ["e4 c5 Nf3 Nc6 Bb5 e6", "Sicilian \u00b7 Rossolimo e6"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 c4", "Sicilian \u00b7 Maroczy Bind"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 Nc3 Bg7 Be3 Nf6", "Sicilian \u00b7 Accelerated Dragon"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 e5 Nb5 d6", "Sicilian \u00b7 Kalashnikov Mainline"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6 Bg5 a6 Na3 b5", "Sicilian \u00b7 Sveshnikov Mainline"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6 Nd5", "Sicilian \u00b7 Sveshnikov Nd5"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 d6", "Sicilian \u00b7 Classical"],
    ["e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 e6", "Sicilian \u00b7 Taimanov"],
    ["e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7", "Sicilian \u00b7 Taimanov Qc7"],
    ["e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Bd3", "Sicilian \u00b7 Kan Mainline"],
    ["e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 c4", "Sicilian \u00b7 Kan Maroczy"],
    ["e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nf6 Nc3 d6", "Sicilian \u00b7 Scheveningen"],
    ["e4 c5 Nf3 a6", "Sicilian \u00b7 O'Kelly Variation"],
    ["e4 c5 Nf3 e6 c3", "Sicilian \u00b7 Delayed Alapin"],
    ["e4 c5 c3 d5 exd5 Qxd5 d4 Nf6 Nf3 Bg4", "Sicilian \u00b7 Alapin Mainline"],
    ["e4 c5 c3 Nf6 e5 Nd5 d4 cxd4", "Sicilian \u00b7 Alapin Nf6"],
    ["e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3", "Smith-Morra Gambit Accepted"],
    ["e4 c5 d4 cxd4 Qxd4 Nc6 Qa4", "Sicilian \u00b7 Center Attack"],
    ["e4 c5 Nc3 Nc6 f4 g6 Nf3 Bg7", "Sicilian \u00b7 Grand Prix Mainline"],
    ["e4 c5 Nc3 d6 f4 g6 Nf3 Bg7", "Sicilian \u00b7 Grand Prix"],
    ["e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 d3 d6", "Sicilian \u00b7 Closed Mainline"],
    ["e4 c5 f4", "Sicilian \u00b7 McDonnell Attack"],
    ["e4 c5 b4", "Sicilian \u00b7 Wing Gambit"],
    ["e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7", "French \u00b7 Winawer Mainline"],
    ["e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Qa5", "French \u00b7 Winawer Qa5"],
    ["e4 e6 d4 d5 Nc3 Bb4 exd5 exd5", "French \u00b7 Winawer Exchange"],
    ["e4 e6 d4 d5 Nc3 Bb4 a3 Bxc3+ bxc3 dxe4", "French \u00b7 Winawer Poisoned"],
    ["e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 f4 c5 Nf3 Nc6", "French \u00b7 Steinitz Mainline"],
    ["e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7 Bxe7 Qxe7", "French \u00b7 Classical Mainline"],
    ["e4 e6 d4 d5 Nc3 Nf6 Bg5 Bb4", "French \u00b7 MacCutcheon"],
    ["e4 e6 d4 d5 Nc3 Nf6 Bg5 dxe4", "French \u00b7 Burn Variation"],
    ["e4 e6 d4 d5 Nc3 dxe4 Nxe4", "French \u00b7 Rubinstein"],
    ["e4 e6 d4 d5 Nd2 c5", "French \u00b7 Tarrasch Open"],
    ["e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7 Bd3 c5 c3", "French \u00b7 Tarrasch Closed"],
    ["e4 e6 d4 d5 Nd2 dxe4 Nxe4", "French \u00b7 Tarrasch Rubinstein"],
    ["e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6", "French \u00b7 Advance Mainline"],
    ["e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Bd7", "French \u00b7 Advance Bd7"],
    ["e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Nh6", "French \u00b7 Advance Nh6"],
    ["e4 e6 d4 d5 exd5 exd5 Bd3", "French \u00b7 Exchange Classical"],
    ["e4 e6 d4 d5 exd5 exd5 Nf3 Bd6", "French \u00b7 Exchange"],
    ["e4 e6 d3", "French \u00b7 King's Indian Attack"],
    ["e4 e6 Nf3 d5 e5 c5 b4", "French \u00b7 Wing Gambit"],
    ["e4 e5 d4 exd4 c3", "Danish Gambit"],
    ["e4 e5 d4 exd4 c3 dxc3 Bc4", "Danish Gambit Accepted"],
    ["e4 e5 d4 exd4 Qxd4 Nc6", "Center Game"],
    ["e4 e5 Bc4 Nf6 d3", "Bishop's Opening \u00b7 Berlin"],
    ["e4 e5 Bc4 Bc5", "Bishop's Opening \u00b7 Classical"],
    ["e4 e5 Nc3 Nc6 Bc4 Nf6 d3", "Vienna Game \u00b7 Quiet"],
    ["e4 e5 Nc3 Nf6 f4 d5", "Vienna Gambit \u00b7 Mainline"],
    ["e4 e5 Nc3 Nf6 g3", "Vienna Game \u00b7 Mieses"],
    ["e4 e5 f4 exf4 Nf3 g5", "King's Gambit Accepted \u00b7 Kieseritzky Setup"],
    ["e4 e5 f4 exf4 Nf3 g5 h4 g4 Ne5", "King's Gambit \u00b7 Kieseritzky"],
    ["e4 e5 f4 exf4 Bc4", "King's Gambit \u00b7 Bishop's Gambit"],
    ["e4 e5 f4 Bc5", "King's Gambit Declined \u00b7 Classical"],
    ["e4 e5 f4 d5 exd5 e4", "Falkbeer Countergambit"],
    ["e4 e5 Nf3 d6 d4 exd4 Nxd4", "Philidor Defense \u00b7 Hanham Setup"],
    ["e4 e5 Nf3 d6 d4 Nd7", "Philidor Defense \u00b7 Hanham"],
    ["e4 e5 Nf3 d6 d4 Nf6", "Philidor Defense \u00b7 Nimzowitsch"],
    ["e4 e5 Nf3 d5", "Elephant Gambit"],
    ["e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3", "Petrov \u00b7 Classical Mainline"],
    ["e4 e5 Nf3 Nf6 d4 Nxe4 Bd3 d5 Nxe5 Bd6", "Petrov \u00b7 Steinitz"],
    ["e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5", "Four Knights \u00b7 Spanish"],
    ["e4 e5 Nf3 Nc6 Nc3 Nf6 d4", "Four Knights \u00b7 Scotch"],
    ["e4 e5 Nf3 Nc6 Nc3 Nf6 Nxe5", "Four Knights \u00b7 Halloween Gambit"],
    ["e4 e5 Nf3 Nc6 Nc3 Nf6 g3", "Four Knights \u00b7 Glek"],
    ["e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Be3", "Scotch \u00b7 Classical"],
    ["e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7", "Scotch \u00b7 Mieses Mainline"],
    ["e4 e5 Nf3 Nc6 d4 exd4 Bc4", "Scotch Gambit"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6 O-O d6 c3", "Italian \u00b7 Giuoco Pianissimo"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Bd2", "Italian \u00b7 Giuoco Piano"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d4", "Italian \u00b7 Max Lange Setup"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4", "Italian \u00b7 Evans Gambit Mainline"],
    ["e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bb6", "Italian \u00b7 Evans Gambit Declined"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+", "Two Knights \u00b7 Mainline"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5", "Two Knights \u00b7 Traxler Counterattack"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5", "Italian \u00b7 Two Knights Quiet"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 d4 exd4", "Two Knights \u00b7 Modern"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3 Nxe4", "Four Knights \u00b7 Fork Trick"],
    ["e4 e5 Nf3 Nc6 Bc4 Nd4", "Blackburne Shilling Gambit"],
    ["e4 e5 Nf3 Nc6 Bb5 f5", "Ruy Lopez \u00b7 Schliemann / Jaenisch"],
    ["e4 e5 Nf3 Nc6 Bb5 Nd4", "Ruy Lopez \u00b7 Bird Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 Bc5", "Ruy Lopez \u00b7 Classical"],
    ["e4 e5 Nf3 Nc6 Bb5 d6", "Ruy Lopez \u00b7 Steinitz Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 Nge7", "Ruy Lopez \u00b7 Cozio Defense"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6", "Ruy Lopez \u00b7 Modern Steinitz"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 b5 Bb3 Na5", "Ruy Lopez \u00b7 Taimanov/Norwegian"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4", "Ruy Lopez \u00b7 Open Variation"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O b5 Bb3 Bb7", "Ruy Lopez \u00b7 Arkhangelsk"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Bc5", "Ruy Lopez \u00b7 Neo-Arkhangelsk"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Na5", "Ruy Lopez \u00b7 Chigorin"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8", "Ruy Lopez \u00b7 Breyer"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Bb7", "Ruy Lopez \u00b7 Zaitsev"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 d3", "Ruy Lopez \u00b7 Anti-Marshall / Quiet"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 Qe2", "Ruy Lopez \u00b7 Worrall Attack"],
    ["e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 d4", "Ruy Lopez \u00b7 Exchange Variation"],
    ["e4 e5 Nf3 Nc6 Bb5 Nf6 d3", "Ruy Lopez \u00b7 Berlin Quiet"],
    ["d4 d5 Bf4 Nf6 e3", "London System"],
    ["d4 d5 Bf4 c5 e3 Nc6 c3", "London System \u00b7 c5"],
    ["d4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2", "London System \u00b7 Mainline"],
    ["d4 d5 Nf3 Nf6 e3", "Colle System"],
    ["d4 d5 Nf3 Nf6 e3 e6 Bd3 c5 c3", "Colle System \u00b7 Mainline"],
    ["d4 d5 Nf3 Nf6 e3 e6 Bd3 c5 b3", "Colle-Zukertort System"],
    ["d4 d5 e4", "Blackmar-Diemer Gambit"],
    ["d4 d5 Nc3 Nf6 Bf4 e6", "Jobava London"],
    ["d4 d5 Nc3 Nf6 Bf4 a6", "Jobava London \u00b7 a6"],
    ["d4 d5 c4 Nc6", "Chigorin Defense"],
    ["d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3", "QGD \u00b7 Orthodox Mainline"],
    ["d4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7", "QGD \u00b7 Lasker / Cambridge Springs Setup"],
    ["d4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 e3 c6 Nf3 Qa5", "QGD \u00b7 Cambridge Springs"],
    ["d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6", "QGD \u00b7 Tartakower"],
    ["d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 Ne4", "QGD \u00b7 Lasker Defense"],
    ["d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 c6 e3", "QGD \u00b7 Exchange Mainline"],
    ["d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 Be7 e3 O-O Bd3", "QGD \u00b7 Exchange"],
    ["d4 d5 c4 e6 Nc3 c5", "Tarrasch Defense"],
    ["d4 d5 c4 e6 Nc3 c5 cxd5 exd5 Nf3 Nc6 g3", "Tarrasch \u00b7 Rubinstein"],
    ["d4 d5 c4 e6 Nf3 Nf6 g3", "Catalan \u00b7 QGD Move Order"],
    ["d4 d5 c4 e6 Nf3 Nf6 Nc3 dxc4", "QGD \u00b7 Vienna Variation"],
    ["d4 d5 c4 e6 Nf3 Nf6 Nc3 Bb4", "Ragozin Defense"],
    ["d4 d5 c4 dxc4 e3", "QGA \u00b7 Quiet Line"],
    ["d4 d5 c4 dxc4 e4", "QGA \u00b7 Central Variation"],
    ["d4 d5 c4 dxc4 Nf3 a6", "QGA \u00b7 Classical a6"],
    ["d4 d5 c4 c6 cxd5 cxd5", "Slav \u00b7 Exchange Variation"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 a6", "Slav \u00b7 Chebanenko"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3", "Slav \u00b7 Mainline"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 Ne5", "Slav \u00b7 Krause Attack"],
    ["d4 d5 c4 c6 Nf3 Nf6 e3 Bf5", "Slav \u00b7 Bf5 Quiet"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 Bg5 dxc4 e4", "Semi-Slav \u00b7 Botvinnik"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 Bg5 h6", "Semi-Slav \u00b7 Anti-Moscow"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7 Qc2", "Semi-Slav \u00b7 Anti-Meran"],
    ["d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7 Bd3 dxc4 Bxc4 b5", "Semi-Slav \u00b7 Meran Mainline"],
    ["d4 Nf6 Nf3 g6 Bg5", "Torre / Trompowsky"],
    ["d4 Nf6 Nf3 e6 Bg5", "Torre Attack"],
    ["d4 Nf6 Bg5 Ne4", "Trompowsky \u00b7 Ne4"],
    ["d4 Nf6 Bg5 d5", "Trompowsky \u00b7 d5"],
    ["d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Bc4", "Gr\u00fcnfeld \u00b7 Exchange Classical"],
    ["d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3", "Gr\u00fcnfeld \u00b7 Exchange Modern"],
    ["d4 Nf6 c4 g6 Nc3 d5 Nf3 Bg7 Qb3", "Gr\u00fcnfeld \u00b7 Russian System"],
    ["d4 Nf6 c4 g6 Nc3 d5 Nf3 Bg7 cxd5 Nxd5", "Gr\u00fcnfeld \u00b7 Three Knights"],
    ["d4 Nf6 c4 g6 Nc3 d5 Bf4", "Gr\u00fcnfeld \u00b7 Bf4 System"],
    ["d4 Nf6 c4 g6 g3", "Gr\u00fcnfeld / KID \u00b7 Fianchetto"],
    ["d4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O O-O", "Catalan \u00b7 Closed"],
    ["d4 Nf6 c4 e6 g3 d5 Bg2 dxc4", "Catalan \u00b7 Open"],
    ["d4 Nf6 c4 e6 g3 d5 Bg2 dxc4 Nf3", "Catalan \u00b7 Open Mainline"],
    ["d4 Nf6 c4 e6 g3 Bb4+", "Catalan / Bogo-Indian"],
    ["d4 Nf6 c4 e6 Nf3 Bb4+ Bd2", "Bogo-Indian \u00b7 Bd2"],
    ["d4 Nf6 c4 e6 Nf3 Bb4+ Nbd2", "Bogo-Indian \u00b7 Nbd2"],
    ["d4 Nf6 c4 e6 Nf3 b6 g3", "Queen's Indian \u00b7 Fianchetto"],
    ["d4 Nf6 c4 e6 Nf3 b6 a3", "Queen's Indian \u00b7 Petrosian"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 f3", "Nimzo-Indian \u00b7 S\u00e4misch"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O", "Nimzo-Indian \u00b7 Rubinstein Mainline"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 e3 c5 Bd3 Nc6 Nf3 Bxc3+", "Nimzo-Indian \u00b7 H\u00fcbner"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 Qc2 O-O", "Nimzo-Indian \u00b7 Classical"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 Qc2 d5", "Nimzo-Indian \u00b7 Classical d5"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 Nf3", "Nimzo-Indian \u00b7 Kasparov"],
    ["d4 Nf6 c4 e6 Nc3 Bb4 Bg5", "Nimzo-Indian \u00b7 Leningrad"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7", "King's Indian \u00b7 Mar del Plata"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 d5", "King's Indian \u00b7 Petrosian"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 Be3", "King's Indian \u00b7 Gligoric"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f4", "King's Indian \u00b7 Four Pawns Attack"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O Be3", "King's Indian \u00b7 S\u00e4misch Mainline"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Be2 O-O Bg5", "King's Indian \u00b7 Averbakh"],
    ["d4 Nf6 c4 g6 Nf3 Bg7 g3 O-O Bg2 d6 O-O", "King's Indian \u00b7 Fianchetto"],
    ["d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 h3", "King's Indian \u00b7 Makogonov"],
    ["e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6", "Scandinavian \u00b7 Qa5 Mainline"],
    ["e4 d5 exd5 Qxd5 Nc3 Qa5 d4 c6", "Scandinavian \u00b7 Qa5 c6"],
    ["e4 d5 exd5 Qxd5 Nc3 Qd6 d4 Nf6 Nf3 c6", "Scandinavian \u00b7 Modern Qd6"],
    ["e4 d5 exd5 Qxd5 Nc3 Qd8 d4 Nf6", "Scandinavian \u00b7 Retreat Qd8"],
    ["e4 d5 exd5 Nf6 d4 Nxd5 Nf3 g6", "Scandinavian \u00b7 Modern Nf6"],
    ["e4 d5 exd5 Nf6 Bb5+ Bd7 Bc4", "Scandinavian \u00b7 Modern Bb5+"],
    ["e4 d5 exd5 Nf6 c4 e6", "Scandinavian \u00b7 Icelandic Gambit"],
    ["e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4", "Vienna Gambit \u00b7 Mainline"],
    ["e4 e5 Bc4 Nf6 d3 c6", "Bishop's Opening \u00b7 Berlin"],
    ["e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5", "Italian \u00b7 Two Knights Fried Liver Setup"],
    ["e4 c5 Nf3 Nc6 Bb5 g6", "Sicilian \u00b7 Rossolimo g6"],
    ["e4 c5 Nf3 d6 Bb5+ Bd7", "Sicilian \u00b7 Moscow"],
    ["e4 c5 d4 cxd4 c3 dxc3 Nxc3", "Sicilian \u00b7 Smith-Morra Gambit"],
    ["e4 e6 d4 d5 Nd2 c5 exd5 exd5", "French \u00b7 Tarrasch Open"],
    ["e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7", "French \u00b7 Classical"],
    ["e4 c6 Nc3 d5 Nf3 Bg4 h3", "Caro-Kann \u00b7 Two Knights"],
    ["d4 d5 c4 e6 Nc3 Nf6 Nf3 Bb4", "Queen's Gambit Declined \u00b7 Ragozin"],
    ["d4 Nf6 Bg5 Ne4 Bf4", "Trompowsky \u00b7 Mainline"],
    ["d4 f5 g3 Nf6 Bg2 e6 Nf3", "Dutch \u00b7 Classical"],
    ["d4 f5 c4 Nf6 g3 e6 Bg2 Be7 Nf3 O-O O-O d5", "Dutch \u00b7 Stonewall"],
    ["d4 f5 c4 Nf6 g3 g6 Bg2 Bg7 Nf3 O-O O-O d6", "Dutch \u00b7 Leningrad"],
    ["d4 e5 dxe5 Nc6 Nf3 Qe7", "Englund Gambit"],
    ["f4 d5 Nf3 Nf6 e3 g6", "Bird's Opening"],
    ["c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5 Bg2", "English \u00b7 Four Knights"],
    ["Nf3 d5 g3 c5 Bg2 Nc6 d4", "R\u00e9ti / Gr\u00fcnfeld Transposition"],
    ["d4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6", "London System \u00b7 Classical"],
    ["d4 d5 Bf4 c5 e3 Nc6 c3 Nf6 Nd2 Qb6", "London System \u00b7 Qb6"]
  ];

  let OPENING_BOOK_BUILT = false;
  const OPENING_MAP = new Map(OPENING_BOOK);
  const OPENING_NEXT_MAP = new Map();
  const OPENING_POS_MAP = new Map();
  const OPENING_POS_NEXT_MAP = new Map();

  function ensureOpeningBookBuilt() {
    if (OPENING_BOOK_BUILT) return;
    OPENING_BOOK_BUILT = true;
    const extraBook = (typeof globalThis !== 'undefined' && Array.isArray(globalThis.EVALPULSE_EXTRA_OPENINGS))
      ? globalThis.EVALPULSE_EXTRA_OPENINGS
      : [];
    const allLines = extraBook.length ? OPENING_BOOK.concat(extraBook) : OPENING_BOOK;
    const seenLineKeys = new Set();
    for (let i = 0; i < allLines.length; i++) {
      const entry = allLines[i];
      if (!entry || entry.length < 2) continue;
      const lineKey = String(entry[0] || '').trim();
      if (!lineKey || seenLineKeys.has(lineKey)) continue;
      seenLineKeys.add(lineKey);
      const lineName = entry[1];
      const toks = lineKey.split(/\s+/).map(normalizeSanToken).filter(Boolean);
      for (let j = 0; j < toks.length - 1; j++) {
        const pref = toks.slice(0, j + 1).join(' ');
        const nxt = toks[j + 1];
        let bucket = OPENING_NEXT_MAP.get(pref);
        if (!bucket) {
          bucket = Object.create(null);
          OPENING_NEXT_MAP.set(pref, bucket);
        }
        bucket[nxt] = (bucket[nxt] || 0) + 1;
      }
      const st = {
        grid: createStartGrid(),
        side: 'w',
        castling: { K: true, Q: true, k: true, q: true },
        epSquare: '-',
        halfMoveClock: 0,
        fullMoveNumber: 1,
        plyCount: 0
      };
      for (let j = 0; j < toks.length; j++) {
        const mv = toks[j];
        const posKeyBefore = `${gridToPlacement(st.grid)} ${st.side}`;
        const ok = applySanMove(st, mv);
        if (!ok) break;
        let pBucket = OPENING_POS_NEXT_MAP.get(posKeyBefore);
        if (!pBucket) {
          pBucket = Object.create(null);
          OPENING_POS_NEXT_MAP.set(posKeyBefore, pBucket);
        }
        pBucket[mv] = (pBucket[mv] || 0) + 1;
        if (j === toks.length - 1) {
          const endKey = `${gridToPlacement(st.grid)} ${st.side}`;
          if (!OPENING_POS_MAP.has(endKey)) {
            OPENING_POS_MAP.set(endKey, lineName);
          }
        }
      }
    }
  }

  function normalizeSanToken(tok) {
    return String(tok || '').trim().replace(/[+#!?]+$/g, '');
  }

  function detectOpeningName(moves) {
    if (!Array.isArray(moves) || moves.length === 0) return null;
    ensureOpeningBookBuilt();
    const clean = moves.slice(0, 16).map(normalizeSanToken).filter(Boolean);
    if (!clean.length) return null;
    let best = null;
    let bestPly = 0;
    let key = '';
    for (let i = 0; i < clean.length; i++) {
      key = i === 0 ? clean[i] : `${key} ${clean[i]}`;
      const match = OPENING_MAP.get(key);
      if (match) {
        best = match;
        bestPly = i + 1;
      }
    }
    if (bestPly === clean.length && best) return best;
    const replayed = replaySanMoves(clean);
    if (replayed && replayed.grid && replayed.plyCount > bestPly) {
      const posKey = `${gridToPlacement(replayed.grid)} ${replayed.side}`;
      const posMatch = OPENING_POS_MAP.get(posKey);
      if (posMatch) return posMatch;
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
   * from the offline OPENING_BOOK for the current game prefix (first ~16 plies).
   */
  function getOpeningBookMoves(moves, maxSuggestions = 3) {
    if (!Array.isArray(moves) || moves.length === 0 || moves.length >= 16) return { nextMoves: [], line: '' };
    ensureOpeningBookBuilt();
    const clean = moves.slice(0, 16).map(normalizeSanToken).filter(Boolean);
    if (!clean.length) return { nextMoves: [], line: '' };
    const key = clean.join(' ');
    const prefixBucket = OPENING_NEXT_MAP.get(key) || null;
    let st = null;
    let walkPosKey = null;
    let posBucket = null;
    if (!prefixBucket || clean.length >= 2) {
      const replayed = replaySanMoves(clean);
      if (replayed && replayed.grid && replayed.plyCount === clean.length) {
        walkPosKey = `${gridToPlacement(replayed.grid)} ${replayed.side}`;
        posBucket = OPENING_POS_NEXT_MAP.get(walkPosKey) || null;
        st = {
          grid: replayed.grid,
          side: replayed.side,
          castling: replayed.castling,
          epSquare: replayed.epSquare,
          halfMoveClock: replayed.halfMoveClock,
          fullMoveNumber: replayed.fullMoveNumber
        };
      }
    }
    if (!prefixBucket && !posBucket) return { nextMoves: [], line: '' };

    const merged = Object.create(null);
    if (prefixBucket) {
      for (const mv of Object.keys(prefixBucket)) {
        merged[mv] = (merged[mv] || 0) + prefixBucket[mv] * 2;
      }
    }
    if (posBucket) {
      for (const mv of Object.keys(posBucket)) {
        merged[mv] = (merged[mv] || 0) + posBucket[mv];
      }
    }

    const nextMoves = Object.keys(merged)
      .sort((a, b) => merged[b] - merged[a] || a.localeCompare(b))
      .slice(0, Math.max(1, maxSuggestions));

    const chain = [];
    let walkKey = key;
    for (let step = 0; step < 4; step++) {
      const b = OPENING_NEXT_MAP.get(walkKey) || (walkPosKey ? OPENING_POS_NEXT_MAP.get(walkPosKey) : null);
      if (!b) break;
      const bestNext = Object.keys(b).sort((a, c) => b[c] - b[a] || a.localeCompare(c))[0];
      if (!bestNext) break;
      chain.push(bestNext);
      walkKey = `${walkKey} ${bestNext}`;
      if (st && walkPosKey) {
        if (applySanMove(st, bestNext)) {
          walkPosKey = `${gridToPlacement(st.grid)} ${st.side}`;
        } else {
          walkPosKey = null;
        }
      }
    }
    return { nextMoves, line: chain.join(' → ') };
  }

  function uciToSimpleSan(grid, uci) {
    const p = parseUciMove(uci);
    if (!p || !grid) return null;
    const fr = 7 - p.fromRank;
    const tr = 7 - p.toRank;
    const ff = p.fromFile;
    const tf = p.toFile;
    const piece = grid[fr] && grid[fr][ff];
    if (!piece) return null;
    const pl = piece.toLowerCase();
    const target = grid[tr] && grid[tr][tf];
    const isCap = Boolean(target) || (pl === 'p' && ff !== tf);
    const toSq = FILE_CHARS[tf] + (p.toRank + 1);
    if (pl === 'k' && Math.abs(tf - ff) === 2) {
      return tf > ff ? 'O-O' : 'O-O-O';
    }
    if (pl === 'p') {
      const base = isCap ? `${FILE_CHARS[ff]}x${toSq}` : toSq;
      return p.isPromotion ? `${base}=${p.promo.toUpperCase()}` : base;
    }
    let disambig = '';
    if (pl !== 'k') {
      const side = piece === piece.toUpperCase() ? 'w' : 'b';
      const others = [];
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          if (r === fr && f === ff) continue;
          if (grid[r][f] !== piece) continue;
          if (!canPieceReach(grid, r, f, tr, tf, piece, '-')) continue;
          const test = cloneGrid(grid);
          test[tr][tf] = piece;
          test[r][f] = null;
          if (!isKingInCheck(test, side)) {
            others.push({ r, f });
          }
        }
      }
      if (others.length > 0) {
        const sameFile = others.some(o => o.f === ff);
        const sameRank = others.some(o => o.r === fr);
        if (!sameFile) disambig = FILE_CHARS[ff];
        else if (!sameRank) disambig = String(8 - fr);
        else disambig = FILE_CHARS[ff] + String(8 - fr);
      }
    }
    return `${pl.toUpperCase()}${disambig}${isCap ? 'x' : ''}${toSq}`;
  }

  function getPreferredOpeningSpec(prefId, side) {
    const arr = side === 'b' ? PREFERRED_BLACK_OPENINGS : PREFERRED_WHITE_OPENINGS;
    return arr.find(o => o.id === prefId) || arr[0];
  }

  function openingPrefMatchesName(prefStr, openingName) {
    const p = String(prefStr || '').trim().toLowerCase();
    const n = String(openingName || '').trim().toLowerCase();
    if (!p || !n) return false;
    if (n === p || n.includes(p)) return true;
    // Handle friendly family labels like "1. e4 (King's Pawn)" or "Alien / Caro-Kann Gambit"
    const base = p.split('(')[0].trim();
    if (base && n.includes(base)) return true;
    const parts = base.split('/').map(x => x.trim()).filter(Boolean);
    return parts.some(part => n.includes(part));
  }

  function resolvePreferredFirstMoves(prefList) {
    const catalog = getAllOpeningsCatalog();
    const firstMoves = new Set();
    for (let i = 0; i < prefList.length; i++) {
      const pref = String(prefList[i] || '').trim();
      const pl = pref.toLowerCase();
      if (pl === 'e4' || pl.startsWith('1. e4')) { firstMoves.add('e4'); continue; }
      if (pl === 'd4' || pl.startsWith('1. d4')) { firstMoves.add('d4'); continue; }
      if (pl === 'c4' || pl.startsWith('1. c4')) { firstMoves.add('c4'); continue; }
      if (pl === 'nf3' || pl.startsWith('1. nf3')) { firstMoves.add('Nf3'); continue; }
      for (let j = 0; j < catalog.length; j++) {
        if (openingPrefMatchesName(pref, catalog[j].name) && catalog[j].firstMove) {
          firstMoves.add(catalog[j].firstMove);
        }
      }
    }
    return firstMoves;
  }

  function pickBookVerifiedCandidate(list, grid, bookNextMoves, maxDropCp = 30, style = 'best', openingName = '', opts = null) {
    if (!Array.isArray(list) || !list.length || !grid) {
      return null;
    }
    const side = (opts && (opts.sideToMove === 'w' || opts.sideToMove === 'b')) ? opts.sideToMove : 'w';
    const parsedMoves = (opts && Array.isArray(opts.moves)) ? opts.moves : [];
    const prefList = [];
    if (opts && Array.isArray(opts.preferredOpenings)) {
      for (let i = 0; i < opts.preferredOpenings.length; i++) {
        const s = String(opts.preferredOpenings[i] || '').trim();
        if (s && s !== 'any') prefList.push(s);
      }
    } else if (opts && opts.preferredOpening && opts.preferredOpening !== 'any') {
      const spec = getPreferredOpeningSpec(String(opts.preferredOpening), side);
      prefList.push(spec && spec.id !== 'any' ? spec.label : String(opts.preferredOpening));
    }

    const topCp = list[0].cp;
    const topMate = list[0].mate;
    const cleanBook = new Set(Array.isArray(bookNextMoves) ? bookNextMoves.map(normalizeSanToken).filter(Boolean) : []);
    const prefFirstMoves = (side === 'w' && parsedMoves.length === 0 && prefList.length)
      ? resolvePreferredFirstMoves(prefList)
      : new Set();
    if (prefFirstMoves.size) {
      prefFirstMoves.forEach(m => cleanBook.add(normalizeSanToken(m)));
    }
    if (!cleanBook.size && !prefList.length) return null;

    let bestPick = null;
    let bestScore = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c) continue;
      // Never drop a forced mate or walk into forced mate against you
      if (topMate !== null && topMate > 0 && (c.mate === null || c.mate <= 0)) continue;
      if (c.mate !== null && c.mate < 0 && (topMate === null || topMate >= 0)) continue;

      const simple = uciToSimpleSan(grid, c.move);
      if (!simple) continue;
      const normSimple = normalizeSanToken(simple);
      const inBook = cleanBook.has(normSimple);
      const nextName = detectOpeningName(parsedMoves.concat([normSimple])) || '';

      let matchedPref = '';
      if (prefList.length) {
        if (side === 'w' && parsedMoves.length === 0 && prefFirstMoves.has(normSimple)) {
          matchedPref = prefList[0];
        } else if (nextName) {
          for (let pIdx = 0; pIdx < prefList.length; pIdx++) {
            if (openingPrefMatchesName(prefList[pIdx], nextName)) {
              matchedPref = prefList[pIdx];
              break;
            }
          }
        }
      }

      if (!inBook && !matchedPref) continue;

      const isGambit = isGambitOpeningName(nextName) || isGambitOpeningName(matchedPref);
      // Gambits sacrifice material/eval upfront — give them a realistic budget while still avoiding forced mates
      const allowedDrop = matchedPref
        ? (isGambit ? Math.max(maxDropCp, 240) : Math.max(maxDropCp, 45))
        : (isGambit ? Math.max(maxDropCp, 60) : maxDropCp);
      const drop = topCp - c.cp;
      if (drop > allowedDrop) continue;

      const affinity = getOpeningAffinityScore(style, openingName || nextName, normSimple);
      const prefBoost = matchedPref ? (isGambit ? 260 : 60) : 0;
      const score = c.cp + affinity * 12 + prefBoost;
      if (!bestPick || score > bestScore) {
        bestPick = {
          cand: c,
          bookSan: normSimple,
          preferred: Boolean(matchedPref),
          isGambit,
          openingName: nextName || matchedPref || openingName
        };
        bestScore = score;
      }
    }
    return bestPick;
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
    mate: '#FFD60A',
    premove: '#64D2FF'
  };

  function sanitizeArrowColors(raw) {
    const out = {
      primary: DEFAULT_ARROW_COLORS.primary,
      alt: DEFAULT_ARROW_COLORS.alt,
      maxBest: DEFAULT_ARROW_COLORS.maxBest,
      threat: DEFAULT_ARROW_COLORS.threat,
      mate: DEFAULT_ARROW_COLORS.mate,
      premove: DEFAULT_ARROW_COLORS.premove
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
    if (p.isPromotion && p.promo) {
      ng[tr][tf] = pc === pc.toUpperCase() ? p.promo.toUpperCase() : p.promo.toLowerCase();
    } else {
      ng[tr][tf] = pc;
    }
    return ng;
  }

  /**
   * Returns true ONLY if sideToMove has strictly 1 legal move on grid
   * (no alternate king escape, block, or capture).
   */
  function countLegalMoves(grid, sideToMove, cap = 2, opts) {
    if (!grid) return 0;
    const isW = sideToMove === 'w';
    const epSq = (opts && typeof opts.epSquare === 'string' && /^[a-h][36]$/i.test(opts.epSquare))
      ? opts.epSquare.toLowerCase()
      : null;
    const epFile = epSq ? FILES[epSq[0]] : -1;
    const epRankIdx = epSq ? (8 - parseInt(epSq[1], 10)) : -1;
    const castling = (opts && opts.castling) ? opts.castling : null;
    let count = 0;
    const tryMove = (fr, ff, tr, tf, isEp) => {
      const target = grid[tr][tf];
      if (target && ((target === target.toUpperCase()) === isW)) return false;
      const ng = cloneGrid(grid);
      ng[tr][tf] = ng[fr][ff];
      ng[fr][ff] = null;
      if (isEp) ng[fr][tf] = null;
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
              if (nf >= 0 && nf < 8) {
                if (grid[nr][nf] && ((grid[nr][nf] === grid[nr][nf].toUpperCase()) !== isW)) {
                  if (tryMove(r, f, nr, nf)) return count;
                } else if (epSq && nr === epRankIdx && nf === epFile && !grid[nr][nf]) {
                  if (tryMove(r, f, nr, nf, true)) return count;
                }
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
          if (castling && f === 4 && r === (isW ? 7 : 0) && !isKingInCheck(grid, sideToMove)) {
            const opp = isW ? 'b' : 'w';
            const canK = isW ? castling.K : castling.k;
            const canQ = isW ? castling.Q : castling.q;
            if (canK && !grid[r][5] && !grid[r][6] && !isSquareAttacked(grid, r, 5, opp) && !isSquareAttacked(grid, r, 6, opp)) {
              if (tryMove(r, 4, r, 6)) return count;
            }
            if (canQ && !grid[r][3] && !grid[r][2] && !grid[r][1] && !isSquareAttacked(grid, r, 3, opp) && !isSquareAttacked(grid, r, 2, opp)) {
              if (tryMove(r, 4, r, 2)) return count;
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

  function nextEpSquareAfterUci(prevGrid, uci) {
    const p = parseUciMove(uci);
    if (!p || !prevGrid) return null;
    const fr = 7 - p.fromRank;
    const ff = p.fromFile;
    const pc = prevGrid[fr] && prevGrid[fr][ff];
    if (pc && pc.toLowerCase() === 'p' && Math.abs(p.toRank - p.fromRank) === 2) {
      const midRank = ((p.fromRank + p.toRank) / 2) + 1;
      return `${FILE_CHARS[ff]}${midRank}`;
    }
    return null;
  }

  function getForcedMatePremoveSteps(grid, pvLine, playerColor, sideToMove, opts) {
    if (!grid || !Array.isArray(pvLine) || pvLine.length < 2) return [];
    const oppColor = playerColor === 'w' ? 'b' : 'w';
    const turn = sideToMove || playerColor;
    let cur = cloneGrid(grid);
    let epSquare = (opts && opts.epSquare) ? opts.epSquare : null;
    let castling = (opts && opts.castling) ? { ...opts.castling } : null;
    const steps = [];

    const stepApply = (g, uci) => {
      epSquare = nextEpSquareAfterUci(g, uci);
      if (castling) {
        const p = parseUciMove(uci);
        if (p) {
          const pc = g[7 - p.fromRank] && g[7 - p.fromRank][p.fromFile];
          if (pc === 'K') { castling.K = false; castling.Q = false; }
          else if (pc === 'k') { castling.k = false; castling.q = false; }
          if (p.from === 'h1' || p.to === 'h1') castling.K = false;
          if (p.from === 'a1' || p.to === 'a1') castling.Q = false;
          if (p.from === 'h8' || p.to === 'h8') castling.k = false;
          if (p.from === 'a8' || p.to === 'a8') castling.q = false;
        }
      }
      return applyUciToGrid(g, uci);
    };

    // Opponent to move: only emit forced premoves if opponent has strictly 1 legal reply right now
    if (turn !== playerColor) {
      if (countLegalMoves(cur, oppColor, 2, { epSquare, castling }) !== 1) return [];
      cur = stepApply(cur, pvLine[0]);
      if (!cur) return [];
      steps.push(pvLine[1]);
      const rest = pvLine.slice(1);
      for (let i = 0; i + 2 < rest.length && steps.length < 4; i += 2) {
        cur = stepApply(cur, rest[i]);
        if (!cur) break;
        if (countLegalMoves(cur, oppColor, 2, { epSquare, castling }) !== 1) break;
        cur = stepApply(cur, rest[i + 1]);
        if (!cur) break;
        steps.push(rest[i + 2]);
      }
      return steps;
    }

    if (pvLine.length < 3) return [];
    for (let i = 0; i + 2 < pvLine.length && steps.length < 4; i += 2) {
      cur = stepApply(cur, pvLine[i]);
      if (!cur) break;
      // Only treat the follow-up as a forced premove if opponent has STRICTLY 1 legal move
      if (countLegalMoves(cur, oppColor, 2, { epSquare, castling }) !== 1) break;
      cur = stepApply(cur, pvLine[i + 1]);
      if (!cur) break;
      steps.push(pvLine[i + 2]);
    }
    return steps;
  }

  /**
   * Non-forced conditional premove suggestion based on Stockfish's expected PV line.
   * On player turn: simulates pvLine[0] -> pvLine[1] and returns pvLine[2] if owned by playerColor.
   * On opponent turn: simulates pvLine[0] (expected threat) and returns pvLine[1] if owned by playerColor.
   */
  function getSuggestedPremoveMove(grid, pvLine, playerColor, sideToMove) {
    if (!grid || !Array.isArray(pvLine) || pvLine.length < 2) return null;
    const turn = sideToMove || playerColor;
    if (turn === playerColor) {
      if (pvLine.length < 3) return null;
      const g1 = applyUciToGrid(grid, pvLine[0]);
      if (!g1) return null;
      const g2 = applyUciToGrid(g1, pvLine[1]);
      if (!g2) return null;
      const mv = String(pvLine[2] || '').toLowerCase();
      return isMoveOwnedBySide(g2, mv, playerColor) ? mv : null;
    }
    const g1 = applyUciToGrid(grid, pvLine[0]);
    if (!g1) return null;
    const mv = String(pvLine[1] || '').toLowerCase();
    return isMoveOwnedBySide(g1, mv, playerColor) ? mv : null;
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
    if (e >= 2600) return 40;
    if (e >= 2200) return 65;
    if (e >= 1800) return 95;
    if (e >= 1400) return 130;
    return 170;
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
    VERSION: '4.1.4',
    START_PLACEMENT,
    PROMO_META,
    PERSONALITIES,
    getAllOpeningsCatalog,
    isGambitOpeningName,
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
    uciToSimpleSan,
    pickBookVerifiedCandidate,
    isMoveOwnedBySide,
    computeAltArrowOpacity,
    DEFAULT_ARROW_COLORS,
    sanitizeArrowColors,
    sanitizeSitePrefs,
    applyUciToGrid,
    countLegalMoves,
    getForcedMatePremoveSteps,
    getSuggestedPremoveMove,
    rollEloInRange,
    getPersonalityMaxGapCp
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.EvalPulseCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
