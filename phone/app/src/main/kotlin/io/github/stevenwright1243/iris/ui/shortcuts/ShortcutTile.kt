package io.github.stevenwright1243.iris.ui.shortcuts

import androidx.annotation.StringRes
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutState

/** What the user answers when an action asks first: go ahead now, when what's at work is done, or not. */
enum class AskAnswer { Now, WhenIdle, Cancel }

/**
 * The badge in a shortcut's corner, named after what it says (the grid
 * draws each as a glyph, so the state never rests on colour alone): needs
 * the user (the last tap didn't work, or a warning), on, or can't be told.
 */
enum class TileBadge { NeedsAttention, On, CantTell }

/**
 * One shortcut of the shortcut grid, with what it shows. (The name is the
 * type's old one; the glossary's word for the thing is "shortcut".)
 */
data class ShortcutTile(
    val id: String,
    val name: String,
    val kind: ShortcutKind,
    /** Busy from the tap until the result shows. */
    val state: ShortcutState,
    /** Whether a tap does anything now. */
    val canTap: Boolean = false,
    /** Its icon, a PNG, once fetched; null until then, or if it has none. */
    val icon: ByteArray? = null,
    /** Whether its last tap didn't work (the message said why). */
    val failed: Boolean = false,
    /** What needs the user about it now (a switch that's on); null when nothing does. */
    val warning: String? = null,
    /** What a tap would cut short, asked about first; null when nothing would. */
    val askFirst: String? = null,
) {
    // What it shows, worked out here (not in the drawing code) so a test
    // can reach it. These are properties with a `get()`: worked out each
    // time they're read, and not part of the data class's `equals`.

    /** The word under its name: a string resource's id (`@StringRes`: Android lint checks it is one). */
    @get:StringRes
    val word: Int get() = tileWord(kind, state, failed, warning)

    /** The badge in its corner; null for none. */
    val badge: TileBadge? get() = tileBadge(state, failed, warning)

    /** Whether it is lit: on or running. */
    val lit: Boolean get() = state == ShortcutState.On

    /** Whether it shows the spinner: busy with a tap, or an app still starting. */
    val spinning: Boolean get() = state == ShortcutState.Busy || state == ShortcutState.Starting

    /** Whether its word is written in the warning colour (the word itself still says it). */
    val wordIsAlarm: Boolean get() = (failed && kind == ShortcutKind.Action) || warning != null

    // A ByteArray compares by identity, not content, so Kotlin asks for
    // these to be written out; two tiles are the same if their icons are
    // the same bytes.
    override fun equals(other: Any?) =
        other is ShortcutTile &&
            id == other.id &&
            name == other.name &&
            kind == other.kind &&
            state == other.state &&
            canTap == other.canTap &&
            failed == other.failed &&
            warning == other.warning &&
            askFirst == other.askFirst &&
            icon.contentEquals(other.icon)

    override fun hashCode() = id.hashCode() * 31 + state.hashCode()
}

// The word under a shortcut's name: what its state means for its kind. A
// switch or app says its state even after a tap that didn't work (the badge
// says that); an action, which has no state, says it didn't work. The
// order matters: the first line that fits wins.
@StringRes
internal fun tileWord(
    kind: ShortcutKind,
    state: ShortcutState,
    failed: Boolean,
    warning: String?,
): Int =
    when {
        state == ShortcutState.Busy -> R.string.shortcut_busy
        state == ShortcutState.Starting -> R.string.shortcut_starting
        warning != null -> R.string.shortcut_needs_you
        kind == ShortcutKind.Action && failed -> R.string.shortcut_didnt_work
        state == ShortcutState.Unknown -> R.string.shortcut_unknown
        kind == ShortcutKind.Action -> R.string.shortcut_ready
        kind == ShortcutKind.App && state == ShortcutState.On -> R.string.shortcut_running
        kind == ShortcutKind.App -> R.string.shortcut_closed
        state == ShortcutState.On -> R.string.shortcut_on
        else -> R.string.shortcut_off
    }

// The badge in a shortcut's corner: none while busy or starting (the
// spinner says that); the exclamation mark when the last tap didn't work or
// there's a warning; a check while on; a question mark when it can't be
// told; none otherwise.
internal fun tileBadge(
    state: ShortcutState,
    failed: Boolean,
    warning: String?,
): TileBadge? =
    when {
        state == ShortcutState.Busy || state == ShortcutState.Starting -> null
        failed || warning != null -> TileBadge.NeedsAttention
        state == ShortcutState.On -> TileBadge.On
        state == ShortcutState.Unknown -> TileBadge.CantTell
        else -> null
    }
