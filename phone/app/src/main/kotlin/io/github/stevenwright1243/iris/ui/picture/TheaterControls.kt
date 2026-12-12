package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.DiscordAction
import io.github.stevenwright1243.iris.data.DiscordMenuActions
import io.github.stevenwright1243.iris.data.KeysBarActions
import io.github.stevenwright1243.iris.data.PictureDiscordVoice
import io.github.stevenwright1243.iris.data.TrackKind
import kotlinx.coroutines.delay

// How often Discord's mute and deafen are read again while their buttons
// show: they may be changed on the PC meanwhile.
private const val DISCORD_EVERY_MS = 5000L

/**
 * Theater's media buttons: the keys bar's and, with room for it ([languages]
 * given; the user's ask, 2026-12-10), a row over them with subtitles and dub
 * on the left (Crunchyroll's or VLC's: see [watchedIn]), and Discord's mute
 * and deafen on the right. The row shows whatever app has focus on the PC
 * (the user's ask, 2026-12-12).
 */
@Composable
fun TheaterControls(
    languages: Languages?,
    voice: PictureDiscordVoice?,
    keys: KeysBarActions,
    discord: DiscordMenuActions,
    modifier: Modifier = Modifier,
) = Column(modifier, verticalArrangement = Arrangement.spacedBy(PAGE_GAP)) {
    if (languages != null) WatchingRow(languages, voice, discord)
    KeyRow { MediaKeys(keys) }
}

// The row over the media buttons, each the size of one of theirs.
@Composable
private fun WatchingRow(
    languages: Languages,
    voice: PictureDiscordVoice?,
    discord: DiscordMenuActions,
) {
    LaunchedEffect(Unit) {
        while (true) {
            discord.askDiscord()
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
        val muted = voice?.muted == true
        val deafened = voice?.deafened == true
        IconKey(
            if (muted) MediaIcons.MicOff else ZoomPadIcons.Mic,
            stringResource(if (muted) R.string.discord_unmute_label else R.string.discord_mute_label),
            Modifier.weight(1f),
            lit = muted,
        ) { discord.discord(DiscordAction.Mute) }
        IconKey(
            if (deafened) MediaIcons.HeadphonesOff else MediaIcons.Headphones,
            stringResource(if (deafened) R.string.discord_undeafen_label else R.string.discord_deafen_label),
            Modifier.weight(1f),
            lit = deafened,
        ) { discord.discord(DiscordAction.Deafen) }
    }
}
