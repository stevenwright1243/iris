package io.github.stevenwright1243.iris.ui.settings

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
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
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.DictationStyle
import io.github.stevenwright1243.iris.irisApp
import io.github.stevenwright1243.iris.picture.CoverWatchService
import io.github.stevenwright1243.iris.picture.ScreenWindows
import io.github.stevenwright1243.iris.ui.agents.rememberAgentPicker
import io.github.stevenwright1243.iris.ui.folderbrowser.BrowseButton
import io.github.stevenwright1243.iris.ui.folderbrowser.FolderBrowserDialog
import kotlinx.coroutines.launch

// The Settings screen: the PC's Tailscale name and how this phone notifies,
// kept on the phone; and the PC app's thread watch and project folders,
// kept on the PC.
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
    // The thread watch's news comes as notifications too, so turning it on
    // asks the same way; and on any Android version the user may have
    // turned Iris's notifications off, which is said instead of turning the
    // watch on for nothing.
    val threadWatch by viewModel.threadWatch.collectAsStateWithLifecycle()
    // Whether Iris's accessibility service is on (switched in Android's
    // settings, so it's looked at again on coming back here).
    val coverWatchOn by ScreenWindows.on.collectAsStateWithLifecycle()
    // Whether the phone's diagnostics go to the PC (data/PhoneLog.kt): kept
    // on the phone, saved straight from here.
    val diagnostics = irisApp().diagnosticsSetting
    val diagnosticsOn by diagnostics.enabled.collectAsStateWithLifecycle(initialValue = false)
    val scope = rememberCoroutineScope()
    // Dictation: its button's switch, kept on the phone, which needs the mic;
    // Android asks the user the first time.
    val dictation = irisApp().dictationSetting
    val dictationOn by dictation.on.collectAsStateWithLifecycle(initialValue = false)
    val ignorePlaying by dictation.ignorePlaying.collectAsStateWithLifecycle(initialValue = true)
    val dictationWords by viewModel.dictationWords.collectAsStateWithLifecycle()
    val dictationStyle by viewModel.dictationStyle.collectAsStateWithLifecycle()
    val micRefusedText = stringResource(R.string.dictation_mic_refused)
    val askForMic =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) scope.launch { dictation.save(true) } else viewModel.micRefused(micRefusedText)
        }
    val onDictationChange = { on: Boolean ->
        val mayUseMic =
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        if (on && !mayUseMic) {
            askForMic.launch(Manifest.permission.RECORD_AUDIO)
        } else {
            scope.launch { dictation.save(on) }
        }
        // `Unit`: both branches' own answers differ; nobody wants either.
        Unit
    }
    val threadsRefusedText = stringResource(R.string.thread_notifications_refused)
    val turnThreadsOnIfAllowed = {
        if (NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            viewModel.setThreadWatch(true)
        } else {
            viewModel.notificationsRefused(threadsRefusedText)
        }
    }
    // Whatever the user answers, `turnThreadsOnIfAllowed` looks again.
    val askToNotifyOfThreads =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { turnThreadsOnIfAllowed() }
    val onThreadWatchChange = { on: Boolean ->
        val mustAsk =
            on &&
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
                PackageManager.PERMISSION_GRANTED
        when {
            mustAsk -> askToNotifyOfThreads.launch(Manifest.permission.POST_NOTIFICATIONS)
            on -> turnThreadsOnIfAllowed()
            else -> viewModel.setThreadWatch(false)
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
        threadWatch = threadWatch,
        onAgents = rememberAgentPicker(threadWatch != null),
        onThreadWatchChange = onThreadWatchChange,
        threadsSilent = threadsSilent,
        onThreadsSilentChange = viewModel::setThreadsSilent,
        coverWatchOn = coverWatchOn,
        onOpenCoverWatch = { openCoverWatchSettings(context) },
        diagnosticsOn = diagnosticsOn,
        onDiagnosticsChange = { on -> scope.launch { diagnostics.save(on) } },
        dictationOn = dictationOn,
        onDictationChange = onDictationChange,
        ignorePlaying = ignorePlaying,
        onIgnorePlayingChange = { ignore -> scope.launch { dictation.saveIgnorePlaying(ignore) } },
        dictationWords = dictationWords,
        onDictationWords = viewModel::setDictationWords,
        dictationStyle = dictationStyle,
        onDictationStyle = viewModel::setDictationStyle,
    )
}

// Android's page for Iris's accessibility service, else the list of them
// all. The page's own action isn't in the public SDK (Settings has it from
// Android 12, and may refuse it), so it's named here and only tried.
private const val ACCESSIBILITY_DETAILS = "android.settings.ACCESSIBILITY_DETAILS_SETTINGS"

