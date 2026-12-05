package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.ui.unit.DpSize

/**
 * The picture's size in theater, in a [window] too short for the picture's
 * own place (split screen; the user's ask, 2026-12-03): it fills the
 * window's width until it would be too tall, then the window's height,
 * centred both ways. With room (the window at least as tall as the space
 * above the picture, a third of its width, plus the picture itself), or not
 * in theater, it stays at Hermit Purple's place (the user's choice), and the
 * answer is null. [shape] is the picture's width over its height.
 */
fun theaterSize(
    window: DpSize,
    shape: Float,
    inTheater: Boolean,
): DpSize? {
    val atOwnPlace = window.width / 3 + window.width / shape <= window.height
    if (!inTheater || atOwnPlace) return null
    val width = minOf(window.width, window.height * shape)
    return DpSize(width, width / shape)
}
