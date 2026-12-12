package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.Direction
import io.github.stevenwright1243.iris.data.KeysBarActions
import io.github.stevenwright1243.iris.data.ModifierName
import io.github.stevenwright1243.iris.data.ModifierState
import io.github.stevenwright1243.iris.data.PictureKeyName
import io.github.stevenwright1243.iris.data.PictureModifiers
import io.github.stevenwright1243.iris.data.ShortcutName

// Hermit Purple's keys bar, laid out as TeamViewer's: Copy, Paste and the
// sticky modifiers always shown, and the extended keys behind the more keys
// button (•••), among them the buttons for the F keys menu and the
// shortcuts menu. Keys go to the program with keyboard focus on the LG.
// A modifier tap turns it on for the next key, shortcut, click, drag or
// scroll (a coloured edge); a quick second tap locks it, held down on the
// PC until tapped off (filled). The PC app keeps their state and says it.

internal val KEY_SHAPE = RoundedCornerShape(10.dp)
private val GAP = 6.dp
internal val KEY_HEIGHT = 44.dp

// The extended keys' menus: the F keys, or the shortcuts by name.
private enum class Menu { FKeys, Shortcuts }

/**
 * The keys bar. [modifiers] is each sticky modifier's state.
 */
@Composable
fun KeysBar(
    modifiers: PictureModifiers,
    actions: KeysBarActions,
    modifier: Modifier = Modifier,
) {
    // Whether the extended keys show (hidden each time the page opens), and
    // which of their menus is open, if any.
    var more by rememberSaveable { mutableStateOf(false) }
    var menu by rememberSaveable { mutableStateOf<Menu?>(null) }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(GAP)) {
        KeyRow {
            MediaKeys(actions)
            Key(stringResource(R.string.key_more), lit = more, label = stringResource(R.string.more_keys)) {
                more = !more
                menu = null
            }
        }
        if (!more) return@Column
        // Copy, Paste and the modifiers, moved here from the top row.
        KeyRow {
            Key(stringResource(R.string.key_copy)) { actions.pressShortcut(ShortcutName.Copy) }
            Key(stringResource(R.string.key_paste)) { actions.pressShortcut(ShortcutName.Paste) }
            ModifierKey(ModifierName.Shift, stringResource(R.string.key_shift), modifiers, actions)
            ModifierKey(ModifierName.Ctrl, stringResource(R.string.key_ctrl), modifiers, actions)
            ModifierKey(ModifierName.Alt, stringResource(R.string.key_alt), modifiers, actions)
            ModifierKey(ModifierName.Win, stringResource(R.string.key_win), modifiers, actions)
            // Switch window: Alt+Tab, one tap away.
            Key(stringResource(R.string.key_alt_tab), label = stringResource(R.string.shortcut_switch_window)) {
                actions.pressShortcut(ShortcutName.SwitchWindow)
            }
        }
        KeyRow {
            Key(stringResource(R.string.key_esc)) { actions.pressKey(PictureKeyName.Esc) }
            Key(stringResource(R.string.key_tab)) { actions.pressKey(PictureKeyName.Tab) }
            Key(stringResource(R.string.key_print_screen)) { actions.pressKey(PictureKeyName.PrintScreen) }
            Key(stringResource(R.string.key_pause)) { actions.pressKey(PictureKeyName.Pause) }
            Key(stringResource(R.string.key_f_keys), weight = 3f, lit = menu == Menu.FKeys) {
                menu = if (menu == Menu.FKeys) null else Menu.FKeys
            }
        }
        KeyRow {
            Key(stringResource(R.string.key_shortcuts), weight = 7f, lit = menu == Menu.Shortcuts) {
                menu = if (menu == Menu.Shortcuts) null else Menu.Shortcuts
            }
        }
        // A menu takes the place of the keys under it, and closes after one use.
        when (menu) {
            Menu.FKeys -> {
                FKeysMenu { key ->
                    actions.pressKey(key)
                    menu = null
                }
            }

            Menu.Shortcuts -> {
                ShortcutsMenu { shortcut ->
                    actions.pressShortcut(shortcut)
                    menu = null
                }
            }

            null -> {
                NavigationKeys(actions)
            }
        }
    }
}

/**
 * The media buttons (the user's ask, 2026-12-03), here and in theater:
 * play/pause for the app in focus (a quadrant button or the whole-LG button
 * gives it focus), and the PC's own volume up, down and mute. Around
 * play/pause, 5 seconds back or forward (the user's ask, 2026-12-09), and
 * held for 3 seconds, back to the start or on to the next video (the user's
 * ask, 2026-12-10): VLC by its remote control, Chrome by YouTube's keys.
 * Play/pause held skips the intro (the user's ask, 2026-12-12): VLC's next
 * chapter, or Crunchyroll's own Skip Intro while it shows.
 */
