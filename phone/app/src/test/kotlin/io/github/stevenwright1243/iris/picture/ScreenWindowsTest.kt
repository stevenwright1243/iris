package io.github.stevenwright1243.iris.picture

import org.junit.Assert.assertEquals
import org.junit.Test

// How much of Iris's window is in sight. The places are the user's video's
// (2026-12-09, a 1080 by 2340 screen): Iris above, its window to 1185;
// Discord below from 1215, sliding up to 711 for its keyboard (from 1575).
class ScreenWindowsTest {
    private val iris = ScreenBox(0, 0, 1080, 1185)
    private val mine = SeenWindow(iris, layer = 1, mine = true)
    private val keyboard = SeenWindow(ScreenBox(0, 1575, 1080, 2340), layer = 5, mine = false)

    private fun discord(top: Int) = SeenWindow(ScreenBox(0, top, 1080, 2340), layer = 2, mine = false)

    @Test
    fun `split screen with no keyboard, all of Iris is in sight`() {
        assertEquals(1185, shownHeight(iris, listOf(mine, discord(1215))))
    }

    @Test
    fun `Discord sliding up over Iris's foot leaves the part above it`() {
        // 711 - 0.
        assertEquals(711, shownHeight(iris, listOf(mine, discord(711), keyboard)))
    }

    @Test
    fun `a window behind Iris's never covers it`() {
        val behind = discord(711).copy(layer = 0)
        assertEquals(1185, shownHeight(iris, listOf(mine, behind)))
    }

    @Test
    fun `the keyboard over Iris below covers its foot`() {
        // Iris below, from 1215; the app above opens the keyboard at 1575:
        // 1575 - 1215 = 360.
        val below = ScreenBox(0, 1215, 1080, 2340)
        val seen = listOf(SeenWindow(below, layer = 1, mine = true), keyboard)
        assertEquals(360, shownHeight(below, seen))
    }

    @Test
    fun `a window beside Iris, not across it, leaves it whole`() {
        // Over Iris's right 400 of 1080: less than half its width.
        val beside = SeenWindow(ScreenBox(680, 600, 1080, 2340), layer = 3, mine = false)
        assertEquals(1185, shownHeight(iris, listOf(mine, beside)))
    }

    @Test
    fun `a window over Iris's middle but not its foot leaves it whole`() {
        val popup = SeenWindow(ScreenBox(0, 300, 1080, 900), layer = 3, mine = false)
        assertEquals(1185, shownHeight(iris, listOf(mine, popup)))
    }

    @Test
    fun `with Iris's window not seen, all of it counts as in sight`() {
        assertEquals(1185, shownHeight(iris, listOf(discord(711), keyboard)))
    }

    @Test
    fun `the highest of several covering windows wins`() {
        // Discord's top, 711, above the keyboard's 1575 (Iris below wouldn't
        // matter: the window's top is 0).
        assertEquals(711, shownHeight(iris, listOf(keyboard, mine, discord(711))))
    }
}
