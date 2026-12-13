# EvalPulse v3

EvalPulse is an open-source Android Chess.com companion and local chess analysis studio powered by bundled Stockfish 19.

## What changed
- Rebuilt the overlay as a responsive analysis studio with Analysis, Explore, Training, Library, and Settings workspaces while retaining the existing cyan/mint/navy colorway.
- Added separate maximum-engine and rating-limited analysis modes with a 800–3190 Elo control.
- Stockfish native UCI Elo is used where supported (1320+); lower values map to Skill Level as an approximation, not a calibrated human rating.
- Added MultiPV candidates, principal variations, evaluation, depth, nodes, and nodes/second.
- Added offline FEN validation, saved positions, and UCI move-finding practice.
- Improved native UCI command synchronization, bounded settings, FEN validation, and WebView navigation restrictions.
- Added JavaScript analysis-core tests to CI.

## Chess.com board support
Board observation is limited to Chess.com computer-game and analysis/review contexts. It does not activate engine recommendations in human-versus-human live games. DOM-derived FEN may not include historical castling rights, en-passant target, move counters, or correct side-to-move; when the page does not expose a full FEN, EvalPulse uses a best-effort position. Paste a complete FEN for exact analysis.

## Rating simulation caveat
The Elo control adjusts Stockfish playing-strength settings; it does not reproduce a particular human style or guarantee a particular Chess.com rating. Low ratings below the engine's native UCI Elo range are approximated with Skill Level.

## Build and test
Requirements: JDK 17, Android SDK compile SDK 34, and Node.js 20. Run node --check on both JavaScript assets, node tools/test-analysis-core.mjs, and ./gradlew assembleDebug. GitHub Actions runs JS checks before building the ARM64 APK.

## Licensing
Wrapper source is MIT. Stockfish is GPLv3; consult upstream licensing and source-distribution requirements when redistributing binaries.

Original contributors: SaverinOnRails and ferdianhafid. Maintained by Skyblocknooobb.