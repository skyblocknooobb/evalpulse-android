package com.skyblocknooobb.evalpulse

/**
 * Pure UCI protocol state machine (no Android or process dependencies, so it is unit-testable).
 *
 * Guarantees that output from a superseded search is never forwarded: whenever a new search replaces a
 * running one we send `stop` + `isready` and drop every engine line until `readyok`, then start the new search.
 */
class UciSession(
    private val send: (String) -> Unit,
    private val forward: (String) -> Unit,
) {
    private data class Search(val fen: String, val depth: Int, val multiPv: Int, val elo: Int)

    private var searching = false
    private var barrier = false
    private var pending: Search? = null

    @Synchronized
    fun requestSearch(fen: String, depth: Int, multiPv: Int, elo: Int = MAX_ELO) {
        val search = Search(fen, depth.coerceIn(1, 40), multiPv.coerceIn(1, 5), elo.coerceIn(MIN_ELO, MAX_ELO))
        if (!searching && !barrier) {
            launch(search)
            return
        }
        pending = search
        beginBarrier()
    }

    @Synchronized
    fun stop() {
        pending = null
        if (searching || barrier) beginBarrier()
    }

    @Synchronized
    fun onEngineLine(line: String) {
        if (barrier) {
            if (line == "readyok") {
                barrier = false
                pending?.let { launch(it) }
                pending = null
            }
            return
        }
        when {
            line.startsWith("bestmove") -> {
                searching = false
                forward(line)
            }
            line.startsWith("info") && line.contains(" pv ") -> forward(line)
        }
    }

    private fun beginBarrier() {
        searching = false
        if (!barrier) {
            barrier = true
            send("stop")
            send("isready")
        }
    }

    /**
     * Strength mapping: 3200 = full strength; 1320..3199 uses Stockfish's calibrated UCI_Elo; below 1320 (the
     * calibrated floor) it falls back to low Skill Level plus a node cap. With a limited strength the engine's
     * `bestmove` is the weakened choice, while the `info` lines still show its own evaluation.
     */
    private fun launch(s: Search) {
        send("setoption name MultiPV value ${s.multiPv}")
        val go: String
        when {
            s.elo >= MAX_ELO -> {
                send("setoption name UCI_LimitStrength value false")
                send("setoption name Skill Level value 20")
                go = "go depth ${s.depth}"
            }
            s.elo >= CALIBRATED_MIN_ELO -> {
                send("setoption name UCI_LimitStrength value true")
                send("setoption name UCI_Elo value ${s.elo.coerceAtMost(CALIBRATED_MAX_ELO)}")
                go = "go depth ${s.depth}"
            }
            else -> {
                val ratio = ((s.elo - MIN_ELO).toFloat() / (CALIBRATED_MIN_ELO - MIN_ELO)).coerceIn(0f, 1f)
                send("setoption name UCI_LimitStrength value false")
                send("setoption name Skill Level value ${Math.round(ratio * 3f)}")
                go = "go nodes ${Math.round(50 + ratio * ratio * 1200f)}"
            }
        }
        send("position fen ${s.fen}")
        send(go)
        searching = true
    }

    companion object {
        const val MIN_ELO = 800
        const val CALIBRATED_MIN_ELO = 1320
        const val CALIBRATED_MAX_ELO = 3190
        const val MAX_ELO = 3200
    }
}
