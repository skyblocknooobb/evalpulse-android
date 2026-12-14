(function () {
  'use strict';
  const C = window.EPCore, N = window.NativeStockfish, $ = (id) => document.getElementById(id);
  const GLYPH = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  const LIVE_DEPTH = 16, REVIEW_DEPTH = 12;
  let game = { fens: [C.START_FEN], moves: [] }, ply = 0, flipped = false, mode = 'live', lines = {}, evals = [], losses = [], reviewIdx = 0, lastInfo = null, elo = 3200, bestMove = null;
  const pos = () => C.parseFen(game.fens[ply]);

  function drawBoard() {
    const p = pos(), svg = $('board'); svg.textContent = '';
    const ns = 'http://www.w3.org/2000/svg', last = ply > 0 ? game.moves[ply - 1].uci : '';
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const file = flipped ? 7 - f : f, rank = flipped ? r : 7 - r, sq = rank * 8 + file, name = C.sqName(sq);
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', f * 10); rect.setAttribute('y', r * 10); rect.setAttribute('width', 10); rect.setAttribute('height', 10);
      const hl = last && (name === last.slice(0, 2) || name === last.slice(2, 4));
      rect.setAttribute('fill', hl ? '#d6c85a' : (file + rank) % 2 ? '#e8d9b8' : '#8aa06b'); svg.appendChild(rect);
      const pc = p.board[sq];
      if (pc) {
        const t = document.createElementNS(ns, 'text');
        t.setAttribute('x', f * 10 + 5); t.setAttribute('y', r * 10 + 8); t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', '9');
        t.setAttribute('fill', pc === pc.toUpperCase() ? '#fff' : '#111'); t.setAttribute('stroke', pc === pc.toUpperCase() ? '#111' : '#fff'); t.setAttribute('stroke-width', '.25');
        t.textContent = GLYPH[pc]; svg.appendChild(t);
      }
    }
    svg.setAttribute('aria-label', 'Position: ' + game.fens[ply]);
  }

  function drawMoves() {
    const box = $('moves'); box.textContent = '';
    const mk = (label, i, cls) => { const b = document.createElement('button'); b.className = 'mv ' + (cls || ''); b.textContent = label; b.setAttribute('role', 'listitem');
      if (i === ply) b.setAttribute('aria-current', 'true'); b.onclick = () => go(i); box.appendChild(b); };
    game.moves.forEach((m, i) => {
      const n = (i % 2 === 0 ? Math.floor(i / 2) + 1 + '. ' : '') + m.san;
      mk(n, i + 1, losses[i] ? 'q-' + losses[i].cls : '');
    });
  }

  function termEval(p) { const s = C.status(p); return s.over ? (s.result === 'draw' ? { cp: 0, mate: null } : { cp: null, mate: s.result === 'white' ? 1 : -1 }) : null; }

  function showEval() {
    const p = pos(), top = lines[1], term = termEval(p);
    const set = (txt, pct, sub) => { $('ev').textContent = txt; $('barfill').style.height = pct + '%'; $('sub').textContent = sub; };
    if (term) { const s = C.status(p); set(s.result === 'draw' ? '½–½' : s.result === 'white' ? '1–0' : '0–1', C.barPercent(term), s.reason); $('lines').textContent = ''; }
    else if (!top) set('…', 50, p.turn === 'w' ? 'White to move' : 'Black to move');
    else { const ws = C.whiteScore(top, p.turn); set(C.formatScore(ws), C.barPercent(ws), `depth ${top.depth} · ${p.turn === 'w' ? 'White' : 'Black'} to move`); }
    if (mode === 'live' && !term) {
      const box = $('lines'); box.textContent = '';
      if (elo < 3200 && bestMove) { const d = document.createElement('div'); d.className = 'l'; const b = document.createElement('b'), s = document.createElement('span');
        b.textContent = '≈' + elo; s.textContent = (C.pvToSan(p, [bestMove], 1)[0] || bestMove) + '  ← a ' + elo + '-rated player\'s choice'; d.append(b, s); box.appendChild(d); }
      for (const i of [1, 2, 3]) { const info = lines[i]; if (!info) continue;
        const d = document.createElement('div'); d.className = 'l'; const b = document.createElement('b'), s = document.createElement('span');
        b.textContent = C.formatScore(C.whiteScore(info, p.turn)); s.textContent = C.pvToSan(p, info.pv, 8).join(' '); d.append(b, s); box.appendChild(d); }
    }
  }

  function analyzeCurrent() {
    lines = {}; bestMove = null; showEval(); N.stop();
    if (!C.status(pos()).over) N.analyze(game.fens[ply], LIVE_DEPTH, 3, elo);
    // opening name for the current position
    const f = game.fens[ply].split(' '); let o = ''; try { o = N.opening(f[0] + ' ' + f[1]) || ''; } catch (e) { /* optional */ }
    $('open').textContent = o ? o.replace('\t', ' · ') : '';
  }

  function go(i) {
    if (mode === 'review') return;
    ply = Math.max(0, Math.min(game.moves.length, i)); drawBoard(); drawMoves(); analyzeCurrent();
  }

  function load() {
    const text = $('input').value.trim(); $('err').textContent = '';
    if (!text) return;
    if (C.isValidFen(text)) { game = { fens: [C.toFen(C.parseFen(text))], moves: [] }; }
    else {
      const r = C.parsePgn(text);
      if (r.error && !r.moves.length) { $('err').textContent = r.error; return; }
      if (r.error) $('err').textContent = r.error + ' (showing moves up to that point)';
      game = { fens: [r.startFen].concat(r.moves.map((m) => m.fen)), moves: r.moves };
    }
    resetReview(); ply = 0; go(0);
  }

  function resetReview() { evals = []; losses = []; $('graph').hidden = true; $('sum').hidden = true; $('prog').textContent = ''; }

  /* ---- game review: analyse every position once, then classify by win-chance loss ---- */
  function startReview() {
    if (mode === 'review') { mode = 'live'; N.stop(); $('review').textContent = 'Review game'; $('prog').textContent = 'Review cancelled'; go(ply); return; }
    if (!game.moves.length) { $('err').textContent = 'Load a PGN with moves to review it.'; return; }
    resetReview(); mode = 'review'; $('review').textContent = 'Cancel review'; reviewIdx = 0; lines = {}; showEval(); $('lines').textContent = ''; next();
  }
  function next() {
    if (reviewIdx >= game.fens.length) return finishReview();
    const p = C.parseFen(game.fens[reviewIdx]), term = termEval(p);
    $('prog').textContent = `Analysing position ${reviewIdx + 1} of ${game.fens.length}…`; lastInfo = null;
    if (term) { evals[reviewIdx++] = term; return next(); }
    N.analyze(game.fens[reviewIdx], REVIEW_DEPTH, 1, 3200);
  }
  function finishReview() {
    mode = 'live'; $('review').textContent = 'Review game'; $('prog').textContent = 'Review complete';
    const counts = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
    losses = game.moves.map((m, i) => {
      const white = i % 2 === 0, a = C.winPercent(evals[i]), b = C.winPercent(evals[i + 1]);
      const loss = Math.max(0, white ? a - b : b - a), cls = C.classifyLoss(loss); counts[cls]++; return { loss, cls };
    });
    $('sum').hidden = false; $('sum').textContent = '';
    for (const k of ['best', 'good', 'inaccuracy', 'mistake', 'blunder']) { if (k === 'good') continue; const d = document.createElement('div'); const b = document.createElement('b'); b.textContent = counts[k] + (k === 'best' ? counts.good : 0); d.append(b, document.createTextNode(k === 'best' ? 'best/good' : k)); $('sum').appendChild(d); }
    const g = $('graph'); g.hidden = false; const n = evals.length - 1 || 1;
    const pts = evals.map((e, i) => `${(i / n) * 200},${60 - (C.winPercent(e) / 100) * 60}`).join(' ');
    g.innerHTML = `<line x1="0" y1="30" x2="200" y2="30" stroke="#475569" stroke-width=".5"/><polyline fill="none" stroke="#22d3ee" stroke-width="1.5" points="${pts}"/>`;
    drawMoves(); go(ply);
  }

  window.onNativeSfLine = function (line) {
    if (line.startsWith('bestmove')) {
      if (mode === 'live') { const m = line.split(' ')[1]; bestMove = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m || '') ? m : null; showEval(); }
      if (mode === 'review' && lastInfo) { const turn = C.parseFen(game.fens[reviewIdx]).turn; evals[reviewIdx] = C.whiteScore(lastInfo, turn); reviewIdx++; next(); }
      return;
    }
    const info = C.parseInfo(line); if (!info || info.bound) return;
    if (mode === 'review') { if (info.multipv === 1) lastInfo = info; return; }
    lines[info.multipv] = info; showEval();
  };

  const eloLabel = () => { $('eloval').textContent = elo >= 3200 ? 'Max (full strength)' : '≈ ' + elo + ' Elo'; };
  $('elo').value = elo; eloLabel();
  $('elo').oninput = (e) => { elo = Math.max(800, Math.min(3200, parseInt(e.target.value, 10) || 3200)); eloLabel(); };
  $('elo').onchange = () => { if (mode === 'live') analyzeCurrent(); };
  $('load').onclick = load;
  $('start').onclick = () => { $('input').value = ''; game = { fens: [C.START_FEN], moves: [] }; resetReview(); ply = 0; $('err').textContent = ''; go(0); };
  $('flip').onclick = () => { flipped = !flipped; drawBoard(); };
  $('first').onclick = () => go(0); $('prev').onclick = () => go(ply - 1); $('next').onclick = () => go(ply + 1); $('last').onclick = () => go(game.moves.length);
  $('review').onclick = startReview; $('back').onclick = () => N.openChessCom();
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'ArrowLeft') go(ply - 1); else if (e.key === 'ArrowRight') go(ply + 1); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(game.moves.length);
  });
  if (!N.engineAvailable()) $('err').textContent = 'The Stockfish engine is not available on this device.';
  let handedOver = '';
  try { handedOver = (N.takePendingPgn && N.takePendingPgn()) || ''; } catch (e) { /* older shell without hand-over */ }
  if (handedOver) { $('input').value = handedOver; load(); go(game.moves.length); }
  else { drawBoard(); drawMoves(); analyzeCurrent(); }
})();
