package io.github.stevenwright1243.iris.ui.projects

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.ProjectState
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

// The projects screen: the list of the user's projects on the PC.
@Composable
fun ProjectsScreen(
    viewModel: ProjectsViewModel,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier,
) {
    // `by` reads the state's current value; the screen redraws when it
    // changes, and stops collecting (closing the connection) while the app
    // is in the background.
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    ProjectsScreen(uiState, onOpenSettings, modifier)
}

// The same screen drawn from a given state, for previews and UI tests.
// `@OptIn`: the top app bar is still marked experimental in Material 3.
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ProjectsScreen(
    state: ProjectsUiState,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.app_name)) },
                actions = { TextButton(onClick = onOpenSettings) { Text(stringResource(R.string.settings)) } },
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
                Message(inner, stringResource(R.string.unreachable, state.reason))
            }

            is ProjectsUiState.Projects -> {
                if (state.projects.isEmpty()) {
                    Message(inner, stringResource(R.string.no_projects))
                } else {
                    LazyColumn(inner) {
                        items(state.projects, key = { it.id }) { project ->
                            ListItem(
                                headlineContent = { Text(project.name) },
                                trailingContent = { StateBadge(project.state) },
                            )
                            HorizontalDivider()
                        }
                    }
                }
            }
        }
    }
}

// A project's state, said in a word beside a dot: filled while running,
// hollow while stopped. The word and the dot's shape carry it, so it reads
// without telling colours apart.
@Composable
private fun StateBadge(state: ProjectState) {
    val (label, filled) =
        when (state) {
            ProjectState.Running -> stringResource(R.string.state_running) to true
            ProjectState.Stopped -> stringResource(R.string.state_stopped) to false
            ProjectState.Unknown -> stringResource(R.string.state_unknown) to false
        }
    val colour = if (filled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        val dot = Modifier.size(10.dp).clip(CircleShape)
        Box(if (filled) dot.background(colour) else dot.border(2.dp, colour, CircleShape))
        Text(
            label,
            style = MaterialTheme.typography.labelLarge,
            color = if (filled) colour else MaterialTheme.colorScheme.onSurfaceVariant,
        )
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
                    ProjectRow("1", "mobile novels", ProjectState.Running),
                    ProjectRow("2", "Hermit Purple", ProjectState.Stopped),
                ),
            ),
            onOpenSettings = {},
        )
    }
}
