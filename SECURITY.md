# Security policy

Please report vulnerabilities privately through GitHub's **Security → Report a vulnerability** form on this repository rather than a public issue.

Areas of particular interest: the JavaScript bridge in `MainActivity.kt` / `BridgeGuard.kt` (anything that lets a web page reach the engine process or the filesystem), WebView navigation handling, and the CI release pipeline.

EvalPulse loads Chess.com pages in a WebView and exposes a validated bridge to a local Stockfish process. It makes no other network requests and stores settings only in the WebView's local storage.
