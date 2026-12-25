# EvalPulse Browser Extension (v3.7.5)

Free, open-source, offline-first Stockfish chess overlay for **Chess.com**, **Lichess**, and **TakeTakeTake**.

## Install on Chrome / Edge / Brave
1. Download and unzip `EvalPulse-v3.7.5-extension.zip`.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**, click **Load unpacked**, and select the unzipped folder.

## Install on Firefox / Firefox Android
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and select `manifest.json` inside the unzipped folder.

## Engine Note
The GitHub Actions release build automatically copies `evalpulse-core.js`, `sidebar.js`, the **Inter** variable font (`fonts/InterVariable.woff2`, SIL OFL), and a single-threaded Stockfish WASM worker into `stockfish/stockfish.js` inside the packaged zip so there is one single source of truth shared with the Android APK (including offline opening detection and live next book move hints).
