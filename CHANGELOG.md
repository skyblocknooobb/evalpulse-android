# Changelog

## 3.0.0
- Live analysis now runs on Chess.com bot games, the analysis board and practice, and pauses on human games.
- Removed Lichess support, autoplay, personalities, time-pressure simulation and Elo-limited play.
- New chess core: legal move generation (perft-verified), exact FEN tracking (en passant, castling, clocks), SAN lines, checkmate/stalemate detection.
- New HUD: evaluation bar, multi-line analysis in SAN, depth and speed, opening names, accessibility labels.
- New offline analysis board: paste FEN or PGN, step through moves, full-game review with move classification.
- Engine protocol rewritten so output from superseded searches can never reach the UI; the JS bridge validates all input.
- CI: JS tests, Kotlin unit tests, lint and debug build on every PR.
