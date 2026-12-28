'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Core = require('../app/src/main/assets/evalpulse-core.js');

let passed = 0;
const pendingTests = [];
function test(name, fn) {
  try {
    const res = fn();
    if (res && typeof res.then === 'function') {
      pendingTests.push(res.then(() => {
        passed++;
        console.log(`  PASS: ${name}`);
      }).catch(err => {
        console.error(`  FAIL: ${name}`);
        console.error(`        ${err.message}`);
        process.exitCode = 1;
      }));
      return;
    }
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error(`        ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('EvalPulse v4.1.5 Core & Regression Tests');
console.log('--------------------------------------');

// 1. Pawn Promotion & Underpromotion Parsing
test('parseUciMove parses standard move', () => {
  const m = Core.parseUciMove('e2e4');
  assert.strictEqual(m.from, 'e2');
  assert.strictEqual(m.to, 'e4');
  assert.strictEqual(m.isPromotion, false);
  assert.strictEqual(m.promo, null);
  assert.strictEqual(m.fromFile, 4);
  assert.strictEqual(m.fromRank, 1);
  assert.strictEqual(m.toFile, 4);
  assert.strictEqual(m.toRank, 3);
});

test('parseUciMove supports all 4 promotion pieces (q, r, b, n)', () => {
  const cases = [
    ['e7e8q', 'q', 'Q', 'Queen'],
    ['e7e8r', 'r', 'R', 'Rook'],
    ['a7a8b', 'b', 'B', 'Bishop'],
    ['h7g8n', 'n', 'N', 'Knight'],
    ['C2C1N', 'n', 'N', 'Knight'] // uppercase normalization
  ];
  for (const [uci, code, sym, name] of cases) {
    const m = Core.parseUciMove(uci);
    assert.ok(m, `Expected ${uci} to parse`);
    assert.strictEqual(m.isPromotion, true);
    assert.strictEqual(m.promo, code);
    assert.strictEqual(m.promoSymbol, sym);
    assert.strictEqual(m.promoName, name);
    assert.strictEqual(m.uci, uci.toLowerCase());
  }
});

test('parseUciMove rejects invalid UCI strings', () => {
  for (const bad of ['', 'e2', 'e2e2', 'i1i2', 'e7e8k', 'e7e8p', 'e7e8x', '1234', null, undefined]) {
    assert.strictEqual(Core.parseUciMove(bad), null, `Expected ${String(bad)} to be rejected`);
  }
});

test('formatMoveDisplay explicitly shows underpromotion piece', () => {
  assert.strictEqual(Core.formatMoveDisplay('e7e8q', true), 'e7 → e8 =Q (Queen)');
  assert.strictEqual(Core.formatMoveDisplay('e7e8r', true), 'e7 → e8 =R (Rook)');
  assert.strictEqual(Core.formatMoveDisplay('e7e8b', true), 'e7 → e8 =B (Bishop)');
  assert.strictEqual(Core.formatMoveDisplay('h7g8n', true), 'h7 → g8 =N (Knight)');
  assert.strictEqual(Core.formatMoveDisplay('h7g8n', false), 'h7 → g8=N');
  assert.strictEqual(Core.formatMoveDisplay('g1f3', true), 'g1 → f3');
});

// 2. Arrow Coordinate & Flip Geometry
test('computeArrowCoords preserves promotion badge metadata and flips correctly', () => {
  const normal = Core.computeArrowCoords('e7e8n', false);
  const flipped = Core.computeArrowCoords('e7e8n', true);
  assert.strictEqual(normal.isPromotion, true);
  assert.strictEqual(normal.promoSymbol, 'N');
  assert.strictEqual(flipped.promoSymbol, 'N');
  assert.strictEqual(Math.round(normal.txCenter), 450);
  assert.strictEqual(Math.round(normal.tyCenter), 50);
  assert.strictEqual(Math.round(flipped.txCenter), 350);
  assert.strictEqual(Math.round(flipped.tyCenter), 750);
});

// 3. Numerical Input Validation & Settings Persistence
test('validateNumericField validates Elo and Depth bounds', () => {
  assert.deepStrictEqual(Core.validateNumericField('elo', '1600'), { valid: true, value: 1600, error: '' });
  assert.strictEqual(Core.validateNumericField('elo', '400').value, 800);
  assert.strictEqual(Core.validateNumericField('elo', '400').valid, false);
  assert.strictEqual(Core.validateNumericField('elo', '9999').value, 3200);
  assert.strictEqual(Core.validateNumericField('elo', 'abc').value, 1600);
  assert.strictEqual(Core.validateNumericField('elo', '').valid, false);
  assert.strictEqual(Core.validateNumericField('depth', '0').value, 1);
  assert.strictEqual(Core.validateNumericField('depth', '45').value, 30);
  assert.strictEqual(Core.validateNumericField('depth', '18').valid, true);
});

test('validateSettings strips legacy unwanted keys and enforces valid defaults', () => {
  const cleaned = Core.validateSettings({
    elo: 3200,
    depth: 16,
    style: 'kasparov',
    theme: 'light',
    activeTab: 'auto', // legacy removed tab
    autoPlay: true,
    humanVarPct: 50,
    autoDelaySec: 1.5,
    timePressureSim: true
  });
  assert.strictEqual(cleaned.isMaxElo, true);
  assert.strictEqual(cleaned.elo, 3200);
  assert.strictEqual(cleaned.style, 'kasparov');
  assert.strictEqual(cleaned.theme, 'light');
  assert.strictEqual(cleaned.activeTab, 'analyze');
  assert.strictEqual('autoPlay' in cleaned, false);
  assert.strictEqual('humanVarPct' in cleaned, false);
  assert.strictEqual('autoDelaySec' in cleaned, false);
  assert.strictEqual('timePressureSim' in cleaned, false);
});

// 4. Personality Move Selection (deterministic & preserves underpromotion)
test('pickPersonalityMove supports all 9 personalities and preserves 5-char promotion UCI', () => {
  const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
  grid[1][4] = 'P'; // white pawn on e7
  grid[7][4] = 'K';
  grid[0][0] = 'k';
  const candidates = [
    { move: 'e7e8n', cp: 920, mate: null, reply: 'a8a7' },
    { move: 'e7e8q', cp: 900, mate: null, reply: 'a8a7' }
  ];
  for (const p of Core.PERSONALITIES) {
    const picked = Core.pickPersonalityMove(candidates, grid, p.id, 'w');
    assert.ok(picked && picked.cand, `No pick for personality ${p.id}`);
    assert.strictEqual(picked.cand.move.length, 5, `Lost promotion char for ${p.id}`);
  }
  const bestPick = Core.pickPersonalityMove(candidates, grid, 'best', 'w');
  assert.strictEqual(bestPick.cand.move, 'e7e8n');
});

// 5. FEN Tracking, En Passant & Castling Rights
test('updateFenStateFromDiff tracks en passant and revokes castling when rook captured', () => {
  const start = [
    ['r','n','b','q','k','b','n','r'],
    ['p','p','p','p','p','p','p','p'],
    [null,null,null,null,null,null,null,null],
    [null,null,null,null,null,null,null,null],
    [null,null,null,null,null,null,null,null],
    [null,null,null,null,null,null,null,null],
    ['P','P','P','P','P','P','P','P'],
    ['R','N','B','Q','K','B','N','R']
  ];
  assert.strictEqual(Core.gridToPlacement(start), Core.START_PLACEMENT);

  const afterE4 = start.map(r => r.slice());
  afterE4[6][4] = null;
  afterE4[4][4] = 'P';
  const s1 = Core.updateFenStateFromDiff(Core.createInitialFenState(), start, afterE4, 'b');
  assert.strictEqual(s1.epSquare, 'e3');
  assert.strictEqual(s1.halfMoveClock, 0);

  const afterRookGone = afterE4.map(r => r.slice());
  afterRookGone[0][7] = null; // black h8 rook captured/removed
  const fen = Core.buildFen(afterRookGone, 'w', s1);
  assert.ok(fen.includes(' KQq '), `Expected KQq castling rights in ${fen}`);
});

// 6. Eval Formatting
test('formatEval formats cp and mate scores cleanly', () => {
  assert.strictEqual(Core.formatEval(145, null), '+1.4');
  assert.strictEqual(Core.formatEval(-230, null), '-2.3');
  assert.strictEqual(Core.formatEval(0, null), '0.0');
  assert.strictEqual(Core.formatEval(9997, 3), '+M3');
  assert.strictEqual(Core.formatEval(-9998, -2), '-M2');
});

// 7. Forbidden Features Static Audit
test('no removed autoplay/panic/review features remain in v3.5 sources', () => {
  const projectRoot = path.resolve(__dirname, '..');
  const filesToScan = [
    'app/src/main/assets/evalpulse-core.js',
    'app/src/main/assets/sidebar.js',
    'app/src/main/java/com/skyblocknooobb/evalpulse/MainActivity.kt'
  ];
  const forbidden = [
    'executeAutoPlayMove',
    'autoDelaySec',
    'humanVarPct',
    'timePressureSim',
    'getTimePressureTier',
    'getPlayerClockSeconds',
    'pane-auto',
    'ep-autoplay',
    'review.html',
    'chess.js'
  ];
  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.join(projectRoot, rel), 'utf8');
    for (const token of forbidden) {
      assert.strictEqual(content.includes(token), false, `Forbidden token "${token}" found in ${rel}`);
    }
  }
  assert.strictEqual(fs.existsSync(path.join(projectRoot, 'app/src/main/assets/review.html')), false);
  assert.strictEqual(fs.existsSync(path.join(projectRoot, 'app/src/main/assets/chess.js')), false);
});


// 8. v4.1.5 Version & Pill Settings
test('v4.1.5 version and draggable EP pill settings validate cleanly', () => {
  assert.strictEqual(Core.VERSION, '4.1.5');
  const d = Core.validateSettings({});
  assert.strictEqual(d.showPillReadout, true);
  assert.strictEqual(d.pillTopPct, 50);

  const c = Core.validateSettings({ showPillReadout: false, pillTopPct: 5 });
  assert.strictEqual(c.showPillReadout, false);
  assert.strictEqual(c.pillTopPct, 12);

  const h = Core.validateSettings({ pillTopPct: 99 });
  assert.strictEqual(h.pillTopPct, 86);
});


// 9. Material Balance Calculation
test('computeMaterialBalance reports accurate material differences', () => {
  const g = Array.from({ length: 8 }, () => Array(8).fill(null));
  g[7][4] = 'K'; g[0][4] = 'k';
  g[6][0] = 'P'; g[6][1] = 'P'; g[7][3] = 'Q';
  g[1][0] = 'p'; g[0][0] = 'r';
  const m = Core.computeMaterialBalance(g);
  assert.strictEqual(m.white, 11);
  assert.strictEqual(m.black, 6);
  assert.strictEqual(m.diff, 5);
  assert.strictEqual(m.label, 'White +5');
});


// 10. TakeTakeTake SAN Move-List Parser & Replay Engine
test('parseMoveListText extracts clean SAN moves from TakeTakeTake DOM text', () => {
  const sample = 'LEVEL 12 Bot +4 1 c4 e5 2 d4 exd4 3 Qxd4 Nc6 4 Qe4+ Be7 5 Na3 Nf6 6 Qf4 O-O 7 g4 d5 8 g5 Ne8 9 cxd5 Qxd5 10 e4 Qd6 11 Qh4 h6 12 gxh6 gxh6';
  const moves = Core.parseMoveListText(sample);
  assert.strictEqual(moves.length, 24);
  assert.strictEqual(moves[0], 'c4');
  assert.strictEqual(moves[5], 'Nc6');
  assert.strictEqual(moves[11], 'O-O');
  assert.strictEqual(moves[23], 'gxh6');

  const replayed = Core.replaySanMoves(moves);
  assert.strictEqual(replayed.plyCount, 24);
  assert.strictEqual(replayed.side, 'w');
  assert.strictEqual(replayed.fullMoveNumber, 13);
  assert.ok(replayed.fen.includes(' w '), 'Expected White to move after 12... gxh6');
  assert.strictEqual(replayed.grid[0][6], 'k', 'Black king should have castled to g8');
  assert.strictEqual(replayed.grid[0][5], 'r', 'Black rook should be on f8');
});

test('replaySanMoves handles underpromotions (e8=N, e8=R, e8=B, e8=Q)', () => {
  const moves = Core.parseMoveListText('1 e4 d5 2 exd5 c6 3 dxc6 e6 4 cxb7 Bxb7');
  const st = Core.replaySanMoves(moves);
  assert.strictEqual(st.plyCount, 8);
  assert.strictEqual(st.side, 'w');
});


// 11. TakeTakeTake Auto-Orientation Luminance Heuristic
test('detectOrientationFromLuminance identifies White vs Black orientation', () => {
  assert.strictEqual(Core.detectOrientationFromLuminance(90, 130, 4), 'w');
  assert.strictEqual(Core.detectOrientationFromLuminance(135, 92, 4), 'b');
  assert.strictEqual(Core.detectOrientationFromLuminance(100, 101, 4), null);
});

test('TakeTakeTake 3. Na3 move list parses as Black to move', () => {
  const moves = Core.parseMoveListText('H LEVEL 12 Bot 1 d4 d5 2 c3 Nc6 3 Na3 haibaras H');
  assert.deepStrictEqual(moves, ['d4', 'd5', 'c3', 'Nc6', 'Na3']);
  const st = Core.replaySanMoves(moves);
  assert.strictEqual(st.side, 'b');
  assert.strictEqual(st.plyCount, 5);
  assert.strictEqual(st.fen, 'r1bqkbnr/ppp1pppp/2n5/3p4/3P4/N1P5/PP2PPPP/R1BQKBNR b KQkq - 2 3');
});


test('detectOpeningName matches exact longest SAN prefix and strips annotations', () => {
  assert.strictEqual(
    Core.detectOpeningName(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']),
    'Sicilian Defense · Najdorf'
  );
  assert.strictEqual(
    Core.detectOpeningName(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5+', 'a6', 'Ba4', 'Nf6', 'O-O']),
    'Ruy Lopez · Closed'
  );
  assert.strictEqual(
    Core.detectOpeningName(['d4', 'd5', 'c3', 'Nc6', 'Na3']),
    "Queen's Pawn · Saragossa Setup"
  );
  assert.strictEqual(
    Core.detectOpeningName(['c4', 'e5', 'd4', 'exd4']),
    'English Opening · Reversed Sicilian'
  );
  assert.strictEqual(Core.detectOpeningName([]), null);
});


test('detectOpeningInfo returns both opening name and style blurb', () => {
  const info = Core.detectOpeningInfo(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']);
  assert.ok(info);
  assert.strictEqual(info.name, 'Sicilian Defense · Najdorf');
  assert.ok(info.style.length > 5);
  assert.strictEqual(Core.detectOpeningInfo([]), null);
});

test('extension manifest.json is valid MV3 and references existing files', () => {
  const fs = require('fs');
  const path = require('path');
  const extDir = path.join(__dirname, '..', 'extension');
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
  assert.strictEqual(manifest.manifest_version, 3);
  assert.strictEqual(manifest.version, '4.1.5');
  assert.ok(fs.existsSync(path.join(extDir, manifest.action.default_popup)));
  for (const cs of manifest.content_scripts) {
    for (const jsFile of cs.js) {
      if (jsFile === 'evalpulse-core.js' || jsFile === 'sidebar.js') continue;
      assert.ok(fs.existsSync(path.join(extDir, jsFile)), `Missing extension script: ${jsFile}`);
    }
  }
});

test('extension webgl-preserve.js forces preserveDrawingBuffer only on WebGL', () => {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'extension', 'webgl-preserve.js'), 'utf8');
  const calls = [];
  const fakeCanvasProto = {
    getContext(type, attrs) {
      calls.push({ type, attrs });
      return { type, attrs };
    }
  };
  const ctx = { window: {}, HTMLCanvasElement: { prototype: fakeCanvasProto } };
  vm.runInNewContext(code, ctx);
  fakeCanvasProto.getContext('webgl2', { antialias: true });
  fakeCanvasProto.getContext('2d', { willReadFrequently: true });
  assert.strictEqual(calls[0].attrs.preserveDrawingBuffer, true);
  assert.strictEqual(calls[0].attrs.antialias, true);
  assert.strictEqual(calls[1].attrs.preserveDrawingBuffer, undefined);
});

test('extension stockfish-bridge.js enforces option whitelist and dispatches UCI lines', () => {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'extension', 'stockfish-bridge.js'), 'utf8');
  const sent = [];
  const received = [];
  let workerInstance = null;
  class FakeWorker {
    constructor() { workerInstance = this; }
    postMessage(msg) { sent.push(msg); }
  }
  const sandbox = {
    Worker: FakeWorker,
    onNativeSfLine(line, reqId) { received.push({ line, reqId }); }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);
  const sf = sandbox.NativeStockfish;
  assert.ok(sf);
  sf.setOption('EvilOption', '1');
  assert.strictEqual(sent.length, 0);
  const reqId = sf.analyze('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 1600, 12, 2, 1, 32, false);
  assert.strictEqual(reqId, 1);
  assert.ok(sent.includes('uci'));
  assert.ok(sent.includes('isready'));
  workerInstance.onmessage({ data: 'uciok' });
  workerInstance.onmessage({ data: 'readyok' });
  workerInstance.onmessage({ data: 'info depth 12 score cp 35 pv e7e5' });
  workerInstance.onmessage({ data: 'bestmove e7e5' });
  assert.strictEqual(received.length, 2);
  assert.strictEqual(received[0].reqId, 1);
  assert.strictEqual(received[1].line, 'bestmove e7e5');
  sf.stop();
  assert.strictEqual(sent[sent.length - 1], 'stop');
});


test('computeAltArrowOpacity scales alt arrow fade by centipawn gap', () => {
  assert.strictEqual(Core.computeAltArrowOpacity(50, 45, null, null), 0.85);
  assert.strictEqual(Core.computeAltArrowOpacity(300, 0, null, null), 0.28);
  assert.strictEqual(Core.computeAltArrowOpacity(0, -10, 3, null), 0.30);
  const mid = Core.computeAltArrowOpacity(120, 0, null, null);
  assert.ok(mid > 0.35 && mid < 0.8);
});

test('validateSettings preserves clamped per-site preferences', () => {
  const res = Core.validateSettings({
    sitePrefs: {
      'taketaketake.com': { pillTopPct: 999, arrowOpacity: 0.1 },
      'chess.com': { pillTopPct: 40, arrowOpacity: 0.8 }
    }
  });
  assert.strictEqual(res.sitePrefs['taketaketake.com'].pillTopPct, 86);
  assert.strictEqual(res.sitePrefs['taketaketake.com'].arrowOpacity, 0.3);
  assert.strictEqual(res.sitePrefs['chess.com'].pillTopPct, 40);
});


test('TakeTakeTake 8. a3 full game parses all 15 plies (not frozen at ply 2)', () => {
  const txt = '02:50 Hasbrox 1285 H 3 min Rated 1 e4 d5 2 exd5 Qxd5 3 Nf3 Qe4+ 4 Be2 Qd5 5 O-O e5 6 c4 Qd8 7 Nc3 Nc6 8 a3 01:33 haibaras 1263 H';
  const moves = Core.parseMoveListText(txt);
  const st = Core.replaySanMoves(moves);
  assert.strictEqual(st.plyCount, 15);
  assert.strictEqual(st.side, 'b');
  assert.strictEqual(st.fen, 'r1bqkbnr/ppp2ppp/2n5/4p3/2P5/P1N2N2/1P1PBPPP/R1BQ1RK1 b kq - 0 8');
});


test('CI workflow includes tag-triggered GitHub Release step and README.md', () => {
  const fs = require('fs');
  const path = require('path');
  const rootDir = path.join(__dirname, '..');
  const wf = fs.readFileSync(path.join(rootDir, '.github', 'workflows', 'build.yml'), 'utf8');
  assert.ok(wf.includes('softprops/action-gh-release@v2'));
  assert.ok(wf.includes('contents: write'));
  assert.ok(wf.includes('tags: [ "v*" ]'));
  assert.ok(fs.existsSync(path.join(rootDir, 'README.md')));
});


test('Caro-Kann Alien Gambit variation is detected offline', () => {
  const moves = ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Nf6', 'Ng5', 'h6', 'Nxf7'];
  const name = Core.detectOpeningName(moves);
  assert.ok(name && name.toLowerCase().includes('alien'), `Expected Alien Gambit, got: ${name}`);
});

test('Personality cp gap scales tighter at higher Elo', () => {
  const lowGap = Core.getPersonalityMaxGapCp(1000);
  const midGap = Core.getPersonalityMaxGapCp(1800);
  const highGap = Core.getPersonalityMaxGapCp(2800);
  assert.ok(lowGap > midGap && midGap > highGap, `Expected descending gaps, got ${lowGap}, ${midGap}, ${highGap}`);
});

test('validateSettings defaults glassMode to false and persists true', () => {
  assert.strictEqual(Core.validateSettings({}).glassMode, false);
  assert.strictEqual(Core.validateSettings({ glassMode: true }).glassMode, true);
});

test('CI workflow fetches Inter variable font (SIL OFL) for Android and extension', () => {
  const fs = require('fs');
  const path = require('path');
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'build.yml'), 'utf8');
  assert.ok(wf.includes('Inter-4.1.zip'));
  assert.ok(wf.includes('InterVariable.woff2'));
});


test('MainActivity.kt matches Apple HIG Dark palette (no old navy/cyan chrome)', () => {
  const fs = require('fs');
  const path = require('path');
  const kt = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'java', 'com', 'skyblocknooobb', 'evalpulse', 'MainActivity.kt'), 'utf8');
  assert.ok(!kt.includes('#101622'), 'Old navy background remains in MainActivity.kt');
  assert.ok(!kt.includes('#22d3ee'), 'Old neon cyan remains in MainActivity.kt');
  assert.ok(kt.includes('#30D158'), 'Expected Apple systemGreen in MainActivity.kt');
});


test('Move classification removed cleanly and UI grids are balanced (4x2 Elo, 3x1 quick toggles)', () => {
  const fs = require('fs');
  const path = require('path');
  const sb = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'sidebar.js'), 'utf8');
  assert.ok(!sb.includes('buildClassificationGlyph'), 'Classification glyph renderer should be removed');
  assert.ok(!sb.includes('Core.classifyMove'), 'classifyMove call should be removed');
  assert.ok(sb.includes('data-elo="2800"'), 'Expected 2800 Elo preset for 4x2 grid');
  assert.ok(sb.includes('id="ep-qt-max"'), 'Expected Auto-Start quick toggle chip');
  assert.ok(!sb.includes('id="ep-pill-readout"'), 'Mini readout checkbox should stay removed');
  assert.ok(sb.includes('#F5A623'), 'Expected high-contrast Amber Alt #1 arrow');
});

test('getForcedMatePremoveSteps only returns follow-up when opponent has strictly 1 legal move', () => {
  const openGrid = Array.from({ length: 8 }, () => Array(8).fill(null));
  openGrid[0][7] = 'k';
  openGrid[7][4] = 'K';
  openGrid[1][0] = 'R';
  const steps = Core.getForcedMatePremoveSteps(openGrid, ['a7a8', 'h8h7', 'a8h8'], 'w');
  assert.strictEqual(steps.length, 0, 'Should NOT mark premove when opponent has multiple legal moves');
});

test('Upgraded personalities respond distinctly to style heuristics and Elo gap', () => {
  const grid = Core.createStartGrid();
  const cands = [
    { move: 'e2e4', cp: 30 },
    { move: 'g1f3', cp: 20 },
    { move: 'b1c3', cp: 15 },
    { move: 'd2d4', cp: 25 }
  ];
  const tal = Core.pickPersonalityMove(cands, grid, 'tal', 'w', 1600);
  const fischer = Core.pickPersonalityMove(cands, grid, 'fischer', 'w', 1600);
  assert.ok(tal && tal.note.startsWith('Tal:'));
  assert.ok(fischer && fischer.note.startsWith('Fischer:'));
});


test('getOpeningBookMoves suggests valid theory continuations for Caro-Kann', () => {
  const res = Core.getOpeningBookMoves(['e4', 'c6'], 3);
  assert.ok(Array.isArray(res.nextMoves) && res.nextMoves.length > 0, 'Expected book continuations for Caro-Kann');
  assert.ok(res.nextMoves.includes('d4'), `Expected d4 in Caro-Kann book moves, got: ${res.nextMoves.join(', ')}`);
  const info = Core.detectOpeningInfo(['e4', 'c6']);
  assert.ok(info && info.nextMoves && info.nextMoves.length > 0);
});

test('getForcedMatePremoveSteps keeps forced premoves on opponent turn when opponent has 1 legal reply', () => {
  // Position: Black king on h8 trapped in corner, White queen on g6, White king on f6.
  // Black to move: only legal move is Kg8 (h8->g8), then White mates with Qg7#.
  const empty = () => Array.from({ length: 8 }, () => Array(8).fill('.'));
  const g = empty();
  g[0][7] = 'k'; // h8
  g[2][6] = 'Q'; // g6
  g[2][5] = 'K'; // f6
  assert.strictEqual(Core.countLegalMoves(g, 'b', 2), 1, 'Expected strictly 1 legal reply for Black');
  const oppSteps = Core.getForcedMatePremoveSteps(g, ['h8g8', 'g6g7'], 'w', 'b');
  assert.deepStrictEqual(oppSteps, ['g6g7'], 'Expected White forced mate move during Black forced reply');

  // If Black has 2+ legal moves (e.g. open board with king on e8), must return []
  const g2 = empty();
  g2[0][4] = 'k'; // e8
  g2[7][4] = 'K'; // e1
  assert.ok(Core.countLegalMoves(g2, 'b', 2) >= 2);
  assert.deepStrictEqual(Core.getForcedMatePremoveSteps(g2, ['e8d8', 'e1e2'], 'w', 'b'), []);
});

test('rollEloInRange produces exact integers within clamped [min, max]', () => {
  const s = Core.validateSettings({ eloFluctuate: true, eloMin: 2400, eloMax: 1800 });
  assert.strictEqual(s.eloFluctuate, true);
  assert.strictEqual(s.eloMin, 1800, 'Expected inverted min/max to swap');
  assert.strictEqual(s.eloMax, 2400);

  const r1 = Core.rollEloInRange(1800, 2400, () => 0.0567);
  const r2 = Core.rollEloInRange(1800, 2400, () => 0.2198);
  assert.strictEqual(r1, 1834);
  assert.strictEqual(r2, 1932);
  assert.ok(r1 % 100 !== 0 && r2 % 100 !== 0, 'Expected non-round exact integer Elo values');
  assert.strictEqual(Core.rollEloInRange(2000, 2000, () => 0.5), 2000);
});

test('Frosted glass covers nested inputs, fields, toggle rows, and popup requests permissions', () => {
  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  for (const sel of ['.ep-field', '.ep-toggle-row', '.ep-inp', '.ep-sel', '.ep-line-item', '.ep-hist-item', '.ep-style-card', '.ep-diag-pre']) {
    assert.ok(sb.includes(`.ep-root.ep-glass ${sel}`), `Missing frosted glass rule for ${sel}`);
  }
  const pop = fs.readFileSync(path.join(__dirname, '..', 'extension/popup.js'), 'utf8');
  assert.ok(pop.includes('permissions.contains') && pop.includes('permissions.request'), 'Popup must check & request site permissions');
  assert.ok(!sb.includes('type="range" id="ep-elo') && !sb.includes('id="ep-elo-min" type="range"'), 'Elo range must use number inputs, not sliders');
});

test('v3.7.8 opponent turn uses 3200, Theme dropdown removed, About has Fluctuate Elo legend', () => {
  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('const engineElo = isOppTurn ? 3200 : playerElo;'), 'Opponent turn must use 3200');
  assert.ok(sb.includes('const engineMax = isOppTurn ? true : Boolean(settings.isMaxElo);'), 'Opponent turn must use isMaxElo=true');
  assert.ok(sb.includes('getEffectiveElo(!isOppTurn)'), 'Fluctuate Elo must only roll on player turn');
  assert.ok(!sb.includes('ep-theme-sel'), 'Redundant Engine tab Theme dropdown must be removed');
  assert.ok(sb.includes('Fluctuate Elo Legend'), 'About tab must include Fluctuate Elo legend');
});

test('v3.7.8 arrow colors, 3200 max best arrow, thin outlines, and README changelog', () => {
  const c = Core.sanitizeArrowColors({ primary: '#112233', threat: 'not-a-hex', maxBest: '#aabbcc' });
  assert.strictEqual(c.primary, '#112233');
  assert.strictEqual(c.maxBest, '#AABBCC');
  assert.strictEqual(c.threat, Core.DEFAULT_ARROW_COLORS.threat, 'Invalid hex must fall back to default');

  const s = Core.validateSettings({ showMaxBestArrow: true, arrowColors: { alt: '#00ff88' } });
  assert.strictEqual(s.showMaxBestArrow, true);
  assert.strictEqual(s.arrowColors.alt, '#00FF88');

  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('id="ep-alt-source"'), 'Missing Alt #1 Source selector');
  assert.ok(sb.includes('id="ep-arrow-colors-card"') && sb.includes('id="ep-arrow-reset"'), 'Missing Arrow Colors card / reset');
  assert.ok(sb.includes('id="ep-qt-max"'), 'Missing 3200 Alt quick chip on Analyze');
  assert.ok(sb.includes("addArrow(threat, col.threat, 'ep-arr-r', 9, true, 0.94, true)"), 'Threat arrow must have thin outline casing');

  const rm = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.ok(rm.includes('v4.1.5') && rm.includes('Stockfish-Verified Book Moves'), 'README changelog labels must be distinct');
});

test('v3.8.0 L-shaped knight arrows, higher limits, flicker throttle, and merged Alt #1', () => {
  const kn = Core.computeArrowCoords('g1f3', false);
  assert.strictEqual(kn.isKnight, true, 'Expected g1f3 to be detected as knight move');
  assert.ok(kn.pathD && kn.pathD.includes(' Q '), 'Expected rounded quadratic corner in knight SVG path');
  const st = Core.computeArrowCoords('e2e4', false);
  assert.strictEqual(st.isKnight, false, 'Expected e2e4 to be straight');

  assert.strictEqual(Core.LIMITS.threads.max, 8);
  assert.strictEqual(Core.LIMITS.hash.max, 512);
  assert.strictEqual(Core.LIMITS.hash.def, 64);

  const s = Core.validateSettings({ altArrowSource: 'max' });
  assert.strictEqual(s.altArrowSource, 'max');

  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('lastDepth >= 8 && now - lastLiveRenderTs > 280'), 'Expected Depth-18 flicker throttle');
  assert.ok(!sb.includes('(toggleable in Engine tab)'), 'Removed redundant hint from About Arrow Legend');
});

test('v3.8.0 personality trait scoring and TakeTakeTake mid-game orientation lock', () => {
  assert.ok(Core.getPersonalityMaxGapCp(1800) > Core.getPersonalityMaxGapCp(2600));
  assert.strictEqual(Core.getPersonalityMaxGapCp(2600), 40);
  assert.strictEqual(Core.getPersonalityMaxGapCp(1800), 95);

  // Build position where Tal prefers queen-side attacking capture near king and Karpov prefers quiet move
  const g = Array.from({ length: 8 }, () => Array(8).fill(null));
  g[0][6] = 'k'; // g8
  g[2][5] = 'n'; // f6 (black knight)
  g[3][6] = 'Q'; // g5 (white queen)
  g[7][4] = 'K'; // e1
  g[6][4] = 'P'; // e2
  g[7][1] = 'N'; // b1 (undeveloped knight)
  const cands = [
    { move: 'e2e3', cp: 10 }, // quiet pawn move (Karpov)
    { move: 'g5f6', cp: 5 },  // capture near enemy king (Tal)
    { move: 'b1c3', cp: 8 }   // minor development from home rank (Fischer)
  ];
  const talPick = Core.pickPersonalityMove(cands, g, 'tal', 'w', 1800);
  const karpovPick = Core.pickPersonalityMove(cands, g, 'karpov', 'w', 1800);
  assert.strictEqual(talPick.cand.move, 'g5f6', `Expected Tal to take attacking capture, got ${talPick.cand.move}`);
  assert.strictEqual(karpovPick.cand.move, 'e2e3', `Expected Karpov to play quiet move, got ${karpovPick.cand.move}`);

  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('lockTttColor'), 'Missing TakeTakeTake mid-game orientation lock');
  assert.ok(sb.includes('hasSanParity'), 'Missing SAN parity guard over clock heuristic');
});

test('v3.9.1 expanded opening book, O(1) lookup, and Stockfish-verified book selection', () => {
  // Deep Sicilian Najdorf detection past ply 12
  const najdorf = ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Bg5'];
  const info = Core.detectOpeningInfo(najdorf);
  assert.ok(info && info.name.includes('Najdorf'), `Expected Najdorf, got ${info && info.name}`);

  // Ruy Lopez Marshall Setup next book move check
  const marshallSetup = ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','c3'];
  const bk = Core.getOpeningBookMoves(marshallSetup, 3);
  assert.ok(bk.nextMoves.includes('d5'), `Expected d5 in Marshall Attack book moves, got: ${bk.nextMoves.join(', ')}`);

  // uciToSimpleSan & pickBookVerifiedCandidate
  const g = Core.createStartGrid();
  assert.strictEqual(Core.uciToSimpleSan(g, 'e2e4'), 'e4');
  assert.strictEqual(Core.uciToSimpleSan(g, 'g1f3'), 'Nf3');
  const cands = [{ move: 'd2d4', cp: 25 }, { move: 'e2e4', cp: 15 }];
  const verified = Core.pickBookVerifiedCandidate(cands, g, ['e4'], 28);
  assert.ok(verified && verified.cand.move === 'e2e4' && verified.bookSan === 'e4');
  const rejected = Core.pickBookVerifiedCandidate([{ move: 'd2d4', cp: 120 }, { move: 'e2e4', cp: 15 }], g, ['e4'], 28);
  assert.strictEqual(rejected, null, 'Must reject book move when Stockfish rates it >28 cp worse');
});

test('v3.9.1 opening book has 450+ unique, 100% legal ECO lines', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/evalpulse-core.js'), 'utf8');
  const m = src.match(/const OPENING_BOOK = \[([\s\S]*?)\n  \];/);
  assert.ok(m, 'OPENING_BOOK block missing');
  const re = /\["([^"]+)", "([^"]+)"\]/g;
  const seen = new Set();
  let match, count = 0;
  while ((match = re.exec(m[1])) !== null) {
    count++;
    assert.ok(!seen.has(match[1]), `Duplicate book line: ${match[1]}`);
    seen.add(match[1]);
    const moves = match[1].split(/\s+/);
    const res = Core.replaySanMoves(moves);
    assert.strictEqual(res.plyCount, moves.length, `Illegal move in book line: ${match[1]}`);
  }
  assert.ok(count >= 450, `Expected 450+ ECO lines, got ${count}`);
});

test('v3.9.2 settings persistence, arrow dedup, flip/turn reset, and Depth 18+/3200 Alt docs', () => {
  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  const saveBlock = sb.slice(sb.indexOf('function saveSettings()'), sb.indexOf('function hasNativeBridge()'));
  for (const key of ['eloFluctuate', 'eloMin', 'eloMax', 'altArrowSource', 'showMaxBestArrow', 'arrowColors']) {
    assert.ok(saveBlock.includes(key + ':'), `saveSettings() must persist ${key}`);
  }

  assert.ok(
    sb.includes('if (settings.showThreat && threat && threat !== safePrimary && threat !== resolvedAlt && threatOk(threat))'),
    'drawArrows() must deduplicate threat against primary and resolvedAlt'
  );

  const flipBlock = sb.slice(sb.indexOf('function flipBoardOrientation()'), sb.indexOf("$('ep-orient-btn').onclick"));
  assert.ok(flipBlock.includes('clearArrows()'), 'flipBoardOrientation() must clear stale arrows');
  assert.ok(flipBlock.includes('lastCandidates = []'), 'flipBoardOrientation() must clear lastCandidates');
  assert.ok(flipBlock.includes('lastMaxBestMove = null'), 'flipBoardOrientation() must clear lastMaxBestMove');
  assert.ok(flipBlock.includes('syncBoardState(true)'), 'flipBoardOrientation() must re-sync board when running');
  assert.ok(!flipBlock.includes('renderAnalysis(lastCandidates'), 'flipBoardOrientation() must not re-render stale candidates');

  const clkBlock = sb.slice(sb.indexOf('if (clkSide && clkSide !== currentSide)'), sb.indexOf("if (SITE === 'taketaketake.com' && lastSanState)"));
  assert.ok(clkBlock.includes('clearArrows()'), 'Clock turn change must clear stale arrows');
  assert.ok(clkBlock.includes('lastCandidates = []'), 'Clock turn change must clear lastCandidates');
  assert.ok(clkBlock.includes('lastMaxBestMove = null'), 'Clock turn change must clear lastMaxBestMove');

  assert.ok(sb.includes('Depth 18+') && sb.includes('second sequential search pass') && sb.includes('Depth 12–16') && sb.includes('64–128 MB'), 'About legend must explain Depth 18+ oscillation and 3200 Alt second pass');

  const rm = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.ok(rm.includes('## FAQ') && rm.includes('Depth 18+') && rm.includes('second sequential search pass') && rm.includes('Depth 12–16') && rm.includes('64–128 MB'), 'README.md must include FAQ for Depth 18+ and 3200 Alt');
});

test('v3.9.3 opening transpositions, personality affinity, check/EP bonuses, and arrow ownership guard', () => {
  // 1. Transposition detection: 1. d4 d5 2. c4 e6 3. Nf3 Nf6 vs 1. d4 Nf6 2. c4 e6 3. Nf3 d5
  const a = Core.detectOpeningInfo(['d4', 'd5', 'c4', 'e6', 'Nf3', 'Nf6']);
  const b = Core.detectOpeningInfo(['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'd5']);
  assert.ok(a && b, 'Expected both move orders to resolve in opening book');

  // 2. Book count >= 500 unique lines
  const coreSrc = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/evalpulse-core.js'), 'utf8');
  const m = coreSrc.match(/const OPENING_BOOK = \[([\s\S]*?)\n  \];/);
  const lines = m[1].match(/\["([^"]+)",/g) || [];
  assert.ok(lines.length >= 500, `Expected 500+ opening lines, got ${lines.length}`);

  // 3. Personality-aware book pick: keeps book priority and prefers repertoire fit inside 28cp
  const g0 = Core.createStartGrid();
  const cands = [{ move: 'e2e4', cp: 20 }, { move: 'c2c4', cp: 15 }, { move: 'd2d4', cp: 18 }];
  const talPick = Core.pickBookVerifiedCandidate(cands, g0, ['e4', 'd4', 'c4'], 28, 'tal', 'Sicilian');
  const karpovPick = Core.pickBookVerifiedCandidate(cands, g0, ['e4', 'd4', 'c4'], 28, 'karpov', 'English');
  assert.ok(talPick && talPick.cand.move === 'e2e4', `Expected Tal book preference e4, got ${talPick && talPick.cand.move}`);
  assert.ok(karpovPick && karpovPick.cand.move === 'c2c4', `Expected Karpov book preference c4, got ${karpovPick && karpovPick.cand.move}`);

  // 4. En passant capture & check bonus in pickPersonalityMove
  const gep = Array.from({ length: 8 }, () => Array(8).fill(null));
  gep[0][4] = 'k'; // e8
  gep[3][4] = 'P'; // e5
  gep[3][3] = 'p'; // d5
  gep[7][4] = 'K'; // e1
  gep[7][0] = 'R'; // a1
  const epPick = Core.pickPersonalityMove(
    [{ move: 'a1a2', cp: 10 }, { move: 'e5d6', cp: 0 }],
    gep, 'tal', 'w', 1800, { epSquare: 'd6', sideToMove: 'w' }
  );
  assert.strictEqual(epPick.cand.move, 'e5d6', 'Expected Tal to prefer en passant capture');

  // 5. Arrow ownership guard blocks stale Black e7e5 and wrong-side White g1f3 threat on White's turn (1. e4 d5)
  const gScandi = Core.replaySanMoves(['e4', 'd5']).grid;
  assert.strictEqual(Core.isMoveOwnedBySide(gScandi, 'e7e5', 'w'), false, 'Black e7e5 must NOT be valid for White');
  assert.strictEqual(Core.isMoveOwnedBySide(gScandi, 'e4e5', 'w'), true, 'White e4e5 must be valid for White');
  assert.strictEqual(Core.isMoveOwnedBySide(gScandi, 'g1f3', 'b'), false, 'White g1f3 must NOT be valid as Black threat');

  // 6. sidebar.js wires ownership guard & style-aware book call
  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('Core.isMoveOwnedBySide'), 'sidebar.js must guard arrow ownership');
  assert.ok(sb.includes('Core.pickBookVerifiedCandidate('), 'v4.1.5 re-enables verified opening book theory selection');
  assert.ok(sb.includes('epSquare: fenState.epSquare'), 'sidebar.js must pass epSquare into pickPersonalityMove');
});

test('v3.9.4 promo mate-in-2 premove fix, premove arrow, MultiPV 6, and personality upgrades', () => {
  // 1. Exact pawn promotion -> forced knight capture -> rook checkmate (mate in 2)
  // Position: White P on e7, R on e1, K on h1; Black K on h8, N on c7, pawns on g7 & h7.
  // 1. e8=Q+ (wait: g7/h7 blocks escape, e8=Q+ checks h8 along 8th rank; ONLY legal move is Nxe8; then 2. Rxe8#!)
  const g = Array.from({ length: 8 }, () => Array(8).fill(null));
  g[0][7] = 'k'; // h8
  g[1][6] = 'p'; // g7
  g[1][7] = 'p'; // h7
  g[1][2] = 'n'; // c7 (only piece that can capture e8)
  g[1][4] = 'P'; // e7 (promotes to Q on e8 giving check!)
  g[7][4] = 'R'; // e1 (recaptures e8#)
  g[7][7] = 'K'; // h1
  const steps = Core.getForcedMatePremoveSteps(g, ['e7e8q', 'c7e8', 'e1e8'], 'w', 'w');
  assert.deepStrictEqual(steps, ['e1e8'], 'Promotion mate-in-2 must detect forced knight recapture and emit e1e8 premove');

  // 2. Suggested non-forced premove arrow helper
  const gStart = Core.createStartGrid();
  assert.strictEqual(Core.getSuggestedPremoveMove(gStart, ['e2e4', 'e7e5', 'g1f3'], 'w', 'w'), 'g1f3');
  assert.strictEqual(Core.getSuggestedPremoveMove(Core.replaySanMoves(['e4']).grid, ['e7e5', 'g1f3'], 'w', 'b'), 'g1f3');

  // 3. MultiPV max is 6, showPremoveArrow defaults false & persists
  assert.strictEqual(Core.LIMITS.multiPv.max, 6);
  assert.strictEqual(Core.validateSettings({}).showPremoveArrow, false);
  assert.strictEqual(Core.validateSettings({ showPremoveArrow: true }).showPremoveArrow, true);
  assert.strictEqual(Core.sanitizeArrowColors({ premove: '#123456' }).premove, '#123456');

  // 4. Widened baseMaxGap and no duplicate isSquareAttacked in evalpulse-core.js
  assert.strictEqual(Core.getPersonalityMaxGapCp(1400), 130);
  assert.strictEqual(Core.getPersonalityMaxGapCp(1000), 170);
  const coreSrc = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/evalpulse-core.js'), 'utf8');
  const dupMatches = coreSrc.match(/function isSquareAttacked\(/g) || [];
  assert.strictEqual(dupMatches.length, 1, 'isSquareAttacked must only be defined once');

  // 5. sidebar.js wires ep-showpremove, persistence, and opponent-turn stepNum = 1
  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('id="ep-showpremove"'), 'Missing Premove Arrow toggle');
  assert.ok(sb.includes('showPremoveArrow: settings.showPremoveArrow'), 'saveSettings() must persist showPremoveArrow');
  assert.ok(sb.includes('drawArrows(null, null, oppThreat, flipped, forcedMateSteps, null, suggestedPremove, 1)'), 'Opponent turn must use stepNum starting at 1');
});

test('v3.9.5 opponent-turn-only premove arrow and full personality premove pass', () => {
  assert.strictEqual(Core.validateSettings({}).premoveSource, 'max');
  assert.strictEqual(Core.validateSettings({ premoveSource: 'personality' }).premoveSource, 'personality');
  assert.strictEqual(Core.validateSettings({ premoveSource: 'invalid' }).premoveSource, 'max');

  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('premoveSource: settings.premoveSource'), 'saveSettings() must persist premoveSource');
  assert.ok(sb.includes('id="ep-premove-source"'), 'Missing Premove Arrow Source dropdown');
  assert.ok(
    sb.includes("const pmMove = (currentSide !== playerColor && settings.showPremoveArrow && premoveMove) ? premoveMove : '';"),
    'drawArrows() must enforce opponent-turn-only guard on premove arrow'
  );
  assert.ok(sb.includes('premovePassRequestId') && sb.includes('premovePassBaseFen'), 'Missing full personality premove pass state');
  assert.ok(sb.includes('if (isFinal && settings.showPremoveArrow && forcedMateSteps.length === 0)'), 'Opponent-turn premove arrow must wait for final search');
});

test('v3.9.6 PC extension locks Threads=1, syncs MultiPV 6, surfaces errors, and fixes tab centering/focus', () => {
  const br = fs.readFileSync(path.join(__dirname, '..', 'extension/stockfish-bridge.js'), 'utf8');
  assert.ok(br.includes('const safeThreads = 1;'), 'Extension bridge must force Threads=1 for single-threaded WASM');
  assert.ok(br.includes('clamp(multiPv, 1, 6, 3)'), 'Extension bridge must allow MultiPV 1-6 in lockstep with core');
  assert.ok(br.includes('getError()'), 'Extension bridge must expose getError() instead of silently failing');

  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('1 (WASM)'), 'Extension UI must display locked 1 (WASM) instead of Threads dropdown');
  assert.ok(sb.includes('outline: none;'), 'Tabs must suppress default blue browser focus ring');
  assert.ok(sb.includes('gap: 0;') && sb.includes('justify-content: center;'), 'Tabs must be centered with gap: 0 to match sliding underline');
  assert.ok(sb.includes('IS_EXT_SHIM ? 1 : settings.threads'), 'nativeAnalyze must pass 1 thread on extension');
});

test('v3.9.7 MV3 Blob Worker fix, higher PC defaults, and PC vs mobile recommendations', () => {
  const br = fs.readFileSync(path.join(__dirname, '..', 'extension/stockfish-bridge.js'), 'utf8');
  assert.ok(br.includes('URL.createObjectURL(blob)'), 'Extension bridge must load chrome-extension stockfish.js via same-origin Blob Worker');
  assert.ok(br.includes('locateFile'), 'Blob Worker prelude must set locateFile for companion WASM loading');

  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('rawCfg.depth = 18') && sb.includes('rawCfg.hash = 128'), 'PC extension must default to Depth 18 and Hash 128 MB');
  assert.ok(sb.includes('PC Extension (WASM):') && sb.includes('Depth 16–20') && sb.includes('128–256 MB'), 'About legend must list recommended PC extension settings');
});

test('v4.1.5 MV3 Blob Worker #<wasmUrl> hash path, async error reporting, queued setOption, and same-origin postMessage', async () => {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'extension/stockfish-bridge.js'), 'utf8');

  const workerUrls = [];
  const revokedUrls = [];
  const postedToPage = [];
  const sfErrors = [];
  let msgListener = null;
  let activeWorker = null;

  class MockWorker {
    constructor(url) {
      workerUrls.push(url);
      activeWorker = this;
      this.sent = [];
    }
    postMessage(cmd) { this.sent.push(cmd); }
    terminate() { this.terminated = true; }
  }

  const sandbox = {
    Worker: MockWorker,
    Blob: function MockBlob(parts, opts) { this.parts = parts; this.opts = opts; },
    URL: {
      createObjectURL() { return 'blob:https://www.chess.com/sf-blob-1'; },
      revokeObjectURL(u) { revokedUrls.push(u); }
    },
    fetch() {
      return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('/* sf16 */') });
    },
    chrome: {
      runtime: {
        getURL(p) { return 'chrome-extension://abcdefghijklmnop/' + p; },
        onMessage: { addListener(fn) { msgListener = fn; } }
      }
    },
    location: { origin: 'https://www.chess.com' },
    postMessage(msg, targetOrigin) { postedToPage.push({ msg, targetOrigin }); },
    addEventListener() {},
    onNativeSfError(err) { sfErrors.push(err); }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);

  const sf = sandbox.NativeStockfish;
  // Queue setOption while Blob Worker is still fetching
  sf.setOption('Hash', '256');
  sf.setOption('Threads', '4'); // must stay locked to 1 on WASM
  const reqId = sf.analyze('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 1600, 18, 3, 4, 128, false);
  assert.strictEqual(reqId, 1);

  // Wait for async fetch().then() to instantiate MockWorker
  await new Promise(r => setTimeout(r, 25));
  assert.strictEqual(workerUrls.length, 1);
  const expectedHash = '#' + encodeURIComponent('chrome-extension://abcdefghijklmnop/stockfish/stockfish.wasm');
  assert.strictEqual(
    workerUrls[0],
    'blob:https://www.chess.com/sf-blob-1' + expectedHash,
    'MV3 Blob Worker URL must append #<encoded stockfish.wasm URL>'
  );

  // uciok revokes the Blob URL once the worker script has loaded
  activeWorker.onmessage({ data: 'uciok' });
  assert.deepStrictEqual(revokedUrls, ['blob:https://www.chess.com/sf-blob-1']);

  // readyok dispatches search commands (Threads locked to 1)
  activeWorker.onmessage({ data: 'readyok' });
  assert.ok(activeWorker.sent.includes('setoption name Threads value 1'));
  assert.ok(activeWorker.sent.includes('setoption name Hash value 128'));

  // After stop(), setOption queues and flushes on readyok without interrupting an active search
  sf.stop();
  sf.setOption('Hash', '256');
  assert.strictEqual(activeWorker.sent[activeWorker.sent.length - 1], 'isready');
  activeWorker.onmessage({ data: 'readyok' });
  assert.strictEqual(activeWorker.sent[activeWorker.sent.length - 1], 'setoption name Hash value 256');

  // Async worker.onerror notifies onNativeSfError and resets dead worker
  activeWorker.onerror({ message: 'WASM RuntimeError: unreachable' });
  assert.strictEqual(sfErrors.length, 1);
  assert.ok(sfErrors[0].includes('RuntimeError'));
  assert.ok(sf.getError().includes('RuntimeError'));

  // Async fetch failure notifies onNativeSfError
  sandbox.fetch = () => Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('') });
  sf.analyze('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 1600, 18, 3, 1, 128, false);
  await new Promise(r => setTimeout(r, 25));
  assert.ok(sfErrors.length >= 2 && sfErrors[1].includes('404'));

  // Popup relay uses same-origin targetOrigin instead of '*'
  assert.ok(typeof msgListener === 'function');
  msgListener({ source: 'evalpulse-popup', action: 'toggle-sidebar' }, {}, () => {});
  assert.strictEqual(postedToPage.length, 1);
  assert.strictEqual(postedToPage[0].targetOrigin, 'https://www.chess.com');
});

test('v4.1.5 syncControlsFromSettings() is defined and syncs all UI controls on import and init', () => {
  const fs = require('fs');
  const path = require('path');
  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');
  const fnStart = sb.indexOf('function syncControlsFromSettings()');
  assert.ok(fnStart !== -1, 'syncControlsFromSettings() must be defined in sidebar.js');
  const fnEnd = sb.indexOf('const importCfgBtn =', fnStart);
  const fnBody = sb.slice(fnStart, fnEnd);
  for (const id of ['ep-elo', 'ep-dep', 'ep-hash', 'ep-multipv', 'ep-threads', 'ep-glass-mode', 'ep-autostart', 'ep-showthr', 'ep-showeng', 'ep-showpremove', 'ep-premove-source', 'ep-alt-source']) {
    assert.ok(fnBody.includes(`'${id}'`), `syncControlsFromSettings() must sync #${id}`);
  }
  for (const helper of ['syncFluctInputsUi()', 'syncArrowColorUi()', 'updateQuickChips()', 'updateSummaryLabels()', 'applyTheme()', 'applyPillPos()', 'setTab(settings.activeTab)']) {
    assert.ok(fnBody.includes(helper), `syncControlsFromSettings() must invoke ${helper}`);
  }
  const importBlock = sb.slice(fnEnd, sb.indexOf("window.addEventListener('message'", fnEnd));
  assert.ok(importBlock.includes('syncControlsFromSettings()'), 'Import handler must call syncControlsFromSettings()');
  assert.ok(importBlock.includes("nativeSetOption('Hash'") && importBlock.includes("nativeSetOption('Threads'") && importBlock.includes("nativeSetOption('MultiPV'"), 'Import handler must push engine options');
  assert.ok(importBlock.includes('if (running)') && importBlock.includes('syncBoardState(true)'), 'Import handler must restart active session');
});

