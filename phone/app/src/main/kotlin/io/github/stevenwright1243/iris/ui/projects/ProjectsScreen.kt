package io.github.stevenwright1243.iris.ui.projects

import android.text.format.DateFormat
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.ProjectState
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutState
import io.github.stevenwright1243.iris.ui.theme.IrisTheme
import java.util.Date

// The projects screen: the list of the user's projects on the PC.
@Composable
fun ProjectsScreen(
    viewModel: ProjectsViewModel,
    onOpenSettings: () -> Unit,
    onAddProject: () -> Unit,
    onEditProject: (projectId: String) -> Unit,
    modifier: Modifier = Modifier,
    onOpenPicture: () -> Unit = {},
) {
    // `by` reads the state's current value; the screen redraws when it
    // changes, and stops collecting (closing the connection) while the app
    // is in the background.
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val closing by viewModel.closing.collectAsStateWithLifecycle()
    // `?.let`: the dialog only while an app's Close waits for an answer.
    closing?.let { CloseAppDialog(it, viewModel::confirmClose) }
    ProjectsScreen(
        uiState,
        onOpenSettings,
        modifier,
        message = message,
        onTapShortcut = viewModel::tapShortcut,
        onStart = viewModel::start,
        onStop = viewModel::stop,
        onOpenArtemis = viewModel::openArtemis,
        onOpenPicture = onOpenPicture,
        onOpenWebPage = viewModel::openWebPage,
        onAddProject = onAddProject,
        onEditProject = onEditProject,
        onMessageShown = viewModel::messageShown,
    )
}

// The same screen drawn from a given state, for previews and UI tests.
// `@OptIn`: the top app bar is still marked experimental in Material 3.
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ProjectsScreen(
    state: ProjectsUiState,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier,
    message: String? = null,
    onTapShortcut: (shortcutId: String) -> Unit = {},
    onStart: (projectId: String) -> Unit = {},
    onStop: (projectId: String) -> Unit = {},
    onOpenArtemis: () -> Unit = {},
    onOpenPicture: () -> Unit = {},
    onOpenWebPage: (address: String) -> Unit = {},
    onAddProject: () -> Unit = {},
    onEditProject: (projectId: String) -> Unit = {},
    onMessageShown: () -> Unit = {},
) {
    // A message (why a tap didn't work) shows once, at the bottom, then
    // goes. `remember` keeps the same host across redraws; the effect runs
    // again whenever `message` changes.
    val snackbars = remember { SnackbarHostState() }
    LaunchedEffect(message) {
        if (message != null) {
            snackbars.showSnackbar(message)
            onMessageShown()
        }
    }
    // The list, live from the PC app (not the last one known, while out of reach).
    val connected = state is ProjectsUiState.Projects && state.offlineSince == null
    Scaffold(
        modifier = modifier,
        snackbarHost = { SnackbarHost(snackbars) },
        // Under the list: the shortcut grid (greyed with the list while the
        // PC is out of reach), then Open Artemis, full width within the
        // thumb's reach, while the PC app is connected: the way from
        // starting something to seeing it.
        bottomBar = {
            if (state is ProjectsUiState.Projects && (state.shortcuts.isNotEmpty() || connected)) {
                Surface(tonalElevation = 2.dp) {
                    Column(
                        Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        if (state.shortcuts.isNotEmpty()) {
                            ShortcutGrid(
                                state.shortcuts,
                                onTapShortcut,
                                Modifier.alpha(if (connected) 1f else 0.5f),
                            )
                        }
                        // Side by side while the picture page is tried
                        // beside Artemis, which it is to take over from.
                        if (connected) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                FilledTonalButton(
                                    onClick = onOpenPicture,
                                    modifier = Modifier.weight(1f).height(52.dp),
                                ) {
                                    Text(stringResource(R.string.picture))
                                }
                                Button(onClick = onOpenArtemis, modifier = Modifier.weight(1f).height(52.dp)) {
                                    Text(stringResource(R.string.open_artemis))
                                }
                            }
                        }
                    }
                }
            }
        },
        topBar = {
            TopAppBar(
                // The app's name, and to its right, while the thread watch
                // is on, how T3 Code's threads stand.
                title = {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        // `alignByBaseline`: the small text sits on the same
                        // line of writing as the name, not centred beside it.
                        Text(stringResource(R.string.app_name), Modifier.alignByBaseline())
                        // (`as?` gives null unless the list is showing, and
                        // `?.` then stops there.)
                        (state as? ProjectsUiState.Projects)?.threads?.let { ThreadsText(it, connected) }
                    }
                },
                actions = {
                    // Adding needs the PC app, so only while connected.
                    if (connected) {
                        TextButton(onClick = onAddProject) { Text(stringResource(R.string.add)) }
                    }
                    TextButton(onClick = onOpenSettings) { Text(stringResource(R.string.settings)) }
                },
            )
        },
    ) { innerPadding ->
        val inner = Modifier.padding(innerPadding).fillMaxSize()
        when (state) {
            ProjectsUiState.Loading -> {
                Box(inner, contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            }

            ProjectsUiState.NeedsPcAddress -> {
                Message(inner, stringResource(R.string.needs_pc_address)) {
                    Button(onClick = onOpenSettings) { Text(stringResource(R.string.open_settings)) }
                }
            }

            is ProjectsUiState.Refused -> {
                Message(inner, state.message)
            }

            is ProjectsUiState.Unreachable -> {
                Message(inner, stringResource(R.string.unreachable, timeOf(state.since), state.reason))
            }

            is ProjectsUiState.VersionMismatch -> {
                Message(inner, stringResource(if (state.updatePhone) R.string.update_phone else R.string.update_pc))
            }

            is ProjectsUiState.Projects -> {
                ProjectList(state, inner, onStart, onStop, onOpenWebPage, onEditProject)
            }
        }
    }
}

