package io.github.stevenwright1243.iris.ui.picture

import kotlin.math.abs
import kotlin.math.hypot

// Tells what fingers are doing on the picture: taps, double-taps, long
// presses, pans, pinches and (in drag mode) drags. Ported from Hermit
// Purple's gestures.ts, whose rules the user already knows. Pure logic (no
// Compose or Android), so it's tested directly; the picture page feeds it
// the fingers' events and acts on what it reports. Positions are in the
// picture's pixels.

/** A point, or a distance across and down, in the picture's pixels. */
data class Point(
    val x: Float,
    val y: Float,
)

/** Where a drag is: going down, moving, or lifting. */
enum class DragStage { Start, Move, End }

/**
 * What the fingers did. A long press is reported when the hold is reached
 * (to show the ring), then ends in a right-click on lifting, or is
 * cancelled. A pan's [Pan.by] is how far the finger moved since the last
 * report. For two fingers, [Pinch.at] is the point between them now,
 * [Pinch.by] how far it moved since the last report, and [Pinch.scale] how
 * much further apart they are (2 = twice). A drag (in drag mode) starts
 * where the finger went down, then follows where it is until it lifts.
 */
sealed interface Gesture {
    data class Tap(
        val at: Point,
    ) : Gesture

    data class LongPress(
        val at: Point,
    ) : Gesture

    data object LongPressCancelled : Gesture

    data class RightClick(
        val at: Point,
    ) : Gesture

    data class Pan(
        val by: Point,
    ) : Gesture

    data class Pinch(
        val at: Point,
        val by: Point,
        val scale: Float,
    ) : Gesture

    data class Drag(
        val stage: DragStage,
        val at: Point,
    ) : Gesture
}

/**
 * How long a finger must stay put to become a long press, in milliseconds.
 * The page wakes the watcher ([PictureGestures.tick]) then.
 */
const val LONG_PRESS_MS = 500L

// How far a finger can move and still tap, in dp (Hermit Purple's 8 CSS
// pixels, which on a phone are about a dp each). Also how far two fingers
// must spread, close or slide together before they pinch.
private const val TAP_SLOP_DP = 8f

// A double-tap: a second tap lifting within this many milliseconds of the
// first, and within about a fingertip of it. Under Windows' double-click
// time (500 ms by default, timed from press to press), with room for each
// click's press coming a little after its tap lifts.
private const val DOUBLE_TAP_MS = 400L
private const val DOUBLE_TAP_REACH_DP = 24f

private fun distance(
    a: Point,
    b: Point,
) = hypot(a.x - b.x, a.y - b.y)

private fun between(
    a: Point,
    b: Point,
) = Point((a.x + b.x) / 2, (a.y + b.y) / 2)

// What the fingers down are doing so far: one finger that could still tap,
// one held long enough to be a long press, one panning, one dragging on the
// LG (drag mode), two not yet moved, two pinching, or a pinch that's over
// (one finger lifted), waiting for the rest to lift.
private enum class Mode { Tap, Held, Pan, Drag, Two, Pinch, Over }

/**
 * Watches the fingers on the picture and hands each gesture to [tell].
 * [pxPerDp] is the screen's pixels per dp, for the distances. Times are in
 * milliseconds on any clock that only goes forward.
 */
