package io.github.stevenwright1243.pie.speech

import org.junit.Assert.assertEquals
import org.junit.Test

class FastCoresTest {
    @Test
    fun theS24sSlowCoresAreLeftOutAndTheRestCappedAtFour() {
        // Snapdragon 8 Gen 3, in kHz: 2 slow, 5 middling, 1 fastest.
        val speeds =
            listOf(2_265_600L, 2_265_600L, 2_956_800L, 2_956_800L, 3_148_800L, 3_148_800L, 3_148_800L, 3_398_400L)
        assertEquals(4, fastCores(speeds))
    }

    @Test
    fun aPhoneWithTwoFastCoresGetsTwo() {
        assertEquals(2, fastCores(listOf(1_800_000L, 1_800_000L, 1_800_000L, 2_800_000L, 2_800_000L)))
    }

    @Test
    fun noSpeedsKnownGetsFour() {
        assertEquals(4, fastCores(emptyList()))
    }
}
