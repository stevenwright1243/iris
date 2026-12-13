package io.github.stevenwright1243.iris.ui.picture.apps.discord

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.DiscordStream
import io.github.stevenwright1243.iris.data.DiscordStreamsAction
import io.github.stevenwright1243.iris.data.DiscordStreamsState
import io.github.stevenwright1243.iris.data.PictureDiscordStreams
import io.github.stevenwright1243.iris.ui.picture.Folded
import io.github.stevenwright1243.iris.ui.picture.Pad
import kotlinx.coroutines.delay

// The streams in Discord's call, under the people in it (the user's ask,
// 2026-12-11): folded away until opened, then a row for each person who's
// live, to tick. Watch tunes the PC in to just the ticked ones: one fills
// the LG, several share the call's page. Close stops those and goes back to
// the call's page. A stream being watched has its volume under its name.
// The PC app presses Discord's own buttons; while open, it's asked again
// every few seconds, so streams starting and ending show.

private const val REFRESH_MS = 3_000L

/** The streams' drop-down; the streams are null until the PC app has said. */
@Composable
fun DiscordStreamsSection(discord: DiscordMenuState) {
    val streams by discord.streams.collectAsStateWithLifecycle()
    val count = if (streams?.state == DiscordStreamsState.InCall) "(${streams?.streams?.size})" else ""
    Folded(stringResource(R.string.discord_streams), count) {
        // Only while it's open: folded, it isn't composed, and this stops.
        LaunchedEffect(Unit) {
            discord.askStreams(show = true)
            while (true) {
                delay(REFRESH_MS)
                discord.askStreams()
            }
        }
        DiscordStreamsList(streams, discord)
    }
}

/** Which streams are ticked until the user ticks any: those being watched, or the only one there is. */
fun tickedAtFirst(streams: List<DiscordStream>): Set<String> {
    val watching = streams.filter { it.watching }
    return watching.ifEmpty { streams.takeIf { it.size == 1 }.orEmpty() }.map { it.id }.toSet()
}

@Composable
private fun DiscordStreamsList(
    streams: PictureDiscordStreams?,
    actions: DiscordMenuState,
) = Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    val says =
        when (streams?.state) {
            null -> R.string.discord_call_asking
            DiscordStreamsState.InCall -> if (streams.streams.isEmpty()) R.string.discord_streams_none else null
            DiscordStreamsState.NotInVoice -> R.string.discord_call_not_in_voice
            DiscordStreamsState.NoDiscord -> R.string.discord_call_no_discord
            DiscordStreamsState.NotShown -> R.string.discord_streams_not_shown
            DiscordStreamsState.Failed -> R.string.discord_streams_failed
        }
    if (says != null) {
        Text(stringResource(says), style = MaterialTheme.typography.bodyMedium)
    }
    if (streams?.state == DiscordStreamsState.NotShown) {
        Row { Pad(stringResource(R.string.discord_streams_show_call)) { actions.askStreams(show = true) } }
    }
    val live = streams?.streams.orEmpty()
    if (streams?.state != DiscordStreamsState.InCall || live.isEmpty()) return@Column
    // What the user has ticked; null until they tick any, and again after
    // Watch or Close: then the ticks follow what's being watched.
    var picked by remember { mutableStateOf<Set<String>?>(null) }
    val ticked = (picked ?: tickedAtFirst(live)).intersect(live.map { it.id }.toSet())
    for (stream in live) {
        StreamRow(stream, stream.id in ticked, actions) { tick ->
            picked = if (tick) ticked + stream.id else ticked - stream.id
        }
    }
    // Only what's ticked goes: in the list's order.
    val go = { action: DiscordStreamsAction ->
        actions.actOnStreams(action, live.map { it.id }.filter { it in ticked })
        picked = null
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Pad(
            if (ticked.size > 1) {
                pluralStringResource(R.plurals.discord_streams_watch_several, ticked.size, ticked.size)
            } else {
                stringResource(R.string.discord_streams_watch)
            },
            enabled = ticked.isNotEmpty(),
        ) { go(DiscordStreamsAction.Watch) }
        Pad(stringResource(R.string.discord_streams_close)) { go(DiscordStreamsAction.Close) }
    }
}

// One stream: its tick and whose it is, and, while it's watched, its volume.
@Composable
private fun StreamRow(
    stream: DiscordStream,
    ticked: Boolean,
    actions: DiscordMenuState,
    onTick: (Boolean) -> Unit,
) = Column {
    // The whole row ticks it, so the box takes no presses of its own.
    Row(
        Modifier
            .fillMaxWidth()
            .toggleable(ticked, role = Role.Checkbox, onValueChange = onTick)
            .heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(checked = ticked, onCheckedChange = null)
        Text(
            stream.name,
            style = MaterialTheme.typography.bodyLarge,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f).padding(start = 12.dp, end = 8.dp),
        )
        if (stream.watching) {
            Text(
                stringResource(R.string.discord_streams_watching),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.primary,
            )
        }
    }
    val volume = stream.volume
    if (stream.watching && volume != null) {
        VolumeSlider(
            id = stream.id,
            volume = volume,
            label = stringResource(R.string.discord_streams_volume_of, stream.name),
            modifier = Modifier.fillMaxWidth(),
        ) { actions.setStream(stream.id, it) }
    }
}