class PictureGestures(
    pxPerDp: Float,
    private val tell: (Gesture) -> Unit,
) {
    private val tapSlop = TAP_SLOP_DP * pxPerDp
    private val doubleTapReach = DOUBLE_TAP_REACH_DP * pxPerDp

    /** Drag mode: a one-finger slide drags on the LG instead of panning. From the next slide on. */
    var dragMode = false

    // Where a finger went down, and where it is now.
    private class Finger(
        val start: Point,
        var at: Point,
    )

    // The fingers down (at most two; more are ignored), by pointer id.
    private val fingers = LinkedHashMap<Long, Finger>()
    private var mode = Mode.Tap

    // When the first finger went down, and where the long press was reached.
    private var downTime = 0L
    private var heldAt = Point(0f, 0f)

    // Where the last pan report left the finger.
    private var panFrom = Point(0f, 0f)

    // The two fingers' spacing and the point between them at the last report.
    private var pairSpacing = 0f
    private var pairAt = Point(0f, 0f)

    // The last tap's point (after any snapping) and when it lifted, while the
    // next tap could still make a double-tap with it.
    private var lastTap: Pair<Point, Long>? = null

    // Passes each gesture on; anything but a tap ends a double-tap.
    private fun report(gesture: Gesture) {
        if (gesture !is Gesture.Tap) lastTap = null
        tell(gesture)
    }

    // A tap lifting at [at]: a second tap near the first and soon after it
    // clicks the first's point, so Windows (whose double-click allows only a
    // few pixels) sees a double-click.
    private fun reportTap(
        at: Point,
        time: Long,
    ) {
        val last = lastTap
        val double = last != null && time - last.second <= DOUBLE_TAP_MS && distance(at, last.first) <= doubleTapReach
        val point = if (double) last!!.first else at
        lastTap = point to time
        report(Gesture.Tap(point))
    }

    private fun pairNow(): Pair<Float, Point> {
        val (a, b) = fingers.values.map { it.at }
        return distance(a, b) to between(a, b)
    }

    private fun reportPan(at: Point) {
        report(Gesture.Pan(Point(at.x - panFrom.x, at.y - panFrom.y)))
        panFrom = at
    }

    // Reports a pinch from the last report to now. (Two fingers that went
    // down on the same spot have no spacing to compare with: the first
    // report is skipped.)
    private fun reportPinch() {
        val (spacing, at) = pairNow()
        if (pairSpacing > 0) {
            report(Gesture.Pinch(at, Point(at.x - pairAt.x, at.y - pairAt.y), spacing / pairSpacing))
        }
        pairSpacing = spacing
        pairAt = at
    }

    /**
     * A finger still within the slop becomes a long press once it has been
     * down long enough. Checked at every event, and by the page's timer
     * [LONG_PRESS_MS] after a finger goes down, so the ring shows while the
     * finger is still down and a late timer can't turn a long press into a
     * tap.
     */
    fun tick(time: Long) {
        if (mode == Mode.Tap && fingers.size == 1 && time - downTime >= LONG_PRESS_MS) {
            mode = Mode.Held
            heldAt = fingers.values.first().at
            report(Gesture.LongPress(heldAt))
        }
    }

    fun down(
        id: Long,
        at: Point,
        time: Long,
    ) {
        tick(time)
        if (fingers.isEmpty()) {
            fingers[id] = Finger(at, at)
            mode = Mode.Tap
            downTime = time
        } else if (fingers.size == 1 && mode != Mode.Over && mode != Mode.Drag) {
            // (A finger landing during a drag is ignored: the drag holds the
            // LG's mouse button until its own finger lifts.)
            if (mode == Mode.Held) report(Gesture.LongPressCancelled)
            fingers[id] = Finger(at, at)
            mode = Mode.Two
            pairNow().let { (spacing, between) ->
                pairSpacing = spacing
                pairAt = between
            }
        }
    }

    fun move(
        id: Long,
        at: Point,
        time: Long,
    ) {
        tick(time)
        // (`?: return`: a finger not being watched is ignored.)
        val finger = fingers[id] ?: return
        finger.at = at
        val pastSlop = distance(finger.at, finger.start) > tapSlop
        when {
            (mode == Mode.Tap || mode == Mode.Held) && pastSlop -> {
                // Sliding away from a long press cancels it; either way it's
                // a pan, or in drag mode a drag from where the finger went down.
                if (mode == Mode.Held) report(Gesture.LongPressCancelled)
                if (dragMode) {
                    mode = Mode.Drag
                    report(Gesture.Drag(DragStage.Start, finger.start))
                    report(Gesture.Drag(DragStage.Move, finger.at))
                } else {
                    mode = Mode.Pan
                    panFrom = finger.start
                    reportPan(finger.at)
                }
            }

            mode == Mode.Pan -> {
                reportPan(finger.at)
            }

            mode == Mode.Drag -> {
                report(Gesture.Drag(DragStage.Move, finger.at))
            }

            mode == Mode.Two -> {
                // The pinch starts once the fingers spread, close or slide
                // together past the slop, so a resting pair doesn't jiggle
                // the view.
                val (spacing, between) = pairNow()
                if (abs(spacing - pairSpacing) > tapSlop || distance(between, pairAt) > tapSlop) {
                    mode = Mode.Pinch
                    reportPinch()
                }
            }

            mode == Mode.Pinch -> {
                reportPinch()
            }

            else -> {}
        }
    }

    /** A finger lifting. */
    fun up(
        id: Long,
        at: Point,
        time: Long,
    ) = lift(id, at, time, tapping = true)

    /** The system taking a finger over (e.g. for its own gesture): never a tap or click. */
    fun cancel(
        id: Long,
        at: Point,
        time: Long,
    ) = lift(id, at, time, tapping = false)

    // A finger lifting (`tapping`), or the system taking it over. Either
    // ends a two-finger gesture.
    private fun lift(
        id: Long,
        at: Point,
        time: Long,
        tapping: Boolean,
    ) {
        tick(time)
        if (!fingers.containsKey(id)) return
        when {
            mode == Mode.Tap && tapping -> reportTap(at, time)

            mode == Mode.Held -> report(if (tapping) Gesture.RightClick(heldAt) else Gesture.LongPressCancelled)

            // Ends the drag even when the system takes the finger over, so
            // the LG's button is never left held.
            mode == Mode.Drag -> report(Gesture.Drag(DragStage.End, at))

            mode != Mode.Pan -> mode = Mode.Over
        }
        fingers.remove(id)
    }
}