// The list of projects; while the PC is out of reach, the last one known,
// greyed, under a banner saying since when.
@Composable
private fun ProjectList(
    state: ProjectsUiState.Projects,
    modifier: Modifier,
    onStart: (projectId: String) -> Unit,
    onStop: (projectId: String) -> Unit,
    onOpenWebPage: (address: String) -> Unit,
    onEditProject: (projectId: String) -> Unit,
) {
    Column(modifier) {
        state.offlineSince?.let { since ->
            Surface(color = MaterialTheme.colorScheme.errorContainer, modifier = Modifier.fillMaxWidth()) {
                Text(
                    stringResource(R.string.offline_banner, timeOf(since)),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                )
            }
        }
        // The rest of the height (`weight`); half see-through while offline.
        val list = Modifier.weight(1f).alpha(if (state.offlineSince == null) 1f else 0.5f)
        if (state.projects.isEmpty()) {
            Message(list, stringResource(R.string.no_projects))
        } else {
            LazyColumn(list, contentPadding = PaddingValues(bottom = 8.dp)) {
                items(state.projects, key = { it.id }) { project ->
                    ListItem(
                        headlineContent = { Text(project.name) },
                        supportingContent = {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                StateBadge(project.state)
                                project.failure?.let {
                                    Text(
                                        it,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error,
                                    )
                                }
                            }
                        },
                        // Open (its web page, while running), then Start or Stop.
                        trailingContent = {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                project.webAddress?.let { address ->
                                    TextButton(onClick = { onOpenWebPage(address) }) {
                                        Text(stringResource(R.string.open))
                                    }
                                }
                                ProjectButton(project, onStart, onStop)
                            }
                        },
                        // Tapping the project (not its button) opens it to
                        // rename, move or remove.
                        modifier = Modifier.clickable { onEditProject(project.id) },
                    )
                    HorizontalDivider()
                }
            }
        }
    }
}

// How T3 Code's threads stand ("2 working · 1 waiting on you"), small, to
// the right of the app's name; greyed while the PC is out of reach, as it's
// then the last that was known. One line, cut short with "…" if the top
// bar's buttons leave too little room. Its words say when something's
// wrong; the colour only adds to them. (`RowScope.`: it's made for inside
// a Row, whose `alignByBaseline` it uses.)
@Composable
private fun RowScope.ThreadsText(
    line: ThreadsLine,
    connected: Boolean,
) {
    Text(
        line.text,
        style = MaterialTheme.typography.labelLarge,
        color = if (line.problem) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier.alignByBaseline().alpha(if (connected) 1f else 0.5f),
    )
}

// A time of day as the phone shows it (12- or 24-hour, as set).
@Composable
private fun timeOf(millis: Long): String = DateFormat.getTimeFormat(LocalContext.current).format(Date(millis))

