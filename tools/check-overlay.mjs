import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const overlay = readFileSync('app/src/main/assets/overlay.js', 'utf8');
const activity = readFileSync('app/src/main/java/com/skyblocknooobb/evalpulse/MainActivity.kt', 'utf8');

assert.match(overlay, /function isAllowedAnalysisContext\(\)/);
assert.match(overlay, /path\.includes\('\/play\/computer'\).*path\.includes\('\/analysis'\)/);
assert.match(overlay, /Analyze FEN Locally/);
assert.match(overlay, /function inferBoardMove\(/);
assert.match(overlay, /function updateFenCounters\(/);
assert.doesNotMatch(overlay, /lichess|autoPlayTimer|ep-autoplay|timePressureSim|humanVarPct|pickPersonalityMove|executeAutoPlayMove/i);
assert.doesNotMatch(activity, /lichess/i);
assert.match(activity, /fun analyze\(fen: String, depth: Int\)/);
assert.match(activity, /private fun isValidFen\(/);

console.log('EvalPulse source checks passed.');