private fun openCoverWatchSettings(context: Context) {
    val own =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Intent(ACCESSIBILITY_DETAILS)
                .putExtra(
                    Intent.EXTRA_COMPONENT_NAME,
                    ComponentName(context, CoverWatchService::class.java).flattenToString(),
                )
        } else {
            null
        }
    for (intent in listOfNotNull(own, Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))) {
        try {
            context.startActivity(intent)
            return
        } catch (_: ActivityNotFoundException) {
            // Try the next.
        } catch (_: SecurityException) {
            // Refused: try the next.
        }
    }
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
    threadWatch: ThreadWatchRow? = null,
    onAgents: () -> Unit = {},
    onThreadWatchChange: (Boolean) -> Unit = {},
    threadsSilent: Boolean = false,
    onThreadsSilentChange: (Boolean) -> Unit = {},
    coverWatchOn: Boolean = false,
    onOpenCoverWatch: () -> Unit = {},
    diagnosticsOn: Boolean = false,
    onDiagnosticsChange: (Boolean) -> Unit = {},
    dictationOn: Boolean = false,
    onDictationChange: (Boolean) -> Unit = {},
    ignorePlaying: Boolean = true,
    onIgnorePlayingChange: (Boolean) -> Unit = {},
    dictationWords: List<String>? = null,
    onDictationWords: (String) -> Unit = {},
    dictationStyle: DictationStyle? = null,
    onDictationStyle: (DictationStyle) -> Unit = {},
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
            Threads(threadWatch, onThreadWatchChange, threadsSilent, onThreadsSilentChange)
            OutlinedButton(onClick = onAgents) { Text(stringResource(R.string.agent_settings)) }
            Dictation(
                dictationOn,
                onDictationChange,
                serviceOn = coverWatchOn,
                onOpenService = onOpenCoverWatch,
                ignorePlaying,
                onIgnorePlayingChange,
                dictationWords,
                onDictationWords,
                dictationStyle,
                onDictationStyle,
            )
            SplitScreen(coverWatchOn, onOpenCoverWatch)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SettingHeading(stringResource(R.string.diagnostics_heading))
                SwitchRow(stringResource(R.string.send_diagnostics), diagnosticsOn, onDiagnosticsChange)
                Text(stringResource(R.string.send_diagnostics_help), style = MaterialTheme.typography.bodySmall)
            }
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
// notification: one switch, with what it means under it.
@Composable
private fun Warnings(
    enabled: Boolean,
    onChange: (Boolean) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SettingHeading(stringResource(R.string.warnings_heading))
        SwitchRow(stringResource(R.string.warn_in_notification), enabled, onChange)
        Text(stringResource(R.string.warn_in_notification_help), style = MaterialTheme.typography.bodySmall)
    }
}

// T3 Code's threads: the thread watch's switch (the PC app's, so only
// while it's connected: [watch] is null otherwise, which says to connect
// first), with what it does and, while it's on, how the threads stand or
// why the PC app can't read them; then whether its news comes silently,
// which is this phone's own setting.
@Composable
private fun Threads(
    watch: ThreadWatchRow?,
    onWatchChange: (Boolean) -> Unit,
    silent: Boolean,
    onSilentChange: (Boolean) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SettingHeading(stringResource(R.string.threads_heading))
        if (watch == null) {
            Text(stringResource(R.string.threads_offline), style = MaterialTheme.typography.bodyMedium)
        } else {
            SwitchRow(stringResource(R.string.threads_notify), watch.on, onWatchChange, canTap = watch.canTap)
            Text(stringResource(R.string.threads_notify_help), style = MaterialTheme.typography.bodySmall)
            // The problem, in the PC app's words, or else how the threads
            // stand: only while the watch is on (`?:` takes the first that
            // isn't null, and `?.let` shows nothing when both are).
            (watch.problem ?: watch.summary)?.let { status ->
                Text(
                    status,
                    style = MaterialTheme.typography.bodyMedium,
                    color =
                        if (watch.problem != null) {
                            MaterialTheme.colorScheme.error
                        } else {
                            MaterialTheme.colorScheme.onSurface
                        },
                )
            }
        }
        SwitchRow(stringResource(R.string.threads_silent), silent, onSilentChange)
        Text(stringResource(R.string.threads_silent_help), style = MaterialTheme.typography.bodySmall)
    }
}

