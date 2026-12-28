# EvalPulse Browser Extension (`v4.1.5`)

Free, open-source, offline-first Stockfish 16 WASM analysis overlay for **Chess.com**, **Lichess**, and **TakeTakeTake**. Shares `evalpulse-core.js` and `sidebar.js` with the Android app (which uses native Stockfish 19).

## Install
- **Chrome / Edge / Brave:** Unzip `EvalPulse-v4.1.5-extension.zip`, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and pick the unzipped folder.
- **Firefox (128+):** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json`.
- Click the toolbar icon on a supported site and press **`Allow on <site>`** if prompted, then refresh (`F5`).

## Note
The GitHub Actions workflow copies `evalpulse-core.js`, `sidebar.js`, **Inter v4.1** (`SIL OFL`), and a **single-threaded Stockfish 16 NNUE WASM** worker into the packaged zip automatically.
