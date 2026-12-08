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

    private fun assertPlace(
        width: Float,
        height: Float,
        top: Float,
        actual: TheaterPlace?,
    ) {
        assertNotNull(actual)
        assertEquals(width, actual!!.size.width.value, 0.01f)
        assertEquals(height, actual.size.height.value, 0.01f)
        assertEquals(top, actual.top.value, 0.01f)
    }

    @Test
    fun `not in theater, the picture has no place of its own`() {
        // Even in a window far too short for the picture's own place.
        assertNull(theaterPlace(DpSize(1080.dp, 300.dp), lg, inTheater = false))
    }

    @Test
    fun `a tall window leaves the picture at its own place`() {
        // The own place needs 1080/3 + 1080/2.3704 = 360 + 455.6 = 815.6 dp.
        assertNull(theaterPlace(DpSize(1080.dp, 2000.dp), lg, inTheater = true))
    }

    @Test
    fun `the exact boundary of the own place keeps the picture there`() {
        // Shape 2, width 600: 600/3 + 600/2 = 200 + 300 = 500, which fits 500 tall.
        assertNull(theaterPlace(DpSize(600.dp, 500.dp), 2f, inTheater = true))
    }

    @Test
    fun `one dp under the boundary fills the width`() {
        // 499 tall does not fit 500. The width limit is 600, the height's is
        // 499 * 2 = 998, so the width: 600 by 600/2 = 300, centred: (499 - 300) / 2 = 99.5.
        assertPlace(600f, 300f, 99.5f, theaterPlace(DpSize(600.dp, 499.dp), 2f, inTheater = true))
    }

    @Test
    fun `a window too short fills the width with the real shape`() {
        // Own place needs 360 + 455.6 = 815.6 dp, more than 500. Width limit
        // 1080; the height's is 500 * 2.3704 = 1185.2, so the width: 1080 by
        // 1080 / 2.3704 = 455.625, centred: (500 - 455.625) / 2 = 22.1875.
        assertPlace(1080f, 455.625f, 22.1875f, theaterPlace(DpSize(1080.dp, 500.dp), lg, inTheater = true))
    }

    @Test
    fun `a window short and narrow is limited by its height`() {
        // Width limit 600; the height's is 250 * 2 = 500, so 500 by 250: a
        // box narrower than the window, centred (top 0).
        assertPlace(500f, 250f, 0f, theaterPlace(DpSize(600.dp, 250.dp), 2f, inTheater = true))
    }

    @Test
    fun `the real shape limited by its height`() {
        // Own place needs 815.6, more than 300. The height's limit is 300 *
        // 2.3704 = 711.11 (under the width's 1080), so 711.11 by 300.
        assertPlace(711.111f, 300f, 0f, theaterPlace(DpSize(1080.dp, 300.dp), lg, inTheater = true))
    }

    @Test
    fun `a covered foot moves the picture up into the part in sight`() {
        // Shape 2, 400 by 450, 300 of it in sight. The picture's own height,
        // 400 / 2 = 200, fits the 300: unshrunk, centred in it, (300 - 200) / 2 = 50.
        assertPlace(400f, 200f, 50f, theaterPlace(DpSize(400.dp, 450.dp), 2f, inTheater = true, shown = 300.dp))
    }

    @Test
    fun `a picture taller than the part in sight shrinks until 80 percent shows`() {
        // Shape 2, 400 by 450, 120 in sight. Unshrunk it would be 200 tall;
        // 80% in sight allows 120 / 0.8 = 150, so 300 by 150 at the top,
        // with 120 of its 150 (80%) in sight.
        assertPlace(300f, 150f, 0f, theaterPlace(DpSize(400.dp, 450.dp), 2f, inTheater = true, shown = 120.dp))
    }

    @Test
    fun `a covered foot can end the own place`() {
        // Shape 2, width 600: the own place needs 500, which a 700-tall
        // window has, but only 400 of it is in sight. Width limit 300 tall,
        // the in-sight limit 400 / 0.8 = 500: 600 by 300, centred in the
        // 400, (400 - 300) / 2 = 50.
        assertNull(theaterPlace(DpSize(600.dp, 700.dp), 2f, inTheater = true))
        assertPlace(600f, 300f, 50f, theaterPlace(DpSize(600.dp, 700.dp), 2f, inTheater = true, shown = 400.dp))
    }

    @Test
    fun `more in sight than the window counts as the whole window`() {
        // Shape 2, 600 by 250, "1000" in sight: as with none covered, 500 by 250 at the top.
        assertPlace(500f, 250f, 0f, theaterPlace(DpSize(600.dp, 250.dp), 2f, inTheater = true, shown = 1000.dp))
    }
}
