import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (f) => readFileSync(new URL(`../app/src/main/assets/${f}`, import.meta.url), 'utf8');
const PIECES = { P: 'wp', N: 'wn', B: 'wb', R: 'wr', Q: 'wq', K: 'wk', p: 'bp', n: 'bn', b: 'bb', r: 'br', q: 'bq', k: 'bk' };
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

const windows = [];
after(() => windows.forEach((w) => w.close()));
function boot(url, placement = START) {
  const dom = new JSDOM('<!doctype html><body><wc-chess-board class="board"></wc-chess-board></body>', { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, calls = [];
  windows.push(w);
  w.NativeStockfish = {
    engineAvailable: () => w.__engineUp !== false, analyze: (...a) => calls.push(['analyze', ...a]), stop: () => calls.push(['stop']),
    setOption: () => {}, setPendingPgn: (p) => calls.push(['setPendingPgn', p]), restartEngine: () => calls.push(['restartEngine']), opening: (k) => (k.startsWith('rnbqkbnr/pppppppp/8/8/4P3') ? 'B00\tKing\'s Pawn Game' : ''), openAnalysis: () => calls.push(['openAnalysis']),
  };
  setBoard(w, placement);
  w.eval(read('chess-core.js')); w.eval(read('overlay.js'));
  return { w, calls, doc: w.document };
}
function setBoard(w, placement, highlight) {
  const b = w.document.querySelector('wc-chess-board'); b.textContent = '';
  placement.split('/').forEach((row, ri) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) { f += +ch; continue; }
    const d = w.document.createElement('div'); d.className = `piece ${PIECES[ch]} square-${f + 1}${8 - ri}`; b.appendChild(d); f++; } });
  if (highlight) { const h = w.document.createElement('div'); h.className = `highlight square-${'abcdefgh'.indexOf(highlight[0]) + 1}${highlight[1]}`; b.appendChild(h); }
}
const tick = (ms = 400) => new Promise((r) => setTimeout(r, ms));
const info = (w, line) => w.onNativeSfLine(line);

test('starting analysis on a bot game sends the exact start FEN', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  assert.deepEqual(calls.find((c) => c[0] === 'analyze'), ['analyze', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 16, 2, 3200]);
});

test('engine output is shown from White\'s point of view with SAN lines and a bar', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  info(w, 'info depth 14 multipv 1 score cp 35 nodes 5000 nps 900000 pv e2e4 e7e5 g1f3');
  info(w, 'info depth 14 multipv 2 score cp 20 nps 900000 pv d2d4 d7d5');
  await tick(60);
  assert.equal(doc.querySelector('#ep-ev').textContent, '+0.35');
  assert.match(doc.querySelector('#ep-lines').textContent, /1\. e4 e5 2\. Nf3/);
  assert.ok(parseFloat(doc.querySelector('#ep-barfill').style.width) > 50);
  assert.ok(doc.getElementById('ep-arrows'), 'best-move arrow is drawn on the board');
});

test('a move on the board produces a new FEN with correct en passant, side and counters', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  setBoard(w, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4'); await tick(500);
  const last = calls.filter((c) => c[0] === 'analyze').pop();
  assert.equal(last[1], 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
  assert.match(doc.querySelector('#ep-open').textContent, /King's Pawn Game/);
});

test('black-to-move scores are flipped to White\'s point of view', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  setBoard(w, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4'); await tick(500);
  info(w, 'info depth 12 multipv 1 score cp 40 pv e7e5'); await tick(60);
  assert.equal(doc.querySelector('#ep-ev').textContent, '-0.40');
});

test('checkmate is reported without asking the engine', async () => {
  const mate = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR';
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  const before = calls.filter((c) => c[0] === 'analyze').length;
  setBoard(w, mate, 'h4'); await tick(500);
  assert.equal(calls.filter((c) => c[0] === "analyze").length, before); // no new engine request for a mated position
  assert.equal(doc.querySelector('#ep-ev').textContent, '0–1');
});

test('live analysis does not start on human games', async () => {
  for (const url of ['https://www.chess.com/play/online', 'https://www.chess.com/game/live/123456', 'https://www.chess.com/play']) {
    const { calls, doc } = boot(url);
    assert.equal(doc.querySelector('#ep-start').disabled, true, url);
    doc.querySelector('#ep-start').click(); await tick(300);
    assert.equal(calls.filter((c) => c[0] === 'analyze').length, 0, url);
  }
});

test('analysis stops when the page changes to a human game', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/analysis');
  doc.querySelector('#ep-start').click(); await tick();
  assert.ok(calls.some((c) => c[0] === 'analyze'));
  w.history.pushState({}, '', '/game/live/987'); await tick(1000);
  assert.ok(calls.filter((c) => c[0] === 'stop').length >= 1);
  assert.equal(doc.querySelector('#ep-start').textContent, 'Start analysis');
});

test('stale engine lines after Stop are ignored', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  doc.querySelector('#ep-start').click(); await tick(100);
  info(w, 'info depth 30 multipv 1 score cp 900 pv e2e4'); await tick(60);
  assert.notEqual(doc.querySelector('#ep-ev').textContent, '+9.00');
});

