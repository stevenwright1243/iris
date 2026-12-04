package io.github.stevenwright1243.iris.data

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.pow

// The view: which part of the LG the picture shows, as a rectangle in
// fractions (0 to 1) of the LG. Ported from Hermit Purple's view.ts (its
// zoom pad's rules, which the user knows). Pure logic, tested directly; the
// zoom pad and the picture's fingers only call it.
//
// The part shown always has the LG's own shape, so in fractions of the LG
// its width and height are always equal: [size] is both.

// The zoom pad's levels are steps of √2 (two steps double it): 1×, 1.4×, 2×
// (a quarter), 2.8×, 4×, 5.7×, 8×. Counting in steps rather than multiplying
// by √2 each time keeps the levels exact. A pinch can leave the view between
// levels.
private const val MOST_STEPS = 6

// The smallest part of the LG shown, at 8×.
private val SMALLEST = 2.0.pow(-MOST_STEPS / 2.0)

// Give or take rounding, so a view on a level counts as on it.
private const val NEARLY = 1e-9

/** A direction on the zoom pad's D-pad: across ([dx]) and down ([dy]), each -1, 0 or 1. */
enum class Direction(
    val dx: Int,
    val dy: Int,
) {
    UpLeft(-1, -1),
    Up(0, -1),
    UpRight(1, -1),
    Left(-1, 0),
    Right(1, 0),
    DownLeft(-1, 1),
    Down(0, 1),
    DownRight(1, 1),
}

/** The part of the LG shown: its left and top edges, and its [size] across and down. */
data class View(
    val x: Double,
    val y: Double,
    val size: Double,
) {
    /** How far in the view is: 1 for the whole LG, 2 for a quarter. */
    val scale: Double get() = 1 / size

    // How many √2 steps in the view is: whole on a level, a fraction between.
    private val steps: Double get() = 2 * ln(scale) / ln(2.0)

    /** The middle of what's shown, as a point on the LG. */
    val middle: Pair<Double, Double> get() = onLg(0.5, 0.5)

    /** A point on the picture ([px], [py]: fractions of it) as a point on the LG. */
    fun onLg(
        px: Double,
        py: Double,
    ): Pair<Double, Double> = (x + px * size) to (y + py * size)

    /** Whether [point] (on the LG) is in the part shown. */
    fun shows(point: Pair<Double, Double>) =
        point.first >= x && point.first <= x + size && point.second >= y && point.second <= y + size

    /** To the next level in, around the middle of what's shown (from between two, the nearer one in). */
    fun zoomIn() = zoomTo(floor(steps + NEARLY) + 1)

    /** To the next level out, around the middle of what's shown. */
    fun zoomOut() = zoomTo(ceil(steps - NEARLY) - 1)

    private fun zoomTo(level: Double) = around(middle, 2.0.pow(-level.coerceIn(0.0, MOST_STEPS.toDouble()) / 2))

    /** Moves by half of what's shown (so some of it stays in sight), stopping at the LG's edges. */
    fun step(direction: Direction): View {
        val (mx, my) = middle
        return around((mx + direction.dx * size / 2) to (my + direction.dy * size / 2), size)
    }

    /**
     * Moves with a finger dragging the picture by [bx], [by] (fractions of
     * the picture): the LG under the finger comes along, so the part shown
     * moves the other way by the same share of its own size.
     */
    fun pan(
        bx: Double,
        by: Double,
    ): View {
        val (mx, my) = middle
        return around((mx - bx * size) to (my - by * size), size)
    }

    /**
     * Zooms by [factor] (2 = twice as big) around a point of the picture
     * ([px], [py]: fractions of it), keeping the part of the LG under it
     * still: a pinch, whose fingers stay on what they hold.
     */
    fun zoomAround(
        factor: Double,
        px: Double,
        py: Double,
    ): View {
        val (hx, hy) = onLg(px, py)
        val next = (size / factor).coerceIn(SMALLEST, 1.0)
        return around((hx + (0.5 - px) * next) to (hy + (0.5 - py) * next), next)
    }

    /**
     * This view kept inside [bounds] (an LG-shaped part of the LG: the
     * quadrant picked, or the whole LG): no bigger than it, and moved as
     * little as needed to lie within it.
     */
    fun within(bounds: View): View {
        val kept = minOf(size, bounds.size)
        return View(
            x.coerceIn(bounds.x, bounds.x + bounds.size - kept),
            y.coerceIn(bounds.y, bounds.y + bounds.size - kept),
            kept,
        )
    }

    /**
     * The same zoom, centred on [point] of the LG (fractions), moved as
     * little as needed to stay inside it.
     */
    fun centredOn(point: Pair<Double, Double>) = around(point, size)

    /** Whether [other] shows the same part, give or take rounding. */
    fun same(other: View) = abs(x - other.x) < NEARLY && abs(y - other.y) < NEARLY && abs(size - other.size) < NEARLY

    /** Whether going [direction] would change the view (the zoom pad greys out those that wouldn't). */
    fun canStep(direction: Direction) = !step(direction).same(this)

    val canZoomIn: Boolean get() = !zoomIn().same(this)
    val canZoomOut: Boolean get() = !zoomOut().same(this)

    companion object {
        val WHOLE = View(0.0, 0.0, 1.0)

        /** A quarter of the LG: [right] and [bottom] say which. */
        fun quarter(
            right: Boolean,
            bottom: Boolean,
        ) = View(if (right) 0.5 else 0.0, if (bottom) 0.5 else 0.0, 0.5)

        // A view of [size] around a middle point, moved as little as needed
        // to stay inside the LG.
        private fun around(
            middle: Pair<Double, Double>,
            size: Double,
        ) = View(
            (middle.first - size / 2).coerceIn(0.0, 1 - size),
            (middle.second - size / 2).coerceIn(0.0, 1 - size),
            size,
        )
    }
}
