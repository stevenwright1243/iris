package io.github.stevenwright1243.iris.ui.addproject

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.Candidate
import io.github.stevenwright1243.iris.ui.folderbrowser.BrowseButton
import io.github.stevenwright1243.iris.ui.folderbrowser.FolderBrowserDialog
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
    val folded by viewModel.folded.collectAsStateWithLifecycle()
    val hiddenOpen by viewModel.hiddenOpen.collectAsStateWithLifecycle()
    val form by viewModel.form.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val added by viewModel.added.collectAsStateWithLifecycle()
    val browsing by viewModel.browser.state.collectAsStateWithLifecycle()
    // Once added, back to the list (where the new project now shows).
    LaunchedEffect(added) { if (added) onDone() }
    // `?.let`: only while the browser is open.
    browsing?.let {
        FolderBrowserDialog(
            browsing = it,
            useLabel = stringResource(R.string.use_folder),
            onGo = viewModel.browser::go,
            onUse = viewModel::useFolder,
            onRetry = viewModel.browser::retry,
            onClose = viewModel.browser::close,
        )
    }
    AddProjectScreen(
        found = found,
        form = form,
        modifier = modifier,
        folded = folded,
        hiddenOpen = hiddenOpen,
        message = message,
        onRetry = viewModel::scan,
        onPick = viewModel::pick,
        onFold = viewModel::fold,
        onOpenHidden = viewModel::openHidden,
        onSetHidden = viewModel::setHidden,
        onEdit = viewModel::edit,
        onBrowse = viewModel::browse,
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
    folded: Boolean = false,
    hiddenOpen: Boolean = false,
    message: String? = null,
    onRetry: () -> Unit = {},
    onPick: (Candidate) -> Unit = {},
    onFold: (Boolean) -> Unit = {},
    onOpenHidden: (Boolean) -> Unit = {},
    onSetHidden: (Candidate, Boolean) -> Unit = { _, _ -> },
    onEdit: (Form) -> Unit = {},
    onBrowse: () -> Unit = {},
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
            // The heading folds the list away or opens it; once the folders
            // are found, it says how many are shown.
            val shown = (found as? Found.Candidates)?.candidates?.count { !it.hidden }
            item {
                FoldingHeading(
                    if (shown == null) {
                        stringResource(R.string.found_heading)
                    } else {
                        stringResource(R.string.found_heading_count, shown)
                    },
                    open = !folded,
                    onOpen = { onFold(!it) },
                )
            }
            if (folded) {
                // Nothing of the list while it's folded away.
            } else if (found is Found.Candidates) {
                foundFolders(found.candidates, form.folder, hiddenOpen, onPick, onOpenHidden, onSetHidden)
            } else if (found is Found.NotDone) {
                item {
                    Column(Modifier.padding(horizontal = 16.dp)) {
                        Text(found.message, style = MaterialTheme.typography.bodyMedium)
                        TextButton(onClick = onRetry) { Text(stringResource(R.string.look_again)) }
                    }
                }
            } else {
                item {
                    Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                }
            }
            item { Heading(stringResource(R.string.project_heading)) }
            item { ProjectForm(form, onEdit, onBrowse, onAdd) }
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

// A heading that folds what's under it away, or opens it: tap anywhere on
// it. Its arrow points down while folded, up while open.
@Composable
private fun FoldingHeading(
    text: String,
    open: Boolean,
    onOpen: (Boolean) -> Unit,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier =
            Modifier
                .fillMaxWidth()
                .clickable(onClickLabel = stringResource(if (open) R.string.fold else R.string.open)) { onOpen(!open) }
                .padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 0.dp),
    ) {
        Text(
            text,
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.weight(1f).padding(vertical = 8.dp),
        )
        Icon(
            painterResource(R.drawable.ic_expand_more),
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.rotate(if (open) 180f else 0f),
        )
    }
}

// The found folders, as rows of the screen's list (`LazyListScope.`: this
// adds items to the list it's called in): those shown, then the hidden ones
// under their own folding heading, if any.
private fun LazyListScope.foundFolders(
    candidates: List<Candidate>,
    pickedFolder: String,
    hiddenOpen: Boolean,
    onPick: (Candidate) -> Unit,
    onOpenHidden: (Boolean) -> Unit,
    onSetHidden: (Candidate, Boolean) -> Unit,
) {
    if (candidates.isEmpty()) {
        item {
            Text(
                stringResource(R.string.nothing_found),
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(horizontal = 16.dp),
            )
        }
        return
    }
    // `partition`: the list split in two, those that match first.
    val (hidden, shown) = candidates.partition { it.hidden }
    items(shown, key = { it.folder }) { candidate ->
        CandidateRow(
            candidate,
            picked = candidate.folder == pickedFolder,
            onPick = onPick,
            action = {
                IconButton(onClick = { onSetHidden(candidate, true) }) {
                    Icon(
                        painterResource(R.drawable.ic_visibility_off),
                        contentDescription = stringResource(R.string.hide_folder, candidate.name),
                    )
                }
            },
        )
    }
    if (hidden.isEmpty()) return
    item {
        FoldingHeading(stringResource(R.string.hidden_heading, hidden.size), open = hiddenOpen, onOpen = onOpenHidden)
    }
    if (!hiddenOpen) return
    items(hidden, key = { it.folder }) { candidate ->
        CandidateRow(
            candidate,
            picked = false,
            onPick = null,
            action = {
                TextButton(onClick = { onSetHidden(candidate, false) }) { Text(stringResource(R.string.show)) }
            },
        )
    }
}

// A folder the PC app found: tap to fill the form from it ([onPick]; null
// for a hidden one, which shows it's hidden by its colour). One that's a
// project already says so, and can't be picked (one project per folder).
// [action]: the button at the row's end (Hide, or Show).
@Composable
private fun CandidateRow(
    candidate: Candidate,
    picked: Boolean,
    onPick: ((Candidate) -> Unit)?,
    action: @Composable () -> Unit,
) {
    val colours =
        when {
            picked -> {
                ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
            }

            onPick == null -> {
                ListItemDefaults.colors(
                    headlineColor = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            else -> {
                ListItemDefaults.colors()
            }
        }
    ListItem(
        headlineContent = { Text(candidate.name) },
        supportingContent = {
            Text(
                if (candidate.added) stringResource(R.string.already_added, candidate.folder) else candidate.folder,
                style = MaterialTheme.typography.bodySmall,
            )
        },
        trailingContent = action,
        colors = colours,
        modifier =
            if (candidate.added || onPick == null) {
                Modifier
            } else {
                Modifier.clickable { onPick(candidate) }
            },
    )
}

// The project being added: its command (picked from the folder's scripts,
// or typed), name and folder (typed, or picked with the folder button at the
// field's end, [onBrowse]), and the Add button.
@Composable
private fun ProjectForm(
    form: Form,
    onEdit: (Form) -> Unit,
    onBrowse: () -> Unit,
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
            trailingIcon = { BrowseButton(onBrowse) },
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