test('settings persist and the Lichess/autoplay/personality features are gone', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  const d = doc.querySelector('#ep-depth'); d.value = '20'; d.dispatchEvent(new w.Event('change'));
  assert.equal(JSON.parse(w.localStorage.getItem('evalpulse_v3')).depth, 20);
  const html = doc.body.innerHTML.toLowerCase();
  for (const word of ['lichess', 'autoplay', 'personality', 'panic', 'tal', 'fischer']) assert.ok(!new RegExp(`\\b${word}\\b`).test(html.replace(/<[^>]+>/g, ' ')), word);
});

test('Elo slider re-runs the analysis at that strength and shows the chosen move', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  const elo = doc.querySelector('#ep-elo'); elo.value = '2100'; elo.dispatchEvent(new w.Event('input')); elo.dispatchEvent(new w.Event('change')); await tick(50);
  const last = calls.filter((c) => c[0] === 'analyze').pop();
  assert.equal(last[4], 2100);
  info(w, 'info depth 14 multipv 1 score cp 30 pv e2e4 e7e5'); info(w, 'bestmove g1f3 ponder d7d5'); await tick(60);
  assert.match(doc.querySelector('#ep-lines').textContent, /≈2100.*Nf3/);
  assert.equal(JSON.parse(w.localStorage.getItem('evalpulse_v3')).elo, 2100);
});

test('fast play: two plies between observations still gives the exact FEN and the right side to move', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  setBoard(w, 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR', 'd5'); await tick(60); // 1.e4 d5 seen as one update
  const last = calls.filter((c) => c[0] === 'analyze').pop();
  assert.equal(last[1], 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2');
  assert.match(doc.querySelector('#ep-sub').textContent, /White to move/);
});

test('no timers delay a board update: the engine is asked immediately', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  const n = calls.filter((c) => c[0] === 'analyze').length;
  setBoard(w, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4'); await tick(25); // far below the old 150-260 ms debounce
  assert.equal(calls.filter((c) => c[0] === 'analyze').length, n + 1);
});

test('a capture mid-animation (two pieces on one square) is ignored until the board settles', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  const n = calls.filter((c) => c[0] === 'analyze').length;
  setBoard(w, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4');
  const dup = w.document.createElement('div'); dup.className = 'piece bp square-54'; w.document.querySelector('wc-chess-board').appendChild(dup); await tick(40);
  assert.equal(calls.filter((c) => c[0] === 'analyze').length, n);
});

const arrowLines = (doc) => [...doc.querySelectorAll('#ep-arrows line')].map((l) => ({ stroke: l.getAttribute('stroke'), dash: l.getAttribute('stroke-dasharray'), x1: l.getAttribute('x1') }));

test('arrows belong to their owner: my move cyan solid, the opponent\'s red dashed (my turn)', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  info(w, 'info depth 14 multipv 1 score cp 30 pv e2e4 e7e5'); await tick(60);
  const a = arrowLines(doc);
  assert.equal(a.length, 2);
  assert.ok(a.some((l) => l.stroke === '#22d3ee' && !l.dash), 'my arrow is cyan and solid');
  assert.ok(a.some((l) => l.stroke === '#fb7185' && l.dash), 'opponent arrow is red and dashed');
});

