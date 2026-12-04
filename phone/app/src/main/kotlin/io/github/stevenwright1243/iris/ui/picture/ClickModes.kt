package io.github.stevenwright1243.iris.ui.picture

import io.github.stevenwright1243.iris.data.ModifierName

/** The click-mode button's modes, in the order its taps go through them; [held]: the key held on the PC. */
enum class ClickMode(
    val held: ModifierName?,
) {
    Off(null),
    RightClick(null),
    Shift(ModifierName.Shift),
    Ctrl(ModifierName.Ctrl),
}

/**
 * The click-mode button's state (the user's ask, 2026-12-03): each tap the
 * next of off, right-click, Shift held and Ctrl held. [hold] asks the PC
 * app to hold a key down or let it go. The PC app keeps the key held
 * until told (its idle release leaves it), and lets go of every key when
 * the picture's connection ends, so the button goes back to off then
 * ([connectionEnded]). It doesn't follow the PC's word on the keys: that
 * raced its own taps (Shift to Ctrl fell back to off, the user's videos).
 */
class ClickModes(
    private val hold: (ModifierName, Boolean) -> Unit,
) {
    var mode: ClickMode = ClickMode.Off
        private set

    /** A tap on the button: the next mode. */
    fun next(): ClickMode {
        val now = mode
        val next = ClickMode.entries[(now.ordinal + 1) % ClickMode.entries.size]
        now.held?.let { hold(it, false) }
        next.held?.let { hold(it, true) }
        mode = next
        return next
    }

    /** The picture's connection ended: the PC app has let go of the key. */
    fun connectionEnded(): ClickMode {
        mode = ClickMode.Off
        return mode
    }
}
