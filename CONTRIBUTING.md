# Contributing

Thanks for helping improve EvalPulse.

## Scope
EvalPulse is a **chess analysis** app: live engine analysis on Chess.com bot games, the analysis board and practice, plus an offline analysis board. Contributions that automate moves, imitate human play, hide engine use or enable analysis in games against human opponents are out of scope and will not be merged.

## Setup
```bash
npm install            # JS test tooling (jsdom)
npm test               # chess logic + overlay tests, no Android SDK needed
node tools/build-openings.mjs   # optional: generate the opening book asset
gradle testDebugUnitTest        # Kotlin unit tests (needs JDK 17 + Android SDK, Gradle 8.9+)
```
The Stockfish binary is downloaded by CI (`.github/workflows/build.yml`); to run on a device locally, place an arm64 Stockfish build at `app/src/main/jniLibs/arm64-v8a/libstockfish19.so`.

## Layout
- `app/src/main/assets/chess-core.js` – pure chess logic (move generation, FEN/SAN/PGN, UCI parsing, page gate). No DOM; fully unit tested.
- `app/src/main/assets/overlay.js` – the HUD injected into Chess.com.
- `app/src/main/assets/analysis.html|js` – the offline analysis board.
- `app/src/main/java/.../UciSession.kt` – UCI state machine that guarantees stale engine output is dropped.
- `app/src/main/java/.../BridgeGuard.kt` – validation for everything coming from page JavaScript.
- `tests/` – Node tests; `app/src/test/` – Kotlin tests.

## Pull requests
Keep changes focused, add tests for chess or protocol logic, and say how you tested on a device.
