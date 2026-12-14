/* EvalPulse chess core: pure logic (no DOM, no Android). Works in WebView and Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EPCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const FILES = 'abcdefgh';
  const KN = [[1,2],[2,1],[2,-1],[1,-2],[-1,-2],[-2,-1],[-2,1],[-1,2]];
  const KG = [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
  const DG = [[1,1],[1,-1],[-1,1],[-1,-1]];
  const ST = [[1,0],[-1,0],[0,1],[0,-1]];

  // Board: array of 64, index = rank*8+file, rank 0 = rank 1. Pieces: 'P','n',... or null.
  const sqName = (i) => FILES[i & 7] + ((i >> 3) + 1);
  const sqIndex = (s) => (parseInt(s[1], 10) - 1) * 8 + FILES.indexOf(s[0]);
  const isWhite = (p) => p === p.toUpperCase();

  function parseFen(fen) {
    const parts = String(fen).trim().split(/\s+/);
    if (parts.length < 4) throw new Error('FEN needs at least 4 fields');
    const rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('FEN placement needs 8 ranks');
    const board = new Array(64).fill(null);
    for (let r = 0; r < 8; r++) {
      let f = 0;
      for (const ch of rows[r]) {
        if (/[1-8]/.test(ch)) f += +ch;
        else if (/[pnbrqkPNBRQK]/.test(ch)) { if (f > 7) throw new Error('rank too long'); board[(7 - r) * 8 + f++] = ch; }
        else throw new Error('bad FEN char ' + ch);
      }
      if (f !== 8) throw new Error('rank ' + (8 - r) + ' does not have 8 files');
    }
    const turn = parts[1];
    if (turn !== 'w' && turn !== 'b') throw new Error('bad side to move');
    if (!/^(-|[KQkq]+)$/.test(parts[2])) throw new Error('bad castling field');
    if (!/^(-|[a-h][36])$/.test(parts[3])) throw new Error('bad en passant field');
    const pos = {
      board, turn,
      castling: parts[2] === '-' ? '' : parts[2],
      ep: parts[3] === '-' ? null : sqIndex(parts[3]),
      halfmove: parts[4] !== undefined ? Math.max(0, parseInt(parts[4], 10) || 0) : 0,
      fullmove: parts[5] !== undefined ? Math.max(1, parseInt(parts[5], 10) || 1) : 1,
    };
    const wk = board.filter((p) => p === 'K').length, bk = board.filter((p) => p === 'k').length;
    if (wk !== 1 || bk !== 1) throw new Error('each side needs exactly one king');
    return pos;
  }

  function placementOf(board) {
    let out = [];
    for (let r = 7; r >= 0; r--) {
      let s = '', e = 0;
      for (let f = 0; f < 8; f++) {
        const p = board[r * 8 + f];
        if (p) { if (e) { s += e; e = 0; } s += p; } else e++;
      }
      if (e) s += e;
      out.push(s);
    }
    return out.join('/');
  }

  function toFen(pos) {
    const c = ['K', 'Q', 'k', 'q'].filter((x) => pos.castling.includes(x)).join('') || '-';
    return `${placementOf(pos.board)} ${pos.turn} ${c} ${pos.ep === null ? '-' : sqName(pos.ep)} ${pos.halfmove} ${pos.fullmove}`;
  }

  function cloneBoard(pos) {
    return { board: pos.board.slice(), turn: pos.turn, castling: pos.castling, ep: pos.ep, halfmove: pos.halfmove, fullmove: pos.fullmove };
  }

  function attacked(board, sq, byWhite) {
    const f = sq & 7, r = sq >> 3;
    const at = (ff, rr) => (ff >= 0 && ff < 8 && rr >= 0 && rr < 8 ? board[rr * 8 + ff] : null);
    const pr = byWhite ? r - 1 : r + 1, pc = byWhite ? 'P' : 'p';
    if (at(f - 1, pr) === pc || at(f + 1, pr) === pc) return true;
    const kn = byWhite ? 'N' : 'n', kg = byWhite ? 'K' : 'k';
    for (const [df, dr] of KN) if (at(f + df, r + dr) === kn) return true;
    for (const [df, dr] of KG) if (at(f + df, r + dr) === kg) return true;
    const sl = (dirs, a, b) => {
      for (const [df, dr] of dirs) {
        let ff = f + df, rr = r + dr;
        while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
          const p = board[rr * 8 + ff];
          if (p) { if (p === a || p === b) return true; break; }
          ff += df; rr += dr;
        }
      }
      return false;
    };
    return sl(DG, byWhite ? 'B' : 'b', byWhite ? 'Q' : 'q') || sl(ST, byWhite ? 'R' : 'r', byWhite ? 'Q' : 'q');
  }

  const kingSq = (board, white) => board.indexOf(white ? 'K' : 'k');
  const inCheck = (pos, white = pos.turn === 'w') => attacked(pos.board, kingSq(pos.board, white), !white);

  // Move: {from,to,piece,capture,promo,ep,castle:'K'|'Q'|null}
  function pseudoMoves(pos) {
    const { board } = pos, white = pos.turn === 'w', out = [];
    for (let i = 0; i < 64; i++) {
      const p = board[i];
      if (!p || isWhite(p) !== white) continue;
      const f = i & 7, r = i >> 3, t = p.toLowerCase();
      const push = (to, extra) => out.push(Object.assign({ from: i, to, piece: p, capture: board[to] || null, promo: null, ep: false, castle: null }, extra));
      if (t === 'p') {
        const dir = white ? 1 : -1, start = white ? 1 : 6, last = white ? 7 : 0, nr = r + dir;
        if (nr < 0 || nr > 7) continue;
        const addP = (to, cap) => {
          if (nr === last) for (const q of 'qrbn') push(to, { promo: q, capture: cap });
          else push(to, { capture: cap });
        };
        if (!board[nr * 8 + f]) {
          addP(nr * 8 + f, null);
          if (r === start && !board[(r + 2 * dir) * 8 + f]) push((r + 2 * dir) * 8 + f);
        }
        for (const df of [-1, 1]) {
          const ff = f + df; if (ff < 0 || ff > 7) continue;
          const to = nr * 8 + ff, tp = board[to];
          if (tp && isWhite(tp) !== white) addP(to, tp);
          else if (pos.ep === to && !tp) push(to, { ep: true, capture: white ? 'p' : 'P' });
        }
      } else if (t === 'n' || t === 'k') {
        for (const [df, dr] of (t === 'n' ? KN : KG)) {
          const ff = f + df, rr = r + dr; if (ff < 0 || ff > 7 || rr < 0 || rr > 7) continue;
          const tp = board[rr * 8 + ff];
          if (!tp || isWhite(tp) !== white) push(rr * 8 + ff);
        }
        if (t === 'k') {
          const hr = white ? 0 : 7, ks = white ? 'K' : 'k', qs = white ? 'Q' : 'q';
          if (i === hr * 8 + 4 && !attacked(board, i, !white)) {
            if (pos.castling.includes(ks) && board[hr * 8 + 7] === (white ? 'R' : 'r') && !board[hr * 8 + 5] && !board[hr * 8 + 6] &&
              !attacked(board, hr * 8 + 5, !white)) push(hr * 8 + 6, { castle: 'K' });
            if (pos.castling.includes(qs) && board[hr * 8] === (white ? 'R' : 'r') && !board[hr * 8 + 1] && !board[hr * 8 + 2] && !board[hr * 8 + 3] &&
              !attacked(board, hr * 8 + 3, !white)) push(hr * 8 + 2, { castle: 'Q' });
          }
        }
      } else {
        const dirs = t === 'b' ? DG : t === 'r' ? ST : DG.concat(ST);
        for (const [df, dr] of dirs) {
          let ff = f + df, rr = r + dr;
          while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
            const tp = board[rr * 8 + ff];
            if (!tp) push(rr * 8 + ff);
            else { if (isWhite(tp) !== white) push(rr * 8 + ff); break; }
            ff += df; rr += dr;
          }
        }
      }
    }
    return out;
  }

  function applyMove(pos, m) {
    const n = cloneBoard(pos), white = pos.turn === 'w', b = n.board;
    b[m.from] = null;
    b[m.to] = m.promo ? (white ? m.promo.toUpperCase() : m.promo) : m.piece;
    if (m.ep) b[m.to + (white ? -8 : 8)] = null;
    if (m.castle) {
      const hr = white ? 0 : 7;
      if (m.castle === 'K') { b[hr * 8 + 5] = b[hr * 8 + 7]; b[hr * 8 + 7] = null; }
      else { b[hr * 8 + 3] = b[hr * 8]; b[hr * 8] = null; }
    }
    let c = n.castling;
    const strip = (s) => { c = c.split('').filter((x) => !s.includes(x)).join(''); };
    if (m.piece === 'K') strip('KQ'); if (m.piece === 'k') strip('kq');
    for (const [sq, ch] of [[0, 'Q'], [7, 'K'], [56, 'q'], [63, 'k']]) if (m.from === sq || m.to === sq) strip(ch);
    n.castling = c;
    n.ep = m.piece.toLowerCase() === 'p' && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) / 2 : null;
    n.halfmove = m.piece.toLowerCase() === 'p' || m.capture ? 0 : pos.halfmove + 1;
    if (!white) n.fullmove = pos.fullmove + 1;
    n.turn = white ? 'b' : 'w';
    return n;
  }

  function legalMoves(pos) {
    const white = pos.turn === 'w';
    return pseudoMoves(pos).filter((m) => !inCheck(applyMove(pos, m), white));
  }

  const uciOf = (m) => sqName(m.from) + sqName(m.to) + (m.promo || '');

  function findMove(pos, uci) {
    if (typeof uci !== 'string' || uci.length < 4) return null;
    let u = uci.toLowerCase();
    return legalMoves(pos).find((m) => uciOf(m) === u) || null;
  }

  function status(pos) {
    const moves = legalMoves(pos);
    if (moves.length) {
      if (pos.halfmove >= 100) return { over: true, result: 'draw', reason: 'fifty-move rule' };
      if (insufficient(pos.board)) return { over: true, result: 'draw', reason: 'insufficient material' };
      return { over: false, check: inCheck(pos), moves: moves.length };
    }
    return inCheck(pos) ? { over: true, result: pos.turn === 'w' ? 'black' : 'white', reason: 'checkmate' } : { over: true, result: 'draw', reason: 'stalemate' };
  }

  function insufficient(board) {
    const ps = board.filter(Boolean).filter((p) => p.toLowerCase() !== 'k');
    if (ps.length === 0) return true;
    if (ps.length === 1 && 'nbNB'.includes(ps[0])) return true;
    return false;
  }

  function toSan(pos, m, moves) {
    if (m.castle) return (m.castle === 'K' ? 'O-O' : 'O-O-O') + suffix(pos, m);
    const t = m.piece.toLowerCase();
    let s = '';
    if (t === 'p') {
      if (m.capture) s += FILES[m.from & 7] + 'x';
      s += sqName(m.to);
      if (m.promo) s += '=' + m.promo.toUpperCase();
    } else {
      s += t.toUpperCase();
      const others = (moves || legalMoves(pos)).filter((o) => o.from !== m.from && o.piece === m.piece && o.to === m.to);
      if (others.length) {
        const sameFile = others.some((o) => (o.from & 7) === (m.from & 7));
        const sameRank = others.some((o) => (o.from >> 3) === (m.from >> 3));
        if (!sameFile) s += FILES[m.from & 7];
        else if (!sameRank) s += (m.from >> 3) + 1;
        else s += sqName(m.from);
      }
      if (m.capture) s += 'x';
      s += sqName(m.to);
    }
    return s + suffix(pos, m);
  }
  function suffix(pos, m) {
    const n = applyMove(pos, m);
    if (!inCheck(n)) return '';
    return legalMoves(n).length ? '+' : '#';
  }

  function parseSan(pos, san) {
    const clean = String(san).replace(/[+#!?]+$/g, '').replace(/0/g, 'O').trim();
    const moves = legalMoves(pos);
    return moves.find((m) => toSan(pos, m, moves).replace(/[+#]+$/, '') === clean) || null;
  }

  // Convert a UCI principal variation to SAN strings, stopping at the first illegal move.
  function pvToSan(pos, ucis, maxPlies) {
    const out = []; let cur = pos;
    for (const u of ucis.slice(0, maxPlies || ucis.length)) {
      const m = findMove(cur, u); if (!m) break;
      const num = cur.turn === 'w' ? cur.fullmove + '.' : (out.length === 0 ? cur.fullmove + '...' : '');
      out.push((num ? num + ' ' : '') + toSan(cur, m)); cur = applyMove(cur, m);
    }
    return out;
  }

  function perft(pos, depth) {
    if (depth === 0) return 1;
    const ms = legalMoves(pos);
    if (depth === 1) return ms.length;
    let n = 0; for (const m of ms) n += perft(applyMove(pos, m), depth - 1); return n;
  }

  /* ---- Position tracking from scraped board placements ---- */
  function placementKey(pos) { return placementOf(pos.board); }

  // Given the previous full position and a newly scraped placement, find the unique legal move that explains it.
  function inferMove(prev, placement) {
    const hits = legalMoves(prev).filter((m) => placementOf(applyMove(prev, m).board) === placement);
    return hits.length === 1 ? hits[0] : null;
  }

  // Explain a new placement with one legal move, or two (when the opponent replied between two observations).
  // Returns the list of moves and the resulting position, or null if no unique explanation exists.
  function inferSequence(prev, placement) {
    const finals = new Map();
    for (const m1 of legalMoves(prev)) {
      const p1 = applyMove(prev, m1);
      if (placementOf(p1.board) === placement) finals.set(toFen(p1), { moves: [m1], pos: p1 });
    }
    if (finals.size === 1) return [...finals.values()][0];
    if (finals.size > 1) return null;
    for (const m1 of legalMoves(prev)) {
      const p1 = applyMove(prev, m1);
      for (const m2 of legalMoves(p1)) {
        const p2 = applyMove(p1, m2);
        if (placementOf(p2.board) === placement) finals.set(toFen(p2), { moves: [m1, m2], pos: p2 });
      }
    }
    return finals.size === 1 ? [...finals.values()][0] : null;
  }

  // Build a position from a bare placement when no history is available (e.g. a jump in an analysis board).
  function positionFromPlacement(placement, turnHint) {
    const probe = parseFen(placement + ' w - - 0 1');
    const b = probe.board;
    let c = '';
    if (b[4] === 'K') { if (b[7] === 'R') c += 'K'; if (b[0] === 'R') c += 'Q'; }
    if (b[60] === 'k') { if (b[63] === 'r') c += 'k'; if (b[56] === 'r') c += 'q'; }
    const pos = { board: b, turn: turnHint === 'b' ? 'b' : 'w', castling: c, ep: null, halfmove: 0, fullmove: 1 };
    // The side that is NOT to move can never be in check; if the hint says so, the hint is wrong.
    if (inCheck(pos, pos.turn !== 'w') && !inCheck(pos, pos.turn === 'w')) pos.turn = pos.turn === 'w' ? 'b' : 'w';
    return pos;
  }

  /* Tracks a game across board updates. update() returns {pos, how, move} or null if placement is unchanged. */
  function createTracker() {
    let cur = null;
    return {
      get position() { return cur; },
      reset() { cur = null; },
      update(placement, turnHint) {
        if (cur && placementOf(cur.board) === placement) return null;
        if (cur) {
          const seq = inferSequence(cur, placement);
          if (seq) { const mv = seq.moves[seq.moves.length - 1]; cur = seq.pos; return { pos: cur, how: seq.moves.length > 1 ? 'moves' : 'move', move: mv, moves: seq.moves }; }
        }
        if (!cur && placement === START_FEN.split(' ')[0]) { cur = parseFen(START_FEN); return { pos: cur, how: 'start', move: null }; }
        cur = positionFromPlacement(placement, turnHint);
        return { pos: cur, how: 'jump', move: null };
      },
    };
  }

  /* ---- UCI parsing & evaluation formatting ---- */
  function parseInfo(line) {
    if (!line.startsWith('info') || !/\bpv\b/.test(line) || !/\bscore\b/.test(line)) return null;
    const num = (re) => { const m = line.match(re); return m ? parseInt(m[1], 10) : null; };
    const pvm = line.match(/\bpv((?:\s+[a-h][1-8][a-h][1-8][qrbn]?)+)/);
    if (!pvm) return null;
    const cp = num(/\bscore cp (-?\d+)/), mate = num(/\bscore mate (-?\d+)/);
    if (cp === null && mate === null) return null;
    return {
      depth: num(/\bdepth (\d+)/) || 0, seldepth: num(/\bseldepth (\d+)/), multipv: num(/\bmultipv (\d+)/) || 1,
      cp, mate, nps: num(/\bnps (\d+)/), nodes: num(/\bnodes (\d+)/),
      bound: /\b(lowerbound|upperbound)\b/.test(line) ? RegExp.$1 : null,
      pv: pvm[1].trim().split(/\s+/),
    };
  }

  // Stockfish scores are from the side to move; convert to White's point of view.
  function whiteScore(info, turn) {
    const s = turn === 'w' ? 1 : -1;
    return { cp: info.cp === null ? null : info.cp * s, mate: info.mate === null ? null : info.mate * s };
  }

  function formatScore(ws) {
    if (ws.mate !== null) return (ws.mate < 0 ? '-' : '+') + 'M' + Math.abs(ws.mate);
    const v = ws.cp / 100;
    return (v > 0 ? '+' : '') + v.toFixed(2);
  }

  // Percent of the bar filled for White (0..100), Lichess-style logistic squashing of centipawns.
  function barPercent(ws) {
    if (ws.mate !== null) return ws.mate > 0 ? 100 : 0;
    return Math.round((50 + 50 * (2 / (1 + Math.exp(-0.00368208 * ws.cp)) - 1)) * 10) / 10;
  }


  /* ---- PGN parsing ---- */
  function parsePgn(text) {
    const headers = {};
    String(text).replace(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm, (_, k, v) => { headers[k] = v.replace(/\\(.)/g, '$1'); return ''; });
    let body = String(text).replace(/^\s*\[.*\]\s*$/gm, ' ').replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
    for (let i = 0; i < 8; i++) body = body.replace(/\([^()]*\)/g, ' '); // nested variations
    body = body.replace(/\$\d+/g, ' ').replace(/\d+\.(\.\.)?/g, ' ');
    const tokens = body.split(/\s+/).filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
    let pos;
    try { pos = parseFen(headers.FEN || START_FEN); } catch (e) { return { headers, error: 'Invalid FEN in PGN header: ' + e.message, moves: [], startFen: null }; }
    const startFen = toFen(pos), moves = [];
    for (const tok of tokens) {
      const m = parseSan(pos, tok);
      if (!m) return { headers, startFen, moves, error: `Could not read move "${tok}" after ${moves.length} plies` };
      const san = toSan(pos, m); pos = applyMove(pos, m);
      moves.push({ san, uci: uciOf(m), fen: toFen(pos) });
    }
    return { headers, startFen, moves, error: null };
  }

  // Build PGN text. sans: array of SAN strings; startFen: standard start is omitted from headers.
  function toPgn(startFen, sans, headers) {
    const h = Object.assign({ Event: 'EvalPulse game', Site: 'chess.com', Result: '*' }, headers || {});
    if (startFen && startFen.split(' ').slice(0, 4).join(' ') !== START_FEN.split(' ').slice(0, 4).join(' ')) { h.SetUp = '1'; h.FEN = startFen; }
    const tags = Object.keys(h).map((k) => `[${k} "${String(h[k]).replace(/(["\\])/g, '\\$1')}"]`).join('\n');
    let turn = startFen ? parseFen(startFen).turn : 'w', num = startFen ? parseFen(startFen).fullmove : 1, text = '';
    sans.forEach((san, i) => {
      if (turn === 'w') text += `${num}. `; else if (i === 0) text += `${num}... `;
      text += san + ' '; if (turn === 'b') num++; turn = turn === 'w' ? 'b' : 'w';
    });
    return `${tags}\n\n${text}${h.Result}`.trim() + '\n';
  }

  /* ---- Win-chance and move classification (Lichess-style thresholds on engine evaluation swings) ---- */
  function winPercent(ws) {
    if (ws.mate !== null) return ws.mate > 0 ? 100 : 0;
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * ws.cp)) - 1);
  }
  function classifyLoss(lossPct) {
    if (lossPct >= 30) return 'blunder';
    if (lossPct >= 20) return 'mistake';
    if (lossPct >= 10) return 'inaccuracy';
    if (lossPct >= 2) return 'good';
    return 'best';
  }

  /* ---- Which Chess.com pages may use live analysis ---- */
  const ANALYSIS_PATHS = [/^\/play\/computer(\/|$)/, /^\/analysis(\/|$)/, /^\/practice(\/|$)/, /^\/explorer(\/|$)/];
  function contextFor(urlString) {
    let u;
    try { u = new URL(urlString); } catch (e) { return { allowed: false, kind: 'unknown', label: 'Not a Chess.com page' }; }
    if (!/(^|\.)chess\.com$/.test(u.hostname)) return { allowed: false, kind: 'external', label: 'Not a Chess.com page' };
    const p = u.pathname;
    if (/^\/play\/computer(\/|$)/.test(p)) return { allowed: true, kind: 'bot', label: 'Bot game' };
    if (/^\/analysis(\/|$)/.test(p) || /^\/explorer(\/|$)/.test(p)) return { allowed: true, kind: 'analysis', label: 'Analysis board' };
    if (/^\/practice(\/|$)/.test(p)) return { allowed: true, kind: 'practice', label: 'Practice' };
    if (/^\/(game|play|live|daily)(\/|$)/.test(p) || /^\/(puzzles)(\/|$)/.test(p)) {
      return { allowed: false, kind: 'restricted', label: 'Live analysis is paused here: it is only available on bot games, the analysis board and practice.' };
    }
    return { allowed: false, kind: 'other', label: 'Open a bot game or the analysis board to start.' };
  }

  // Validate a FEN received from untrusted JS before it is sent to the engine (also mirrored in Kotlin).
  function isValidFen(fen) {
    try { parseFen(fen); return /^[\w\/ \-]+$/.test(fen) && fen.length < 100; } catch (e) { return false; }
  }

  return {
    START_FEN, parseFen, toFen, legalMoves, applyMove, findMove, uciOf, status, inCheck, toSan, parseSan, pvToSan, perft,
    placementOf, inferMove, inferSequence, positionFromPlacement, createTracker, parseInfo, whiteScore, formatScore, barPercent,
    contextFor, ANALYSIS_PATHS, isValidFen, sqName, sqIndex, parsePgn, toPgn, winPercent, classifyLoss,
  };
});
