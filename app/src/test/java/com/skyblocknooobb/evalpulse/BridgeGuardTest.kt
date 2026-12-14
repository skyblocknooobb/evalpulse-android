package com.skyblocknooobb.evalpulse

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BridgeGuardTest {
    @Test fun acceptsRealFens() {
        assertTrue(BridgeGuard.isValidFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"))
        assertTrue(BridgeGuard.isValidFen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R b - e3 12 30"))
    }

    @Test fun rejectsUciInjection() {
        assertFalse(BridgeGuard.isValidFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1\nsetoption name Threads value 99"))
        assertFalse(BridgeGuard.isValidFen("8/8/8/8/8/8/8/8 w - - 0 1; quit"))
        assertFalse(BridgeGuard.isValidFen(""))
    }

    @Test fun onlyWhitelistedOptionsAreForwarded() {
        assertEquals("setoption name Threads value 2", BridgeGuard.optionCommand("Threads", "2"))
        assertEquals("setoption name Threads value 8", BridgeGuard.optionCommand("Threads", "9999"))
        assertEquals("setoption name Hash value 16", BridgeGuard.optionCommand("Hash", "1"))
        assertNull(BridgeGuard.optionCommand("SyzygyPath", "/etc"))
        assertNull(BridgeGuard.optionCommand("Threads", "2\nquit"))
    }

    @Test fun openingKeys() {
        assertTrue(BridgeGuard.isValidOpeningKey("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b"))
        assertFalse(BridgeGuard.isValidOpeningKey("x\ty"))
    }

    @Test fun pgnTextIsBounded() {
        assertTrue(BridgeGuard.isValidPgnText("[Event \"x\"]\n\n1. e4 e5 *\n"))
        assertFalse(BridgeGuard.isValidPgnText(""))
        assertFalse(BridgeGuard.isValidPgnText("a".repeat(BridgeGuard.MAX_PGN_CHARS + 1)))
        assertFalse(BridgeGuard.isValidPgnText("1. e4\u0000"))
    }
}
