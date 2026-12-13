package io.github.stevenwright1243.iris.ui.picture.apps.discord

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.DiscordCallPerson
import io.github.stevenwright1243.iris.data.DiscordCallState
import io.github.stevenwright1243.iris.data.PictureDiscordCall
import io.github.stevenwright1243.iris.ui.picture.Folded
import kotlinx.coroutines.delay
import kotlin.math.roundToInt

// The people in Discord's call, at the foot of Discord's menu (the user's
// ask, 2026-12-09): folded away until opened, then a row each, with their
// name, their volume (a slider, Discord's percent, 0 to 200) and a mute
// toggle, both as the PC hears them. The PC app reads and sets them through
// Discord's local API; while open, it's asked again every few seconds, so
// people coming and going show.

private const val REFRESH_MS = 3_000L

// The volume and mute columns' widths: the name takes what's left, cut short
// with "…" a little before the slider. The volume has four times the name's
// share (the slider half as long again as at first, the user's ask,
// 2026-12-09), and the mute button a gap each side of it.
private const val VOLUME_WEIGHT = 4f
private val PERCENT_WIDTH = 48.dp
private val NAME_GAP = 8.dp
private val MUTE_BUTTON = 48.dp
private val MUTE_GAP = 8.dp
private val MUTE_WIDTH = MUTE_BUTTON + MUTE_GAP * 2

/** The call's drop-down; the call is null until the PC app has said. */
@Composable
fun DiscordCallSection(discord: DiscordMenuState) {
    val call by discord.call.collectAsStateWithLifecycle()
    val count = if (call?.state == DiscordCallState.InCall) "(${call?.people?.size})" else ""
    Folded(stringResource(R.string.discord_call), count) {
        // Only while it's open: folded, it isn't composed, and this stops.
        LaunchedEffect(Unit) {
            while (true) {
                discord.askCall()
                delay(REFRESH_MS)
            }
        }
        DiscordCallTable(call, discord)
    }
}

/**
 * The same table on a card of its own, under theater's media buttons (the
 * user's ask, 2026-12-12: their people button shows and hides it), asked
 * again every few seconds while it shows. It scrolls if the call outgrows
 * the room, and takes its own touches, so a tap on it doesn't leave theater.
 */
@Composable
fun DiscordCallPanel(
    discord: DiscordMenuState,
    modifier: Modifier = Modifier,
) {
    val call by discord.call.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) {
        while (true) {
            discord.askCall()
            delay(REFRESH_MS)
        }
    }
    // A Surface swallows the touches that miss its controls.
    Surface(modifier, shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh) {
        // No headings over the columns here (the user's ask, 2026-12-12).
        Column(Modifier.verticalScroll(rememberScrollState()).padding(12.dp)) {
            DiscordCallTable(call, discord, headings = false)
        }
    }
}

// The call's table: what the PC app says of it, then a row per person, under
// their columns' [headings] if asked for.
@Composable
private fun DiscordCallTable(
    call: PictureDiscordCall?,
    actions: DiscordMenuState,
    headings: Boolean = true,
) = Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    val says =
        when (call?.state) {
            null -> R.string.discord_call_asking
            DiscordCallState.InCall -> if (call.people.isEmpty()) R.string.discord_call_alone else null
            DiscordCallState.NotInVoice -> R.string.discord_call_not_in_voice
            DiscordCallState.NoDiscord -> R.string.discord_call_no_discord
            DiscordCallState.NotSetUp -> R.string.discord_call_not_set_up
            DiscordCallState.NeedsApproval -> R.string.discord_call_needs_approval
            DiscordCallState.Approving -> R.string.discord_call_approving
            DiscordCallState.Failed -> R.string.discord_call_failed
        }
    if (says != null) {
        Text(stringResource(says), style = MaterialTheme.typography.bodyMedium)
    }
    if (call?.state == DiscordCallState.NeedsApproval) {
        OutlinedButton(onClick = { actions.askCall(approve = true) }) {
            Text(stringResource(R.string.discord_call_approve))
        }
    }
    if (call?.state != DiscordCallState.InCall || call.people.isEmpty()) return@Column
    if (headings) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Heading(stringResource(R.string.discord_call_name), Modifier.weight(1f).padding(end = NAME_GAP))
            Heading(stringResource(R.string.discord_call_volume), Modifier.weight(VOLUME_WEIGHT))
            Heading(stringResource(R.string.discord_call_mute), Modifier.width(MUTE_WIDTH), TextAlign.Center)
        }
    }
    for (person in call.people) {
        PersonRow(person, actions)
    }
}

@Composable
private fun Heading(
    words: String,
    modifier: Modifier,
    align: TextAlign = TextAlign.Start,
) = Text(
    words,
    style = MaterialTheme.typography.labelLarge,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
    textAlign = align,
    modifier = modifier,
)

// One person: their name, their volume, and their mute.
@Composable
private fun PersonRow(
    person: DiscordCallPerson,
    actions: DiscordMenuState,
) = Row(verticalAlignment = Alignment.CenterVertically) {
    Text(
        person.name,
        style = MaterialTheme.typography.bodyLarge,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier.weight(1f).padding(end = NAME_GAP),
    )
    VolumeSlider(
        id = person.id,
        volume = person.volume,
        label = stringResource(R.string.discord_call_volume_of, person.name),
        modifier = Modifier.weight(VOLUME_WEIGHT),
    ) { actions.setPerson(person.id, volume = it) }
    val muteWords =
        stringResource(
            if (person.muted) R.string.discord_call_unmute_person else R.string.discord_call_mute_person,
            person.name,
        )
    IconToggleButton(
        checked = person.muted,
        onCheckedChange = { actions.setPerson(person.id, muted = it) },
        modifier =
            Modifier
                .padding(horizontal = MUTE_GAP)
                .width(MUTE_BUTTON)
                .semantics { contentDescription = muteWords },
    ) {
        Icon(
            painterResource(if (person.muted) R.drawable.ic_volume_off else R.drawable.ic_volume_up),
            contentDescription = null,
            tint = if (person.muted) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
        )
    }
}

/**
 * The volume (0 to 200%) of the person or stream [id], given to [onSet] when
 * the finger lifts. What the slider shows starts over whenever the PC's
 * [volume] for them changes, so a refresh mid-drag (the same volume) leaves
 * the finger's alone.
 */
@Composable
internal fun VolumeSlider(
    id: String,
    volume: Int,
    label: String,
    modifier: Modifier = Modifier,
    onSet: (Int) -> Unit,
) {
    var shown by remember(id, volume) { mutableFloatStateOf(volume.toFloat()) }
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Slider(
            value = shown,
            onValueChange = { shown = it },
            onValueChangeFinished = { onSet(shown.roundToInt()) },
            valueRange = 0f..200f,
            modifier = Modifier.weight(1f).semantics { contentDescription = label },
        )
        Text(
            stringResource(R.string.discord_call_percent, shown.roundToInt()),
            style = MaterialTheme.typography.bodyMedium,
            textAlign = TextAlign.End,
            modifier = Modifier.width(PERCENT_WIDTH),
        )
    }
}
