package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.DiscordAction
import io.github.stevenwright1243.iris.data.PictureFocusedApp
import io.github.stevenwright1243.iris.data.ShortcutName

// Iris's own buttons in Android's floating window (the user's ask,
// 2026-12-12): while VLC or Crunchyroll has focus on the PC, play/pause and
// past the intro (as play/pause held does: Crunchyroll's skip, VLC's next
// chapter); and always, Discord's mute, showing whether it's muted.

/** Whether the app in focus on the PC is one being watched: VLC, or Crunchyroll in Chrome. */
fun isWatching(focused: PictureFocusedApp): Boolean = focused.isCrunchyroll || appMenuFor(focused.name) == AppMenu.Vlc

/** The floating window's buttons now, for the app in focus on the PC. */
@Composable
fun rememberFloatButtons(viewModel: PictureViewModel): List<FloatButton> {
    val focused by viewModel.focusedApp.collectAsStateWithLifecycle()
    val voice by viewModel.discord.voice.collectAsStateWithLifecycle()
    val muted = voice?.muted == true
    val mute =
        FloatButton(
            id = "mute",
            icon = if (muted) R.drawable.ic_mic_off else R.drawable.ic_mic,
            title = stringResource(if (muted) R.string.discord_unmute_label else R.string.discord_mute_label),
        ) { viewModel.discord.act(DiscordAction.Mute) }
    if (!isWatching(focused)) return listOf(mute)
    return listOf(
        FloatButton("playPause", R.drawable.ic_play_pause, stringResource(R.string.media_play_pause)) {
            viewModel.pressShortcut(ShortcutName.PlayPause)
        },
        FloatButton("skipIntro", R.drawable.ic_skip_next, stringResource(R.string.media_skip_intro)) {
            viewModel.pressShortcut(ShortcutName.SkipIntro)
        },
        mute,
    )
}