// Dictation: the switch for its floating button; the way to Iris's
// accessibility service while that's off, as the button is the service's;
// whether the mic leaves out what the phone's playing; and, kept on the PC
// (null: it isn't connected), the style dictations are written in and the
// words to get right, one a line.
@Composable
private fun Dictation(
    on: Boolean,
    onChange: (Boolean) -> Unit,
    serviceOn: Boolean,
    onOpenService: () -> Unit,
    ignorePlaying: Boolean,
    onIgnorePlayingChange: (Boolean) -> Unit,
    words: List<String>?,
    onWords: (String) -> Unit,
    style: DictationStyle?,
    onStyle: (DictationStyle) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SettingHeading(stringResource(R.string.dictation_heading))
        SwitchRow(stringResource(R.string.dictation_switch), on, onChange)
        Text(stringResource(R.string.dictation_help), style = MaterialTheme.typography.bodySmall)
        if (on && !serviceOn) {
            Text(
                stringResource(R.string.dictation_service_off),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
            )
            OutlinedButton(onClick = onOpenService) { Text(stringResource(R.string.cover_watch_open)) }
        }
        if (on) {
            SwitchRow(stringResource(R.string.dictation_ignore_playing), ignorePlaying, onIgnorePlayingChange)
            Text(stringResource(R.string.dictation_ignore_playing_help), style = MaterialTheme.typography.bodySmall)
        }
        if (words == null || style == null) {
            Text(stringResource(R.string.dictation_words_offline), style = MaterialTheme.typography.bodyMedium)
            return@Column
        }
        Styles(style, onStyle)
        val saved = words.joinToString("\n")
        // Starts again as what's saved whenever that changes.
        var typed by rememberSaveable(saved) { mutableStateOf(saved) }
        OutlinedTextField(
            value = typed,
            onValueChange = { typed = it },
            label = { Text(stringResource(R.string.dictation_words)) },
            supportingText = { Text(stringResource(R.string.dictation_words_help)) },
            maxLines = 8,
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedButton(onClick = { onWords(typed) }, enabled = typed != saved) { Text(stringResource(R.string.save)) }
    }
}

// The styles a dictation can be written in, each a card with what it means
// and how a message comes out in it; a tap picks one.
@Composable
private fun Styles(
    picked: DictationStyle,
    onPick: (DictationStyle) -> Unit,
) {
    Text(stringResource(R.string.dictation_style), style = MaterialTheme.typography.bodyLarge)
    // `selectableGroup`: a screen reader reads them as one choice of three.
    Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (style in DictationStyle.entries) {
            StyleCard(style, style == picked) { onPick(style) }
        }
    }
}

@Composable
private fun StyleCard(
    style: DictationStyle,
    picked: Boolean,
    onPick: () -> Unit,
) {
    // Its name, what it means, and the example (`val (a, b, c)`: the
    // triple's three into a variable each).
    val (name, means, example) =
        when (style) {
            DictationStyle.Formal -> {
                Triple(R.string.style_formal, R.string.style_formal_means, R.string.style_formal_example)
            }

            DictationStyle.Casual -> {
                Triple(R.string.style_casual, R.string.style_casual_means, R.string.style_casual_example)
            }

            DictationStyle.VeryCasual -> {
                Triple(
                    R.string.style_very_casual,
                    R.string.style_very_casual_means,
                    R.string.style_very_casual_example,
                )
            }
        }
    val colors = MaterialTheme.colorScheme
    OutlinedCard(
        border = BorderStroke(if (picked) 2.dp else 1.dp, if (picked) colors.primary else colors.outlineVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            Modifier
                .selectable(selected = picked, role = Role.RadioButton, onClick = onPick)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(stringResource(name), style = MaterialTheme.typography.titleMedium)
                    Text(
                        stringResource(means),
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.onSurfaceVariant,
                    )
                }
                // `onClick = null`: the whole card handles the tap.
                RadioButton(selected = picked, onClick = null)
            }
            Surface(
                color = colors.surfaceContainerHigh,
                shape = MaterialTheme.shapes.small,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    stringResource(example),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(12.dp),
                )
            }
        }
    }
}

// Split screen: whether Iris's accessibility service is on (it keeps the
// picture in sight when the app below covers Iris's foot), what it does, and
// the way to Android's page that switches it.
@Composable
private fun SplitScreen(
    on: Boolean,
    onOpen: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SettingHeading(stringResource(R.string.split_heading))
        Text(
            stringResource(if (on) R.string.cover_watch_on else R.string.cover_watch_off),
            style = MaterialTheme.typography.bodyLarge,
        )
        Text(stringResource(R.string.cover_watch_help), style = MaterialTheme.typography.bodySmall)
        OutlinedButton(onClick = onOpen) { Text(stringResource(R.string.cover_watch_open)) }
    }
}

// The name over a group of settings.
@Composable
private fun SettingHeading(text: String) {
    Text(text, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
}

// One setting that's on or off: its name and a switch, the whole row
// tappable unless [canTap] is false (the switch then shows greyed).
@Composable
private fun SwitchRow(
    label: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    canTap: Boolean = true,
) {
    // `toggleable`: a tap anywhere on the row flips the switch, and a
    // screen reader reads the row as one switch.
    Row(
        Modifier
            .fillMaxWidth()
            .toggleable(value = checked, enabled = canTap, role = Role.Switch, onValueChange = onChange),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            label,
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.weight(1f),
        )
        // `onCheckedChange = null`: the row handles the tap.
        Switch(checked = checked, onCheckedChange = null, enabled = canTap)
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
