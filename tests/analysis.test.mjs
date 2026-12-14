import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (f) => readFileSync(new URL(`../app/src/main/assets/${f}`, import.meta.url), 'utf8');
const windows = []; after(() => windows.forEach((w) => w.close()));
const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));

// A scripted engine: evaluates every position with `evalFor(fen)` (white-POV centipawns) and answers asynchronously.
function boot({ pgn = '', evalFor = () => 0 } = {}) {
  const html = read('analysis.html').replace(/<script src="[^"]+"><\/script>/g, '');
  const dom = new JSDOM(html, { url: 'file:///android_asset/analysis.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, calls = []; windows.push(w);
  w.NativeStockfish = {
    engineAvailable: () => true, stop: () => calls.push(['stop']), opening: () => '', openChessCom: () => calls.push(['openChessCom']),
    takePendingPgn: () => { const p = pgn; pgn = ''; return p; },
    analyze: (fen, depth, mpv, elo) => {
      calls.push(['analyze', fen, depth, mpv, elo]);
      const turn = fen.split(' ')[1], cp = evalFor(fen) * (turn === 'w' ? 1 : -1);
      setTimeout(() => { w.onNativeSfLine(`info depth ${depth} multipv 1 score cp ${cp} nps 100000 pv e2e4`); w.onNativeSfLine('bestmove e2e4'); }, 0);
    },
  };
  w.eval(read('chess-core.js')); w.eval(read('analysis.js'));
  return { w, calls, doc: w.document };
}

test('a game handed over from the live HUD is loaded and shown at its last position', async () => {
  const { doc, calls } = boot({ pgn: '[Event "x"]\n\n1. e4 e5 2. Nf3 *' });
  await tick();
  assert.equal(doc.querySelectorAll('#moves .mv').length, 3);
  assert.equal(doc.querySelector('#moves .mv[aria-current=true]').textContent, '2. Nf3');
  assert.equal(calls.filter((c) => c[0] === 'analyze').pop()[1].split(' ')[0], 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R');
});

test('bad PGN reports the exact offending move and does not crash', async () => {
  const { doc } = boot();
  doc.querySelector('#input').value = '1. e4 e5 2. Qxh7'; doc.querySelector('#load').click(); await tick();
  assert.match(doc.querySelector('#err').textContent, /Qxh7/);
});

test('navigation buttons and keyboard step through positions without leaving the range', async () => {
  const { w, doc } = boot({ pgn: '1. e4 e5 2. Nf3 *' }); await tick();
  doc.querySelector('#first').click(); assert.equal(doc.querySelector('#moves .mv[aria-current=true]'), null);
  for (let i = 0; i < 6; i++) doc.querySelector('#next').click();
  assert.equal(doc.querySelector('#moves .mv[aria-current=true]').textContent, '2. Nf3', 'stops at the last move');
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowLeft' }));
  assert.equal(doc.querySelector('#moves .mv[aria-current=true]').textContent, 'e5');
  for (let i = 0; i < 6; i++) doc.querySelector('#prev').click();
  assert.equal(doc.querySelector('#moves .mv[aria-current=true]'), null, 'stops at the start');
});

test('full-game review grades moves by win-chance loss and draws the graph', async () => {
  // White blunders with 2.Nf3 (eval drops from +0.3 to -9), Black's replies stay fine.
  const evalFor = (fen) => (fen.startsWith('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2') ? -900 : 30);
  const { doc, calls } = boot({ pgn: '1. e4 e5 2. Nf3 *', evalFor }); await tick();
  doc.querySelector('#review').click(); await tick(300);
  assert.equal(doc.querySelector('#prog').textContent, 'Review complete');
  assert.equal(doc.querySelector('#sum').hidden, false); assert.equal(doc.querySelector('#graph').hidden, false);
  const classes = [...doc.querySelectorAll('#moves .mv')].map((m) => m.className);
  assert.ok(classes[2].includes('q-blunder'), classes.join('|'));
  assert.ok(!/q-(blunder|mistake|inaccuracy)/.test(classes[0]), 'a sound move is not flagged');
  assert.ok(calls.filter((c) => c[0] === 'analyze' && c[3] === 1 && c[4] === 3200).length >= 4, 'review always runs at full strength, one line');
});

test('Elo slider on the offline board analyses at that strength and shows the chosen move', async () => {
  const { w, doc, calls } = boot(); await tick();
  const e = doc.querySelector('#elo'); e.value = '1600'; e.dispatchEvent(new w.Event('input')); e.dispatchEvent(new w.Event('change')); await tick(30);
  assert.equal(calls.filter((c) => c[0] === 'analyze').pop()[4], 1600);
  assert.match(doc.querySelector('#eloval').textContent, /1600/);
});

test('cancelling a review stops the engine and restores live analysis', async () => {
  const { doc, calls } = boot({ pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *' }); await tick();
  doc.querySelector('#review').click(); doc.querySelector('#review').click(); await tick(100);
  assert.equal(doc.querySelector('#review').textContent, 'Review game');
  assert.ok(calls.some((c) => c[0] === 'stop'));
});
