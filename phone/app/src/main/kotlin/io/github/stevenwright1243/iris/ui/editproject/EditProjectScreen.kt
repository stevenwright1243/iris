package io.github.stevenwright1243.iris.ui.editproject

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

// The Edit project screen: a project's command and name, its place in the
// list, and removing it from Iris (which leaves it running, and its files
// alone).
@Composable
fun EditProjectScreen(
    viewModel: EditProjectViewModel,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val target by viewModel.target.collectAsStateWithLifecycle()
    val form by viewModel.form.collectAsStateWithLifecycle()
    val busy by viewModel.busy.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val done by viewModel.done.collectAsStateWithLifecycle()
    // Once saved or removed, back to the list.
    LaunchedEffect(done) { if (done) onDone() }
    EditProjectScreen(
        target = target,
        form = form,
        busy = busy,
        modifier = modifier,
        message = message,
        onEdit = viewModel::edit,
        onSave = viewModel::save,
        onMoveUp = viewModel::moveUp,
        onMoveDown = viewModel::moveDown,
        onRemove = viewModel::remove,
        onBack = onDone,
        onMessageShown = viewModel::messageShown,
    )
}

// The same screen drawn from a given state, for previews.
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun EditProjectScreen(
    target: Target,
    form: EditForm?,
    busy: Boolean,
    modifier: Modifier = Modifier,
    message: String? = null,
    onEdit: (EditForm) -> Unit = {},
    onSave: () -> Unit = {},
    onMoveUp: () -> Unit = {},
    onMoveDown: () -> Unit = {},
    onRemove: () -> Unit = {},
    onBack: () -> Unit = {},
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
        topBar = { TopAppBar(title = { Text(stringResource(R.string.edit_project)) }) },
    ) { innerPadding ->
        val inner = Modifier.padding(innerPadding).fillMaxSize()
        when (target) {
            Target.Loading -> {
                Box(inner, contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            }

            Target.Offline -> {
                Explanation(inner, stringResource(R.string.edit_offline), onBack)
            }

            Target.Gone -> {
                Explanation(inner, stringResource(R.string.project_gone), onBack)
            }

            is Target.Here -> {
                if (form != null) {
                    Editor(inner, target, form, busy, onEdit, onSave, onMoveUp, onMoveDown, onRemove)
                }
            }
        }
    }
}

// Why there's nothing to edit, and the way back.
@Composable
private fun Explanation(
    modifier: Modifier,
    text: String,
    onBack: () -> Unit,
) {
    Column(
        modifier.padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(text, style = MaterialTheme.typography.bodyLarge)
        Button(onClick = onBack) { Text(stringResource(R.string.back)) }
    }
}

// The form, the place in the list, and Remove. Scrolls, so it fits in split
// screen or landscape with the keyboard up.
@Composable
private fun Editor(
    modifier: Modifier,
    project: Target.Here,
    form: EditForm,
    busy: Boolean,
    onEdit: (EditForm) -> Unit,
    onSave: () -> Unit,
    onMoveUp: () -> Unit,
    onMoveDown: () -> Unit,
    onRemove: () -> Unit,
) {
    // Whether the "remove it?" question is up; kept through a rotation.
    var asking by rememberSaveable { mutableStateOf(false) }
    Column(
        modifier.verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(project.folder, style = MaterialTheme.typography.bodySmall)
        OutlinedTextField(
            value = form.command,
            onValueChange = { onEdit(form.copy(command = it)) },
            label = { Text(stringResource(R.string.command)) },
            singleLine = true,
            // A command: no autocorrect or capitals (`Uri` keyboard).
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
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
            value = form.webAddress,
            onValueChange = { onEdit(form.copy(webAddress = it)) },
            label = { Text(stringResource(R.string.web_address)) },
            placeholder = { Text(stringResource(R.string.web_address_example)) },
            // Says what's wrong while it can't be saved, what it's for otherwise.
            supportingText = {
                Text(
                    stringResource(
                        if (form.badWebAddress) R.string.web_address_bad else R.string.web_address_help,
                    ),
                )
            },
            isError = form.badWebAddress,
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done),
            modifier = Modifier.fillMaxWidth(),
        )
        Button(onClick = onSave, enabled = form.canSave && !busy) { Text(stringResource(R.string.save)) }

        Heading(stringResource(R.string.place_in_list, project.position + 1, project.count))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = onMoveUp, enabled = project.canMoveUp && !busy) {
                Text(stringResource(R.string.move_up))
            }
            OutlinedButton(onClick = onMoveDown, enabled = project.canMoveDown && !busy) {
                Text(stringResource(R.string.move_down))
            }
        }

        Heading(stringResource(R.string.remove_heading))
        Text(stringResource(R.string.remove_help), style = MaterialTheme.typography.bodySmall)
        OutlinedButton(
            onClick = { asking = true },
            enabled = !busy,
            colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
        ) {
            Text(stringResource(R.string.remove_from_iris))
        }
    }
    if (asking) {
        AlertDialog(
            onDismissRequest = { asking = false },
            title = { Text(stringResource(R.string.remove_question, project.name)) },
            text = {
                Text(
                    stringResource(
                        if (project.running) R.string.remove_running else R.string.remove_stopped,
                    ),
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    asking = false
                    onRemove()
                }) { Text(stringResource(R.string.remove)) }
            },
            dismissButton = {
                TextButton(onClick = { asking = false }) { Text(stringResource(R.string.cancel)) }
            },
        )
    }
}

// A section's heading.
@Composable
private fun Heading(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.padding(top = 12.dp),
    )
}

@Preview(showBackground = true, showSystemUi = true)
@Composable
fun EditProjectScreenPreview() {
    IrisTheme {
        EditProjectScreen(
            target =
                Target.Here(
                    name = "Hermit Purple",
                    folder = "C:\\AI\\hermit-purple",
                    command = "npm start",
                    webAddress = "",
                    running = true,
                    position = 1,
                    count = 3,
                ),
            form = EditForm("Hermit Purple", "npm start"),
            busy = false,
        )
    }
}