test('on the opponent\'s turn the first arrow is the OPPONENT\'s (red) and my answer is cyan, not the other way round', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  setBoard(w, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4'); await tick(60); // black (opponent) to move, I am White
  info(w, 'info depth 14 multipv 1 score cp -30 pv e7e5 g1f3'); await tick(60);
  const svg = doc.getElementById('ep-arrows'); assert.ok(svg);
  const lines = [...svg.querySelectorAll('line')];
  // drawn bottom-to-top: the thin (second) arrow first, the thick primary arrow last
  assert.equal(lines.at(-1).getAttribute('stroke'), '#fb7185', 'primary arrow (black e7e5) is the opponent\'s');
  assert.equal(lines[0].getAttribute('stroke'), '#22d3ee', 'follow-up (white Nf3) is mine');
});

test('playing Black (board flipped) swaps ownership and mirrors coordinates; flipping mid-analysis redraws', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  info(w, 'info depth 14 multipv 1 score cp 30 pv e2e4 e7e5'); await tick(60);
  const before = arrowLines(doc); assert.equal(before.length, 2);
  w.document.querySelector('wc-chess-board').classList.add('flipped'); await tick(450);
  const after = arrowLines(doc);
  assert.equal(after.length, 2, 'arrows survive an orientation change');
  assert.notDeepEqual(after.map((l) => l.x1), before.map((l) => l.x1), 'coordinates are mirrored');
  const primary = after.at(-1); assert.equal(primary.stroke, '#fb7185', 'white\'s e2e4 is the opponent\'s when I am Black');
});

test('arrows come back if Chess.com re-renders the board and drops them', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  info(w, 'info depth 14 multipv 1 score cp 30 pv e2e4 e7e5'); await tick(60);
  doc.getElementById('ep-arrows').remove(); await tick(450);
  assert.ok(doc.getElementById('ep-arrows'));
});

test('move quality: a blunder is graded from the change in win chance', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  info(w, 'info depth 14 multipv 1 score cp 30 pv e2e4'); info(w, 'bestmove e2e4'); await tick(30);
  setBoard(w, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4'); await tick(30);
  info(w, 'info depth 14 multipv 1 score cp 900 pv e7e5'); info(w, 'bestmove e7e5'); await tick(60); // +9 for Black after White's move
  const badge = doc.querySelector('#ep-badge');
  assert.equal(badge.hidden, false); assert.match(badge.textContent, /e4.*blunder/); assert.ok(badge.classList.contains('blunder'));
});

test('move quality: a sound move is graded best/good and the history sparkline appears', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  info(w, 'info depth 14 multipv 1 score cp 30 pv e2e4'); info(w, 'bestmove e2e4'); await tick(30);
  setBoard(w, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4'); await tick(30);
  info(w, 'info depth 14 multipv 1 score cp -28 pv e7e5'); info(w, 'bestmove e7e5'); await tick(60);
  assert.match(doc.querySelector('#ep-badge').textContent, /e4: (best|good)/);
  assert.equal(doc.querySelector('#ep-spark').hidden, false);
});

test('no move-quality badge when the previous position was never evaluated (very fast play)', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  setBoard(w, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4'); await tick(30); // moved before any evaluation finished
  info(w, 'info depth 14 multipv 1 score cp -28 pv e7e5'); info(w, 'bestmove e7e5'); await tick(60);
  assert.equal(doc.querySelector('#ep-badge').hidden, true);
});

test('compact mode toggles, persists and keeps the evaluation visible', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  const root = doc.querySelector('.ep'); assert.equal(root.dataset.mode, 'full');
  doc.querySelector('#ep-mode').click(); assert.equal(root.dataset.mode, 'mini');
  assert.equal(JSON.parse(w.localStorage.getItem('evalpulse_v3')).mini, true);
  doc.querySelector('#ep-start').click(); await tick();
  info(w, 'info depth 14 multipv 1 score cp 35 pv e2e4 e7e5'); await tick(60);
  assert.equal(doc.querySelector('#ep-mini-ev').textContent, '+0.35');
  assert.equal(doc.querySelector('#ep-mini-mv').textContent, 'e4');
});

