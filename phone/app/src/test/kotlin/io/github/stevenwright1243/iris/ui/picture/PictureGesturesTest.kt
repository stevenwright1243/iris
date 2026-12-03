package io.github.stevenwright1243.iris.ui.picture

import io.github.stevenwright1243.iris.data.DragStage
import org.junit.Assert.assertEquals
import org.junit.Test

// The picture's gestures (Hermit Purple's rules), fed fingers as the page
// would. Distances are given at 1 pixel per dp, so the slop is 8 pixels.
class PictureGesturesTest {
    private val told = mutableListOf<Gesture>()
    private val gestures = PictureGestures(pxPerDp = 1f) { told += it }

    private fun p(
        x: Float,
        y: Float,
    ) = Point(x, y)

    // One finger (id 1) tapping at a point: down at [time], up 100 ms later.
    private fun tap(
        at: Point,
        time: Long,
    ) {
        gestures.down(1, at, time)
        gestures.up(1, at, time + 100)
    }

    @Test
    fun `a finger that lifts where it went down taps`() {
        tap(p(100f, 50f), 0)
        assertEquals(listOf(Gesture.Tap(p(100f, 50f))), told)
    }

    @Test
    fun `a finger may wobble within the slop and still tap where it lifts`() {
        gestures.down(1, p(100f, 50f), 0)
        gestures.move(1, p(105f, 55f), 50)
        gestures.up(1, p(105f, 55f), 100)
        assertEquals(listOf(Gesture.Tap(p(105f, 55f))), told)
    }

    @Test
    fun `a second tap soon after and near the first clicks the first's point`() {
        tap(p(100f, 50f), 0)
        tap(p(110f, 60f), 300)
        assertEquals(listOf(Gesture.Tap(p(100f, 50f)), Gesture.Tap(p(100f, 50f))), told)
    }

    @Test
    fun `a second tap too late or too far is a tap of its own`() {
        tap(p(100f, 50f), 0)
        tap(p(110f, 60f), 501)
        tap(p(200f, 60f), 700)
        assertEquals(
            listOf(Gesture.Tap(p(100f, 50f)), Gesture.Tap(p(110f, 60f)), Gesture.Tap(p(200f, 60f))),
            told,
        )
    }

    @Test
    fun `a finger held still becomes a long press, then right-clicks where it was held`() {
        gestures.down(1, p(100f, 50f), 0)
        gestures.tick(LONG_PRESS_MS)
        assertEquals(listOf(Gesture.LongPress(p(100f, 50f))), told)
        gestures.move(1, p(103f, 52f), 600)
        gestures.up(1, p(103f, 52f), 700)
        assertEquals(listOf(Gesture.LongPress(p(100f, 50f)), Gesture.RightClick(p(100f, 50f))), told)
    }

    @Test
    fun `a late timer can't turn a long press into a tap`() {
        gestures.down(1, p(100f, 50f), 0)
        gestures.up(1, p(100f, 50f), 900)
        assertEquals(listOf(Gesture.LongPress(p(100f, 50f)), Gesture.RightClick(p(100f, 50f))), told)
    }

    @Test
    fun `sliding away from a long press cancels it and pans`() {
        gestures.down(1, p(100f, 50f), 0)
        gestures.tick(LONG_PRESS_MS)
        gestures.move(1, p(120f, 50f), 600)
        gestures.up(1, p(120f, 50f), 700)
        assertEquals(
            listOf(Gesture.LongPress(p(100f, 50f)), Gesture.LongPressCancelled, Gesture.Pan(p(20f, 0f))),
            told,
        )
    }

    @Test
    fun `a finger the system takes over never taps or right-clicks`() {
        gestures.down(1, p(100f, 50f), 0)
        gestures.cancel(1, p(100f, 50f), 100)
        gestures.down(1, p(100f, 50f), 200)
        gestures.tick(200 + LONG_PRESS_MS)
        gestures.cancel(1, p(100f, 50f), 800)
        assertEquals(listOf(Gesture.LongPress(p(100f, 50f)), Gesture.LongPressCancelled), told)
    }

    @Test
    fun `a slide past the slop pans by how far it moved since the last report`() {
        gestures.down(1, p(100f, 50f), 0)
        gestures.move(1, p(110f, 50f), 10)
        gestures.move(1, p(115f, 40f), 20)
        gestures.up(1, p(115f, 40f), 30)
        assertEquals(listOf(Gesture.Pan(p(10f, 0f)), Gesture.Pan(p(5f, -10f))), told)
    }

    @Test
    fun `two fingers spreading pinch, around the point between them`() {
        gestures.down(1, p(100f, 100f), 0)
        gestures.down(2, p(200f, 100f), 10)
        gestures.move(2, p(300f, 100f), 20)
        assertEquals(listOf(Gesture.Pinch(p(200f, 100f), p(50f, 0f), 2f)), told)
    }

    @Test
    fun `two fingers resting together don't pinch, and never tap`() {
        gestures.down(1, p(100f, 100f), 0)
        gestures.down(2, p(200f, 100f), 10)
        gestures.move(2, p(203f, 100f), 20)
        gestures.up(2, p(203f, 100f), 30)
        gestures.up(1, p(100f, 100f), 40)
        assertEquals(emptyList<Gesture>(), told)
    }

    @Test
    fun `in drag mode a slide drags from where the finger went down to where it lifts`() {
        gestures.dragMode = true
        gestures.down(1, p(100f, 50f), 0)
        gestures.move(1, p(120f, 50f), 10)
        gestures.down(2, p(300f, 50f), 15)
        gestures.move(1, p(130f, 60f), 20)
        gestures.up(1, p(130f, 60f), 30)
        assertEquals(
            listOf(
                Gesture.Drag(DragStage.Start, p(100f, 50f)),
                Gesture.Drag(DragStage.Move, p(120f, 50f)),
                Gesture.Drag(DragStage.Move, p(130f, 60f)),
                Gesture.Drag(DragStage.End, p(130f, 60f)),
            ),
            told,
        )
    }

    @Test
    fun `a drag ends even when the system takes its finger over`() {
        gestures.dragMode = true
        gestures.down(1, p(100f, 50f), 0)
        gestures.move(1, p(120f, 50f), 10)
        gestures.cancel(1, p(120f, 50f), 20)
        assertEquals(Gesture.Drag(DragStage.End, p(120f, 50f)), told.last())
    }

    @Test
    fun `the slop and the double-tap reach are in dp`() {
        val wide = mutableListOf<Gesture>()
        val threeX = PictureGestures(pxPerDp = 3f) { wide += it }
        threeX.down(1, p(100f, 50f), 0)
        threeX.up(1, p(120f, 50f), 100)
        threeX.down(1, p(160f, 50f), 200)
        threeX.up(1, p(160f, 50f), 300)
        assertEquals(listOf(Gesture.Tap(p(120f, 50f)), Gesture.Tap(p(120f, 50f))), wide)
    }
}
