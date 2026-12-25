# EvalPulse Browser Extension (v3.8.0)

Free, open-source, offline-first Stockfish chess overlay for **Chess.com**, **Lichess**, and **TakeTakeTake**.

## Install on Chrome / Edge / Brave
1. Download and unzip `EvalPulse-v3.8.0-extension.zip`.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**, click **Load unpacked**, and select the unzipped folder.

## Install on Firefox / Firefox Android
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and select `manifest.json` inside the unzipped folder.

## Engine Note
The GitHub Actions release build automatically copies `evalpulse-core.js`, `sidebar.js`, the **Inter** variable font (`fonts/InterVariable.woff2`, SIL OFL), and a single-threaded Stockfish WASM worker into `stockfish/stockfish.js` inside the packaged zip so there is one single source of truth shared with the Android APK (including offline opening detection and live next book move hints).

- **v3.7.6**: One-click site permission prompt in the extension popup, toggleable exact-integer fluctuating Elo range (number inputs, no sliders), and full Apple HIG Frosted Glass material audit across all nested cards, inputs, and dropdowns.
- **v3.7.7**: Opponent turn always calculates at 3200 (Max), Fluctuate Elo rolls on your turn only, removed redundant Engine tab Theme dropdown (header sun/moon toggle remains), and added the Fluctuate Elo legend to the About tab.
- **v3.7.8**: Toggleable 3200 Elo (Max) best-move arrow, customizable Apple HIG color wells for all 5 arrow types (with Reset and live About legend sync), and thin dark outlines on all arrows & arrowheads for visibility on any board theme.
- **v3.7.9**: L-shaped knight arrows, merged Alt #1 (`Active Elo` / `3200 Max`), `3200 Alt` quick chip, reduced Depth-18 arrow flicker, and single-threaded WASM Hash up to 512 MB.
- **v3.8.0**: Upgraded personality trait scoring (capture value, core center, minor development from back rank, wider Elo-scaled cp gaps across all sites) and locked TakeTakeTake orientation + SAN move-list parity against mid-game side flips.
