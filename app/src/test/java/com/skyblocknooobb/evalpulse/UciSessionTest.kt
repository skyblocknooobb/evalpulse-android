package com.skyblocknooobb.evalpulse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class UciSessionTest {
    private val sent = mutableListOf<String>()
    private val forwarded = mutableListOf<String>()
    private val session = UciSession({ sent += it }, { forwarded += it })
    private val fenA = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    private val fenB = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"

    private fun maxLaunch(fen: String, depth: Int, mpv: Int) = listOf(
        "setoption name MultiPV value $mpv", "setoption name UCI_LimitStrength value false",
        "setoption name Skill Level value 20", "position fen $fen", "go depth $depth",
    )

    @Test fun firstSearchStartsImmediately() {
        session.requestSearch(fenA, 16, 2)
        assertEquals(maxLaunch(fenA, 16, 2), sent)
    }

    @Test fun calibratedEloUsesUciElo() {
        session.requestSearch(fenA, 16, 1, 2100)
        assertTrue(sent.contains("setoption name UCI_LimitStrength value true"))
        assertTrue(sent.contains("setoption name UCI_Elo value 2100"))
        assertEquals("go depth 16", sent.last())
    }

    @Test fun eloBelowCalibratedFloorUsesSkillAndNodes() {
        session.requestSearch(fenA, 16, 1, 800)
        assertTrue(sent.contains("setoption name Skill Level value 0"))
        assertEquals("go nodes 50", sent.last())
        sent.clear(); session.onEngineLine("bestmove e2e4"); session.requestSearch(fenA, 16, 1, 1319)
        assertTrue(sent.last().startsWith("go nodes "))
    }

    @Test fun eloIsClampedToValidRange() {
        session.requestSearch(fenA, 16, 1, 99999)
        assertEquals(maxLaunch(fenA, 16, 1), sent)
    }

    @Test fun newSearchWaitsForReadyokAndDropsStaleOutput() {
        session.requestSearch(fenA, 16, 1)
        sent.clear()
        session.requestSearch(fenB, 16, 1)
        assertEquals(listOf("stop", "isready"), sent)
        session.onEngineLine("info depth 20 score cp 30 pv e2e4")   // stale
        session.onEngineLine("bestmove e2e4")                        // stale
        assertTrue(forwarded.isEmpty())
        sent.clear()
        session.onEngineLine("readyok")
        assertEquals(maxLaunch(fenB, 16, 1), sent)
        session.onEngineLine("info depth 5 score cp -20 pv e7e5")
        assertEquals(listOf("info depth 5 score cp -20 pv e7e5"), forwarded)
    }

    @Test fun staleBestmoveAfterNaturalFinishCannotSwallowNewSearch() {
        session.requestSearch(fenA, 8, 1)
        sent.clear()
        // engine already finished, but the bestmove has not been read yet when the new request arrives
        session.requestSearch(fenB, 8, 1)
        session.onEngineLine("bestmove e2e4")
        session.onEngineLine("readyok")
        session.onEngineLine("info depth 3 score cp 10 pv e7e5")
        assertEquals(1, forwarded.size)
    }

    @Test fun rapidRequestsOnlyRunTheLatest() {
        session.requestSearch(fenA, 8, 1)
        sent.clear()
        session.requestSearch(fenB, 8, 1)
        session.requestSearch(fenA, 9, 1)
        session.onEngineLine("readyok")
        assertEquals("go depth 9", sent.last())
        assertEquals(1, sent.count { it == "isready" })
    }

    @Test fun stopCancelsPendingSearch() {
        session.requestSearch(fenA, 8, 1)
        sent.clear()
        session.requestSearch(fenB, 8, 1)
        session.stop()
        sent.clear()
        session.onEngineLine("readyok")
        assertTrue(sent.isEmpty())
    }

    @Test fun nonSearchLinesAreNotForwarded() {
        session.requestSearch(fenA, 8, 1)
        session.onEngineLine("info string NNUE evaluation using nn.bin")
        session.onEngineLine("info depth 1 currmove e2e4 currmovenumber 1")
        assertTrue(forwarded.isEmpty())
    }
}
