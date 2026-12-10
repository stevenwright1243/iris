package io.github.stevenwright1243.iris.dictation

import kotlin.math.abs

// Two places for the keyboard's top this close, in pixels, are one.
private const val NEAR = 24

// A keyboard first seen below this much of the screen is on its way up.
private const val STARTING = 0.85f

/**
 * Where the keyboard is going to be (pure logic), for the dictation button
 * to stand still above. Android says where it is a few times as it slides:
 * following those, the button jumped about (the user's video, 2026-12-10).
 * So where it came to rest is remembered, and the next time it starts up
 * it's taken to be going there; once it starts down, it's gone.
 */
class KeyboardSpot {
    // Where it came to rest, by the screen and app it was in, and by the
    // screen alone, for an app it hasn't been seen in yet.
    private val rests = mutableMapOf<String, Int>()

    // Where it was last seen.
    private var seen: Int? = null

    /** Where the keyboard's top is, or is going to be, in pixels down the screen; null: none, or it's going. */
    var top: Int? = null
        private set

    /**
     * The keyboard's top was seen [now] (null: no keyboard), on a screen
     * [height] tall, known by [screen], in [app]. Answers whether that's news:
     * if so, [settled] is to be called once it's been still a while.
     */
    fun looked(
        now: Int?,
        height: Int,
        screen: String,
        app: String?,
    ): Boolean {
        val was = seen
        if (now == was) return false
        seen = now
        val rest = rests["$screen $app"] ?: rests[screen]
        top =
            when {
                now == null -> null

                // Just opened: on its way to where it rests, if it's
                // starting from the bottom or is there already. Otherwise
                // it may as well be closing (an app just come back to): wait.
                was == null -> rest?.takeIf { now >= height * STARTING || abs(now - it) <= NEAR }

                // Down: closing.
                now > was + NEAR -> null

                // Up, after it had started down: back to where it rests.
                top == null && now < was -> rest?.takeIf { now >= it - NEAR }

                // Still on its way.
                else -> top
            }
        return true
    }

    /** It's been still since it was last seen: that's where it rests. */
    fun settled(
        screen: String,
        app: String?,
    ) {
        val rest = seen ?: return
        rests["$screen $app"] = rest
        rests[screen] = rest
        val shown = top
        if (shown == null || abs(shown - rest) > NEAR) top = rest
    }
}
