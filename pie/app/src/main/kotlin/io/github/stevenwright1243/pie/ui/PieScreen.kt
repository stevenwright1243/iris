package io.github.stevenwright1243.pie.ui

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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.pie.PieApp
import io.github.stevenwright1243.pie.PieService
import io.github.stevenwright1243.pie.R
import io.github.stevenwright1243.pie.data.DictationStyle
import io.github.stevenwright1243.pie.data.PhoneLog
import io.github.stevenwright1243.pie.data.SpeechModel
import io.github.stevenwright1243.pie.data.wordsFromLines
import io.github.stevenwright1243.pie.dictation.SAMPLE_RATE
import io.github.stevenwright1243.pie.speech.ModelState
import io.github.stevenwright1243.pie.speech.ModelStore
import io.github.stevenwright1243.pie.speech.NativeSpeechEngine
import io.github.stevenwright1243.pie.speech.pcmToFloats
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import kotlin.math.roundToInt

// The one screen: its settings are read from, and saved to, the app's own
// stores (PieApp), so there's no ViewModel between.
@Composable
fun PieScreen() {
    val context = LocalContext.current
    val app = context.applicationContext as PieApp
    val dictation = app.dictationSetting
    val scope = rememberCoroutineScope()

    val on by dictation.on.collectAsStateWithLifecycle(initialValue = false)
    val ignorePlaying by dictation.ignorePlaying.collectAsStateWithLifecycle(initialValue = true)
    val words by dictation.words.collectAsStateWithLifecycle(initialValue = emptyList())
    val style by dictation.style.collectAsStateWithLifecycle(initialValue = DictationStyle.Formal)
    val model by dictation.model.collectAsStateWithLifecycle(initialValue = SpeechModel.Nano)
    val serviceOn = rememberServiceOn(context)

    // The mic's permission, which Android asks the user for the first time
    // dictation is turned on.
    var micRefused by remember { mutableStateOf(false) }
    val askForMic =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            micRefused = !granted
            if (granted) scope.launch { dictation.save(true) }
        }
    val onDictationChange = { turnOn: Boolean ->
        val mayUseMic =
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        if (turnOn && !mayUseMic) {
            askForMic.launch(Manifest.permission.RECORD_AUDIO)
        } else {
            micRefused = false
            scope.launch { dictation.save(turnOn) }
        }
        // `Unit`: the branches' own answers differ; nobody wants either.
        Unit
    }

    Scaffold { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .safeDrawingPadding()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(stringResource(R.string.app_name), style = MaterialTheme.typography.headlineMedium)
            SpeechModelSection(
                picked = model,
                onPick = { scope.launch { dictation.saveModel(it) } },
                store = app.modelStore,
            )
            SpeedTestSection(app.engine)
            HorizontalDivider()
            DictationSection(
                on = on,
                onChange = onDictationChange,
                micRefused = micRefused,
                serviceOn = serviceOn,
                onOpenService = { openServiceSettings(context) },
                ignorePlaying = ignorePlaying,
                onIgnorePlayingChange = { scope.launch { dictation.saveIgnorePlaying(it) } },
                style = style,
                onStyle = { scope.launch { dictation.saveStyle(it) } },
                words = words,
                onWords = { scope.launch { dictation.saveWords(wordsFromLines(it)) } },
            )
            HorizontalDivider()
            Text(stringResource(R.string.iris_note_heading), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.iris_note), style = MaterialTheme.typography.bodyMedium)
        }
    }
}

// Whether Pie's accessibility service is switched on in Android's settings:
// it's among the enabled ones in the system's list. The user switches it
// there, so it's looked at again each time they come back to this screen.
@Composable
private fun rememberServiceOn(context: Context): Boolean {
    var on by remember { mutableStateOf(serviceIsOn(context)) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val watcher =
            LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_RESUME) on = serviceIsOn(context)
            }
        lifecycle.addObserver(watcher)
        onDispose { lifecycle.removeObserver(watcher) }
    }
    return on
}

private fun serviceIsOn(context: Context): Boolean {
    val mine = ComponentName(context, PieService::class.java)
    val enabled =
        Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
            ?: return false
    // The list is `package/Class` entries separated by colons.
    return enabled.split(':').any { ComponentName.unflattenFromString(it) == mine }
}

// Android's page for Pie's accessibility service, else the list of them
// all. The page's own action isn't in the public SDK (Settings has it from
// Android 12, and may refuse it), so it's named here and only tried.
private const val ACCESSIBILITY_DETAILS = "android.settings.ACCESSIBILITY_DETAILS_SETTINGS"

