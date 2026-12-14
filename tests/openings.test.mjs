import test from 'node:test';
import assert from 'node:assert/strict';
import { rowsToEntries } from '../tools/build-openings.mjs';

test('opening rows are keyed by placement and side to move', () => {
  const m = rowsToEntries('eco\tname\tpgn\nB00\tKing\'s Pawn Game\t1. e4\nC20\tKing\'s Pawn Game: Test\t1. e4 e5\n');
  assert.equal(m.get('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b').name, "King's Pawn Game");
  assert.equal(m.get('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w').eco, 'C20');
});
