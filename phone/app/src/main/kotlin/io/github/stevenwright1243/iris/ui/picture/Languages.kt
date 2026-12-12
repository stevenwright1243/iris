package io.github.stevenwright1243.iris.ui.picture

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.CrunchyrollActions
import io.github.stevenwright1243.iris.data.CrunchyrollState
import io.github.stevenwright1243.iris.data.PictureCrunchyroll
import io.github.stevenwright1243.iris.data.PictureFocusedApp
import io.github.stevenwright1243.iris.data.PictureVlc
import io.github.stevenwright1243.iris.data.TrackKind
import io.github.stevenwright1243.iris.data.VlcPanelActions
import io.github.stevenwright1243.iris.data.VlcStateName

// Changing the subtitles and the dub of what's playing on the PC (the user's
// ask, 2026-12-10), in Crunchyroll (in Chrome) or VLC, whichever has focus,
// or had it last: the buttons in theater's media buttons and, for
// Crunchyroll, Chrome's menu.

/** The two apps whose subtitles and dub Iris changes. */
enum class Watched { Crunchyroll, Vlc }

/**
 * Which app's subtitles and dub theater's buttons change: the one in focus
 * on the PC ([focused]) if it's Crunchyroll or VLC, else the [last] of them
 * that was (Crunchyroll before either has been), since the buttons show
 * whatever has focus (the user's ask, 2026-12-12).
 */
fun watchedIn(
    focused: PictureFocusedApp,
    last: Watched?,
): Watched =
    when {
        focused.isCrunchyroll -> Watched.Crunchyroll
        appMenuFor(focused.name) == AppMenu.Vlc -> Watched.Vlc
        else -> last ?: Watched.Crunchyroll
    }

/**
 * A dub or subtitles there are: its [name], whether it's the one [playing],
 * whether it's [tucked] away behind the list's Show all, and [pick], which
 * changes to it.
 */
class Language(
    val name: String,
    val playing: Boolean,
    val tucked: Boolean = false,
    val pick: () -> Unit,
)

/**
 * The dubs and subtitles of what's playing: [ask] asks the PC for them.
 * [none] says why there are none to show (the PC still being asked, nothing
 * open), null when there are.
 */
class Languages(
    @param:StringRes val none: Int?,
    val subtitles: List<Language>,
    val audio: List<Language>,
    val ask: () -> Unit,
)

/** Whether the app in focus on the PC is Chrome showing Crunchyroll. */
val PictureFocusedApp.isCrunchyroll get() = site == "crunchyroll"

/** Crunchyroll's dubs and subtitles, from what the PC app [said] of them (null: not yet). */
fun crunchyrollLanguages(
    said: PictureCrunchyroll?,
    actions: CrunchyrollActions,
): Languages {
    val languagesOf = { kind: TrackKind ->
        val tracks = if (kind == TrackKind.Audio) said?.audio else said?.subtitles
        tracks.orEmpty().map { Language(it.name, it.playing) { actions.crunchyrollTrack(kind, it.name) } }
    }
    return Languages(
        none =
            when (said?.state) {
                null -> R.string.asking_the_pc
                CrunchyrollState.NoPlayer -> R.string.crunchyroll_no_player
                CrunchyrollState.Open -> null
            },
        subtitles = languagesOf(TrackKind.Subtitles),
        audio = languagesOf(TrackKind.Audio),
        ask = actions::askCrunchyroll,
    )
}

/** VLC's audio tracks and subtitles, trimmed as the VLC panel's, from what it [said] (null: not yet). */
fun vlcLanguages(
    said: PictureVlc?,
    actions: VlcPanelActions,
): Languages {
    val languagesOf = { kind: TrackKind ->
        val tracks = if (kind == TrackKind.Audio) said?.audio else said?.subtitles
        val shown = tracks.orEmpty().worthShowing()
        tracks.orEmpty().map { Language(it.name, it.playing, it !in shown) { actions.vlcTrack(kind, it.id) } }
    }
    return Languages(
        none =
            when (said?.state) {
                null -> R.string.asking_the_pc
                VlcStateName.NoVlc -> R.string.vlc_not_running
                VlcStateName.NothingOpen -> R.string.vlc_nothing_open
                VlcStateName.Open -> null
            },
        subtitles = languagesOf(TrackKind.Subtitles),
        audio = languagesOf(TrackKind.Audio),
        ask = actions::askVlc,
    )
}

/**
 * A button ([button], given what its tap does) that asks the PC for the
 * [languages] and lists the ones of its [kind], the one playing ticked; a
 * tap on one changes to it and closes the list.
 */
@Composable
fun LanguageMenu(
    languages: Languages,
    kind: TrackKind,
    modifier: Modifier = Modifier,
    button: @Composable (onClick: () -> Unit) -> Unit,
) = Box(modifier) {
    var open by remember { mutableStateOf(false) }
    // Show all tapped; forgotten when the list closes (`remember`'s key).
    var all by remember(open) { mutableStateOf(false) }
    button {
        languages.ask()
        open = true
    }
    DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
        languages.none?.let {
            DropdownMenuItem(text = { Text(stringResource(it)) }, onClick = {}, enabled = false)
            return@DropdownMenu
        }
        val there = if (kind == TrackKind.Audio) languages.audio else languages.subtitles
        val tucked = there.count { it.tucked }
        for (language in there) {
            if (language.tucked && !all) continue
            DropdownMenuItem(
                text = { Text(language.name, maxLines = 2, overflow = TextOverflow.Ellipsis) },
                // Its place kept by the others too, so the names line up.
                leadingIcon = {
                    if (language.playing) Icon(MediaIcons.Tick, stringResource(R.string.language_playing))
                },
                onClick = {
                    language.pick()
                    open = false
                },
            )
        }
        if (tucked > 0 && !all) {
            DropdownMenuItem(
                text = { Text(stringResource(R.string.vlc_show_all, tucked)) },
                onClick = { all = true },
            )
        }
    }
}

/** What [kind]'s button is called: Subtitles, or Dub. */
@Composable
fun languageWords(kind: TrackKind): String =
    stringResource(if (kind == TrackKind.Audio) R.string.dub else R.string.vlc_subtitles)
