package io.github.stevenwright1243.iris.ui.projects

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.ProjectState
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

// A guest page's row (ADR 0005), under Hermit Purple's: a project whose page
// Iris shows inside itself (mobile novels, so far). It's a project like any
// other underneath (started, stopped and watched the same way); the row only
// looks like T3 Code's and Hermit Purple's, and a tap on it opens the page in
// Iris's own page screen rather than in the browser. Iris knows nothing of
// what the page is, so the look is the same for any guest page.

// The band's colour: a deep blue-green, to go with the icon's teal.
private val GUEST_PAGE_BAND = Color(0xFF10232A)

@Composable
internal fun GuestPageBanner(
    row: ProjectRow,
    connected: Boolean,
    onOpen: (name: String, address: String) -> Unit,
    onStart: (projectId: String) -> Unit,
    onStop: (projectId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    // Stop asks first, as it can lose what's unsaved on the PC.
    var askingStop by rememberSaveable { mutableStateOf(false) }
    if (askingStop) {
        StopDialog(
            row.name,
            onStop = {
                askingStop = false
                onStop(row.id)
            },
            onCancel = { askingStop = false },
        )
    }
    BannerRow(
        icon = painterResource(R.drawable.guest_page_icon),
        title = row.name,
        lines = linesOf(row, connected),
        // The icon's web page, big, faded in from the right.
        art = BannerArt(painterResource(R.drawable.guest_page_art), 120.dp, 120.dp, past = 24.dp, alpha = 0.35f),
        modifier = modifier,
        band = GUEST_PAGE_BAND,
        subtitleWarns = connected && row.state == ProjectState.Failed,
        trailing = {
            if (connected) ProjectButton(row, onStart, onStop = { askingStop = true })
        },
        // `?.let`: a tap opens the page only while there's one to open
        // (running, with a web address, the PC in reach).
        onClick = row.webAddress?.let { address -> { onOpen(row.name, address) } },
        clickLabel = stringResource(R.string.guest_page_open, row.name),
    )
}

// The lines under the name: out of reach, only that; otherwise its state,
// and why it failed when it did.
@Composable
private fun linesOf(
    row: ProjectRow,
    connected: Boolean,
): List<BannerLine> {
    if (!connected) return listOf(BannerLine(stringResource(R.string.guest_page_offline)))
    val state =
        when (row.state) {
            ProjectState.Running -> {
                stringResource(
                    if (row.webAddress != null) R.string.guest_page_tap_to_open else R.string.guest_page_no_address,
                )
            }

            ProjectState.Starting -> {
                stringResource(R.string.state_starting)
            }

            ProjectState.Stopped -> {
                stringResource(R.string.state_stopped)
            }

            ProjectState.Failed -> {
                stringResource(R.string.state_failed)
            }

            ProjectState.Stopping -> {
                stringResource(R.string.state_stopping)
            }

            ProjectState.Unknown -> {
                stringResource(R.string.state_unknown)
            }
        }
    return listOfNotNull(BannerLine(state), row.failure?.let { BannerLine(it) })
}

@Composable
private fun StopDialog(
    name: String,
    onStop: () -> Unit,
    onCancel: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onCancel,
        title = { Text(stringResource(R.string.guest_page_stop_title, name)) },
        text = { Text(stringResource(R.string.guest_page_stop_text)) },
        confirmButton = { TextButton(onClick = onStop) { Text(stringResource(R.string.stop)) } },
        dismissButton = { TextButton(onClick = onCancel) { Text(stringResource(R.string.cancel)) } },
    )
}

@Preview(showBackground = true)
@Composable
fun GuestPageBannerPreview() {
    IrisTheme {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            val running =
                ProjectRow(
                    "p",
                    "mobile novels",
                    ProjectState.Running,
                    canStop = true,
                    webAddress = "http://hyte:4880/",
                    guestPage = true,
                )
            GuestPageBanner(running, connected = true, onOpen = { _, _ -> }, onStart = {}, onStop = {})
            GuestPageBanner(
                running.copy(state = ProjectState.Stopped, canStop = false, canStart = true, webAddress = null),
                connected = true,
                onOpen = { _, _ -> },
                onStart = {},
                onStop = {},
            )
            GuestPageBanner(
                running.copy(state = ProjectState.Failed, failure = "It stopped straight away (exit code 1)."),
                connected = true,
                onOpen = { _, _ -> },
                onStart = {},
                onStop = {},
            )
            GuestPageBanner(running, connected = false, onOpen = { _, _ -> }, onStart = {}, onStop = {})
        }
    }
}