@Composable
fun RowScope.MediaKeys(actions: KeysBarActions) {
    HoldKey(
        MediaIcons.Back5,
        stringResource(R.string.media_back_5),
        stringResource(R.string.media_restart),
        Modifier.weight(1f),
        onHold = { actions.pressShortcut(ShortcutName.Restart) },
    ) { actions.pressShortcut(ShortcutName.Back5) }
    HoldKey(
        MediaIcons.PlayPause,
        stringResource(R.string.media_play_pause),
        stringResource(R.string.media_skip_intro),
        Modifier.weight(1f),
        onHold = { actions.pressShortcut(ShortcutName.SkipIntro) },
    ) { actions.pressShortcut(ShortcutName.PlayPause) }
    HoldKey(
        MediaIcons.Forward5,
        stringResource(R.string.media_forward_5),
        stringResource(R.string.media_next),
        Modifier.weight(1f),
        onHold = { actions.pressShortcut(ShortcutName.NextMedia) },
    ) { actions.pressShortcut(ShortcutName.Forward5) }
    IconKey(MediaIcons.VolumeUp, stringResource(R.string.media_volume_up)) {
        actions.pressKey(PictureKeyName.VolumeUp)
    }
    IconKey(MediaIcons.VolumeDown, stringResource(R.string.media_volume_down)) {
        actions.pressKey(PictureKeyName.VolumeDown)
    }
    IconKey(MediaIcons.Mute, stringResource(R.string.media_mute)) {
        actions.pressKey(PictureKeyName.VolumeMute)
    }
}

// Insert, Home and Page Up over Delete, End and Page Down, and the arrows,
// as on a keyboard.
@Composable
private fun NavigationKeys(actions: KeysBarActions) {
    KeyRow {
        Key(stringResource(R.string.key_insert)) { actions.pressKey(PictureKeyName.Insert) }
        Key(stringResource(R.string.key_home)) { actions.pressKey(PictureKeyName.Home) }
        Key(stringResource(R.string.key_page_up)) { actions.pressKey(PictureKeyName.PageUp) }
        Gap()
        Gap()
        ArrowKey(Direction.Up, PictureKeyName.Up, R.string.key_up, actions)
        Gap()
    }
    KeyRow {
        Key(stringResource(R.string.key_delete)) { actions.pressKey(PictureKeyName.Delete) }
        Key(stringResource(R.string.key_end)) { actions.pressKey(PictureKeyName.End) }
        Key(stringResource(R.string.key_page_down)) { actions.pressKey(PictureKeyName.PageDown) }
        Gap()
        ArrowKey(Direction.Left, PictureKeyName.Left, R.string.key_left, actions)
        ArrowKey(Direction.Down, PictureKeyName.Down, R.string.key_down, actions)
        ArrowKey(Direction.Right, PictureKeyName.Right, R.string.key_right, actions)
    }
}

// F1 to F12, four across (a keyboard's groups).
@Composable
private fun FKeysMenu(onKey: (PictureKeyName) -> Unit) {
    val keys =
        listOf(
            PictureKeyName.F1,
            PictureKeyName.F2,
            PictureKeyName.F3,
            PictureKeyName.F4,
            PictureKeyName.F5,
            PictureKeyName.F6,
            PictureKeyName.F7,
            PictureKeyName.F8,
            PictureKeyName.F9,
            PictureKeyName.F10,
            PictureKeyName.F11,
            PictureKeyName.F12,
        )
    for (row in keys.chunked(4)) {
        KeyRow {
            for (key in row) Key("F${keys.indexOf(key) + 1}") { onKey(key) }
        }
    }
}