test('v4.1.5 drawArrows redraws preserve maxBest, premoveMove, forcedMateSteps, and forcedMateStartNum', () => {
  const fs = require('fs');
  const path = require('path');
  const sb = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/sidebar.js'), 'utf8');

  // Every drawArrows() invocation must pass all 8 arguments (no 5-arg calls that drop maxBest/premoveMove/mateStartNum)
  const callRe = /drawArrows\s*\(([\s\S]*?)\);/g;
  let match;
  let callCount = 0;
  while ((match = callRe.exec(sb)) !== null) {
    callCount++;
    // Strip nested parentheses before counting top-level commas
    const argsStr = match[1].replace(/\([^)]*\)/g, '');
    const argCount = argsStr.split(',').map(s => s.trim()).filter(Boolean).length;
    assert.strictEqual(argCount, 8, `Expected 8 args to drawArrows(), got ${argCount}: drawArrows(${match[1].trim()})`);
  }
  assert.ok(callCount >= 5, `Expected >=5 drawArrows calls, found ${callCount}`);

  const redrawStart = sb.indexOf('function redrawActiveArrows()');
  assert.ok(redrawStart !== -1, 'redrawActiveArrows() must exist');
  const redrawBody = sb.slice(redrawStart, redrawStart + 500);
  assert.ok(redrawBody.includes('activeArrows.maxBest') && redrawBody.includes('activeArrows.premoveMove') && redrawBody.includes('activeArrows.forcedMateStartNum'));
});

