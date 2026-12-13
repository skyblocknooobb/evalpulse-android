# EvalPulse

**A native Android chess-analysis companion for Chess.com, powered by Stockfish 19.**

EvalPulse embeds Stockfish locally and presents a compact analysis HUD alongside supported Chess.com analysis and computer-game boards. Evaluations run on-device; positions are not sent to a third-party analysis service.

> [!IMPORTANT]
> EvalPulse is intended for post-game study, Chess.com analysis boards, and games against computer opponents. Do not use engine assistance during games against human opponents or in any setting where outside assistance is prohibited. Respect Chess.com's fair-play rules and event regulations.

## Features

- Local Stockfish 19 engine for on-device position evaluation.
- Chess.com integration with board observation and a compact, movable analysis HUD.
- Live board updates while studying supported analysis positions and computer games.
- Evaluation display and move arrows for the engine's principal variation.
- Adjustable Elo limit from 800 to 3200, including unrestricted engine strength at 3200.
- Search depth control and configurable engine thread and hash settings.
- Persistent preferences stored locally in the Chess.com WebView.
- FEN snapshot export for copying a detected board position.
- No account sign-in to EvalPulse and no external engine-analysis API.

Lichess integration, move autoplay, simulated-human pacing, and personality-style move selection have been removed. EvalPulse does not automate moves or attempt to disguise engine assistance.

## Screenshots

The repository's existing screenshots are retained in the assets directory. They may depict older interface elements that have since been removed; updated screenshots should be added when available.

## Installation

1. Download an APK from the latest [GitHub Actions artifacts](https://github.com/skyblocknooobb/evalpulse-android/actions) or a published release.
2. Install it on a 64-bit Android device (arm64-v8a, Android 8.0 / API 26 or later).
3. Open EvalPulse and navigate to a supported Chess.com analysis or computer-game board.
4. Start analysis from the EvalPulse HUD.

The app loads Chess.com in its embedded WebView. It requires internet access to load the site; Stockfish analysis itself runs locally.

## Usage

- Open a Chess.com analysis board or a game against the computer.
- Select Start analysis to evaluate the current position.
- Adjust the Elo limit and depth to trade engine strength and response time.
- Configure Stockfish threads and hash allocation in Settings.
- Use Copy FEN to export the detected board snapshot.
- Stop analysis when finished.

The board observer tracks visible piece placement. FEN metadata that cannot be reliably recovered from the page's visible board state (for example, historical castling rights or en-passant state) may be incomplete. Treat exported FEN as a snapshot for review, and verify special-move metadata before relying on it for exact game reconstruction.

## Development

### Requirements

- JDK 17
- Android SDK with API 34
- Gradle compatible with Android Gradle Plugin 8.5.2

### Build

The repository does not currently include the Gradle wrapper. With Gradle installed:

~~~bash
gradle testDebugUnitTest
gradle lintDebug
gradle assembleDebug
gradle assembleRelease
~~~

The GitHub Actions workflow downloads the official Stockfish 19 Android ARM64 binary, runs tests and lint, builds debug and release APKs, and uploads both APK artifacts. A release build is unsigned unless signing secrets are configured.

### Project structure

~~~text
app/
  src/main/
    assets/overlay.js                 # Chess.com HUD and board observer
    java/.../MainActivity.kt           # Android WebView and native UCI bridge
    java/.../UciFenValidator.kt       # UCI/FEN input validation
    jniLibs/arm64-v8a/                # CI-provided Stockfish binary
.github/workflows/build.yml           # Android CI
assets/                                # Project screenshots
~~~

## Engine and licensing

The inspected repository revision does not contain a root-level LICENSE file, so the wrapper's licensing terms are not asserted here. Before redistributing the wrapper source, the maintainers should add the license they are authorized to grant. Stockfish is a separate GPLv3-licensed component; the CI workflow downloads the upstream Stockfish 19 Android binary at build time. Consult the upstream [Stockfish repository](https://github.com/official-stockfish/Stockfish) for source, license, and distribution obligations.

## Contributing

Bug reports and focused pull requests are welcome. Please include device/Android version, Chess.com page type, reproduction steps, and relevant logs. Do not include account credentials, private game links, or personal information in issues.

Contributions must not add move automation, human-behavior simulation, detection evasion, or functionality intended to provide engine assistance in human-versus-human games.

## Links

- [Source repository](https://github.com/skyblocknooobb/evalpulse-android)
- [Issues](https://github.com/skyblocknooobb/evalpulse-android/issues)
- [Actions and build artifacts](https://github.com/skyblocknooobb/evalpulse-android/actions)
- [Stockfish](https://github.com/official-stockfish/Stockfish)

---

Original project by SaverinOnRails and ferdianhafid; maintained by Skyblocknooobb.