private fun openServiceSettings(context: Context) {
    val own =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Intent(ACCESSIBILITY_DETAILS)
                .putExtra(
                    Intent.EXTRA_COMPONENT_NAME,
                    ComponentName(context, PieService::class.java).flattenToString(),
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

@Composable
private fun SectionHeading(text: String) = Text(text, style = MaterialTheme.typography.titleLarge)

@Composable
private fun SwitchRow(
    label: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

// The model to listen with (a tap picks one), and how it stands on the phone:
// its download, or its removal.
@Composable
private fun SpeechModelSection(
    picked: SpeechModel,
    onPick: (SpeechModel) -> Unit,
    store: ModelStore,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionHeading(stringResource(R.string.model_heading))
        Text(stringResource(R.string.model_help), style = MaterialTheme.typography.bodySmall)
        // `selectableGroup`: a screen reader reads them as one choice of two.
        Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (model in SpeechModel.entries) {
                ModelCard(model, model == picked, store) { onPick(model) }
            }
        }
    }
}

@Composable
private fun ModelCard(
    model: SpeechModel,
    picked: Boolean,
    store: ModelStore,
    onPick: () -> Unit,
) {
    val state by store.state(model).collectAsStateWithLifecycle()
    val colors = MaterialTheme.colorScheme
    OutlinedCard(
        border = BorderStroke(if (picked) 2.dp else 1.dp, if (picked) colors.primary else colors.outlineVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                Modifier.selectable(selected = picked, role = Role.RadioButton, onClick = onPick),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    stringResource(
                        when (model) {
                            SpeechModel.Nano -> R.string.model_nano
                            SpeechModel.NanoQ8 -> R.string.model_nano_q8
                            SpeechModel.Full -> R.string.model_full
                        },
                    ),
                    Modifier.weight(1f),
                    style = MaterialTheme.typography.titleMedium,
                )
                // `onClick = null`: the whole row handles the tap.
                RadioButton(selected = picked, onClick = null)
            }
            when (val now = state) {
                ModelState.NotThere -> {
                    Text(stringResource(R.string.model_not_there), style = MaterialTheme.typography.bodyMedium)
                    Button(onClick = { store.download(model) }) { Text(stringResource(R.string.model_download)) }
                }

                is ModelState.Downloading -> {
                    Text(
                        stringResource(R.string.model_downloading, (now.fraction * 100).roundToInt()),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    LinearProgressIndicator(progress = { now.fraction }, modifier = Modifier.fillMaxWidth())
                    OutlinedButton(onClick = { store.cancel(model) }) { Text(stringResource(R.string.model_stop)) }
                }

                ModelState.Checking -> {
                    Text(stringResource(R.string.model_checking), style = MaterialTheme.typography.bodyMedium)
                    LinearProgressIndicator(Modifier.fillMaxWidth())
                }

                is ModelState.Ready -> {
                    Text(stringResource(R.string.model_ready), style = MaterialTheme.typography.bodyMedium)
                    OutlinedButton(onClick = { store.delete(model) }) { Text(stringResource(R.string.model_delete)) }
                }

                is ModelState.Failed -> {
                    Text(
                        stringResource(R.string.model_failed, now.message),
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.error,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { store.download(model) }) { Text(stringResource(R.string.model_download)) }
                        OutlinedButton(onClick = { store.delete(model) }) {
                            Text(stringResource(R.string.model_delete))
                        }
                    }
                }
            }
        }
    }
}

// The speed test: the recorded speech in the app's assets (16.5 s of one of
// Windows' voices) heard with the picked model, timed, and what was heard.
// The answer is kept while the screen is (`remember`), not saved.
@Composable
private fun SpeedTestSection(engine: NativeSpeechEngine) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var running by remember { mutableStateOf(false) }
    var answer by remember { mutableStateOf<String?>(null) }
    var heard by remember { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf(false) }
    val resultFormat = stringResource(R.string.speed_result)
    val failedFormat = stringResource(R.string.speed_failed)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.speed_heading), style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.speed_help), style = MaterialTheme.typography.bodySmall)
        Button(
            enabled = !running,
            onClick = {
                running = true
                scope.launch {
                    try {
                        val samples =
                            withContext(Dispatchers.IO) {
                                context.assets.open("speed-test.pcm").use { pcmToFloats(it.readBytes()) }
                            }
                        val timing = engine.timed(samples)
                        answer =
                            String.format(
                                Locale.ROOT,
                                resultFormat,
                                timing.loadMs / 1000.0,
                                samples.size / SAMPLE_RATE.toDouble(),
                                timing.hearMs / 1000.0,
                                timing.threads,
                            )
                        heard = timing.text
                        failed = false
                        PhoneLog.say("speed", "$answer $heard")
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (failure: Exception) {
                        answer = String.format(Locale.ROOT, failedFormat, failure.message ?: failure.toString())
                        heard = null
                        failed = true
                    } catch (broken: LinkageError) {
                        // The engine's native library wouldn't load.
                        answer = String.format(Locale.ROOT, failedFormat, broken.toString())
                        heard = null
                        failed = true
                    } finally {
                        running = false
                    }
                }
            },
        ) { Text(stringResource(if (running) R.string.speed_running else R.string.speed_run)) }
        answer?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodyMedium,
                color = if (failed) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
            )
        }
        heard?.let { Text("“$it”", style = MaterialTheme.typography.bodyMedium) }
    }
}

// Dictation: the switch for its floating button; the way to Pie's
// accessibility service while that's off, as the button is the service's;
// whether the mic leaves out what the phone's playing; the style dictations
// are written in; and the words to get right, one a line.
@Composable
private fun DictationSection(
    on: Boolean,
    onChange: (Boolean) -> Unit,
    micRefused: Boolean,
    serviceOn: Boolean,
    onOpenService: () -> Unit,
    ignorePlaying: Boolean,
    onIgnorePlayingChange: (Boolean) -> Unit,
    style: DictationStyle,
    onStyle: (DictationStyle) -> Unit,
    words: List<String>,
    onWords: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionHeading(stringResource(R.string.dictation_heading))
        SwitchRow(stringResource(R.string.dictation_switch), on, onChange)
        Text(stringResource(R.string.dictation_help), style = MaterialTheme.typography.bodySmall)
        if (micRefused) {
            Text(
                stringResource(R.string.dictation_mic_refused),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
            )
        }
        if (on && !serviceOn) {
            Text(
                stringResource(R.string.dictation_service_off),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
            )
            OutlinedButton(onClick = onOpenService) { Text(stringResource(R.string.dictation_open_service)) }
        }
        SwitchRow(stringResource(R.string.dictation_ignore_playing), ignorePlaying, onIgnorePlayingChange)
        Text(stringResource(R.string.dictation_ignore_playing_help), style = MaterialTheme.typography.bodySmall)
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
