package com.skyblocknooobb.evalpulse

/** Validates everything that crosses the JavaScript bridge before it is turned into a UCI command. */
object BridgeGuard {
    private val FEN = Regex("^[1-8pnbrqkPNBRQK/]{15,71} [wb] (-|[KQkq]{1,4}) (-|[a-h][36]) \\d{1,3} \\d{1,4}$")
    private val OPENING_KEY = Regex("^[1-8pnbrqkPNBRQK/]{15,71} [wb]$")

    fun isValidFen(fen: String): Boolean = fen.length <= 100 && FEN.matches(fen)

    const val MAX_PGN_CHARS = 30_000

    /** PGN is only ever shown as text by the offline board, but it is still bounded and must not contain control characters. */
    fun isValidPgnText(pgn: String): Boolean =
        pgn.isNotEmpty() && pgn.length <= MAX_PGN_CHARS && pgn.none { it.code < 32 && it != '\n' && it != '\r' && it != '\t' }

    fun isValidOpeningKey(key: String): Boolean = key.length <= 80 && OPENING_KEY.matches(key)

    /** Returns the sanitised `setoption` command, or null when the option or value is not allowed. */
    fun optionCommand(name: String, value: String): String? {
        val v = value.toIntOrNull() ?: return null
        return when (name) {
            "Threads" -> "setoption name Threads value ${v.coerceIn(1, 8)}"
            "Hash" -> "setoption name Hash value ${v.coerceIn(16, 512)}"
            else -> null
        }
    }
}
