import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../app/src/main/assets/chess-core.js');
const P = (f) => C.parseFen(f);

test('perft start position', () => {
  const s = P(C.START_FEN);
  assert.equal(C.perft(s, 1), 20); assert.equal(C.perft(s, 2), 400); assert.equal(C.perft(s, 3), 8902); assert.equal(C.perft(s, 4), 197281);
});
test('perft kiwipete (castling, ep, promotions, pins)', () => {
  const k = P('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  assert.equal(C.perft(k, 1), 48); assert.equal(C.perft(k, 2), 2039); assert.equal(C.perft(k, 3), 97862);
});
test('perft position 3 (ep discovered check)', () => {
  const p = P('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
  assert.equal(C.perft(p, 1), 14); assert.equal(C.perft(p, 2), 191); assert.equal(C.perft(p, 3), 2812); assert.equal(C.perft(p, 4), 43238);
});
test('perft position 4 and 5', () => {
  const p4 = P('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1');
  assert.equal(C.perft(p4, 1), 6); assert.equal(C.perft(p4, 2), 264); assert.equal(C.perft(p4, 3), 9467);
  const p5 = P('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8');
  assert.equal(C.perft(p5, 1), 44); assert.equal(C.perft(p5, 2), 1486); assert.equal(C.perft(p5, 3), 62379);
});
test('FEN round trip and rejection of bad input', () => {
  const f = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  assert.equal(C.toFen(P(f)), f);
  for (const bad of ['', 'x', '8/8/8/8/8/8/8/8 w - - 0 1', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1', C.START_FEN + '\nquit']) {
    assert.equal(C.isValidFen(bad), false, JSON.stringify(bad));
  }
  assert.equal(C.isValidFen(C.START_FEN), true);
});
test('checkmate, stalemate, insufficient material, fifty-move', () => {
  assert.deepEqual(C.status(P('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3')).reason, 'checkmate');
  assert.equal(C.status(P('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).reason, 'stalemate');
  assert.equal(C.status(P('8/8/4k3/8/8/3K4/8/8 w - - 0 1')).reason, 'insufficient material');
  assert.equal(C.status(P('8/8/4k3/8/8/3K4/7R/8 w - - 100 90')).reason, 'fifty-move rule');
});
test('SAN generation and parsing incl. disambiguation, castling, promotion', () => {
  let pos = P(C.START_FEN);
  for (const san of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O']) { const m = C.parseSan(pos, san); assert.ok(m, san); assert.equal(C.toSan(pos, m), san); pos = C.applyMove(pos, m); }
  assert.equal(pos.castling, 'kq');
  const dis = P('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
  assert.equal(C.toSan(dis, C.findMove(dis, 'a1b1')), 'Rb1'); // only one rook can reach b1
  const two = P('7k/8/8/8/8/8/8/R3R1K1 w - - 0 1');
  assert.equal(C.toSan(two, C.findMove(two, 'a1c1')), 'Rac1');
  const pr = P('7k/P7/8/8/8/8/8/K7 w - - 0 1');
  assert.equal(C.toSan(pr, C.findMove(pr, 'a7a8q')), 'a8=Q+');
});
test('en passant square is only set after a double push and capture works', () => {
  let pos = P(C.START_FEN);
  for (const u of ['e2e4', 'a7a6', 'e4e5', 'd7d5']) pos = C.applyMove(pos, C.findMove(pos, u));
  assert.equal(C.toFen(pos).split(' ')[3], 'd6');
  const ep = C.findMove(pos, 'e5d6'); assert.ok(ep && ep.ep);
  const after = C.applyMove(pos, ep);
  assert.equal(after.board[C.sqIndex('d5')], null);
});
test('castling rights are revoked when a rook is captured', () => {
  let pos = P('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  pos = C.applyMove(pos, C.findMove(pos, 'a1a8'));
  assert.equal(pos.castling, 'Kk');
});
test('tracker follows a game and recovers exact FEN fields', () => {
  const t = C.createTracker();
  let pos = P(C.START_FEN);
  const first = t.update(C.placementOf(pos.board), 'w');
  assert.equal(first.how, 'start');
  for (const u of ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'a7a6']) {
    const m = C.findMove(pos, u); pos = C.applyMove(pos, m);
    const r = t.update(C.placementOf(pos.board), pos.turn);
    assert.equal(r.how, 'move'); assert.equal(C.toFen(r.pos), C.toFen(pos));
  }
});
test('tracker handles a pawn double push (ep field) and jumps', () => {
  const t = C.createTracker(); let pos = P(C.START_FEN); t.update(C.placementOf(pos.board), 'w');
  pos = C.applyMove(pos, C.findMove(pos, 'e2e4'));
  const r = t.update(C.placementOf(pos.board), 'b');
  assert.equal(C.toFen(r.pos).split(' ')[3], 'e3');
  const jump = t.update('4k3/8/8/8/8/8/4P3/4K3', 'w');
  assert.equal(jump.how, 'jump'); assert.equal(jump.pos.turn, 'w');
});
test('UCI info parsing, score conversion and formatting', () => {
  const i = C.parseInfo('info depth 18 seldepth 25 multipv 2 score cp -35 nodes 1200000 nps 900000 hashfull 20 time 1300 pv e7e5 g1f3 b8c6');
  assert.equal(i.depth, 18); assert.equal(i.multipv, 2); assert.equal(i.cp, -35); assert.deepEqual(i.pv, ['e7e5', 'g1f3', 'b8c6']);
  assert.equal(C.formatScore(C.whiteScore(i, 'b')), '+0.35');
  assert.equal(C.formatScore(C.whiteScore(C.parseInfo('info depth 9 score mate -3 pv a1a2'), 'w')), '-M3');
  assert.equal(C.parseInfo('info string NNUE evaluation using nn.bin'), null);
  assert.equal(C.parseInfo('info depth 5 currmove e2e4 currmovenumber 1'), null);
  assert.ok(C.barPercent({ cp: 0, mate: null }) === 50 && C.barPercent({ cp: 300, mate: null }) > 70 && C.barPercent({ cp: null, mate: -2 }) === 0);
});
test('PV to SAN', () => {
  assert.deepEqual(C.pvToSan(P(C.START_FEN), ['e2e4', 'e7e5', 'g1f3'], 3), ['1. e4', 'e5', '2. Nf3']);
  const afterE4 = C.applyMove(P(C.START_FEN), C.findMove(P(C.START_FEN), 'e2e4'));
  assert.equal(C.pvToSan(afterE4, ['e7e5'])[0], '1... e5');
});
test('live analysis context gate (Chess.com only; bot, analysis, practice allowed)', () => {
  const ok = (u) => C.contextFor(u).allowed;
  assert.equal(ok('https://www.chess.com/play/computer'), true);
  assert.equal(ok('https://www.chess.com/analysis'), true);
  assert.equal(ok('https://www.chess.com/analysis/game/live/123?tab=review'), true);
  assert.equal(ok('https://www.chess.com/play/online'), false);
  assert.equal(ok('https://www.chess.com/game/live/123'), false);
  assert.equal(ok('https://www.chess.com/play'), false);
  assert.equal(ok('https://lichess.org/analysis'), false);
  assert.equal(ok('https://evil.com/?https://www.chess.com/analysis'), false);
  assert.equal(ok('https://notchess.com/analysis'), false);
});
test('PGN parsing handles tags, comments, variations, NAGs and results', () => {
  const r = C.parsePgn('[Event "x"]\n[White "A"]\n\n1. e4 {best by test} e5 (1... c5 2. Nf3) 2. Nf3 $1 Nc6 3. Bb5 a6 1/2-1/2');
  assert.equal(r.error, null); assert.equal(r.headers.White, 'A'); assert.deepEqual(r.moves.map((m) => m.san), ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
  assert.equal(r.moves[0].uci, 'e2e4');
  assert.match(C.parsePgn('1. e4 e5 2. Qxh7').error, /Qxh7/);
});
test('PGN with FEN setup header', () => {
  const r = C.parsePgn('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 Kd7');
  assert.equal(r.error, null); assert.equal(r.moves.length, 2);
});
test('win percent and classification thresholds', () => {
  assert.ok(Math.abs(C.winPercent({ cp: 0, mate: null }) - 50) < 1e-9);
  assert.equal(C.classifyLoss(0), 'best'); assert.equal(C.classifyLoss(5), 'good'); assert.equal(C.classifyLoss(12), 'inaccuracy');
  assert.equal(C.classifyLoss(25), 'mistake'); assert.equal(C.classifyLoss(45), 'blunder');
});
test('tracker keeps exact state when two plies happen between observations (fast play)', () => {
  const t = C.createTracker(); let pos = P(C.START_FEN); t.update(C.placementOf(pos.board), 'w');
  for (const u of ['e2e4', 'd7d5']) pos = C.applyMove(pos, C.findMove(pos, u));
  const r = t.update(C.placementOf(pos.board), 'w');
  assert.equal(r.how, 'moves'); assert.equal(C.toFen(r.pos), C.toFen(pos)); assert.equal(r.pos.turn, 'w');
  // and a normal single move afterwards still tracks exactly
  const m = C.findMove(pos, 'e4e5'); pos = C.applyMove(pos, m);
  assert.equal(C.toFen(t.update(C.placementOf(pos.board), 'b').pos), C.toFen(pos));
});
test('a wrong side-to-move hint is corrected when the other side would be in check', () => {
  const t = C.createTracker();
  // White king on e1 is attacked by the black queen on h4, so it must be White to move (fool's mate position).
  const r = t.update('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR', 'b');
  assert.equal(r.pos.turn, 'w');
});
test('PGN export round-trips through the parser, including custom start positions and Black-first lines', () => {
  const r = C.parsePgn('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6');
  const pgn = C.toPgn(C.START_FEN, r.moves.map((m) => m.san));
  const back = C.parsePgn(pgn); assert.equal(back.error, null); assert.deepEqual(back.moves.map((m) => m.san), r.moves.map((m) => m.san));
  const fen = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 7';
  const p2 = C.toPgn(fen, ['Kd7', 'e4']); assert.match(p2, /\[FEN "4k3/); assert.match(p2, /7\.\.\. Kd7 8\. e4/);
  assert.deepEqual(C.parsePgn(p2).moves.map((m) => m.san), ['Kd7', 'e4']);
});
