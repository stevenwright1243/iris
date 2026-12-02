package io.github.stevenwright1243.iris.ui.addproject

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.Candidate
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

// The Add project screen: the folders the PC app found, and a form (filled
// in from one of them, or typed) for the project to add.
@Composable
fun AddProjectScreen(
    viewModel: AddProjectViewModel,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val found by viewModel.found.collectAsStateWithLifecycle()
    val form by viewModel.form.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val added by viewModel.added.collectAsStateWithLifecycle()
    // Once added, back to the list (where the new project now shows).
    LaunchedEffect(added) { if (added) onDone() }
    AddProjectScreen(
        found = found,
        form = form,
        modifier = modifier,
        message = message,
        onRetry = viewModel::scan,
        onPick = viewModel::pick,
        onEdit = viewModel::edit,
        onAdd = viewModel::add,
        onMessageShown = viewModel::messageShown,
    )
}

// The same screen drawn from a given state, for previews.
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AddProjectScreen(
    found: Found,
    form: Form,
    modifier: Modifier = Modifier,
    message: String? = null,
    onRetry: () -> Unit = {},
    onPick: (Candidate) -> Unit = {},
    onEdit: (Form) -> Unit = {},
    onAdd: () -> Unit = {},
    onMessageShown: () -> Unit = {},
) {
    val snackbars = remember { SnackbarHostState() }
    LaunchedEffect(message) {
        if (message != null) {
            snackbars.showSnackbar(message)
            onMessageShown()
        }
    }
    Scaffold(
        modifier = modifier,
        snackbarHost = { SnackbarHost(snackbars) },
        topBar = { TopAppBar(title = { Text(stringResource(R.string.add_project)) }) },
    ) { innerPadding ->
        // One scrolling column, so the screen works at any size: split
        // screen, a pop-up window, landscape with the keyboard up.
        LazyColumn(
            Modifier.padding(innerPadding).fillMaxSize(),
            contentPadding = PaddingValues(bottom = 24.dp),
        ) {
            item { Heading(stringResource(R.string.found_heading)) }
            when (found) {
                Found.Looking -> {
                    item {
                        Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator()
                        }
                    }
                }

                is Found.NotDone -> {
                    item {
                        Column(Modifier.padding(horizontal = 16.dp)) {
                            Text(found.message, style = MaterialTheme.typography.bodyMedium)
                            TextButton(onClick = onRetry) { Text(stringResource(R.string.look_again)) }
                        }
                    }
                }

                is Found.Candidates -> {
                    if (found.candidates.isEmpty()) {
                        item {
                            Text(
                                stringResource(R.string.nothing_found),
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(horizontal = 16.dp),
                            )
                        }
                    }
                    items(found.candidates, key = { it.folder }) { candidate ->
                        CandidateRow(candidate, picked = candidate.folder == form.folder, onPick = onPick)
                    }
                }
            }
            item { Heading(stringResource(R.string.project_heading)) }
            item { ProjectForm(form, onEdit, onAdd) }
        }
    }
}

// A section's heading.
@Composable
private fun Heading(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 8.dp),
    )
}

// A folder the PC app found: tap to fill the form from it. One that's a
// project already says so, and can't be picked (one project per folder).
@Composable
private fun CandidateRow(
    candidate: Candidate,
    picked: Boolean,
    onPick: (Candidate) -> Unit,
) {
    val colours =
        if (picked) {
            ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
        } else {
            ListItemDefaults.colors()
        }
    ListItem(
        headlineContent = { Text(candidate.name) },
        supportingContent = {
            Text(
                if (candidate.added) stringResource(R.string.already_added, candidate.folder) else candidate.folder,
                style = MaterialTheme.typography.bodySmall,
            )
        },
        colors = colours,
        modifier = if (candidate.added) Modifier else Modifier.clickable { onPick(candidate) },
    )
}

// The project being added: its command (picked from the folder's scripts,
// or typed), name and folder, and the Add button.
@Composable
private fun ProjectForm(
    form: Form,
    onEdit: (Form) -> Unit,
    onAdd: () -> Unit,
) {
    Column(
        Modifier.padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (form.choices.isNotEmpty()) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(form.choices) { choice ->
                    FilterChip(
                        selected = choice == form.command,
                        onClick = { onEdit(form.copy(command = choice)) },
                        label = { Text(choice) },
                    )
                }
            }
        }
        // Paths and commands: no autocorrect or capitals (`Uri` keyboard).
        val plain = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next)
        OutlinedTextField(
            value = form.command,
            onValueChange = { onEdit(form.copy(command = it)) },
            label = { Text(stringResource(R.string.command)) },
            singleLine = true,
            keyboardOptions = plain,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = form.name,
            onValueChange = { onEdit(form.copy(name = it)) },
            label = { Text(stringResource(R.string.name)) },
            supportingText = { Text(stringResource(R.string.name_help)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = form.folder,
            onValueChange = { onEdit(form.copy(folder = it, choices = emptyList())) },
            label = { Text(stringResource(R.string.folder)) },
            supportingText = { Text(stringResource(R.string.folder_help)) },
            singleLine = true,
            keyboardOptions = plain.copy(imeAction = ImeAction.Done),
            modifier = Modifier.fillMaxWidth(),
        )
        Button(onClick = onAdd, enabled = form.canAdd && !form.adding) {
            Text(stringResource(R.string.add))
        }
    }
}

@Preview(showBackground = true, showSystemUi = true)
@Composable
fun AddProjectScreenPreview() {
    IrisTheme {
        AddProjectScreen(
            found =
                Found.Candidates(
                    listOf(
                        Candidate("C:\\AI\\mobile-novels", "mobile-novels", listOf("npm start"), added = true),
                        Candidate("C:\\AI\\serplora", "serplora", listOf("npm run dev", "npm run test")),
                    ),
                ),
            form =
                Form(
                    name = "serplora",
                    folder = "C:\\AI\\serplora",
                    command = "npm run dev",
                    choices = listOf("npm run dev", "npm run test"),
                ),
        )
    }
}