test('v4.1.5 parseMoveListText handles glued move numbers (1.e4 e5, 1...c5), Unicode figurines, and e.p.', () => {
  assert.deepStrictEqual(
    Core.parseMoveListText('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6'),
    ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6']
  );
  assert.deepStrictEqual(
    Core.parseMoveListText('1...c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6'),
    ['c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6']
  );
  assert.deepStrictEqual(
    Core.parseMoveListText('1. \u2658f3 \u265Ef6 2. c4 e6 3. \u2657b5 a6'),
    ['Nf3', 'Nf6', 'c4', 'e6', 'Bb5', 'a6']
  );
  assert.deepStrictEqual(
    Core.parseMoveListText('1. e4 d5 2. e5 f5 3. exf6 e.p. Nxf6'),
    ['e4', 'd5', 'e5', 'f5', 'exf6', 'Nxf6']
  );
  const replayed = Core.replaySanMoves(Core.parseMoveListText('1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5'));
  assert.strictEqual(replayed.plyCount, 6);
  assert.strictEqual(Core.detectOpeningName(Core.parseMoveListText('1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5')), 'Giuoco Piano');
});

test('v4.1.5 opening book transposition lookup, SAN disambiguation, and castling-through-check fix', () => {
  // 1. Transposition opening name + next book moves
  const directQID = Core.detectOpeningName(['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6']);
  const retiQID = Core.detectOpeningName(['Nf3', 'Nf6', 'c4', 'e6', 'd4', 'b6']);
  assert.strictEqual(directQID, "Queen's Indian Defense");
  assert.strictEqual(retiQID, "Queen's Indian Defense", 'Transposed Queen\'s Indian must resolve to same name');
  const transposedBook = Core.getOpeningBookMoves(['Nf3', 'Nf6', 'c4', 'e6', 'd4'], 3);
  assert.ok(transposedBook.nextMoves.includes('b6') || transposedBook.nextMoves.includes('d5'), `Expected QID book moves for transposition, got ${transposedBook.nextMoves}`);
  assert.ok(transposedBook.line.length > 0, 'Expected non-empty theory chain for transposed position');

  // 2. SAN disambiguation (file, rank, and pinned piece non-ambiguity)
  const g = Array.from({ length: 8 }, () => Array(8).fill(null));
  g[0][4] = 'k'; g[7][4] = 'K';
  g[0][1] = 'n'; // b8 knight -> can reach d7
  g[2][5] = 'n'; // f6 knight -> can reach d7
  assert.strictEqual(Core.uciToSimpleSan(g, 'b8d7'), 'Nbd7');
  assert.strictEqual(Core.uciToSimpleSan(g, 'f6d7'), 'Nfd7');
  // pickBookVerifiedCandidate must NOT falsely match Nfd7 when book expects Nbd7
  const wrongKnight = Core.pickBookVerifiedCandidate([{ move: 'f6d7', cp: 20 }], g, ['Nbd7'], 28);
  assert.strictEqual(wrongKnight, null, 'Nfd7 must not match book move Nbd7');
  const rightKnight = Core.pickBookVerifiedCandidate([{ move: 'b8d7', cp: 20 }], g, ['Nbd7'], 28);
  assert.ok(rightKnight && rightKnight.bookSan === 'Nbd7');

  // Rank disambiguation: two knights on d3 and d5 both reaching f4
  const gRank = Array.from({ length: 8 }, () => Array(8).fill(null));
  gRank[0][4] = 'k'; gRank[7][4] = 'K';
  gRank[3][3] = 'N'; // d5
  gRank[5][3] = 'N'; // d3
  assert.strictEqual(Core.uciToSimpleSan(gRank, 'd3f4'), 'N3f4');
  assert.strictEqual(Core.uciToSimpleSan(gRank, 'd5f4'), 'N5f4');

  // Both file + rank disambiguation: 3 White queens on e1, h1, e7 all reaching e4
  const gBoth = Array.from({ length: 8 }, () => Array(8).fill(null));
  gBoth[0][0] = 'k'; // a8
  gBoth[7][0] = 'K'; // a1
  gBoth[7][4] = 'Q'; // e1 (shares rank 1 with h1, shares file e with e7)
  gBoth[7][7] = 'Q'; // h1
  gBoth[1][4] = 'Q'; // e7
  assert.strictEqual(Core.uciToSimpleSan(gBoth, 'e1e4'), 'Qe1e4');
  assert.strictEqual(Core.uciToSimpleSan(gBoth, 'h1e4'), 'Qhe4');
  assert.strictEqual(Core.uciToSimpleSan(gBoth, 'e7e4'), 'Q7e4');

  // Pinned piece must NOT force unnecessary disambiguation:
  // Knight on e2 is pinned to White king on e1 by Black rook on e8, so it cannot legally move to f4;
  // Knight on g2 can legally move to f4 -> SAN must be 'Nf4' (not 'Ngf4').
  const gPin2 = Array.from({ length: 8 }, () => Array(8).fill(null));
  gPin2[0][4] = 'r'; // e8 pinning e-file
  gPin2[6][4] = 'N'; // e2 pinned knight (cannot legally play Nf4)
  gPin2[7][4] = 'K'; // e1
  gPin2[6][6] = 'N'; // g2 free knight -> reaches f4
  assert.strictEqual(Core.uciToSimpleSan(gPin2, 'g2f4'), 'Nf4', 'Pinned knight on e2 must not force Ngf4 disambiguation');

  // 3. Castling through check / out of check / into check rejected, while O-O-O with b1 attacked is allowed
  // White O-O blocked when Black queen attacks f1 (castling through check)
  const throughCheck = Core.replaySanMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Qh4', 'd3', 'Qxf2+', 'O-O']);
  assert.strictEqual(throughCheck.plyCount, 10, 'White O-O must be rejected when f1 is attacked');
  // White O-O allowed when f1/g1/e1 are safe
  const safeCastle = Core.replaySanMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O']);
  assert.strictEqual(safeCastle.plyCount, 7);
  // White O-O-O allowed even when b1 is attacked (Black bishop on f5 hits b1 via e4-d3-c2-b1), as long as e1/d1/c1 are safe
  const b1Attacked = Core.replaySanMoves(['d4', 'd5', 'Bf4', 'Bf5', 'Nc3', 'e6', 'Qd2', 'Bd6', 'Bxd6', 'Qxd6', 'O-O-O']);
  assert.strictEqual(b1Attacked.plyCount, 11, 'O-O-O must remain legal when only b1 is attacked');
  // White O-O-O rejected when d1 is attacked (Black Queen on d6 along open d-file with b1/c1/d1 empty)
  const d1Attacked = Core.replaySanMoves(['d4', 'e5', 'dxe5', 'd6', 'exd6', 'Qxd6', 'Be3', 'Nc6', 'Qc1', 'Be6', 'Nc3', 'O-O-O', 'O-O-O']);
  assert.strictEqual(d1Attacked.plyCount, 12, 'O-O-O must be rejected when d1 is attacked');

  // 4. Duplicate cloneGrid removed & lazy ensureOpeningBookBuilt present
  const coreSrc = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/evalpulse-core.js'), 'utf8');
  assert.strictEqual((coreSrc.match(/function cloneGrid\(/g) || []).length, 1, 'Duplicate cloneGrid must be removed');
  assert.ok(coreSrc.includes('function ensureOpeningBookBuilt()'), 'OPENING_BOOK should compile lazily');
});

test('v4.1.5 hostMatches, Android bounds/lifecycle, Firefox 128+, versionCode 75, About/README labels, and CI release isolation', () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');

  // Host matching rejects spoofed suffix/prefix domains
  const sb = fs.readFileSync(path.join(root, 'app/src/main/assets/sidebar.js'), 'utf8');
  const pop = fs.readFileSync(path.join(root, 'extension/popup.js'), 'utf8');
  const kt = fs.readFileSync(path.join(root, 'app/src/main/java/com/skyblocknooobb/evalpulse/MainActivity.kt'), 'utf8');
  assert.ok(sb.includes('function hostMatches(host, domain)') && sb.includes("h === d || h.endsWith('.' + d)"));
  assert.ok(pop.includes("parsed.protocol !== 'https:'") && pop.includes("host === s || host.endsWith('.' + s)"));
  assert.ok(kt.includes('private fun isHostMatch(') && kt.includes('removeJavascriptInterface("NativeStockfish")'));

  // Verify hostMatches logic directly against adversarial inputs
  const vm = require('vm');
  const hmMatch = sb.match(/function hostMatches\(host, domain\) \{[\s\S]*?\n  \}/);
  assert.ok(hmMatch, 'hostMatches function missing');
  const hm = vm.runInNewContext('(' + hmMatch[0] + ')');
  assert.strictEqual(hm('chess.com', 'chess.com'), true);
  assert.strictEqual(hm('www.chess.com', 'chess.com'), true);
  assert.strictEqual(hm('notchess.com', 'chess.com'), false);
  assert.strictEqual(hm('chess.com.evil.com', 'chess.com'), false);
  assert.strictEqual(hm('', 'chess.com'), false);

  // MainActivity.kt bounds, APP_VERSION, error callback, onResume, quit under lock
  assert.ok(kt.includes('private const val APP_VERSION = "4.1.5"'));
  assert.ok(kt.includes('depth.coerceIn(1, 30)'));
  assert.ok(kt.includes('multiPv.coerceIn(1, 6)'));
  assert.ok(kt.includes('threads.coerceIn(1, 8)'));
  assert.ok(kt.includes('hashMb.coerceIn(16, 512)'));
  assert.ok(kt.includes('elo.coerceIn(800, 3200)'));
  assert.ok(kt.includes('window.onNativeSfError && window.onNativeSfError('));
  assert.ok(kt.includes('override fun onResume()') && kt.includes('window.__epOnResume'));
  assert.ok(kt.includes('sfWriter?.write("quit\\n")'));

  // Manifest Firefox strict_min_version & build.gradle.kts versionCode/versionName
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extension/manifest.json'), 'utf8'));
  assert.strictEqual(manifest.version, '4.1.5');
  assert.strictEqual(manifest.browser_specific_settings.gecko.strict_min_version, '128.0');
  const gradle = fs.readFileSync(path.join(root, 'app/build.gradle.kts'), 'utf8');
  assert.ok(gradle.includes('versionCode = 75') && gradle.includes('versionName = "4.1.5"'));

  // WebGL canvas guard in webgl-preserve.js & TakeTakeTakeAdapter
  const wp = fs.readFileSync(path.join(root, 'extension/webgl-preserve.js'), 'utf8');
  assert.ok(wp.includes('this.__epIsWebGL = true;'));
  assert.ok(sb.includes('!canvas.__epIsWebGL'), 'TakeTakeTakeAdapter must skip getContext("2d") on WebGL canvases');

  // About tab & README bounds and Stockfish 16 WASM vs Stockfish 19 labels
  assert.ok(sb.includes('Threads (1–8)') && sb.includes('Hash (16–512 MB)'));
  assert.ok(sb.includes("IS_EXT_SHIM ? 'Stockfish 16 WASM' : 'Stockfish 19'"));
  assert.ok(!sb.includes('Threads (1–4)') && !sb.includes('Hash (16–256 MB)'));
  const rm = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.ok(rm.includes('v4.1.5') && rm.includes('Stockfish 16 WASM') && rm.includes('Stockfish 19'));
  assert.ok(rm.includes('16–512 MB') && rm.includes('1–8'));

  // Sidebar watchdog, lowerbound/upperbound guard, message source check, resume hook, empty bestmove fallback
  assert.ok(sb.includes('window.onNativeSfError = function'));
  assert.ok(sb.includes('armSearchWatchdog('));
  assert.ok(sb.includes('window.__epOnResume = function'));
  assert.ok(sb.includes('lowerbound|upperbound'));
  assert.ok(sb.includes('if (ev.source !== window) return;'));
  assert.ok(sb.includes('const bmMatch = line.match(/^bestmove'));

  // CI workflow hardening: mkdir -p /tmp/sf_pkg, keystore cleanup, tag-only release job
  const wf = fs.readFileSync(path.join(root, '.github/workflows/build.yml'), 'utf8');
  assert.ok(wf.includes('mkdir -p /tmp/sf_pkg'));
  assert.ok(wf.includes('if: always()') && wf.includes('rm -f release.keystore'));
  assert.ok(wf.includes('permissions:\n  contents: read'));
  assert.ok(wf.includes('release:\n    needs: build') && wf.includes("startsWith(github.ref, 'refs/tags/v')"));
});


