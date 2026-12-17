package io.github.stevenwright1243.iris.ui.projects

import android.content.ActivityNotFoundException
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.ui.theme.IrisTheme
import kotlinx.coroutines.delay

// T3 Code's row at the top of the projects screen: its logo, how its threads
// stand ("1 working · 1 waiting on you"), a plus for a new thread, and,
// tapped, a dropdown of the
// threads, each of which opens in T3 Code's app and can be swiped right to
// take it off the list. While the thread watch is off, a tap opens
// Settings, where its switch is. A T3 Code notification's tap opens the
// dropdown too (OpenThreads.kt).
@Composable
internal fun ThreadsBanner(
    card: ThreadsCard,
    onOpenThread: (link: String) -> Unit,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier,
    onDismissThread: (key: String) -> Unit = {},
    onSettleThread: (ThreadItem) -> Unit = {},
    initiallyOpen: Boolean = false,
    onAgents: () -> Unit = {},
) {
    // Open or not, kept across rotations (`rememberSaveable`); closed at
    // first, but for previews.
    var open by rememberSaveable { mutableStateOf(initiallyOpen) }
    val off = card.look == ThreadsCardLook.Off
    // A T3 Code notification's tap opens the dropdown (OpenThreads.kt); with
    // the watch off there's none, and the ask is let go all the same.
    val asked by OpenThreads.asked.collectAsStateWithLifecycle()
    LaunchedEffect(asked) {
        if (asked) {
            if (!off) open = true
            OpenThreads.opened()
        }
    }
    // The thread long-pressed, by its key, whose Settle waits for a yes;
    // null when none does. (`?.let`: the dialog only while one does, and
    // only while it's still listed.)
    var settling by rememberSaveable { mutableStateOf<String?>(null) }
    card.threads.find { it.key == settling }?.let { thread ->
        SettleDialog(thread) { settle ->
            settling = null
            if (settle) onSettleThread(thread)
        }
    }
    // The time now, again each half minute while shown, for how long ago
    // each thread stopped. (`produceState`: a value a coroutine keeps
    // changing for as long as this is on the screen.)
    val now by produceState(System.currentTimeMillis()) {
        while (true) {
            delay(30_000)
            value = System.currentTimeMillis()
        }
    }
    val density = LocalDensity.current
    val roomForIcon =
        with(density) {
            LocalWindowInfo.current.containerSize.width
                .toDp() >= 356.dp && fontScale <= 1.1f
        }
    val logo = painterResource(R.drawable.t3_logo)
    val context = LocalContext.current
    BannerRow(
        icon = logo,
        title = stringResource(R.string.t3_code),
        lines = listOf(BannerLine(card.summary)),
        // The logo itself, large and faint, past the band's right end.
        art = BannerArt(logo, 170.dp, 170.dp, past = 40.dp, alpha = 0.45f),
        // Dimmed while the watch is off.
        modifier = modifier.alpha(if (off) 0.7f else 1f),
        subtitleWarns = card.look == ThreadsCardLook.Problem,
        // A plus before the arrow opens T3 Code's app on its new-thread
        // screen, where the project is picked (the user's ask, 2026-12-12;
        // T3NewThread.kt).
        actionsByTitle = true,
        trailing = {
            FilledTonalButton(
                onClick = onAgents,
                contentPadding = PaddingValues(horizontal = 9.dp, vertical = 4.dp),
                border = BorderStroke(1.dp, Color(0xFF5194B2)),
                modifier = Modifier.height(32.dp),
                colors =
                    ButtonDefaults.filledTonalButtonColors(
                        containerColor = Color(0xFF173E53),
                        contentColor = Color(0xFFACE1FF),
                    ),
            ) {
                if (roomForIcon) {
                    Icon(painterResource(R.drawable.ic_agent_tune), null, Modifier.padding(end = 4.dp).size(16.dp))
                }
                Text(stringResource(R.string.agents), style = MaterialTheme.typography.labelLarge)
            }
            IconButton(onClick = {
                try {
                    context.startActivity(newT3ThreadIntent(context))
                } catch (_: ActivityNotFoundException) {
                    // Neither T3 Code's app nor a browser: nothing to open.
                }
            }) {
                Icon(
                    painterResource(R.drawable.ic_add),
                    contentDescription = stringResource(R.string.t3_new_thread),
                    tint = Color.White,
                )
            }
        },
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
        // `key`: each line's swipe stays with its thread as others go.
        for (thread in card.threads) {
            key(thread.key) {
                ThreadLine(thread, now, onOpenThread, onDismissThread, onLongPress = { settling = thread.key })
            }
        }
    }
}

