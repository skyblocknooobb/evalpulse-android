# EvalPulse (`v4.0.3`)

Free, open-source, offline-first chess analysis overlay for **Android** (`Stockfish 19` native) and **Desktop Browsers** (Manifest V3 extension, single-threaded `Stockfish 16 WASM`). No accounts, paywalls, daily limits, or external servers.

## Key Features
- **Automatic Opening Detection & Stockfish-Verified Book Moves:** Automatically detects 500+ replay-verified ECO opening lines (A00–E99) up to 16 plies (O(1) prefix + transposition-safe placement index) — including Ruy Lopez, Italian, Scotch, Petrov, Sicilian (Najdorf, Dragon, Sveshnikov, Alapin, Kan, Taimanov), French, Caro-Kann (Classical, Advance, Panov, Fantasy, Tartakower, Alien Gambit), Queen's Gambit, Slav, Semi-Slav, Nimzo-Indian, Catalan, King's Indian, Grünfeld, London, Jobava London, English, Réti, Scandinavian, Pirc, Modern, and Alekhine. Shows next expected theory moves and prefers book continuations within `28 cp` of Stockfish's top line, weighted toward openings that match your active personality.
- **Sleek SVG Arrows:** Rounded **L-shaped knight arrows** (2-square leg first), thin dark outer outlines on every arrow and arrowhead, explicit promotion badges (`=Q`, `=R`, `=B`, `=N`), and customizable **Apple HIG color wells** for `Primary`, `Alt #1`, `Threat`, and `Forced Mate` with live-synced **About → Arrow Legend**.
- **Merged `Alt #1` Arrow:** Switch `Alt #1` between **`Active Elo`** and **`3200 (Max)`** (via Engine tab or **`3200 Alt`** quick chip on Analyze). Automatically hides when identical to Primary so duplicate arrows never stack.
- **Forced Mate & Optional Premove Arrows:** Numbered dashed yellow follow-up arrows only appear when the opponent has strictly 1 legal reply (now fixed for pawn promotions, en passant, and castling, up to 4 steps). Optional toggleable **Premove Arrow** (`P` badge, cyan dashed) appears strictly on the **opponent's turn** after the search finishes, choosing either **3200 (Best)** or a full **Active Elo / Personality** pass (respecting Max, capped, and locked fluctuating Elo).
- **Exact Fluctuating Elo & Engine Controls:** Numerical inputs (no sliders) with inline validation: `Elo` (`800–3200`, `3200 = Max`), `Depth` (`1–30`; default `14` Android / `18` PC Extension), `Hash` (`16–512 MB`; default `64 MB` Android / `128 MB` PC Extension), `MultiPV` (`1–6`, default `3`), and `Threads` (`1–8`, default `2` on Android; locked to `1` on PC Extension WASM). Optional **Fluctuate Elo Range** rolls exact whole integers on **your turn only** while opponent turns always calculate at **`3200 (Max)`**.
- **9 Elo-Scaled Playstyle Personalities:** `Engine Best`, `Human Realistic`, `Garry Kasparov`, `Mikhail Tal`, `Magnus Positional`, `Bobby Fischer`, `Anatoly Karpov`, `Trickster / Trap`, and `Speed / Bullet` with distinct trait scoring (capture value, core center squares, minor development, king pressure, prophylaxis, castling, knight maneuvers).
- **Apple HIG UI & Themes:** Dark and Light themes (header sun/moon toggle) plus optional **Frosted Glass UI** across all nested cards, fields, inputs, and dropdowns (`prefers-reduced-transparency` fallback). Bundles **Inter v4.1** (`SIL OFL`).
- **Position Tools:** Live eval bar, `Copy PGN` / `Copy FEN`, material balance bar, eval history log, board DOM diagnostic, JSON Export/Import settings, and TakeTakeTake mid-game orientation + SAN parity lock.

## Supported Sites
- **Chess.com**
- **Lichess**
- **TakeTakeTake** (includes WebGL `preserveDrawingBuffer` shim)

## Install
### Android APK
Download the latest APK from [**Releases**](https://github.com/skyblocknooobb/evalpulse-android/releases/latest).

### Browser Extension (Chrome / Edge / Brave / Firefox 128+)
1. Download and unzip **`EvalPulse-v4.0.3-extension.zip`** from [**Releases**](https://github.com/skyblocknooobb/evalpulse-android/releases/latest).
2. **Chrome / Edge / Brave:** Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the unzipped folder.
3. **Firefox (128+):** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json`.
4. Open Chess.com, Lichess, or TakeTakeTake, click the EvalPulse toolbar icon, press **`Allow on <site>`** if prompted, and refresh (`F5`).

## Engine Note
- **Android** bundles the unmodified official **Stockfish 19** ARM64 binary (`libstockfish19.so`, `sf_19`), so multi-threading (`Threads 1–8`, default `2`, `Hash 16–512 MB`, default `64 MB`) runs natively.
- **Browser extension** uses a **single-threaded Stockfish 16 NNUE WASM worker** (`stockfish@16.0.0`) for cross-origin compatibility on chess sites (`Threads` locked to `1`, default `Depth 18`, default `Hash 128 MB`).

## FAQ
- **Why do arrows oscillate or flicker at Depth 18 or higher, and why does `3200 Alt` feel slower?**
  At **Depth 18+**, Stockfish's iterative deepening takes exponentially longer per ply on mobile CPUs, so closely ranked candidate moves can trade places (causing arrows to oscillate/flicker) before the search finishes. When **`3200 Alt`** is enabled (and your active Elo is below 3200), EvalPulse runs a **second sequential search pass** at 3200 Elo (capped at Depth 16) after the main pass completes, which adds extra wait time per move. On mobile (Android, Stockfish 19), we recommend **Depth 12–16**, **Threads = 2**, and **Hash = 64–128 MB**. On PC extension (single-threaded Stockfish 16 WASM), defaults are higher (**Depth 18**, **Hash = 128 MB**, **Threads = 1 locked**; recommended **Depth 16–20**, **Hash = 128–256 MB**).

## Build & Test
```bash
node tests/evalpulse.test.js
gradle assembleRelease
```
GitHub Actions (`.github/workflows/build.yml`) downloads Stockfish 19 (Android), Stockfish 16 NNUE WASM (PC extension), and Inter v4.1 automatically, builds the APK with Gradle `8.7`, packages `EvalPulse-v<version>-extension.zip`, and publishes a GitHub Release on `v*` tags.

## License & Credits
- **Wrapper & Extension Source:** MIT License
- **Stockfish 19 Engine (Android):** Unmodified official binary from [official-stockfish/Stockfish](https://github.com/official-stockfish/Stockfish) (`GPLv3`)
- **Stockfish 16 NNUE WASM (PC Extension):** `stockfish@16.0.0` single-threaded NNUE WebAssembly build (`GPLv3`)
- **Inter Variable Font:** [rsms/inter](https://github.com/rsms/inter) (`SIL OFL`)
- **Launcher Icon:** Classic Staunton knight silhouette from the [cburnett chess set](https://commons.wikimedia.org/wiki/File:Chess_nlt45.svg) by Colin M.L. Burnett (`BSD 3-Clause` / `GPL`)
