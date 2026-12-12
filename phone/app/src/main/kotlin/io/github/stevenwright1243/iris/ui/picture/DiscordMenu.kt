package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.DiscordAction
import io.github.stevenwright1243.iris.data.DiscordMenuActions
import io.github.stevenwright1243.iris.data.PictureDiscordCall
import io.github.stevenwright1243.iris.data.PictureDiscordServers
import io.github.stevenwright1243.iris.data.PictureDiscordStreams
import io.github.stevenwright1243.iris.data.PictureDiscordVoice

// Discord's menu on the app button (the user's ask, 2026-12-04): Mute and
// Deafen (lit while on), Reconnect and Disconnect (the voice channel), the
// status (Idle, Do Not Disturb and Invisible until changed back), and Go
// Live with Chrome's or VLC's window. The PC
// app presses Discord's own buttons by name, wherever its window is.

private val SHAPE = RoundedCornerShape(10.dp)

/**
 * Discord's menu; [voice], [call], [streams] and [servers] are null until the PC app has said.
 * [onDone] closes it after a status or Go Live.
 */
@Composable
fun DiscordMenu(
    voice: PictureDiscordVoice?,
    call: PictureDiscordCall?,
    streams: PictureDiscordStreams?,
    servers: PictureDiscordServers?,
    actions: DiscordMenuActions,
    onClose: () -> Unit,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) = Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    LaunchedEffect(Unit) {
        actions.askDiscord()
        actions.askDiscordServers()
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        MenuTitle(AppMenu.Discord, stringResource(R.string.discord), Modifier.weight(1f))
        OutlinedButton(onClick = onClose) { Text(stringResource(R.string.close)) }
    }
    if (voice?.found == false) {
        Text(stringResource(R.string.discord_not_open), style = MaterialTheme.typography.bodyMedium)
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Pad(stringResource(R.string.discord_mute), lit = voice?.muted == true) { actions.discord(DiscordAction.Mute) }
        Pad(stringResource(R.string.discord_deafen), lit = voice?.deafened == true) {
            actions.discord(DiscordAction.Deafen)
        }
    }
    val then = { action: DiscordAction ->
        actions.discord(action)
        onDone()
    }
    // Back into the voice channel Discord was last in, or out of the one
    // it's in.
    Text(stringResource(R.string.discord_voice_channel), style = MaterialTheme.typography.titleMedium)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Pad(stringResource(R.string.discord_reconnect)) { then(DiscordAction.Reconnect) }
        Pad(stringResource(R.string.discord_disconnect)) { then(DiscordAction.Disconnect) }
    }
    // Or into one of the voice channels of the servers joined last.
    JoinServerMenu(servers, actions, onDone)
    Text(stringResource(R.string.discord_status), style = MaterialTheme.typography.titleMedium)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Pad(stringResource(R.string.discord_online)) { then(DiscordAction.Online) }
        Pad(stringResource(R.string.discord_idle)) { then(DiscordAction.Idle) }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Pad(stringResource(R.string.discord_do_not_disturb)) { then(DiscordAction.DoNotDisturb) }
        Pad(stringResource(R.string.discord_invisible)) { then(DiscordAction.Invisible) }
    }
    Text(stringResource(R.string.discord_go_live), style = MaterialTheme.typography.titleMedium)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Pad(stringResource(R.string.chrome), logo = AppMenu.Chrome) { then(DiscordAction.GoLiveChrome) }
        Pad(stringResource(R.string.vlc), logo = AppMenu.Vlc) { then(DiscordAction.GoLiveVlc) }
    }
    // The people in the call and the streams in it, folded away at the foot
    // (DiscordCall.kt, DiscordStreams.kt).
    DiscordCallSection(call, actions)
    DiscordStreamsSection(streams, actions)
}

/**
 * A full-width button that lists the voice channels of the [servers] joined
 * last ("channel · server"); a tap on one joins it and calls [onDone], as
 * Reconnect does. While there are none, its list says so.
 */
@Composable
private fun JoinServerMenu(
    servers: PictureDiscordServers?,
    actions: DiscordMenuActions,
    onDone: () -> Unit,
) = Box {
    var open by remember { mutableStateOf(false) }
    FilledTonalButton(
        onClick = { open = true },
        shape = SHAPE,
        modifier = Modifier.fillMaxWidth().height(48.dp),
    ) {
        Text(stringResource(R.string.discord_join_server), maxLines = 1)
    }
    DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
        val joined = servers?.servers.orEmpty()
        if (joined.isEmpty()) {
            DropdownMenuItem(
                text = { Text(stringResource(R.string.discord_no_servers)) },
                onClick = {},
                enabled = false,
            )
        }
        for (each in joined) {
            DropdownMenuItem(
                text = {
                    Text(
                        if (each.server.isEmpty()) each.channel else "${each.channel} · ${each.server}",
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                },
                onClick = {
                    open = false
                    actions.joinDiscordServer(each.link)
                    onDone()
                },
            )
        }
    }
}

/**
 * One of the menu's buttons, sharing the row equally, filled while [lit],
 * with an app's [logo] before its words if given.
 */
@Composable
internal fun RowScope.Pad(
    words: String,
    lit: Boolean = false,
    enabled: Boolean = true,
    logo: AppMenu? = null,
    onClick: () -> Unit,
) {
    val colors = if (lit) ButtonDefaults.buttonColors() else ButtonDefaults.filledTonalButtonColors()
    Button(
        onClick = onClick,
        enabled = enabled,
        colors = colors,
        shape = SHAPE,
        modifier = Modifier.weight(1f).height(48.dp),
    ) {
        if (logo != null) {
            AppLogo(logo)
            Spacer(Modifier.width(8.dp))
        }
        Text(words, textAlign = TextAlign.Center, maxLines = 1)
    }
}
