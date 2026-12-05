package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

// The theater's sizing rule. Every expected number below was worked out by
// hand (see each comment), not by running the code.
class TheaterSizeTest {
    // 5K2K's shape, 2560 over 1080 (about 2.3704); the other shape is 2, so
    // that the sums come out exactly.
    private val lg = 2560f / 1080f

    private fun assertSize(
        width: Float,
        height: Float,
        actual: DpSize?,
    ) {
        assertNotNull(actual)
        assertEquals(width, actual!!.width.value, 0.01f)
        assertEquals(height, actual.height.value, 0.01f)
    }

    @Test
    fun `not in theater, the picture has no size of its own`() {
        // Even in a window far too short for the picture's own place.
        assertNull(theaterSize(DpSize(1080.dp, 300.dp), lg, inTheater = false))
    }

    @Test
    fun `a tall window leaves the picture at its own place`() {
        // The own place needs 1080/3 + 1080/2.3704 = 360 + 455.6 = 815.6 dp.
        assertNull(theaterSize(DpSize(1080.dp, 2000.dp), lg, inTheater = true))
    }

    @Test
    fun `the exact boundary of the own place keeps the picture there`() {
        // Shape 2, width 600: 600/3 + 600/2 = 200 + 300 = 500, which fits 500 tall.
        assertNull(theaterSize(DpSize(600.dp, 500.dp), 2f, inTheater = true))
    }

    @Test
    fun `one dp under the boundary fills the width`() {
        // 499 tall does not fit 500. The width limit is 600, the height's is
        // 499 * 2 = 998, so the width: 600 by 600/2 = 300.
        assertSize(600f, 300f, theaterSize(DpSize(600.dp, 499.dp), 2f, inTheater = true))
    }

    @Test
    fun `a window too short fills the width with the real shape`() {
        // Own place needs 360 + 455.6 = 815.6 dp, more than 500. Width limit
        // 1080; the height's is 500 * 2.3704 = 1185.2, so the width: 1080 by
        // 1080 / 2.3704 = 455.625.
        assertSize(1080f, 455.625f, theaterSize(DpSize(1080.dp, 500.dp), lg, inTheater = true))
    }

    @Test
    fun `a window short and narrow is limited by its height`() {
        // Width limit 600; the height's is 250 * 2 = 500, so 500 by 250: a
        // box narrower than the window, centred.
        assertSize(500f, 250f, theaterSize(DpSize(600.dp, 250.dp), 2f, inTheater = true))
    }

    @Test
    fun `the real shape limited by its height`() {
        // Own place needs 815.6, more than 300. The height's limit is 300 *
        // 2.3704 = 711.11 (under the width's 1080), so 711.11 by 300.
        assertSize(711.111f, 300f, theaterSize(DpSize(1080.dp, 300.dp), lg, inTheater = true))
    }
}
