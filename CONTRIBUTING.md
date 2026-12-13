# Contributing to EvalPulse

Thanks for helping improve EvalPulse.

## Scope

EvalPulse is a Chess.com study and computer-opponent analysis companion. Contributions should improve board-state reliability, Stockfish integration, accessibility, performance, Android compatibility, documentation, or testing.

The project does not accept features that automate moves, imitate human timing or decision-making, evade fair-play detection, or provide engine assistance during human-versus-human games.

## Before opening a pull request

1. Explain the user-facing problem and the proposed change.
2. Keep changes focused and avoid unrelated refactors.
3. Add or update tests for parsing, engine input, and state transitions.
4. Run unit tests, lint, and an APK build when possible:
   - gradle testDebugUnitTest
   - gradle lintDebug
   - gradle assembleDebug
5. Describe any checks that could not be run locally.

## Reporting bugs

Include the Android version, device architecture, Chess.com page type (analysis board or computer game), steps to reproduce, and sanitized logs. Never post passwords, access tokens, private account data, or private game links.

## Engine and chess-state changes

Do not treat a syntactically valid FEN as proof of a legal position. Special-move metadata must be sourced from reliable game history or clearly documented as inferred. Never invent evaluations or move classifications.
