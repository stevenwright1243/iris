package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.DiscordAction
import io.github.stevenwright1243.iris.data.KeysBarActions
import io.github.stevenwright1243.iris.data.PictureDiscordVoice
import io.github.stevenwright1243.iris.data.TrackKind
import io.github.stevenwright1243.iris.ui.picture.apps.discord.DiscordMenuState
import kotlinx.coroutines.delay

// How often Discord's mute and deafen are read again while their buttons
// show: they may be changed on the PC meanwhile.
private const val DISCORD_EVERY_MS = 5000L

/**
 * Theater's media buttons: the keys bar's and, with room for it ([languages]
 * given; the user's ask, 2026-12-10), a row over them with subtitles and dub
 * on the left (Crunchyroll's or VLC's: see [watchedIn]), and on the right
 * Discord's mute (held: deafen; tapped while deafened: undeafen) and a button that shows or hides the call's
 * volumes under these ([callShown], [onCallShown]; the user's ask,
 * 2026-12-12, in place of a deafen button). The row shows whatever app has
 * focus on the PC (the user's ask, 2026-12-12).
 */
@Composable
fun TheaterControls(
    languages: Languages?,
    callShown: Boolean,
    onCallShown: (Boolean) -> Unit,
    keys: KeysBarActions,
    discord: DiscordMenuState,
    modifier: Modifier = Modifier,
) = Column(modifier, verticalArrangement = Arrangement.spacedBy(PAGE_GAP)) {
    if (languages != null) WatchingRow(languages, callShown, onCallShown, discord)
    KeyRow { MediaKeys(keys) }
}

/** How Discord's mute button looks: deafened shows over muted (deafening mutes too). */
internal enum class DiscordMicLook { Open, Muted, Deafened }

internal fun discordMicLook(voice: PictureDiscordVoice?) =
    when {
        voice?.deafened == true -> DiscordMicLook.Deafened
        voice?.muted == true -> DiscordMicLook.Muted
        else -> DiscordMicLook.Open
    }

// The row over the media buttons, each the size of one of theirs.
@Composable
private fun WatchingRow(
    languages: Languages,
    callShown: Boolean,
    onCallShown: (Boolean) -> Unit,
    discord: DiscordMenuState,
) {
    val voice by discord.voice.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) {
        while (true) {
            discord.ask()
            delay(DISCORD_EVERY_MS)
        }
    }
    KeyRow {
        for (kind in listOf(TrackKind.Subtitles, TrackKind.Audio)) {
            LanguageMenu(languages, kind, Modifier.weight(1f)) { onClick ->
                val icon = if (kind == TrackKind.Audio) MediaIcons.Dub else MediaIcons.Subtitles
                IconKey(icon, languageWords(kind), Modifier, onClick = onClick)
            }
        }
        // Two keys' room, as two spaces, so these line up with the six under them.
        repeat(2) { Spacer(Modifier.weight(1f)) }
        val look = discordMicLook(voice)
        val deafened = look == DiscordMicLook.Deafened
        // While deafened a tap undeafens too (the user's ask, 2026-12-12).
        val tapLabel =
            when (look) {
                DiscordMicLook.Open -> R.string.discord_mute_label
                DiscordMicLook.Muted -> R.string.discord_unmute_label
                DiscordMicLook.Deafened -> R.string.discord_undeafen_label
            }
        HoldKey(
            when (look) {
                DiscordMicLook.Open -> ZoomPadIcons.Mic
                DiscordMicLook.Muted -> MediaIcons.MicOff
                DiscordMicLook.Deafened -> MediaIcons.HeadphonesOff
            },
            stringResource(tapLabel),
            stringResource(if (deafened) R.string.discord_undeafen_label else R.string.discord_deafen_label),
            Modifier.weight(1f),
            lit = look != DiscordMicLook.Open,
            onHold = { discord.act(DiscordAction.Deafen) },
        ) { discord.act(if (deafened) DiscordAction.Deafen else DiscordAction.Mute) }
        IconKey(
            MediaIcons.People,
            stringResource(if (callShown) R.string.discord_call_hide_label else R.string.discord_call_show_label),
            Modifier.weight(1f),
            lit = callShown,
        ) { onCallShown(!callShown) }
    }
}
