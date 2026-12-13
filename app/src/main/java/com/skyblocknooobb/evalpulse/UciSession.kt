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
    private data class Search(val fen: String, val depth: Int, val multiPv: Int)

    private var searching = false
    private var barrier = false
    private var pending: Search? = null

    @Synchronized
    fun requestSearch(fen: String, depth: Int, multiPv: Int) {
        val search = Search(fen, depth.coerceIn(1, 40), multiPv.coerceIn(1, 5))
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

    private fun launch(s: Search) {
        send("setoption name MultiPV value ${s.multiPv}")
        send("position fen ${s.fen}")
        send("go depth ${s.depth}")
        searching = true
    }
}
