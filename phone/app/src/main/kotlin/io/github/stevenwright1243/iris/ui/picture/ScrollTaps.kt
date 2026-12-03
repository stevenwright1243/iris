package io.github.stevenwright1243.iris.ui.picture

// The zoom pad's scroll buttons speed up when tapped quickly, as Hermit
// Purple's do (its scroll-buttons.ts): taps of the same button within
// [QUICK_TAP_MS] of each other turn the wheel 1, 1, 2, 3, 4... notches, up
// to 10; a pause, or the other button, starts again at 1. Held down, a
// button turns it a notch at a time, every [REPEAT_MS] after
// [FIRST_REPEAT_MS].

const val FIRST_REPEAT_MS = 400L
const val REPEAT_MS = 100L
private const val QUICK_TAP_MS = 450L
private const val MOST_NOTCHES = 10

/** Counts quick taps on the scroll buttons; one per page. */
class ScrollTaps {
    private var lastUp: Boolean? = null
    private var lastTime = 0L
    private var quickTaps = 0

    /**
     * A press of the up ([up]) or down button at [time] (milliseconds):
     * how many notches to turn the wheel, positive up.
     */
    fun press(
        up: Boolean,
        time: Long,
    ): Int {
        quickTaps = if (lastUp == up && time - lastTime <= QUICK_TAP_MS) quickTaps + 1 else 1
        lastUp = up
        lastTime = time
        val notches = (quickTaps - 1).coerceIn(1, MOST_NOTCHES)
        return if (up) notches else -notches
    }
}
