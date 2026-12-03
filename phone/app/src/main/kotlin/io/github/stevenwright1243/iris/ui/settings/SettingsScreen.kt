package io.github.stevenwright1243.iris.ui.settings

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.ui.folderbrowser.BrowseButton
import io.github.stevenwright1243.iris.ui.folderbrowser.FolderBrowserDialog

// The Settings screen: the PC's Tailscale name, kept on the phone; and the
// PC app's project folders, kept on the PC.
@Composable
fun SettingsScreen(
    viewModel: SettingsViewModel,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val saved by viewModel.savedAddress.collectAsStateWithLifecycle()
    val projectFolders by viewModel.projectFolders.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val browsing by viewModel.browser.state.collectAsStateWithLifecycle()
    // `?.let`: only while the browser is open.
    browsing?.let {
        FolderBrowserDialog(
            browsing = it,
            useLabel = stringResource(R.string.add_as_project_folder),
            onGo = viewModel.browser::go,
            onUse = viewModel::useFolder,
            onRetry = viewModel.browser::retry,
            onClose = viewModel.browser::close,
        )
    }
    // The installed app's version name (app/build.gradle.kts's `versionName`),
    // asked of Android once; `remember` keeps the answer between redraws.
    val context = LocalContext.current
    val version = remember { context.packageManager.getPackageInfo(context.packageName, 0).versionName }
    val warnInNotification by viewModel.warnInNotification.collectAsStateWithLifecycle()
    val threadsSilent by viewModel.threadsSilent.collectAsStateWithLifecycle()
    val refusedText = stringResource(R.string.notifications_refused)
    // Asks Android for permission to post notifications (Android 13 and
    // later ask the user once), then turns warnings on if it's given.
    val askToNotify =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) viewModel.setWarnInNotification(true) else viewModel.notificationsRefused(refusedText)
        }
    val onWarnChange = { enabled: Boolean ->
        val mustAsk =
            enabled &&
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
        if (mustAsk) {
            askToNotify.launch(
                Manifest.permission.POST_NOTIFICATIONS,
            )
        } else {
            viewModel.setWarnInNotification(enabled)
        }
    }
    SettingsScreen(
        savedAddress = saved,
        version = version,
        onSave = { address ->
            viewModel.save(address)
            onDone()
        },
        modifier = modifier,
        projectFolders = projectFolders,
        message = message,
        onAddProjectFolder = viewModel::addProjectFolder,
        onRemoveProjectFolder = viewModel::removeProjectFolder,
        onBrowse = viewModel::browse,
        onMessageShown = viewModel::messageShown,
        warnInNotification = warnInNotification,
        onWarnChange = onWarnChange,
        threadsSilent = threadsSilent,
        onThreadsSilentChange = viewModel::setThreadsSilent,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SettingsScreen(
    savedAddress: String?,
    version: String?,
    onSave: (String) -> Unit,
    modifier: Modifier = Modifier,
    projectFolders: List<String>? = null,
    message: String? = null,
    onAddProjectFolder: (String) -> Unit = {},
    onRemoveProjectFolder: (String) -> Unit = {},
    onBrowse: () -> Unit = {},
    onMessageShown: () -> Unit = {},
    warnInNotification: Boolean = false,
    onWarnChange: (Boolean) -> Unit = {},
    threadsSilent: Boolean = false,
    onThreadsSilentChange: (Boolean) -> Unit = {},
) {
    // What's typed; it starts as the saved address once that's been read.
    // `rememberSaveable` keeps it through a rotation.
    var address by rememberSaveable(savedAddress) { mutableStateOf(savedAddress.orEmpty()) }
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
        topBar = { TopAppBar(title = { Text(stringResource(R.string.settings)) }) },
    ) { innerPadding ->
        // Scrolls, so it all fits in split screen or landscape.
        Column(
            modifier =
                Modifier
                    .padding(innerPadding)
                    .verticalScroll(rememberScrollState())
                    .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            OutlinedTextField(
                value = address,
                onValueChange = { address = it },
                label = { Text(stringResource(R.string.pc_address)) },
                supportingText = { Text(stringResource(R.string.pc_address_help)) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { onSave(address) }),
                modifier = Modifier.fillMaxWidth(),
            )
            Button(onClick = { onSave(address) }, enabled = address.isNotBlank()) {
                Text(stringResource(R.string.save))
            }
            Warnings(warnInNotification, onWarnChange)
            SwitchSetting(
                heading = stringResource(R.string.threads_heading),
                label = stringResource(R.string.threads_silent),
                help = stringResource(R.string.threads_silent_help),
                enabled = threadsSilent,
                onChange = onThreadsSilentChange,
            )
            ProjectFolders(projectFolders, onAddProjectFolder, onRemoveProjectFolder, onBrowse)
            if (version != null) {
                Text(
                    stringResource(R.string.version, version),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

// Whether a shortcut's warning (Voice's mic disconnected) comes as a
// notification.
@Composable
private fun Warnings(
    enabled: Boolean,
    onChange: (Boolean) -> Unit,
) = SwitchSetting(
    heading = stringResource(R.string.warnings_heading),
    label = stringResource(R.string.warn_in_notification),
    help = stringResource(R.string.warn_in_notification_help),
    enabled = enabled,
    onChange = onChange,
)

// One setting that's on or off, under its heading: one switch, the whole
// row tappable, with what it means under it.
@Composable
private fun SwitchSetting(
    heading: String,
    label: String,
    help: String,
    enabled: Boolean,
    onChange: (Boolean) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            heading,
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.primary,
        )
        // `toggleable`: a tap anywhere on the row flips the switch, and a
        // screen reader reads the row as one switch.
        Row(
            Modifier.fillMaxWidth().toggleable(value = enabled, role = Role.Switch, onValueChange = onChange),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                label,
                style = MaterialTheme.typography.bodyLarge,
                modifier = Modifier.weight(1f),
            )
            // `onCheckedChange = null`: the row handles the tap.
            Switch(checked = enabled, onCheckedChange = null)
        }
        Text(help, style = MaterialTheme.typography.bodySmall)
    }
}

// The PC app's project folders, each with Remove, and a field to add one
// (typed, or picked with the folder button at its end, [onBrowse]); null
// (not connected) says to connect first.
@Composable
private fun ProjectFolders(
    folders: List<String>?,
    onAdd: (String) -> Unit,
    onRemove: (String) -> Unit,
    onBrowse: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            stringResource(R.string.project_folders),
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.primary,
        )
        Text(stringResource(R.string.project_folders_help), style = MaterialTheme.typography.bodySmall)
        if (folders == null) {
            Text(stringResource(R.string.project_folders_offline), style = MaterialTheme.typography.bodyMedium)
            // Leaves the `Column { }` block here (not the whole function).
            return@Column
        }
        for (folder in folders) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(folder, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                TextButton(onClick = { onRemove(folder) }) { Text(stringResource(R.string.remove)) }
            }
        }
        var newFolder by rememberSaveable { mutableStateOf("") }
        val add = {
            onAdd(newFolder)
            newFolder = ""
        }
        OutlinedTextField(
            value = newFolder,
            onValueChange = { newFolder = it },
            label = { Text(stringResource(R.string.new_project_folder)) },
            trailingIcon = { BrowseButton(onBrowse) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { if (newFolder.isNotBlank()) add() }),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedButton(onClick = add, enabled = newFolder.isNotBlank()) { Text(stringResource(R.string.add)) }
    }
}
