# EvalPulse

A streamlined, 100% open-source chess analysis companion for **Android** (`com.skyblocknooobb.evalpulse`) and **desktop/mobile browsers** (Chrome, Edge, Brave, and Firefox). Powered on Android by the official local ARM64 **Stockfish 19** binary (`libstockfish19.so`) and in the browser extension by a local single-threaded Stockfish WASM Web Worker. Built as a free, offline-first technical experiment and local analysis tool, **EvalPulse** overlays **Chess.com**, **Lichess**, and **TakeTakeTake** with a minimalist HUD, ECO opening detection, persistent threat arrows, and 9 engine personalities.

> [!WARNING]
> **Disclaimer & Boundary:** Let's be direct—given its overlay HUD and real-time analysis, this tool could be misused in live games. **In no way do I condone cheating.** This project was built purely as an open-source technical experiment and local analysis tool. Using real-time engine assistance in games against human opponents violates platform Terms of Service and will result in an account ban. You assume full responsibility for how you use this software. **The author does not provide support for use in live games, and issues opened about bans or account flags will be closed.**

## Highlights (v3.8.0)

- **L-Shaped Knight Arrows & Thin Outlines:** Knight moves render as smooth rounded L-shaped SVG paths (2-square leg first), and every arrow + arrowhead has a thin dark outline for crisp contrast on any board theme.
- **Merged Alt #1 Arrow (`Active Elo` / `3200 Max`):** Choose whether **Alt #1** shows your active Elo's #1 line or the full-strength **3200 (Max)** best move (also toggleable from the **3200 Alt** quick chip on Analyze). Automatically hides when identical to Primary so duplicate arrows never stack.
- **Customizable Apple HIG Arrow Colors:** Styled circular color wells for Primary, Alt #1, Threat, and Forced Mate with live hex badges, Reset button, and auto-synced About legend swatches.
- **Exact Fluctuating Elo (Your Turn Only):** Number-input Min–Max range rolls exact whole integers on your turn only (e.g. `1834`, `1932`). Opponent turns always calculate at **3200 (Max)**.
- **Engine Defaults & Limits:** Default **2 Threads / 64 MB Hash** (tuned for 2+6 mobile chips like Dimensity 6080 5G), expandable up to **8 Threads / 512 MB Hash** on Android (`libstockfish19.so`). *(Browser extension uses single-threaded Stockfish WASM for cross-origin compatibility.)*
- **Live Opening Book Hints & Forced-Mate Premoves:** Offline ECO opening recognition with next expected book moves, plus strictly forced-only mate premove arrows (stays visible during the opponent's forced reply).
- **One-Click Extension Permissions & Frosted Glass UI:** Popup prompts directly for site access (`Allow on <site>`), and Apple HIG Dark/Light Frosted Glass covers every nested card, input, and dropdown.

## Features

* **100% Open-Source, Free & Local:** No accounts, no subscriptions, no paywalls, and no external engine servers. On Android, Stockfish 19 runs locally on-device (`arm64-v8a`), fetched unmodified from the official upstream release by `.github/workflows/build.yml`.
* **Chess.com, Lichess & TakeTakeTake Support:** Dedicated site tabs and DOM observers supporting Chess.com (`wc-chess-board`), Lichess (`cg-board`), and TakeTakeTake (canvas board with full SAN move-list replay and `document_start` WebGL `preserveDrawingBuffer` patching).
* **Companion Browser Extension (MV3):** Ships alongside the Android APK from the same codebase (`evalpulse-core.js` and `sidebar.js`) for Chrome, Edge, Brave, and Firefox using a local single-threaded Stockfish WASM worker—no accounts or COOP/COEP headers required.
* **Persistent Local Settings & Export/Import:** Thread count, hash size, Elo, depth, active personality, theme (Dark / Light / Auto), and per-site preferences (`sitePrefs` for `EP` pill position and arrow opacity) persist locally and can be exported/imported as JSON from the **About** tab.
* **9 Elo-Scaled Personalities:** Move selection inside the **Style** tab scales centipawn-gap tolerance with your target Elo so lower-rated settings play more naturally and higher-rated settings stay tighter (full descriptions in-app):
  * **Engine Best**
  * **Human Realistic**
  * **Garry Kasparov**
  * **Mikhail Tal**
  * **Magnus Positional**
  * **Bobby Fischer**
  * **Anatoly Karpov**
  * **Trickster / Trap**
  * **Speed / Bullet**
* **Offline Opening Detection & Position Info:** Longest exact SAN-prefix opening book (including **Caro-Kann Defense · Alien Gambit**, Panov, Fantasy, Stafford, Vienna, Fried Liver, and more) with short style notes and **live next book move suggestions** (`Book: ...`) for the opening phase so you stay in theory, Turn/Move/Board orientation (`⇄` manual flip override scoped per game URL), Material Balance bar, Quick Elo presets (`800`, `1200`, `1500`, `1800`, `2100`, `2400`, `2800`, `Max`), Recent Eval Log, and one-tap **Copy PGN** / **Copy FEN**.
* **Accurate FEN & State Tracking:** Full FEN generation with en passant target squares, halfmove clocks, castling rights, and exact SAN move replay for TakeTakeTake.
* **Elo & Depth Scaling:** Calibrate search depth (`1`–`30`), target Elo (`800`–`3200 = MAX`), Threads (`1`–`4`), Hash (`16`–`256` MB), and MultiPV (`1`–`4`).
* **Forced-Mate Premove Sequence Preview:** When Stockfish finds a mate (`mate > 0`), numbered dashed follow-up arrows (`2`, `3`, `4`) appear **only** along lines where the opponent has strictly **1 legal reply** (no alternate king escape, block, or capture)—visual guide only (zero auto-clicking).
* **Matte & Frosted Glass Overlay HUD (Android & Extension):** Apple Human Interface Guidelines inspired **Dark** (`#0E0E10` / `#1C1C1E` / `#30D158`) and **Light** (`#F2F2F7` / `#FFFFFF` / `#248A3D`) themes with a matching Knight adaptive launcher icon and synced Android chrome, an optional **Frosted Glass UI** toggle (`backdrop-filter: blur(28px) saturate(180%)` with lowered scrim, Matte by default, reduced-transparency fallback), **Inter** variable font (`SIL OFL`, fetched automatically at CI build time for SF Pro-like legibility & tabular numbers), a gesture-safe inset **vertical `EP` pill** on Android (`•` / `EP` / `⇄` / `↻`), and a **fixed bottom-right clickable button** in the PC/Firefox extension. Includes **Alt #1** enabled by default, promotion/underpromotion badges (`=Q`, `=R`, `=B`, `=N`), and persistent opponent threat arrows.
* **Performance & Battery Control:** Uses `requestAnimationFrame`-throttled eval-bar and pill updates, move-list text caching, lazy Stockfish startup scoped to the active tab, and automatic `onPause()` stopping when backgrounded.

## Download & Installation

### Android (`.apk`)

1. Go to the [**Releases**](https://github.com/skyblocknooobb/evalpulse-android/releases/latest) page and download the latest signed **`EvalPulse`** `.apk` asset (or `-unsigned.apk` if built without signing secrets).
2. Install the APK (allow installation from unknown sources if prompted) and launch.
3. *Note: If upgrading from a previous debug build, uninstall the old version first so Android accepts the release signing key.*

### PC / Mac — Chrome, Edge, or Brave (Extension)

1. Download and unzip **`EvalPulse-v3.8.0-extension.zip`** from the latest [**Releases**](https://github.com/skyblocknooobb/evalpulse-android/releases/latest) page.
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode**, click **Load unpacked**, and select the unzipped folder.

### Firefox / Firefox Android (Extension)

1. Download and unzip **`EvalPulse-v3.8.0-extension.zip`**.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and pick `manifest.json` inside the unzipped folder.

### Permissions (Android)

* **Zero Runtime Permissions Required:** Because the HUD injects directly into the embedded WebView rather than drawing over external system apps, EvalPulse requires **no** overlay (`SYSTEM_ALERT_WINDOW`), accessibility, or storage permissions. It only uses standard `INTERNET` access to load Chess.com, Lichess, and TakeTakeTake.

## FAQ & Troubleshooting

* **"App not installed" error when updating:** You likely have an older debug build installed. Uninstall the previous version before installing the signed release APK.
* **HUD or arrows aren't showing up:** Make sure you have an active board loaded, tap the `EP` pill, and tap **Start Analysis**. If switching from a lobby to a game inside a single-page app, tap the **Re-Sync (`↻`)** button next to Start Analysis.
* **Board orientation is backwards on TakeTakeTake:** Tap the **`⇄`** button next to Re-Sync (or the **Board `⇄`** tile inside Position Info). Manual flips are scoped to the current game URL and reset automatically on the next game.
* **Engine takes too long on a move:** Lower **Depth** (e.g., `12`–`16`) or adjust **Threads** / **Hash** in the **Engine** tab.
* **Device compatibility:** The bundled Android binary targets `arm64-v8a` (64-bit Android devices). Older 32-bit (`armeabi-v7a`) devices are not supported out of the box.

## Building from Source

### Prerequisites

* **Node.js 20** (for unit & regression tests)
* **JDK 17**
* **Android SDK** (`compileSdk 34`, `minSdk 26`)
* **Gradle 8.7** (AGP `8.5.2`, Kotlin `1.9.24`)

### Build Instructions

1. Run the core and browser-extension unit test suite:
   ```bash
   node tests/evalpulse.test.js
   ```
2. On GitHub Actions (`.github/workflows/build.yml`), the workflow automatically downloads and extracts the official `stockfish-android-arm64-universal.tar.gz` binary (`sf_19` tag) into `app/src/main/jniLibs/arm64-v8a/libstockfish19.so`, builds the release APK with Gradle `8.7`, and packages the browser extension zip with `evalpulse-core.js`, `sidebar.js`, and a single-threaded Stockfish WASM worker.
3. To build locally with Gradle:
   ```bash
   gradle assembleRelease
   ```
4. To build a signed release APK via GitHub Actions, configure `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, and `KEY_PASSWORD` in your repository secrets.

## License & Compliance

* **Wrapper Source Code:** The app wrapper source code (`app/src/main/java/...`, WebView integration scripts, `evalpulse-core.js`, `sidebar.js`, and `extension/`) is licensed under the **MIT License**.
* **Stockfish Engine & Binary Distribution:** On Android, `libstockfish19.so` is taken from the **unmodified** official [Stockfish 19](https://github.com/official-stockfish/Stockfish) release (`sf_19` tag), downloaded directly by `.github/workflows/build.yml`. No patches are applied to the engine source. Binary distributions of EvalPulse bundle this engine and therefore constitute a combined work governed by the **GNU General Public License v3.0 (GPLv3)**.
* **Launcher Icon:** Classic Staunton knight silhouette from the [cburnett chess set](https://commons.wikimedia.org/wiki/File:Chess_nlt45.svg) by Colin M.L. Burnett (BSD 3-Clause / GPL).

- **v3.7.6**: One-click site permission prompt in the extension popup, toggleable exact-integer fluctuating Elo range (number inputs, no sliders), and full Apple HIG Frosted Glass material audit across all nested cards, inputs, and dropdowns.
- **v3.7.7**: Opponent turn always calculates at 3200 (Max), Fluctuate Elo rolls on your turn only, removed redundant Engine tab Theme dropdown (header sun/moon toggle remains), and added the Fluctuate Elo legend to the About tab.
- **v3.7.8**: Toggleable 3200 Elo (Max) best-move arrow, customizable Apple HIG color wells for all 5 arrow types (with Reset and live About legend sync), and thin dark outlines on all arrows & arrowheads for visibility on any board theme.
- **v3.7.9**: L-shaped rounded knight arrows, merged Alt #1 arrow (`Active Elo` / `3200 Max` with zero duplicate stacking), `3200 Alt` quick chip on Analyze, Depth-18 flicker throttle (`d8+ / 280ms`), higher engine limits (`8 Threads / 512 MB Hash`), and updated README highlights.
- **v3.8.0**: Upgraded personality trait scoring (capture value, core center, minor development from back rank, wider Elo-scaled cp gaps across all sites) and locked TakeTakeTake orientation + SAN move-list parity against mid-game side flips.
