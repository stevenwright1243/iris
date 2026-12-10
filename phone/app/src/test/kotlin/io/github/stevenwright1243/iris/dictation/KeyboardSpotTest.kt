package io.github.stevenwright1243.iris.dictation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

// Where the dictation button stands as the keyboard slides: pure logic, on
// what the user's S24+ reported (phone-log.txt, 2026-12-10).
class KeyboardSpotTest {
    private val spot = KeyboardSpot()

    private fun look(
        top: Int?,
        app: String = "chat",
    ): Int? {
        spot.looked(top, 2340, "1080x2340", app)
        return spot.top
    }

    private fun settle(app: String = "chat"): Int? {
        spot.settled("1080x2340", app)
        return spot.top
    }

    // The keyboard opened once, come to rest, and closed.
    private fun openedBefore() {
        look(2315)
        look(1578)
        settle()
        look(null)
    }

    @Test
    fun `the first time, waits for the keyboard to come to rest`() {
        assertEquals(null, look(2315))
        assertEquals(null, look(1766))
        assertEquals(null, look(1578))
        assertEquals(1578, settle())
    }

    @Test
    fun `after that, is there from the start, and stays`() {
        openedBefore()
        for (top in listOf(2315, 1766, 1578)) assertEquals(1578, look(top))
        assertEquals(1578, settle())
    }

    @Test
    fun `goes as soon as the keyboard starts down, and stays gone`() {
        openedBefore()
        look(2315)
        look(1578)
        for (top in listOf(1748, 1810, null)) assertEquals(null, look(top))
    }

    @Test
    fun `comes back if the keyboard does before it's gone`() {
        openedBefore()
        look(2315)
        look(1578)
        look(1810)
        assertEquals(1578, look(1700))
        assertEquals(1578, look(1578))
    }

    @Test
    fun `isn't fooled by a keyboard closing as an app comes back`() {
        openedBefore()
        for (top in listOf(1682, 2110, null)) assertEquals(null, look(top))
    }

    @Test
    fun `is there at once for a keyboard that is`() {
        openedBefore()
        assertEquals(1578, look(1573))
        look(1578)
        assertEquals(1578, settle())
    }

    @Test
    fun `moves once, when the keyboard comes to rest elsewhere`() {
        openedBefore()
        look(2315)
        assertEquals(1578, look(1400))
        assertEquals(1400, settle())
        look(null)
        assertEquals(1400, look(2315))
    }

    @Test
    fun `knows each app's keyboard from another's`() {
        openedBefore()
        // An app it hasn't seen: as in the last.
        assertEquals(1578, look(2315, "notes"))
        look(1500, "notes")
        assertEquals(1500, settle("notes"))
        look(null)
        assertEquals(1578, look(2315, "chat"))
        look(null)
        assertEquals(1500, look(2315, "notes"))
    }

    @Test
    fun `the same again is no news`() {
        look(2315)
        assertFalse(spot.looked(2315, 2340, "1080x2340", "chat"))
    }
}