// A project's button: Stop while it's running or stopping (tappable only
// while running), Start otherwise (tappable only when stopped or failed);
// a small spinner in its place from the tap until the result shows.
@Composable
private fun ProjectButton(
    project: ProjectRow,
    onStart: (projectId: String) -> Unit,
    onStop: (projectId: String) -> Unit,
) {
    val isStop = project.state == ProjectState.Running || project.state == ProjectState.Stopping
    Box(contentAlignment = Alignment.Center) {
        // Kept in the layout while the spinner shows, so the row doesn't
        // change size.
        val hidden = Modifier.alpha(if (project.pending) 0f else 1f)
        if (isStop) {
            OutlinedButton(onClick = { onStop(project.id) }, enabled = project.canStop, modifier = hidden) {
                Text(stringResource(R.string.stop))
            }
        } else {
            FilledTonalButton(onClick = { onStart(project.id) }, enabled = project.canStart, modifier = hidden) {
                Text(stringResource(R.string.start))
            }
        }
        if (project.pending) {
            CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 3.dp)
        }
    }
}

// A project's state, said in a word beside a dot: filled while running or
// failed, hollow otherwise. The word carries it, and the dot's shape helps,
// so it reads without telling colours apart.
@Composable
private fun StateBadge(state: ProjectState) {
    val colours = MaterialTheme.colorScheme
    // A lively state takes the theme's own colour for both the dot and the
    // word; a quiet one a grey dot and the usual secondary text colour.
    val (label, look) =
        when (state) {
            ProjectState.Running -> stringResource(R.string.state_running) to BadgeLook(true, colours.primary)
            ProjectState.Starting -> stringResource(R.string.state_starting) to BadgeLook(false, colours.primary)
            ProjectState.Stopped -> stringResource(R.string.state_stopped) to BadgeLook.quiet(colours)
            ProjectState.Failed -> stringResource(R.string.state_failed) to BadgeLook(true, colours.error)
            ProjectState.Stopping -> stringResource(R.string.state_stopping) to BadgeLook(false, colours.primary)
            ProjectState.Unknown -> stringResource(R.string.state_unknown) to BadgeLook.quiet(colours)
        }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        val dot = Modifier.size(10.dp).clip(CircleShape)
        Box(if (look.filled) dot.background(look.dot) else dot.border(2.dp, look.dot, CircleShape))
        Text(label, style = MaterialTheme.typography.labelLarge, color = look.text)
    }
}

// How a state's badge looks: whether its dot is filled, the dot's colour,
// and the word's (the dot's unless said otherwise).
private data class BadgeLook(
    val filled: Boolean,
    val dot: Color,
    val text: Color = dot,
) {
    companion object {
        fun quiet(colours: ColorScheme) = BadgeLook(false, colours.outline, colours.onSurfaceVariant)
    }
}

// A line of explanation in the middle of the screen, with an optional action
// under it.
@Composable
private fun Message(
    modifier: Modifier,
    text: String,
    action: @Composable () -> Unit = {},
) {
    Column(
        modifier = modifier.padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(text, style = MaterialTheme.typography.bodyLarge)
        action()
    }
}

@Preview(showBackground = true, showSystemUi = true)
@Composable
fun ProjectsScreenPreview() {
    IrisTheme {
        ProjectsScreen(
            ProjectsUiState.Projects(
                listOf(
                    ProjectRow(
                        "1",
                        "mobile novels",
                        ProjectState.Running,
                        canStop = true,
                        webAddress = "http://100.112.64.125:5173/",
                    ),
                    ProjectRow("2", "Hermit Purple", ProjectState.Stopped, canStart = true),
                    ProjectRow("3", "serplora", ProjectState.Starting, pending = true),
                    ProjectRow(
                        "4",
                        "basalt",
                        ProjectState.Failed,
                        failure = "It stopped straight away (exit code 1).",
                        canStart = true,
                    ),
                ),
                shortcuts =
                    listOf(
                        ShortcutTile("a", "Autopilot", ShortcutKind.Switch, ShortcutState.On, canTap = true),
                        ShortcutTile("r", "Quick RGB", ShortcutKind.Switch, ShortcutState.Off, canTap = true),
                        ShortcutTile("l", "LG monitor", ShortcutKind.Switch, ShortcutState.Unknown, canTap = true),
                        ShortcutTile("b", "Basalt", ShortcutKind.App, ShortcutState.Busy),
                        ShortcutTile("t", "T3 Code", ShortcutKind.App, ShortcutState.On, canTap = true),
                        ShortcutTile("c", "Claude", ShortcutKind.App, ShortcutState.Off, canTap = true),
                        ShortcutTile("y", "ComfyUI", ShortcutKind.App, ShortcutState.Off, canTap = true, failed = true),
                        ShortcutTile("v", "Dump VRAM", ShortcutKind.Action, ShortcutState.Off, canTap = true),
                    ),
                threads = ThreadsLine("2 working · 1 waiting on you"),
            ),
            onOpenSettings = {},
        )
    }
}
