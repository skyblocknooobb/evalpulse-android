# EvalPulse

EvalPulse is an open-source Android Chess.com companion powered by a locally bundled Stockfish 19 engine. It provides a compact analysis HUD, board-state observation, best-move arrows, and local FEN analysis.

> [!IMPORTANT]
> **Fair-play boundary:** Board-based engine assistance is enabled only on Chess.com computer games and analysis positions. It is disabled in live games against human opponents. Do not use engine assistance where platform rules prohibit it. EvalPulse does not automate moves, simulate human behavior, or attempt to evade fair-play systems.

## Features

- **Chess.com WebView:** Opens Chess.com inside the Android app. The overlay is injected only on Chess.com pages.
- **Local Stockfish analysis:** Position evaluation runs on-device through the UCI engine.
- **Analysis HUD:** Displays the principal engine move, evaluation, alternate line, and expected reply arrow.
- **Board observation:** Reads the visible Chess.com board and refreshes analysis as the position changes.
- **Offline FEN analysis:** Paste a six-field FEN into the HUD and analyze it with the local engine without needing a detected board. The Chess.com WebView still provides the app shell and requires network access to load.
- **Configurable engine resources:** Choose thread count and hash size, and set analysis depth.
- **FEN state tracking:** Tracks piece placement, side to move, castling rights, en-passant targets, and move counters from observed board changes. When a game is opened mid-position, historical metadata cannot be recovered from the board alone; castling rights are therefore treated conservatively and the counters begin from the observed session.

## Screenshots

| Board and HUD | Analysis |
|---|---|
| ![Board Overview](assets/board.jpg) | ![Analysis HUD](assets/analyze.jpg) |

## Install

1. Download the latest APK from [GitHub Releases](https://github.com/skyblocknooobb/evalpulse-android/releases).
2. Install it on a supported Android device.
3. Launch EvalPulse; Chess.com opens in the embedded WebView.

The bundled engine targets `arm64-v8a`. 32-bit ARM devices are not supported by the current build.

## Build from source

Requirements: JDK 17 and Android SDK (compile SDK 34, minimum Android API 26).

The GitHub Actions workflow downloads the official Stockfish 19 Android ARM64 archive, packages it as `libstockfish19.so`, validates the overlay JavaScript syntax, and builds the APK.

```bash
./gradlew assembleDebug
```

For a signed release build, configure the repository secrets used by the workflow: `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, and `KEY_PASSWORD`.

## License

The Android wrapper source is MIT-licensed. The bundled Stockfish engine is GPLv3; see the upstream [Stockfish project](https://github.com/official-stockfish/Stockfish) and its license for the engine's terms.