// The shortcuts by name, each with its keys in small text, two across.
@Composable
private fun ShortcutsMenu(onShortcut: (ShortcutName) -> Unit) {
    val shortcuts =
        listOf(
            ShortcutName.Copy to (R.string.shortcut_copy to "Ctrl+C"),
            ShortcutName.Cut to (R.string.shortcut_cut to "Ctrl+X"),
            ShortcutName.Paste to (R.string.shortcut_paste to "Ctrl+V"),
            ShortcutName.Undo to (R.string.shortcut_undo to "Ctrl+Z"),
            ShortcutName.Redo to (R.string.shortcut_redo to "Ctrl+Y"),
            ShortcutName.SelectAll to (R.string.shortcut_select_all to "Ctrl+A"),
            ShortcutName.Save to (R.string.shortcut_save to "Ctrl+S"),
            ShortcutName.Find to (R.string.shortcut_find to "Ctrl+F"),
            ShortcutName.Refresh to (R.string.shortcut_refresh to "F5"),
            ShortcutName.FullScreen to (R.string.shortcut_full_screen to "F11"),
            ShortcutName.NewTab to (R.string.shortcut_new_tab to "Ctrl+T"),
            ShortcutName.CloseTab to (R.string.shortcut_close_tab to "Ctrl+W"),
            ShortcutName.ReopenTab to (R.string.shortcut_reopen_tab to "Ctrl+Shift+T"),
            ShortcutName.SwitchWindow to (R.string.shortcut_switch_window to "Alt+Tab"),
            ShortcutName.CloseWindow to (R.string.shortcut_close_window to "Alt+F4"),
            ShortcutName.ShowLgDesktop to (R.string.shortcut_show_desktop to stringResource(R.string.keys_lg_only)),
            ShortcutName.FileExplorer to (R.string.shortcut_file_explorer to "Win+E"),
            ShortcutName.CloseExplorer to
                (R.string.shortcut_close_explorer to stringResource(R.string.keys_all_windows)),
            ShortcutName.TaskManager to (R.string.shortcut_task_manager to "Ctrl+Shift+Esc"),
            ShortcutName.Screenshot to (R.string.shortcut_screenshot to "Win+Shift+S"),
        )
    for (row in shortcuts.chunked(2)) {
        Row(horizontalArrangement = Arrangement.spacedBy(GAP)) {
            for ((shortcut, words) in row) {
                val (name, keys) = words
                FilledTonalButton(
                    onClick = { onShortcut(shortcut) },
                    shape = KEY_SHAPE,
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(stringResource(name), style = MaterialTheme.typography.labelLarge)
                        Text(keys, style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}

/** A row of keys, sharing its width by their weights. */
@Composable
fun KeyRow(content: @Composable RowScope.() -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(GAP), content = content)
}

// An empty cell, keeping its place.
@Composable
private fun RowScope.Gap() = Box(Modifier.weight(1f))

/** One key: its words, lit while [lit]; [label] is what a screen reader hears, if not the words. */
@Composable
fun RowScope.Key(
    words: String,
    weight: Float = 1f,
    lit: Boolean = false,
    label: String? = null,
    onClick: () -> Unit,
) {
    val colors = if (lit) ButtonDefaults.buttonColors() else ButtonDefaults.filledTonalButtonColors()
    Button(
        onClick = onClick,
        colors = colors,
        shape = KEY_SHAPE,
        contentPadding = PaddingValues(0.dp),
        modifier =
            Modifier.weight(weight).height(KEY_HEIGHT).let { base ->
                if (label != null) base.semantics { contentDescription = label } else base
            },
    ) {
        Text(words, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center, maxLines = 1)
    }
}

// A sticky modifier key in a row of keys, a seventh of its width.
@Composable
private fun RowScope.ModifierKey(
    key: ModifierName,
    words: String,
    states: PictureModifiers,
    actions: KeysBarActions,
) = ModifierKey(key, words, states, actions::tapModifier, Modifier.weight(1f))

/**
 * A sticky modifier key ([key], showing [words]): its edge coloured while on
 * once, filled while locked. Also on File Explorer's menu.
 */
@Composable
fun ModifierKey(
    key: ModifierName,
    words: String,
    states: PictureModifiers,
    onTap: (ModifierName) -> Unit,
    modifier: Modifier,
) {
    val state = states[key]
    val stateWords =
        stringResource(
            when (state) {
                ModifierState.Off -> R.string.modifier_off
                ModifierState.Once -> R.string.modifier_once
                ModifierState.Locked -> R.string.modifier_locked
            },
        )
    val colors =
        if (state == ModifierState.Locked) ButtonDefaults.buttonColors() else ButtonDefaults.filledTonalButtonColors()
    Button(
        onClick = { onTap(key) },
        colors = colors,
        shape = KEY_SHAPE,
        border = if (state == ModifierState.Once) BorderStroke(2.dp, MaterialTheme.colorScheme.primary) else null,
        contentPadding = PaddingValues(0.dp),
        modifier = modifier.height(KEY_HEIGHT).semantics { stateDescription = stateWords },
    ) {
        Text(words, style = MaterialTheme.typography.labelLarge, maxLines = 1)
    }
}

// An arrow key, drawn as the zoom pad's chevrons.
@Composable
private fun RowScope.ArrowKey(
    direction: Direction,
    key: PictureKeyName,
    label: Int,
    actions: KeysBarActions,
) {
    IconKey(ZoomPadIcons.arrow(direction), stringResource(label)) { actions.pressKey(key) }
}

@Composable
fun RowScope.IconKey(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
) = IconKey(icon, label, Modifier.weight(1f), onClick = onClick)

/** One key as an [icon] ([label] for a screen reader), lit while [lit]. */
@Composable
fun IconKey(
    icon: ImageVector,
    label: String,
    modifier: Modifier = Modifier,
    lit: Boolean = false,
    onClick: () -> Unit,
) {
    Button(
        onClick = onClick,
        colors = if (lit) ButtonDefaults.buttonColors() else ButtonDefaults.filledTonalButtonColors(),
        shape = KEY_SHAPE,
        contentPadding = PaddingValues(0.dp),
        modifier = modifier.fillMaxWidth().height(KEY_HEIGHT),
    ) {
        Icon(icon, label)
    }
}