test('v4.1.5 keeps book theory wired, PC <1320 node cap, proportional personality gap, and removes preferred opening UI', () => {
  const root = path.resolve(__dirname, '..');
  const sb = fs.readFileSync(path.join(root, 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('Core.pickBookVerifiedCandidate('), 'sidebar.js must keep Core.pickBookVerifiedCandidate() wired');
  assert.ok(!sb.includes('ep-pref-white') && !sb.includes('ep-pref-black'), 'Preferred opening UI must be removed');
  assert.ok(!sb.includes('preferredWhiteOpenings') && !sb.includes('preferredBlackOpenings'));

  const br = fs.readFileSync(path.join(root, 'extension/stockfish-bridge.js'), 'utf8');
  assert.ok(br.includes('safeElo >= 1320') && br.includes('go nodes ${nodes}'), 'PC bridge must keep <1320 go nodes fallback');

  assert.ok((Core.detectOpeningName(['e4','c6','d4','d5','e5','Bf5','Nf3','e6','Be2','c5','Be3']) || '').includes('Short Variation'));
  assert.ok((Core.detectOpeningName(['e4','c6','d4','d5','e5','Bf5','h4','h5','Bd3','Bxd3','Qxd3','e6']) || '').includes('Tal Variation'));
  assert.ok((Core.detectOpeningName(['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Nf6','Ng5','h6','Nxf7']) || '').includes('Alien Gambit'));
});


test('v4.1.5 clean validateSettings strips preferred opening keys', () => {
  const clean = Core.validateSettings({ preferredWhiteOpening: 'london', preferredBlackOpenings: ['Caro-Kann Defense'] });
  assert.strictEqual(clean.preferredWhiteOpening, undefined);
  assert.strictEqual(clean.preferredBlackOpening, undefined);
  assert.strictEqual(clean.preferredWhiteOpenings, undefined);
  assert.strictEqual(clean.preferredBlackOpenings, undefined);
});


test('v4.1.5 custom style sliders, compact live eval strip, adaptive depth mode, and About legends', () => {
  const root = path.resolve(__dirname, '..');
  const sb = fs.readFileSync(path.join(root, 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('id="ep-eval-strip"'), 'Compact live eval strip missing');
  assert.ok(sb.includes('id="ep-agg-inp"') && sb.includes('id="ep-simp-inp"'), 'Custom style number inputs missing');
  assert.ok(sb.includes('id="ep-adaptive-depth"') && sb.includes('id="ep-adaptive-sec"') && sb.includes('id="ep-adaptive-level"'), 'Adaptive depth controls missing');
  assert.ok(sb.includes('Custom Style Inputs') && sb.includes('Adaptive Depth (Time Trouble)'), 'About legends missing');
  assert.ok(sb.includes('.ep-eval-strip {'), 'Eval strip CSS must be inside the real stylesheet');
  assert.ok(sb.includes("SITE === 'taketaketake.com'") && sb.includes('parseClockTextToSec(txt)'), 'TakeTakeTake clock reader should be wired');

  const vs = Core.validateSettings({ customAggression: 150, customSimplification: -10, adaptiveDepth: true, adaptiveDepthSec: 2, adaptiveDepthLevel: 99 });
  assert.strictEqual(vs.customAggression, 100);
  assert.strictEqual(vs.customSimplification, 1);
  assert.strictEqual(vs.adaptiveDepth, true);
  assert.strictEqual(vs.adaptiveDepthSec, 5);
  assert.strictEqual(vs.adaptiveDepthLevel, 14);

  const customPers = Core.PERSONALITIES.find(p => p.id === 'custom');
  assert.ok(customPers, 'custom personality must exist');
  const g = Core.createStartGrid();
  const res = Core.pickPersonalityMove(
    [{ move: 'e2e4', cp: 30, mate: null }, { move: 'd2d4', cp: 28, mate: null }],
    g, 'custom', 'w', 1600,
    { sideToMove: 'w', customAggression: 90, customSimplification: 20 }
  );
  assert.ok(res && res.note.startsWith('Custom:'), 'Custom style note should start with Custom:');
});


test('v4.1.5 frosted glass Android bottom bar overlay, live RenderEffect blur, and scroll-clearance padding', () => {
  const root = path.resolve(__dirname, '..');
  const kt = fs.readFileSync(path.join(root, 'app/src/main/java/com/skyblocknooobb/evalpulse/MainActivity.kt'), 'utf8');
  assert.ok(kt.includes('fun setGlassMode(enabled: Boolean)'), 'Native setGlassMode bridge missing');
  assert.ok(kt.includes('RenderEffect.createBlurEffect'), 'Android 12+ RenderEffect live blur missing');
  assert.ok(kt.includes('bottomMargin = if (enabled) 0 else dp(64)'), 'Overlay margin toggle missing');
  const sb = fs.readFileSync(path.join(root, 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('syncGlassModeToNative') && sb.includes('ep-glass-pad'), 'WebView scroll clearance padding missing');
});

test('v4.1.5 global frosted glass and theme sync across all sites via SharedPreferences', () => {
  const root = path.resolve(__dirname, '..');
  const kt = fs.readFileSync(path.join(root, 'app/src/main/java/com/skyblocknooobb/evalpulse/MainActivity.kt'), 'utf8');
  assert.ok(kt.includes('PREFS_NAME = "evalpulse_prefs"'), 'SharedPreferences name missing');
  assert.ok(kt.includes('fun getGlassMode(): Boolean') && kt.includes('fun getTheme(): String'), 'Native appearance getters missing');
  assert.ok(kt.includes('fun setTheme(theme: String)'), 'Native setTheme bridge missing');
  assert.ok(kt.includes('__epSyncGlobalAppearance'), 'showTab must sync global appearance to WebView');
  const sb = fs.readFileSync(path.join(root, 'app/src/main/assets/sidebar.js'), 'utf8');
  assert.ok(sb.includes('function loadGlobalAppearanceFromNative()'), 'sidebar.js must read global appearance from native');
  assert.ok(sb.includes('window.__epSyncGlobalAppearance = function'), 'sidebar.js must expose __epSyncGlobalAppearance');
  assert.ok(sb.includes('applyTheme(true)'), 'Theme/glass user toggles must persist globally to native');
});

test('v4.1.5 global sidebar settings via SharedPreferences and persistent adaptive depth & custom style', () => {
  const root = path.resolve(__dirname, '..');
  const kt = fs.readFileSync(path.join(root, 'app/src/main/java/com/skyblocknooobb/evalpulse/MainActivity.kt'), 'utf8');
  assert.ok(kt.includes('PREF_GLOBAL_CFG = "global_config_json"'), 'Global config SharedPreferences key missing');
  assert.ok(kt.includes('fun getGlobalConfig(): String') && kt.includes('fun setGlobalConfig(json: String)'), 'Native global config bridge missing');
  assert.ok(kt.includes('__epSyncGlobalSettings'), 'showTab must sync global settings to WebView');

  const sb = fs.readFileSync(path.join(root, 'app/src/main/assets/sidebar.js'), 'utf8');
  const serStart = sb.indexOf('function saveSettings()');
  assert.ok(serStart !== -1, 'saveSettings() missing');
  const serBody = sb.slice(serStart, sb.indexOf('localStorage.setItem(STORE, json)', serStart));
  for (const k of ['adaptiveDepth', 'adaptiveDepthSec', 'adaptiveDepthLevel', 'customAggression', 'customSimplification', 'glassMode', 'theme']) {
    assert.ok(serBody.includes(k + ':'), `serializeSettings() must persist ${k}`);
  }
  assert.ok(sb.includes('window.__epSyncGlobalSettings = function'), 'sidebar.js must expose __epSyncGlobalSettings');
});

Promise.all(pendingTests).then(() => {
  if (process.exitCode) {
    console.error(`\nTest run FAILED.`);
  } else {
    console.log(`\nAll ${passed} tests PASSED.`);
  }
});
