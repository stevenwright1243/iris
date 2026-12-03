package io.github.stevenwright1243.iris.ui.picture

import org.junit.Assert.assertEquals
import org.junit.Test

// The scroll buttons' quick taps (Hermit Purple's rule).
class ScrollTapsTest {
    @Test
    fun `quick taps speed up to 10 notches`() {
        val taps = ScrollTaps()
        val notches = (0 until 13).map { taps.press(up = true, time = it * 300L) }
        assertEquals(listOf(1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10), notches)
    }

    @Test
    fun `down turns the other way`() {
        val taps = ScrollTaps()
        assertEquals(listOf(-1, -1, -2), (0 until 3).map { taps.press(up = false, time = it * 100L) })
    }

    @Test
    fun `a pause or the other button starts again at 1`() {
        val taps = ScrollTaps()
        taps.press(up = true, time = 0)
        taps.press(up = true, time = 100)
        assertEquals(2, taps.press(up = true, time = 200))
        assertEquals(1, taps.press(up = true, time = 700))
        assertEquals(-1, taps.press(up = false, time = 800))
        assertEquals(1, taps.press(up = true, time = 900))
    }
}
