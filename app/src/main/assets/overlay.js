(function () {
  'use strict';
  if (window.__evalPulseChessComV3) return;
  window.__evalPulseChessComV3 = true;

  const STORAGE_KEY = 'evalpulse_chesscom_v3';
  const saved = (() => {
    try {
      const current = localStorage.getItem(STORAGE_KEY);
      if (current) return JSON.parse(current);
      const legacy = JSON.parse(localStorage.getItem('evalpulse_v25_cfg') || '{}');
      return {
        elo: legacy.isMaxElo ? 3200 : legacy.elo,
        depth: legacy.depth,
        threads: legacy.threads,
        hash: legacy.hash,
        showThreat: legacy.showThreat
      };
    } catch (_) { return {}; }
  })();
  const state = {
    running: false,
    elo: Math.max(800, Math.min(3200, Number(saved.elo) || 1600)),
    depth: Math.max(1, Math.min(30, Number(saved.depth) || 14)),
    threads: [1, 2, 4].includes(Number(saved.threads)) ? Number(saved.threads) : 2,
    hash: [16, 32, 64, 128].includes(Number(saved.hash)) ? Number(saved.hash) : 32,
    showThreat: saved.showThreat !== false,
    currentSide: 'w',
    playerColor: 'w',
    lastPlacement: '',
    epSquare: '-',
    halfMove: 0,
    fullMove: 1,
    castling: { K: true, Q: true, k: true, q: true },
    previousGrid: null,
    pv: {},
    latestDepth: 0,
    latestNodes: 0,
    observer: null,
    debounce: null,
    analysisTimer: null,
    primary: null,
    threat: null
  };

  const save = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({
      elo: state.elo, depth: state.depth, threads: state.threads,
      hash: state.hash, showThreat: state.showThreat
    })); } catch (_) {}
  };

  const style = document.createElement('style');
  style.textContent = [
    ':root{--ep-bg:#101827;--ep-panel:#172235;--ep-line:#29384d;--ep-text:#edf4fc;--ep-muted:#9aabc0;--ep-accent:#52d6c7;--ep-blue:#69b8ff;--ep-red:#ff788b}',
    '#evalpulse-hud{position:fixed;z-index:2147483000;left:14px;bottom:14px;width:min(370px,calc(100vw - 28px));max-height:min(78vh,640px);overflow:auto;background:rgba(13,22,36,.97);color:var(--ep-text);border:1px solid #30445c;border-radius:16px;box-shadow:0 18px 54px #0009;font:13px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}',
    '#evalpulse-hud *{box-sizing:border-box}#evalpulse-hud button,#evalpulse-hud input,#evalpulse-hud select{font:inherit}',
    '.ep-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--ep-line);cursor:move;touch-action:none}',
    '.ep-brand{font-weight:850;letter-spacing:-.35px;font-size:15px}.ep-brand span{color:var(--ep-accent)}.ep-head-actions{display:flex;gap:6px}',
    '.ep-iconbtn,.ep-tab,.ep-button{border:1px solid var(--ep-line);background:#1a2940;color:var(--ep-text);border-radius:9px;padding:7px 10px;cursor:pointer}',
    '.ep-iconbtn{width:32px;height:30px;padding:0;font-size:17px;color:var(--ep-muted)}.ep-tabs{display:flex;gap:5px;padding:10px 12px 0}',
    '.ep-tab{flex:1;font-size:11px;color:var(--ep-muted);padding:7px 4px}.ep-tab[aria-selected=true]{background:#20374a;color:var(--ep-accent);border-color:#386276}',
    '.ep-body{padding:12px}.ep-pane[hidden]{display:none}.ep-primary{width:100%;padding:11px;border:0;border-radius:10px;background:linear-gradient(110deg,#56d9c5,#70b9ff);color:#0b1723;font-weight:800;cursor:pointer}',
    '.ep-primary.stop{background:#8c3446;color:white}.ep-status{display:flex;align-items:center;gap:7px;color:var(--ep-muted);font-size:11px;margin:9px 1px 12px}.ep-dot{width:7px;height:7px;border-radius:50%;background:#7b8ca2}.ep-dot.live{background:#4fe0b6;box-shadow:0 0 0 4px #4fe0b622}',
    '.ep-eval{display:grid;grid-template-columns:8px 1fr;gap:10px;align-items:stretch;background:var(--ep-panel);border:1px solid var(--ep-line);border-radius:12px;padding:10px}',
    '.ep-bar{position:relative;min-height:75px;border-radius:5px;background:linear-gradient(to top,#1b2738 50%,#eef3f8 50%);overflow:hidden}.ep-bar-fill{position:absolute;bottom:0;left:0;right:0;height:50%;background:#f1f5f9;transition:height .25s ease}',
    '.ep-eval-main{display:flex;justify-content:space-between;align-items:center;gap:8px}.ep-score{font:800 24px/1.1 ui-monospace,SFMono-Regular,monospace;color:var(--ep-accent)}.ep-move{font:700 14px ui-monospace,monospace;color:var(--ep-blue);margin-top:7px}.ep-sub{color:var(--ep-muted);font-size:11px;margin-top:3px;overflow-wrap:anywhere}',
    '.ep-field{background:var(--ep-panel);border:1px solid var(--ep-line);border-radius:10px;padding:10px;margin-top:9px}.ep-field-head{display:flex;justify-content:space-between;gap:8px;color:var(--ep-muted);font-size:11px;margin-bottom:7px}.ep-field-head strong{color:var(--ep-text);font-variant-numeric:tabular-nums}',
    '#evalpulse-hud input[type=range]{width:100%;accent-color:var(--ep-accent)}.ep-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.ep-select{width:100%;background:#101a2a;color:var(--ep-text);border:1px solid var(--ep-line);border-radius:8px;padding:8px}',
    '.ep-row{display:flex;align-items:center;justify-content:space-between;gap:10px;color:var(--ep-muted);font-size:12px}.ep-row input{accent-color:var(--ep-accent)}.ep-button{font-size:11px;padding:8px 10px}.ep-note{color:var(--ep-muted);font-size:11px;line-height:1.5;margin:8px 0 0}',
    '.ep-warning{background:#352a22;border:1px solid #76563b;color:#f3c99c;padding:10px;border-radius:10px;font-size:11px;line-height:1.5;margin-bottom:10px}',
    '.ep-foot{padding:9px 12px;border-top:1px solid var(--ep-line);font-size:10px;color:#8293a8;text-align:center}',
    '#evalpulse-reopen{position:fixed;z-index:2147483000;left:14px;bottom:14px;border:1px solid #3c6574;border-radius:22px;padding:10px 14px;background:#101827;color:#72e4d4;font:700 12px system-ui;display:none;box-shadow:0 8px 24px #0008}',
    '@media(max-width:480px){#evalpulse-hud{left:8px;bottom:8px;width:calc(100vw - 16px);max-height:72vh}.ep-tabs{gap:4px}.ep-tab{font-size:10px}}',
    '@media(prefers-reduced-motion:reduce){#evalpulse-hud *{transition:none!important}}'
  ].join('');
  document.head.appendChild(style);

  const hud = document.createElement('section');
  hud.id = 'evalpulse-hud';
  hud.setAttribute('aria-label', 'EvalPulse chess analysis');
  hud.innerHTML = [
    '<header class="ep-head" id="ep-drag"><div class="ep-brand">Eval<span>Pulse</span></div><div class="ep-head-actions"><button class="ep-iconbtn" id="ep-min" aria-label="Minimize analysis panel" title="Minimize">−</button></div></header>',
    '<nav class="ep-tabs" aria-label="Analysis sections"><button class="ep-tab" data-pane="analysis" aria-selected="true">Analysis</button><button class="ep-tab" data-pane="settings" aria-selected="false">Settings</button><button class="ep-tab" data-pane="about" aria-selected="false">About</button></nav>',
    '<div class="ep-body">',
    '<div class="ep-pane" id="ep-analysis">',
    '<div class="ep-warning" id="ep-context-warning" hidden>Engine assistance is disabled on human-versus-human game pages. Use EvalPulse for Chess.com analysis boards, post-game study, or computer opponents.</div>',
    '<button class="ep-primary" id="ep-start">Start analysis</button>',
    '<div class="ep-status"><span class="ep-dot" id="ep-dot"></span><span id="ep-status">Ready · Waiting for a supported board</span></div>',
    '<div class="ep-eval"><div class="ep-bar"><div class="ep-bar-fill" id="ep-bar-fill"></div></div><div><div class="ep-eval-main"><span class="ep-score" id="ep-score">—</span><span class="ep-sub" id="ep-depth">No search yet</span></div><div class="ep-move" id="ep-move">Best line will appear here</div><div class="ep-sub" id="ep-detail">Evaluation is reported from White’s perspective.</div></div></div>',
    '<div class="ep-row" style="margin-top:10px"><span>Position snapshot</span><button class="ep-button" id="ep-copyfen">Copy FEN</button></div>',
    '</div>',
    '<div class="ep-pane" id="ep-settings" hidden>',
    '<div class="ep-field"><div class="ep-field-head"><label for="ep-elo">Elo limit</label><strong id="ep-elo-value">1600</strong></div><input id="ep-elo" type="range" min="800" max="3200" step="100" value="' + state.elo + '"><p class="ep-note">3200 disables the Elo limit and uses full engine strength.</p></div>',
    '<div class="ep-field"><div class="ep-field-head"><label for="ep-depth">Search depth</label><strong id="ep-depth-value">' + state.depth + '</strong></div><input id="ep-depth" type="range" min="1" max="30" step="1" value="' + state.depth + '"></div>',
    '<div class="ep-grid"><div class="ep-field"><label class="ep-field-head" for="ep-threads">Threads</label><select class="ep-select" id="ep-threads"><option value="1">1 thread</option><option value="2">2 threads</option><option value="4">4 threads</option></select></div><div class="ep-field"><label class="ep-field-head" for="ep-hash">Hash memory</label><select class="ep-select" id="ep-hash"><option value="16">16 MB</option><option value="32">32 MB</option><option value="64">64 MB</option><option value="128">128 MB</option></select></div></div>',
    '<div class="ep-field"><label class="ep-row"><span>Show principal-variation arrow</span><input type="checkbox" id="ep-threat" checked></label></div>',
    '</div>',
    '<div class="ep-pane" id="ep-about" hidden><p class="ep-note">EvalPulse is a local Stockfish 19 analysis companion for Chess.com analysis boards and computer games. It does not automate moves, simulate human behavior, or provide engine assistance in human-versus-human games.</p><p class="ep-note">Analysis runs on this device. FEN snapshots are reconstructed from visible board state; castling, en-passant, and move counters may be incomplete when the page does not expose move history.</p></div>',
    '</div><footer class="ep-foot">Local analysis · Stockfish 19 · Chess.com</footer>'
  ].join('');
  document.body.appendChild(hud);

  const reopen = document.createElement('button');
  reopen.id = 'evalpulse-reopen';
  reopen.textContent = 'EvalPulse';
  reopen.type = 'button';
  document.body.appendChild(reopen);

  const $ = id => document.getElementById(id);
  const supportedContext = () => {
    const path = location.pathname.toLowerCase();
    return path.startsWith('/analysis') || path.startsWith('/play/computer') ||
      path.startsWith('/game/computer') || path.startsWith('/computer');
  };
  const boardElement = () => document.querySelector('wc-chess-board');
  const setStatus = (message, active) => {
    $('ep-status').textContent = message;
    $('ep-dot').classList.toggle('live', Boolean(active));
  };
  const updateScoreBar = cp => {
    const normalized = Math.max(-1000, Math.min(1000, cp));
    const whitePercent = 100 / (1 + Math.exp(-normalized / 220));
    $('ep-bar-fill').style.height = whitePercent + '%';
  };
  const placement = grid => grid.map(row => {
    let out = '', empty = 0;
    for (const piece of row) {
      if (piece) { if (empty) out += empty; empty = 0; out += piece; }
      else empty++;
    }
    if (empty) out += empty;
    return out;
  }).join('/');

  function normalizeSquare(value) {
    if (/^[a-h][1-8]$/.test(value)) return value;
    if (/^[1-8][1-8]$/.test(value)) return 'abcdefgh'[Number(value[0]) - 1] + value[1];
    return '';
  }

  function readBoard() {
    const board = boardElement();
    if (!board || board.querySelector('.dragging')) return null;
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    let whiteKings = 0, blackKings = 0, count = 0;
    for (const piece of board.querySelectorAll('.piece, piece')) {
      let color = '', kind = '', square = '';
      for (const cls of piece.classList) {
        if (/^[wb][prnbqk]$/i.test(cls)) { color = cls[0].toLowerCase(); kind = cls[1].toLowerCase(); }
        if (cls.startsWith('square-')) square = normalizeSquare(cls.slice(7));
      }
      if (!kind) {
        color = piece.classList.contains('white') ? 'w' : (piece.classList.contains('black') ? 'b' : '');
        for (const cls of piece.classList) if (/^[prnbqk]$/i.test(cls)) kind = cls.toLowerCase();
      }
      if (!square) {
        const match = (piece.getAttribute('style') || '').match(/translate\(([\d.]+)px,\s*([\d.]+)px\)/);
        if (match) {
          const size = board.clientWidth / 8;
          let file = Math.round(Number(match[1]) / size);
          let rank = Math.round(Number(match[2]) / size);
          if (board.classList.contains('flipped')) { file = 7 - file; rank = 7 - rank; }
          square = 'abcdefgh'[file] + (8 - rank);
        }
      }
      if (!color || !kind || !/^[a-h][1-8]$/.test(square)) continue;
      const file = square.charCodeAt(0) - 97, rank = Number(square[1]) - 1;
      const symbol = color === 'w' ? kind.toUpperCase() : kind;
      grid[7 - rank][file] = symbol;
      if (symbol === 'K') whiteKings++;
      if (symbol === 'k') blackKings++;
      count++;
    }
    return whiteKings === 1 && blackKings === 1 && count >= 2 ? grid : null;
  }

  function inferSide(grid, fallback) {
    const board = boardElement();
    if (board) {
      for (const node of board.querySelectorAll('.highlight, .selected')) {
        const cls = Array.from(node.classList).find(value => value.startsWith('square-'));
        if (!cls) continue;
        const sq = normalizeSquare(cls.slice(7));
        if (!sq) continue;
        const piece = grid[7 - Number(sq[1])][sq.charCodeAt(0) - 97];
        if (piece) return piece === piece.toUpperCase() ? 'b' : 'w';
      }
    }
    if (placement(grid) === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR') return 'w';
    return fallback;
  }

  function updateMoveMetadata(before, after, mover) {
    const changes = [];
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      if (before[row][col] !== after[row][col]) changes.push({ row, col, from: before[row][col], to: after[row][col] });
    }
    const sources = changes.filter(x => x.from && !changes.some(y => y.to === x.from && y.row === x.row && y.col === x.col));
    const moved = sources.length ? sources[0].from : null;
    const capture = changes.some(x => x.from && x.to && x.from.toLowerCase() !== x.to.toLowerCase());
    if (moved && moved.toLowerCase() === 'p' || capture) state.halfMove = 0;
    else state.halfMove++;
    if (mover === 'b') state.fullMove++;
    state.epSquare = '-';
    const source = changes.find(x => x.from && (!x.to || x.from.toLowerCase() !== x.to.toLowerCase()));
    const dest = changes.find(x => x.to && (!x.from || x.from.toLowerCase() !== x.to.toLowerCase()));
    if (source && dest && moved && moved.toLowerCase() === 'p' && Math.abs(source.row - dest.row) === 2) {
      const file = 'abcdefgh'[source.col];
      const rank = String(8 - (source.row + dest.row) / 2);
      state.epSquare = file + rank;
    }
    for (const item of changes) {
      const square = 'abcdefgh'[item.col] + String(8 - item.row);
      if (item.from === 'K') { state.castling.K = false; state.castling.Q = false; }
      if (item.from === 'k') { state.castling.k = false; state.castling.q = false; }
      if (item.from === 'R' && square === 'h1') state.castling.K = false;
      if (item.from === 'R' && square === 'a1') state.castling.Q = false;
      if (item.from === 'r' && square === 'h8') state.castling.k = false;
      if (item.from === 'r' && square === 'a8') state.castling.q = false;
      if (item.to === 'R' && square === 'h1') state.castling.K = false;
      if (item.to === 'R' && square === 'a1') state.castling.Q = false;
      if (item.to === 'r' && square === 'h8') state.castling.k = false;
      if (item.to === 'r' && square === 'a8') state.castling.q = false;
    }
  }

  function makeFen(grid) {
    if (grid[7][4] !== 'K') { state.castling.K = false; state.castling.Q = false; }
    if (grid[7][7] !== 'R') state.castling.K = false;
    if (grid[7][0] !== 'R') state.castling.Q = false;
    if (grid[0][4] !== 'k') { state.castling.k = false; state.castling.q = false; }
    if (grid[0][7] !== 'r') state.castling.k = false;
    if (grid[0][0] !== 'r') state.castling.q = false;
    const rights = ['K', 'Q', 'k', 'q'].filter(key => state.castling[key]).join('') || '-';
    return placement(grid) + ' ' + state.currentSide + ' ' + rights + ' ' + state.epSquare + ' ' + state.halfMove + ' ' + state.fullMove;
  }

  function drawArrow(move) {
    document.getElementById('ep-arrow-svg')?.remove();
    state.primary = move;
    if (!move || !state.showThreat) return;
    const board = boardElement();
    if (!board) return;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.id = 'ep-arrow-svg';
    svg.setAttribute('viewBox', '0 0 800 800');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:103';
    const marker = document.createElementNS(ns, 'marker');
    marker.setAttribute('id', 'ep-arrow-head');
    marker.setAttribute('markerWidth', '5'); marker.setAttribute('markerHeight', '5');
    marker.setAttribute('refX', '3'); marker.setAttribute('refY', '2.5'); marker.setAttribute('orient', 'auto');
    const head = document.createElementNS(ns, 'path');
    head.setAttribute('d', 'M0 0 L5 2.5 L0 5 Z'); head.setAttribute('fill', '#52d6c7');
    marker.appendChild(head);
    const defs = document.createElementNS(ns, 'defs'); defs.appendChild(marker); svg.appendChild(defs);
    let fx = move.charCodeAt(0) - 96, fy = Number(move[1]), tx = move.charCodeAt(2) - 96, ty = Number(move[3]);
    if (board.classList.contains('flipped')) { fx = 9 - fx; fy = 9 - fy; tx = 9 - tx; ty = 9 - ty; }
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', String((fx - .5) * 100)); line.setAttribute('y1', String((8.5 - fy) * 100));
    line.setAttribute('x2', String((tx - .5) * 100)); line.setAttribute('y2', String((8.5 - ty) * 100));
    line.setAttribute('stroke', '#52d6c7'); line.setAttribute('stroke-width', '13');
    line.setAttribute('stroke-linecap', 'round'); line.setAttribute('marker-end', 'url(#ep-arrow-head)');
    svg.appendChild(line); board.appendChild(svg);
  }

  function renderEvaluation(candidate, depth, nodes) {
    const whiteCp = state.currentSide === 'b' ? -candidate.cp : candidate.cp;
    const whiteMate = state.currentSide === 'b' && candidate.mate !== null ? -candidate.mate : candidate.mate;
    const score = candidate.mate !== null ? (whiteMate > 0 ? '+' : '−') + 'M' + Math.abs(whiteMate) :
      (whiteCp > 0 ? '+' : '') + (whiteCp / 100).toFixed(1);
    $('ep-score').textContent = score;
    $('ep-depth').textContent = 'Depth ' + depth + (nodes ? ' · ' + Number(nodes).toLocaleString() + ' nodes' : '');
    $('ep-move').textContent = candidate.move.slice(0, 2) + ' → ' + candidate.move.slice(2, 4) + (candidate.move.length === 5 ? '=' + candidate.move[4].toUpperCase() : '');
    $('ep-detail').textContent = candidate.mate !== null ? 'Mate score · White perspective' : 'White-perspective evaluation';
    updateScoreBar(candidate.mate !== null ? Math.sign(whiteCp) * 1000 : whiteCp);
    drawArrow(candidate.move);
  }

  window.onNativeSfLine = function (line) {
    if (!state.running || typeof line !== 'string') return;
    if (line.startsWith('info ') && line.includes(' pv ')) {
      const multipv = Number((line.match(/\bmultipv (\d+)/) || [])[1] || 1);
      const pv = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)/);
      const cpMatch = line.match(/\bscore cp (-?\d+)/);
      const mateMatch = line.match(/\bscore mate (-?\d+)/);
      if (pv) {
        state.pv[multipv] = {
          move: pv[1],
          cp: cpMatch ? Number(cpMatch[1]) : (mateMatch ? Math.sign(Number(mateMatch[1])) * 10000 : 0),
          mate: mateMatch ? Number(mateMatch[1]) : null
        };
        state.latestDepth = Number((line.match(/\bdepth (\d+)/) || [])[1] || state.latestDepth);
        state.latestNodes = Number((line.match(/\bnodes (\d+)/) || [])[1] || state.latestNodes);
        renderEvaluation(state.pv[1] || state.pv[multipv], state.latestDepth, state.latestNodes);
      }
    } else if (line.startsWith('bestmove')) {
      const bestMove = line.match(/^bestmove ([a-h][1-8][a-h][1-8][qrbn]?)/);
      if (state.pv[1]) {
        if (bestMove) renderEvaluation({ ...state.pv[1], move: bestMove[1] }, state.latestDepth, state.latestNodes);
        setStatus('Analysis complete · Engine move ready', false);
      } else setStatus('Search complete · No principal variation returned', false);
    }
  };

  function analyzeCurrent(grid) {
    if (!state.running || !supportedContext()) return;
    const fen = makeFen(grid);
    state.pv = {};
    state.latestDepth = 0;
    state.latestNodes = 0;
    setStatus('Stockfish is analyzing the current position…', true);
    try {
      NativeStockfish.analyze(fen, state.elo, state.depth, state.threads, state.hash);
    } catch (_) {
      setStatus('Engine unavailable · Reopen EvalPulse or reload Chess.com', false);
    }
  }

  function startAnalysis() {
    if (!supportedContext()) {
      $('ep-context-warning').hidden = false;
      setStatus('Analysis is limited to study boards and computer games', false);
      return;
    }
    const board = boardElement();
    const grid = readBoard();
    if (!board || !grid) { setStatus('Waiting for a Chess.com board…', false); return; }
    state.running = true;
    state.playerColor = board.classList.contains('flipped') ? 'b' : 'w';
    state.currentSide = inferSide(grid, state.playerColor);
    state.castling = { K: true, Q: true, k: true, q: true };
    state.epSquare = '-'; state.halfMove = 0; state.fullMove = 1;
    state.previousGrid = grid.map(row => row.slice());
    state.lastPlacement = placement(grid);
    $('ep-start').textContent = 'Stop analysis';
    $('ep-start').classList.add('stop');
    setStatus('Connected · Watching Chess.com position changes', true);
    analyzeCurrent(grid);
    state.observer?.disconnect();
    state.observer = new MutationObserver(() => {
      clearTimeout(state.debounce);
      state.debounce = setTimeout(() => {
        const next = readBoard();
        if (!next) return;
        const nextPlacement = placement(next);
        if (nextPlacement === state.lastPlacement) return;
        updateMoveMetadata(state.previousGrid, next, state.currentSide);
        state.currentSide = state.currentSide === 'w' ? 'b' : 'w';
        state.previousGrid = next.map(row => row.slice());
        state.lastPlacement = nextPlacement;
        analyzeCurrent(next);
      }, 150);
    });
    state.observer.observe(board, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  }

  function stopAnalysis() {
    state.running = false;
    clearTimeout(state.debounce);
    clearTimeout(state.analysisTimer);
    state.observer?.disconnect();
    state.observer = null;
    try { NativeStockfish.stop(); } catch (_) {}
    document.getElementById('ep-arrow-svg')?.remove();
    state.primary = null;
    $('ep-start').textContent = 'Start analysis';
    $('ep-start').classList.remove('stop');
    setStatus('Analysis stopped', false);
  }

  $('ep-start').addEventListener('click', () => state.running ? stopAnalysis() : startAnalysis());
  $('ep-min').addEventListener('click', () => { hud.style.display = 'none'; reopen.style.display = 'block'; });
  reopen.addEventListener('click', () => { hud.style.display = ''; reopen.style.display = 'none'; });
  hud.querySelectorAll('.ep-tab').forEach(tab => tab.addEventListener('click', () => {
    hud.querySelectorAll('.ep-tab').forEach(button => button.setAttribute('aria-selected', String(button === tab)));
    ['analysis', 'settings', 'about'].forEach(name => { $('ep-' + name).hidden = name !== tab.dataset.pane; });
  }));
  function queueSettingsAnalysis() {
    clearTimeout(state.analysisTimer);
    state.analysisTimer = setTimeout(() => {
      const grid = readBoard();
      if (state.running && grid) analyzeCurrent(grid);
    }, 220);
  }
  $('ep-elo').addEventListener('input', event => {
    state.elo = Number(event.target.value);
    $('ep-elo-value').textContent = state.elo === 3200 ? 'Max' : String(state.elo);
    save();
    if (state.running) queueSettingsAnalysis();
  });
  $('ep-depth').addEventListener('input', event => {
    state.depth = Number(event.target.value);
    $('ep-depth-value').textContent = String(state.depth);
    save();
    if (state.running) queueSettingsAnalysis();
  });
  $('ep-threads').value = String(state.threads);
  $('ep-hash').value = String(state.hash);
  $('ep-threat').checked = state.showThreat;
  $('ep-threads').addEventListener('change', event => { state.threads = Number(event.target.value); save(); if (state.running) queueSettingsAnalysis(); });
  $('ep-hash').addEventListener('change', event => { state.hash = Number(event.target.value); save(); if (state.running) queueSettingsAnalysis(); });
  $('ep-threat').addEventListener('change', event => { state.showThreat = event.target.checked; save(); if (!state.showThreat) document.getElementById('ep-arrow-svg')?.remove(); else if (state.primary) drawArrow(state.primary); });

  $('ep-copyfen').addEventListener('click', async () => {
    const grid = readBoard();
    if (!grid) { setStatus('No readable board position to export', false); return; }
    const fen = makeFen(grid);
    try {
      await navigator.clipboard.writeText(fen);
      setStatus('FEN snapshot copied', false);
    } catch (_) {
      const input = document.createElement('textarea');
      input.value = fen; document.body.appendChild(input); input.select();
      const copied = document.execCommand('copy'); input.remove();
      setStatus(copied ? 'FEN snapshot copied' : 'Clipboard unavailable', false);
    }
  });

  const drag = { active: false };
  const header = $('ep-drag');
  header.addEventListener('pointerdown', event => {
    if (event.target.closest('button')) return;
    const rect = hud.getBoundingClientRect();
    drag.active = true; drag.x = event.clientX; drag.y = event.clientY; drag.left = rect.left; drag.top = rect.top;
    hud.style.left = rect.left + 'px'; hud.style.top = rect.top + 'px'; hud.style.right = 'auto'; hud.style.bottom = 'auto';
    header.setPointerCapture?.(event.pointerId);
  });
  header.addEventListener('pointermove', event => {
    if (!drag.active) return;
    const left = Math.max(4, Math.min(innerWidth - hud.offsetWidth - 4, drag.left + event.clientX - drag.x));
    const top = Math.max(4, Math.min(innerHeight - hud.offsetHeight - 4, drag.top + event.clientY - drag.y));
    hud.style.left = left + 'px'; hud.style.top = top + 'px';
  });
  header.addEventListener('pointerup', () => { drag.active = false; });
  header.addEventListener('pointercancel', () => { drag.active = false; });

  let previousContext = supportedContext();
  function syncPageContext() {
    const allowed = supportedContext();
    if (allowed === previousContext) return;
    previousContext = allowed;
    if (!allowed && state.running) stopAnalysis();
    $('ep-context-warning').hidden = allowed;
    $('ep-start').disabled = !allowed;
    $('ep-start').style.opacity = allowed ? '1' : '.55';
    setStatus(allowed ? 'Ready · Start analysis when the board is loaded' : 'Human-game pages are not supported for engine assistance', false);
  }
  syncPageContext();
  window.addEventListener('popstate', syncPageContext);
  window.setInterval(syncPageContext, 900);
})();