test('light theme and win-chance display', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer');
  const th = doc.querySelector('#ep-theme'); th.value = 'light'; th.dispatchEvent(new w.Event('change'));
  assert.ok(doc.querySelector('.ep').classList.contains('light'));
  th.value = 'dark'; th.dispatchEvent(new w.Event('change')); assert.ok(!doc.querySelector('.ep').classList.contains('light'));
  doc.querySelector('#ep-start').click(); await tick();
  info(w, 'info depth 14 multipv 1 score cp 35 pv e2e4'); await tick(60);
  const u = doc.querySelector('#ep-unit'); u.value = 'win'; u.dispatchEvent(new w.Event('change'));
  assert.match(doc.querySelector('#ep-ev').textContent, /^5\d%$/);
  info(w, 'info depth 15 multipv 1 score mate 3 pv d1h5'); await tick(60);
  assert.equal(doc.querySelector('#ep-ev').textContent, '+M3', 'mate scores stay as mate in either unit');
});

test('Elo preset chips set the strength, mark themselves pressed and re-run the analysis', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  [...doc.querySelectorAll('.ep-chip')].find((c) => c.textContent === '2000').click(); await tick(30);
  const chip = [...doc.querySelectorAll('.ep-chip')].find((c) => c.textContent === '2000'); // chips are redrawn on selection
  assert.equal(chip.getAttribute('aria-pressed'), 'true');
  assert.equal(calls.filter((c) => c[0] === 'analyze').pop()[4], 2000);
  assert.equal(doc.querySelector('#ep-elo').value, '2000');
  assert.equal(JSON.parse(w.localStorage.getItem('evalpulse_v3')).elo, 2000);
});

test('moves tab records the game with move quality and exports PGN to the offline board', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  info(w, 'info depth 14 multipv 1 score cp 30 pv e2e4'); info(w, 'bestmove e2e4'); await tick(30);
  setBoard(w, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4'); await tick(30);
  info(w, 'info depth 14 multipv 1 score cp -28 pv e7e5'); info(w, 'bestmove e7e5'); await tick(60);
  assert.match(doc.querySelector('#ep-mvs').textContent, /1\. e4/);
  assert.ok(doc.querySelector('.ep-mv.best, .ep-mv.good'), 'the move is coloured by its quality');
  assert.equal(doc.querySelector('#ep-review').disabled, false);
  doc.querySelector('#ep-review').click();
  const pgn = calls.find((c) => c[0] === 'setPendingPgn')[1];
  assert.match(pgn, /1\. e4/); assert.ok(calls.some((c) => c[0] === 'openAnalysis'));
  assert.ok(pgn.indexOf('setPendingPgn') < 0 && calls.findIndex((c) => c[0] === 'setPendingPgn') < calls.findIndex((c) => c[0] === 'openAnalysis'), 'PGN is handed over before navigating');
});

test('moves recorded across two quick plies are all in the PGN, in order', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  setBoard(w, 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR', 'd5'); await tick(40);
  doc.querySelector('#ep-review').click();
  assert.match(calls.find((c) => c[0] === 'setPendingPgn')[1], /1\. e4 d5/);
});

test('Copy PGN uses the clipboard and reports the result', async () => {
  const { w, doc } = boot('https://www.chess.com/play/computer'); let copied = '';
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async (t) => { copied = t; } }, configurable: true });
  doc.querySelector('#ep-start').click(); await tick();
  setBoard(w, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4'); await tick(40);
  doc.querySelector('#ep-copy').click(); await tick(30);
  assert.match(copied, /1\. e4/); assert.equal(doc.querySelector('#ep-copy').textContent, 'Copied ✓');
});

test('engine failure shows a recovery button that restarts the engine', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  w.__engineUp = false; const u = doc.querySelector('#ep-unit'); u.dispatchEvent(new w.Event('change'));
  const b = doc.querySelector('#ep-restart'); assert.ok(b); assert.equal(doc.querySelector('#ep-start').disabled, true);
  b.click(); assert.ok(calls.some((c) => c[0] === 'restartEngine'));
});

test('rapid, interleaved moves never leave the HUD analysing the wrong side', async () => {
  const { w, calls, doc } = boot('https://www.chess.com/play/computer');
  doc.querySelector('#ep-start').click(); await tick();
  const seq = [['rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'e4'], ['rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR', 'e5'], ['rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R', 'f3'], ['r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R', 'c6']];
  for (const [p, h] of seq) setBoard(w, p, h); // all four plies land in one burst
  await tick(40);
  const last = calls.filter((c) => c[0] === 'analyze').pop();
  assert.ok(last[1].startsWith('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -'), last[1]); // 4 plies in one burst exceed the 2-ply inference: side, castling and placement stay right, clocks reset
});
