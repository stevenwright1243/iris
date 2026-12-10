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
        // The own place is 1080/3 + 8 = 368 down, the picture 1080/2.3704 =
        // 455.6 tall; as much under it needs 368 + 455.6 + 368 = 1191.6 dp.
        assertNull(theaterPlace(DpSize(1080.dp, 2000.dp), lg, inTheater = true))
    }

    @Test
    fun `the own place holds while the space under it matches the space above`() {
        // Shape 2, width 600: 600/3 + 8 = 208 down, 300 tall, 208 under: 716.
        assertNull(theaterPlace(DpSize(600.dp, 716.dp), 2f, inTheater = true))
    }

    @Test
    fun `one dp under that the picture is centred, a hair above its own place`() {
        // 715 tall: (715 - 300) / 2 = 207.5, just above the own place's 208,
        // so it moves on smoothly rather than jumping.
        assertPlace(600f, 300f, 207.5f, theaterPlace(DpSize(600.dp, 715.dp), 2f, inTheater = true))
    }

    @Test
    fun `the picture never sits on the window's foot`() {
        // Shape 2, 600 by 500: the own place, 208 down, would end at 508,
        // past the foot (the old rule put it at 200, flush with it; the
        // user's video, 2026-12-09). Centred instead: (500 - 300) / 2 = 100.
        assertPlace(600f, 300f, 100f, theaterPlace(DpSize(600.dp, 500.dp), 2f, inTheater = true))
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
        // Shape 2, width 600: the own place needs 716, which an 800-tall
        // window has, but only 400 of it is in sight. Width limit 300 tall,
        // the in-sight limit 400 / 0.8 = 500: 600 by 300, centred in the
        // 400, (400 - 300) / 2 = 50.
        assertNull(theaterPlace(DpSize(600.dp, 800.dp), 2f, inTheater = true))
        assertPlace(600f, 300f, 50f, theaterPlace(DpSize(600.dp, 800.dp), 2f, inTheater = true, shown = 400.dp))
    }

    @Test
    fun `more in sight than the window counts as the whole window`() {
        // Shape 2, 600 by 250, "1000" in sight: as with none covered, 500 by 250 at the top.
        assertPlace(500f, 250f, 0f, theaterPlace(DpSize(600.dp, 250.dp), 2f, inTheater = true, shown = 1000.dp))
    }

    // A picture 400 wide and 200 tall, 140 down: its foot is at 340.
    private val picture = TheaterPlace(DpSize(400.dp, 200.dp), 140.dp)

    @Test
    fun `the media strip runs from the picture's foot to two thirds of the window`() {
        // Two thirds of 900 is 600.
        val strip = mediaStrip(900.dp, picture)
        assertEquals(340f, strip!!.start.value, 0.01f)
        assertEquals(600f, strip.endInclusive.value, 0.01f)
    }

    @Test
    fun `no media strip where its row wouldn't fit`() {
        // The row is 44 with a gap of 8 above and below, 60 in all. Two
        // thirds of 600 is 400, 60 under the picture's foot; of 594, 396.
        assertNotNull(mediaStrip(600.dp, picture))
        assertNull(mediaStrip(594.dp, picture))
    }

    @Test
    fun `a tap in the media strip shows the media buttons, anywhere else leaves`() {
        val strip = 340.dp..600.dp
        assertEquals(TheaterTap.ShowMedia, theaterTap(500.dp, strip, mediaShown = false))
        assertEquals(TheaterTap.Leave, theaterTap(700.dp, strip, mediaShown = false))
        assertEquals(TheaterTap.Leave, theaterTap(200.dp, strip, mediaShown = false))
        assertEquals(TheaterTap.Leave, theaterTap(500.dp, null, mediaShown = false))
    }

    @Test
    fun `while the media buttons show, a tap outside the strip only hides them`() {
        val strip = 340.dp..600.dp
        assertEquals(TheaterTap.HideMedia, theaterTap(700.dp, strip, mediaShown = true))
        assertEquals(TheaterTap.HideMedia, theaterTap(200.dp, strip, mediaShown = true))
        assertEquals(TheaterTap.Nothing, theaterTap(500.dp, strip, mediaShown = true))
    }
}
