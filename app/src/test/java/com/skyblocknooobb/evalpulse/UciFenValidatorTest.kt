package com.skyblocknooobb.evalpulse

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UciFenValidatorTest {
    @Test fun acceptsInitialPosition() {
        assertTrue(UciFenValidator.isValid("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"))
    }
    @Test fun acceptsEnPassantAndCounters() {
        assertTrue(UciFenValidator.isValid("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2"))
    }
    @Test fun rejectsMalformedRanksAndCommandInjection() {
        assertFalse(UciFenValidator.isValid("8/8/8/8/8/8/8/7 w - - 0 1"))
        assertFalse(UciFenValidator.isValid("8/8/8/8/8/8/8/8 w - - 0 1\nquit"))
    }
    @Test fun rejectsInvalidTurnAndEnPassantSquare() {
        assertFalse(UciFenValidator.isValid("8/8/8/8/8/8/8/8 x - - 0 1"))
        assertFalse(UciFenValidator.isValid("8/8/8/8/8/8/8/8 w - e4 0 1"))
    }
}