// Asks before settling a thread in T3 Code (it's put away there, not just
// here); or, for one still working or waiting on the user, which T3 Code
// won't settle, says so.
@Composable
private fun SettleDialog(
    thread: ThreadItem,
    onAnswer: (settle: Boolean) -> Unit,
) {
    val canSettle = thread.kind == ThreadItemKind.Finished || thread.kind == ThreadItemKind.Failed
    AlertDialog(
        onDismissRequest = { onAnswer(false) },
        title = { Text(stringResource(if (canSettle) R.string.t3_settle_title else R.string.t3_settle_cant_title)) },
        text = {
            Text(
                if (canSettle) {
                    stringResource(R.string.t3_settle_text, thread.title)
                } else {
                    stringResource(R.string.t3_settle_cant_text, thread.title)
                },
            )
        },
        confirmButton = {
            if (canSettle) {
                TextButton(onClick = { onAnswer(true) }) { Text(stringResource(R.string.t3_settle)) }
            } else {
                TextButton(onClick = { onAnswer(false) }) { Text(stringResource(R.string.ok)) }
            }
        },
        dismissButton =
            if (canSettle) {
                { TextButton(onClick = { onAnswer(false) }) { Text(stringResource(R.string.cancel)) } }
            } else {
                null
            },
    )
}

// One thread in the dropdown: how it stands, its title, and its project
// under it; at its end, for one that stopped, how long ago ("5m ago", the
// user's ask, 2026-12-12). Tapping it opens it in T3 Code's app; one with
// no page to open can't be tapped. Those that finished or failed are
// greyer than those still going. Swiped right (or TalkBack's Dismiss
// action), it goes; long pressed, it offers T3 Code's Settle.
@Composable
private fun ThreadLine(
    thread: ThreadItem,
    now: Long,
    onOpenThread: (link: String) -> Unit,
    onDismiss: (key: String) -> Unit,
    onLongPress: () -> Unit,
) {
    val stopped = thread.kind == ThreadItemKind.Finished || thread.kind == ThreadItemKind.Failed
    val dismissLabel = stringResource(R.string.t3_thread_dismiss)
    // Swiping right only, so a swipe left by mistake does nothing.
    SwipeToDismissBox(
        rememberSwipeToDismissBoxState(),
        backgroundContent = { DismissBackdrop(dismissLabel) },
        enableDismissFromEndToStart = false,
        onDismiss = { onDismiss(thread.key) },
        modifier =
            Modifier.semantics {
                // The action's lambda answers whether it did something.
                customActions =
                    listOf(
                        CustomAccessibilityAction(dismissLabel) {
                            onDismiss(thread.key)
                            true
                        },
                    )
            },
    ) { ThreadLineContent(thread, stopped, now, onOpenThread, onLongPress) }
}

// What shows behind a line as it's swiped away: the word for what letting
// go does, at the left where the line has moved off.
@Composable
private fun DismissBackdrop(label: String) {
    Box(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceContainerHighest),
        contentAlignment = Alignment.CenterStart,
    ) {
        Text(
            label,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 16.dp),
        )
    }
}

@Composable
private fun ThreadLineContent(
    thread: ThreadItem,
    stopped: Boolean,
    now: Long,
    onOpenThread: (link: String) -> Unit,
    onLongPress: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            // The band's colour, painted, so the backdrop is hidden until
            // the line slides off it. (Before `alpha`, so it isn't faded.)
            .background(BAND)
            // A tap and a long press; a tap does nothing with no page.
            .combinedClickable(
                onLongClickLabel = stringResource(R.string.t3_settle),
                onLongClick = onLongPress,
            ) { thread.link?.let(onOpenThread) }
            .padding(horizontal = 16.dp, vertical = 10.dp)
            .alpha(if (stopped) 0.7f else 1f),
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
        thread.stoppedAt?.let {
            Text(
                agoText(it, now),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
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
                        ThreadItem(
                            "c",
                            "Live action to anime pipeline",
                            "",
                            ThreadItemKind.Finished,
                            "https://c",
                            stoppedAt = System.currentTimeMillis() - 5 * 60_000,
                        ),
                        ThreadItem(
                            "d",
                            "Type Hello in Notepad",
                            "",
                            ThreadItemKind.Failed,
                            null,
                            stoppedAt = System.currentTimeMillis() - 3 * 3_600_000,
                        ),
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
