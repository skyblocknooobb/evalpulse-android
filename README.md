# EvalPulse

**Local Stockfish analysis for Chess.com on Android.** EvalPulse wraps Chess.com in a WebView, adds a live evaluation HUD on bot games and the analysis board, and includes an offline analysis board for any FEN or PGN. The engine runs on your device; nothing is sent to an analysis server.

> [!IMPORTANT]
> Live analysis only runs on **bot games, the analysis board (including game review) and practice**. It pauses on games against human opponents, where engine assistance violates Chess.com's rules. EvalPulse is open source and anyone can fork it, but this project does not support, and will not accept changes for, using an engine in games against people.

## Features

* **Live analysis** on Chess.com: evaluation bar, score from White's point of view, 1–3 engine lines in standard notation, depth and speed, best-move arrow and optional expected-reply arrow.
* **Arrows that mean something.** Your moves are solid cyan, your opponent's are red and dashed, whoever is on move. They follow the board's orientation and are redrawn if Chess.com re-renders the board.
* **Compact mode, light/dark themes.** Collapse the HUD to a one-line strip (evaluation, bar, best move) so the board stays clear; choose dark, light or follow the phone.
* **Moves tab and game hand-off.** Every tracked game is recorded with a quality colour per move. Copy it as PGN, or send it to the offline board for a full-game review in one tap.
* **Quick Elo presets** (800 / 1200 / 1600 / 2000 / 2400 / Max) and an evaluation display switch between pawns and win chance.
* **Engine recovery.** If the engine process dies, the HUD offers a one-tap restart.
* **Move quality and history.** After each move the HUD grades it from the change in engine win chance, and a small graph shows the evaluation across the game.
* **Correct position tracking.** Moves on the board are matched against a built-in legal-move generator, so FENs carry the true side to move, castling rights, en passant square and move counters. Checkmate and stalemate are detected without bothering the engine.
* **Never shows stale results.** A UCI session layer drops all output from a superseded search before starting the next one.
* **Opening names** (ECO) from the Lichess opening dataset (CC0), looked up locally.
* **Offline analysis board.** Paste a FEN or PGN, step through moves, see live evaluation, and run a full-game review with an evaluation graph and move classification (inaccuracy ≥10 %, mistake ≥20 %, blunder ≥30 % win-chance loss, Lichess-style thresholds).
* **Play-strength (Elo) slider** (800–3200): see what a player of that rating would choose, e.g. a 2100. 3200 is full engine strength. The engine's own evaluation lines stay visible alongside the chosen move.
* **Settings** for depth (6–30), lines, threads, hash and arrows, saved between launches.
* **Local engine:** Stockfish 19 for `arm64-v8a`, bundled by the release workflow.

## Install

Download the latest APK from [Releases](https://github.com/skyblocknooobb/evalpulse-android/releases/latest) and install it (allow unknown sources if prompted). If an older debug build is installed, uninstall it first. EvalPulse needs only the `INTERNET` permission and a 64-bit ARM phone.

## Usage

1. Open a **bot game** (the app starts on `chess.com/play/computer`) or `chess.com/analysis`.
2. Tap **Start analysis** in the EvalPulse panel (or enable *Start when a board is open*).
3. Tap **Offline board** for the offline analysis board; **Chess.com** returns to the site.

## Build and test

```bash
npm install && npm test                  # chess core + overlay tests (Node 20+)
node tools/build-openings.mjs            # generate the opening book asset (optional)
gradle testDebugUnitTest assembleDebug   # Kotlin tests and debug APK (JDK 17, Android SDK, Gradle 8.9+)
```
CI (`.github/workflows/build.yml`) runs the JS tests, Kotlin tests, lint and a debug build on every PR. On pushes to `main`/`working` it downloads the official Stockfish 19 Android binary and builds a release APK. Without `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` and `KEY_PASSWORD` secrets the APK is debug-signed.

## Project structure

| Path | Purpose |
| --- | --- |
| `app/src/main/assets/chess-core.js` | Move generation, FEN/SAN/PGN, UCI parsing, page gate (pure, tested) |
| `app/src/main/assets/overlay.js` | HUD injected into Chess.com |
| `app/src/main/assets/analysis.html`, `analysis.js` | Offline analysis board |
| `app/src/main/java/com/skyblocknooobb/evalpulse/` | WebView host, engine process, UCI session, bridge validation |
| `tests/`, `app/src/test/` | Node and Kotlin tests |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

* **Wrapper code** (Kotlin, JavaScript, layouts, scripts) is licensed under the **MIT License**.
* **Stockfish** (`libstockfish19.so`) is the unmodified official Stockfish 19 Android release, licensed **GPLv3**. Binary distributions that bundle it are a combined work governed by GPLv3.
* **Opening names** come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).

*Original by SaverinOnRails & ferdianhafid · Modified by Skyblocknooobb*
