# Changelog

## 3.0.0
- HUD redesign: compact strip mode, light/dark/auto theme, Elo preset chips, pawns or win-chance display, Moves tab with per-move quality, Copy PGN and one-tap hand-off to the offline board, engine restart button.
- Arrow ownership fixed at the source: each arrow is coloured by the side that plays it (previously the "reply" arrow was just the second move of the line, so on the opponent's turn it came from your side). Arrows are redrawn on board flips and after Chess.com re-renders.
- Move-quality badge and evaluation history graph in the HUD.
- Live analysis now runs on Chess.com bot games, the analysis board and practice, and pauses on human games.
- Removed Lichess support, autoplay, personalities and time-pressure simulation. The Elo slider stays: it shows what a player of the chosen rating would choose.
- Board updates are processed immediately (no debounce), two plies played between observations are tracked exactly, mid-animation boards are ignored, and a side-to-move hint that would leave the other king in check is corrected.
- New chess core: legal move generation (perft-verified), exact FEN tracking (en passant, castling, clocks), SAN lines, checkmate/stalemate detection.
- New HUD: evaluation bar, multi-line analysis in SAN, depth and speed, opening names, accessibility labels.
- New offline analysis board: paste FEN or PGN, step through moves, full-game review with move classification.
- Engine protocol rewritten so output from superseded searches can never reach the UI; the JS bridge validates all input.
- CI: JS tests, Kotlin unit tests, lint and debug build on every PR.
