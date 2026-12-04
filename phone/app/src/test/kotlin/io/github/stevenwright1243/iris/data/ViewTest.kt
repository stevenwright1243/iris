package io.github.stevenwright1243.iris.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// The view's rules (Hermit Purple's zoom pad), from known-good values.
class ViewTest {
    private val q1 = View.quarter(right = false, bottom = false)
    private val q4 = View.quarter(right = true, bottom = true)

    private fun assertView(
        expected: View,
        actual: View,
    ) = assertTrue("expected $expected, was $actual", expected.same(actual))

    @Test
    fun `centres on a point at the same zoom, staying inside the LG`() {
        val quarter = View.quarter(right = false, bottom = false)
        assertTrue(quarter.centredOn(0.5 to 0.5).same(View(0.25, 0.25, 0.5)))
        // Near the edge: moved as little as needed to stay on the LG.
        assertTrue(quarter.centredOn(0.9 to 0.1).same(View(0.5, 0.0, 0.5)))
    }

    @Test
    fun `keeps a view inside a quadrant, never bigger than it`() {
        val topRight = View.quarter(right = true, bottom = false)
        // Stepping left from the quadrant's left edge at 4x stays in it.
        val atEdge = View(0.5, 0.0, 0.25)
        assertView(atEdge, atEdge.step(Direction.Left).within(topRight))
        // Zooming out past the quadrant's own size stops at it.
        assertView(topRight, topRight.zoomOut().within(topRight))
        // A view slid outside (a slide on the picture) comes back in.
        assertView(View(0.5, 0.25, 0.25), View(0.1, 0.4, 0.25).within(topRight))
    }

    @Test
    fun `puts a point on the picture where it is on the LG`() {
        assertEquals(0.5 to 0.25, View.WHOLE.onLg(0.5, 0.25))
        assertEquals(0.25 to 0.125, q1.onLg(0.5, 0.25))
        assertEquals(1.0 to 1.0, q4.onLg(1.0, 1.0))
    }

    @Test
    fun `zooms in by steps of root two around the middle, to 8x`() {
        val levels = generateSequence(View.WHOLE) { it.zoomIn() }.take(8).map { it.scale }.toList()
        assertEquals(
            listOf(1.0, 1.414, 2.0, 2.828, 4.0, 5.657, 8.0, 8.0),
            levels.map { Math.round(it * 1000) / 1000.0 },
        )
        // 2x around the middle is the middle quarter.
        assertView(View(0.25, 0.25, 0.5), View.WHOLE.zoomIn().zoomIn())
    }

    @Test
    fun `zooms out to the whole LG and no further`() {
        assertView(View.WHOLE, q1.zoomOut().zoomOut())
        assertView(View.WHOLE, View.WHOLE.zoomOut())
        assertFalse(View.WHOLE.canZoomOut)
        assertTrue(View.WHOLE.canZoomIn)
    }

    @Test
    fun `from between two levels, zooms to the nearer one that way`() {
        val between = View(0.0, 0.0, 0.6)
        assertEquals(2.0, between.zoomIn().scale, 1e-9)
        assertEquals(1.0 / 0.7071067811865476, between.zoomOut().scale, 1e-9)
    }

    @Test
    fun `steps by half of what's shown, stopping at the edges`() {
        assertView(View(0.25, 0.0, 0.5), q1.step(Direction.Right))
        assertView(View(0.25, 0.25, 0.5), q1.step(Direction.DownRight))
        assertView(q4, q4.step(Direction.DownRight))
        assertFalse(q1.canStep(Direction.Up))
        assertFalse(q1.canStep(Direction.UpLeft))
        assertTrue(q1.canStep(Direction.Down))
    }

    @Test
    fun `a pan brings the LG under the finger along`() {
        // A finger sliding left by a tenth of the picture shows more to the right.
        assertView(View(0.05, 0.0, 0.5), q1.pan(-0.1, 0.0))
        // And never past the edges.
        assertView(q1, q1.pan(0.3, 0.3))
    }

    @Test
    fun `a pinch zooms around the fingers, keeping what's under them still`() {
        val zoomed = View.WHOLE.zoomAround(2.0, 0.25, 0.25)
        assertView(View(0.125, 0.125, 0.5), zoomed)
        // The LG under the fingers (a quarter of the way in) is still there.
        assertEquals(0.25 to 0.25, zoomed.onLg(0.25, 0.25))
        // No closer than 8x, no further than the whole LG.
        assertEquals(8.0, View.WHOLE.zoomAround(100.0, 0.5, 0.5).scale, 1e-9)
        assertView(View.WHOLE, q1.zoomAround(0.1, 0.5, 0.5))
    }

    @Test
    fun `knows whether a point on the LG is shown`() {
        assertTrue(q1.shows(0.5 to 0.5))
        assertFalse(q1.shows(0.6 to 0.2))
    }
}
