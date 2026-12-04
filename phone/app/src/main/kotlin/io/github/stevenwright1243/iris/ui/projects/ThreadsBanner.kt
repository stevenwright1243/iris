package io.github.stevenwright1243.iris.ui.projects

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

// T3 Code's row at the top of the projects screen: its logo, how its threads
// stand ("1 working · 1 waiting on you"), and, tapped, a dropdown of the
// threads, each of which opens in T3 Code's app. While the thread watch is
// off, a tap opens Settings, where its switch is.
@Composable
internal fun ThreadsBanner(
    card: ThreadsCard,
    onOpenThread: (link: String) -> Unit,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier,
    initiallyOpen: Boolean = false,
) {
    // Open or not, kept across rotations (`rememberSaveable`); closed at
    // first, but for previews.
    var open by rememberSaveable { mutableStateOf(initiallyOpen) }
    val off = card.look == ThreadsCardLook.Off
    val logo = painterResource(R.drawable.t3_logo)
    BannerRow(
        icon = logo,
        title = stringResource(R.string.t3_code),
        lines = listOf(BannerLine(card.summary)),
        // The logo itself, large and faint, past the band's right end.
        art = BannerArt(logo, 170.dp, 170.dp, past = 40.dp, alpha = 0.45f),
        // Dimmed while the watch is off.
        modifier = modifier.alpha(if (off) 0.7f else 1f),
        subtitleWarns = card.look == ThreadsCardLook.Problem,
        expanded = if (off) null else open,
        onClick = if (off) onOpenSettings else ({ open = !open }),
        clickLabel =
            stringResource(
                when {
                    off -> R.string.open_settings
                    open -> R.string.t3_threads_hide
                    else -> R.string.t3_threads_show
                },
            ),
    ) {
        if (card.threads.isEmpty()) {
            Text(
                stringResource(R.string.t3_no_threads),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            )
        }
        for (thread in card.threads) ThreadLine(thread, onOpenThread)
    }
}

// One thread in the dropdown: how it stands, its title, and its project
// under it. Tapping it opens it in T3 Code's app; one with no page to open
// can't be tapped. Those that finished or failed are greyer than those
// still going.
@Composable
private fun ThreadLine(
    thread: ThreadItem,
    onOpenThread: (link: String) -> Unit,
) {
    val settled = thread.kind == ThreadItemKind.Finished || thread.kind == ThreadItemKind.Failed
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = thread.link != null) { thread.link?.let(onOpenThread) }
            .padding(horizontal = 16.dp, vertical = 10.dp)
            .alpha(if (settled) 0.7f else 1f),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // A fixed width, so the titles line up.
        ThreadBadge(thread.kind, Modifier.width(84.dp))
        Column(Modifier.weight(1f)) {
            Text(
                thread.title,
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (thread.project.isNotBlank()) {
                Text(
                    thread.project,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

// How a thread stands, in a word beside a dot, as a project's state is
// shown: filled while it's going or failed, hollow once it has finished.
// The word carries it, so it reads without telling colours apart.
@Composable
private fun ThreadBadge(
    kind: ThreadItemKind,
    modifier: Modifier = Modifier,
) {
    val colours = MaterialTheme.colorScheme
    val (label, colour) =
        when (kind) {
            ThreadItemKind.Waiting -> stringResource(R.string.thread_badge_waiting) to colours.tertiary
            ThreadItemKind.Working -> stringResource(R.string.thread_working) to colours.primary
            ThreadItemKind.Finished -> stringResource(R.string.thread_finished) to colours.outline
            ThreadItemKind.Failed -> stringResource(R.string.thread_failed) to colours.error
        }
    Row(
        modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        val dot = Modifier.size(10.dp).clip(CircleShape)
        Box(if (kind == ThreadItemKind.Finished) dot.border(2.dp, colour, CircleShape) else dot.background(colour))
        Text(label, style = MaterialTheme.typography.labelLarge, color = colour)
    }
}

@Preview(showBackground = true)
@Composable
fun ThreadsBannerPreview() {
    IrisTheme {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ThreadsBanner(
                ThreadsCard(
                    "1 working · 1 waiting on you",
                    ThreadsCardLook.On,
                    listOf(
                        ThreadItem(
                            "a",
                            "Install Basalt model in T3",
                            "basalt test",
                            ThreadItemKind.Waiting,
                            "https://a",
                        ),
                        ThreadItem("b", "T3 row on the home screen", "Iris", ThreadItemKind.Working, "https://b"),
                        ThreadItem("c", "Live action to anime pipeline", "", ThreadItemKind.Finished, "https://c"),
                        ThreadItem("d", "Type Hello in Notepad", "", ThreadItemKind.Failed, null),
                    ),
                ),
                onOpenThread = {},
                onOpenSettings = {},
                initiallyOpen = true,
            )
            ThreadsBanner(ThreadsCard("Can't read T3 threads", ThreadsCardLook.Problem), {}, {})
            ThreadsBanner(ThreadsCard("Thread watch off · tap to turn it on", ThreadsCardLook.Off), {}, {})
        }
    }
}
