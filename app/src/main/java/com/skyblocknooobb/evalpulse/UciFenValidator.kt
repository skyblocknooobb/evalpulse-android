package com.skyblocknooobb.evalpulse

/** Syntax validation only; this does not prove that a position is legally reachable. */
internal object UciFenValidator {
    private val pattern = Regex(
        "^([prnbqkPRNBQK1-8/]+) ([wb]) ([KQkq-]+) ([a-h][36]|-) ([0-9]{1,6}) ([1-9][0-9]{0,5})$"
    )
    fun isValid(fen: String): Boolean {
        if (fen.length > 128 || '\n' in fen || '\r' in fen) return false
        val match = pattern.matchEntire(fen) ?: return false
        val ranks = match.groupValues[1].split('/')
        if (ranks.size != 8) return false
        val rights = match.groupValues[3]
        if (rights != "-" && (rights.toSet().size != rights.length || rights.any { it !in "KQkq" })) return false
        return ranks.all { rank ->
            var squares = 0
            for (symbol in rank) {
                if (symbol in '1'..'8') squares += symbol.digitToInt()
                else if (symbol in "prnbqkPRNBQK") squares++
                else return@all false
            }
            squares == 8
        }
    }
}
