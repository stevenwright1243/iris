package io.github.stevenwright1243.iris.ui.agents

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RadioButton
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.AgentAnswer
import io.github.stevenwright1243.iris.data.AgentCommand
import io.github.stevenwright1243.iris.data.AgentEngine
import io.github.stevenwright1243.iris.data.AgentProfile
import io.github.stevenwright1243.iris.data.AgentSettings
import io.github.stevenwright1243.iris.data.GetAgentSettings
import io.github.stevenwright1243.iris.data.LocalModel
import io.github.stevenwright1243.iris.data.SetAgent
import io.github.stevenwright1243.iris.irisApp
import kotlinx.coroutines.launch

// Both entry points use the screen's existing connection. Only the fact
// that the sheet is open survives rotation. Never restore or replay a write.
@Composable
internal fun rememberAgentPicker(connected: Boolean): () -> Unit {
    var open by rememberSaveable { mutableStateOf(false) }
    if (open) AgentPicker(connected, irisApp().pcLink::agents) { open = false }
    return { open = true }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AgentPicker(
    connected: Boolean,
    request: suspend (AgentCommand) -> AgentAnswer,
    close: () -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = close,
        sheetState = rememberBottomSheetState(SheetValue.Hidden, setOf(SheetValue.Hidden, SheetValue.Expanded)),
    ) {
        // A disconnect cancels pending UI work and drops the old revision.
        // On reconnect only a read runs, even after an interrupted save.
        key(connected) {
            if (connected) {
                ConnectedPicker(request, close)
            } else {
                Column(Modifier.padding(20.dp)) {
                    Heading(stringResource(R.string.agent_settings), close)
                    Text("PC offline. Reconnect to check the saved choices. No changes will be queued.")
                }
            }
        }
    }
}

@Composable
private fun ConnectedPicker(
    request: suspend (AgentCommand) -> AgentAnswer,
    close: () -> Unit,
) {
    var answer by remember { mutableStateOf<AgentAnswer?>(null) }
    var editing by remember { mutableStateOf<String?>(null) }
    var updated by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { answer = request(GetAgentSettings) }

    fun submit(command: AgentCommand) {
        if (answer == null) return
        answer = null
        editing = null
        updated = null
        scope.launch {
            val result = request(command)
            if (command is SetAgent && result is AgentAnswer.Loaded) updated = nameOf(command.role)
            answer = result
        }
    }

    val role = editing
    key(role, answer) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(
                    rememberScrollState(),
                ).padding(start = 20.dp, end = 20.dp, bottom = 18.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (role == null) {
                Heading(stringResource(R.string.agent_settings), close)
            } else {
                Heading(nameOf(role), { editing = null }, back = true)
            }
            Text("Global defaults · Future runs only", color = MaterialTheme.colorScheme.primary)
            when (val result = answer) {
                null -> {
                    CircularProgressIndicator()
                }

                is AgentAnswer.Failed -> {
                    Text(result.message, color = MaterialTheme.colorScheme.error)
                    Button(onClick = { submit(GetAgentSettings) }) { Text("Refresh") }
                }

                is AgentAnswer.Loaded -> {
                    if (role == null) {
                        updated?.let { Text("$it updated for future runs.") }
                        Categories(result.settings) { editing = it }
                        TextButton(onClick = { submit(GetAgentSettings) }) { Text("Refresh") }
                    } else {
                        Choices(result.settings, role, { editing = null }, ::submit)
                    }
                }
            }
        }
    }
}

@Composable
private fun Heading(
    title: String,
    onClick: () -> Unit,
    back: Boolean = false,
) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
        if (back) {
            TextButton(onClick = onClick) { Text(stringResource(R.string.back)) }
        } else {
            IconButton(onClick = onClick) {
                Icon(painterResource(R.drawable.ic_close), stringResource(R.string.close))
            }
        }
    }
}

private fun nameOf(role: String) =
    when (role) {
        "reasoner" -> "Reasoner"
        "worker" -> "Worker"
        else -> "Local AI"
    }

private fun AgentProfile.label() =
    when {
        inherit -> "Follow parent thread"
        provider == "codex" && model == "gpt-6.3-astra" -> "Codex · GPT-6.3 Astra"
        else -> "$provider · $model"
    }

private fun AgentProfile.effortLabel() = if (inherit) "Inherit" else effort.replaceFirstChar { it.uppercase() }

private fun AgentEngine.summary(): String {
    val label = if (engine == "basalt") "Basalt" else engine
    val state =
        when (status) {
            "online" -> "Online"
            "unreachable" -> "Unreachable"
            else -> "Inventory unavailable"
        }
    return "$label · ${device.uppercase()} · $state"
}

private fun LocalModel?.label() = this?.let { "$engine · $model" } ?: "No model selected"

@Composable
private fun Categories(
    settings: AgentSettings,
    edit: (String) -> Unit,
) {
    Detail("Running agents and project overrides stay as they are.")
    Category(R.drawable.ic_agent_reasoner, "Reasoner", settings.reasoner.label(), settings.reasoner.effortLabel()) {
        edit("reasoner")
    }
    Category(R.drawable.ic_agent_worker, "Worker", settings.worker.label(), settings.worker.effortLabel()) {
        edit("worker")
    }
    Category(R.drawable.ic_agent_tools, "Tools", "Deterministic scripts, such as Python", "No AI")
    Category(
        R.drawable.ic_agent_local,
        "Local AI",
        "By request only · ${settings.local.label()}",
        if (settings.local == null) "Choose" else "Edit",
    ) {
        edit("local-ai")
    }
    if (settings.catalogUnavailable) Detail("Local model catalog unavailable.")
    settings.engines.forEach { engine ->
        val loaded = engine.models.filter { it.state == "loaded" }.joinToString { it.id }
        Detail(engine.summary() + if (loaded.isEmpty()) "" else " · $loaded loaded")
    }
}

@Composable
private fun Detail(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun Category(
    icon: Int,
    title: String,
    detail: String,
    value: String,
    onClick: (() -> Unit)? = null,
) {
    HorizontalDivider()
    val tap = if (onClick == null) Modifier else Modifier.clickable(role = Role.Button, onClick = onClick)
    Row(
        tap.fillMaxWidth().padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(painterResource(icon), contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Detail(detail)
        }
        if (onClick == null) {
            Detail(value)
        } else {
            Surface(
                shape = MaterialTheme.shapes.extraLarge,
                color = MaterialTheme.colorScheme.primary.copy(alpha = 0.14f),
                contentColor = MaterialTheme.colorScheme.primary,
            ) {
                Row(
                    Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(value, style = MaterialTheme.typography.labelLarge)
                    Icon(painterResource(R.drawable.ic_expand_more), null)
                }
            }
        }
    }
}

@Composable
private fun Choices(
    settings: AgentSettings,
    role: String,
    cancel: () -> Unit,
    apply: (SetAgent) -> Unit,
) {
    var draft by remember { mutableStateOf<SetAgent?>(null) }
    val local = role == "local-ai"
    val profile = if (role == "reasoner") settings.reasoner else settings.worker
    val current =
        if (local) {
            settings.local.label()
        } else if (profile.inherit) {
            profile.label()
        } else {
            "${profile.label()} · ${profile.effortLabel()}"
        }
    Detail(
        if (local) {
            "Only for explicit Local AI requests. Selecting a model never starts an engine or loads a model."
        } else {
            "Choose the model and reasoning effort for this role."
        },
    )
    Detail("Current · $current")
    Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (local) {
            if (settings.catalogUnavailable || settings.engines.isEmpty()) Detail("No engine inventory is available.")
            settings.engines.forEach { engine ->
                if (engine.models.isEmpty()) Detail(engine.summary() + " · No models listed")
                engine.models.forEach { model ->
                    val pair = LocalModel(engine.engine, model.id)
                    val option = SetAgent(settings.revision, role, "select", pair.engine, pair.model)
                    val same = pair == settings.local
                    Option(
                        engine.summary(),
                        model.id + (model.state?.let { " · $it" } ?: ""),
                        if (draft == null) same else draft == option,
                        enabled = engine.status == "online",
                    ) { draft = if (same) null else option }
                }
            }
            if (settings.local != null) {
                Option("Clear selection", "Leave Local AI unassigned", draft?.choice == "unselect") {
                    draft = SetAgent(settings.revision, role, "unselect")
                }
            }
        } else {
            listOf("high", "low", "inherit").forEach { choice ->
                val inherit = choice == "inherit"
                val same =
                    if (inherit) {
                        profile.inherit
                    } else {
                        profile ==
                            AgentProfile(false, "codex", "gpt-6.3-astra", choice)
                    }
                Option(
                    if (inherit) "Follow parent thread" else "Codex · GPT-6.3 Astra",
                    if (inherit) {
                        "Use its provider, model and effort"
                    } else {
                        choice.replaceFirstChar { it.uppercase() } +
                            " effort"
                    },
                    draft?.let { it.choice == choice } ?: same,
                ) { draft = if (same) null else SetAgent(settings.revision, role, choice) }
            }
        }
    }
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        TextButton(onClick = cancel) { Text(stringResource(R.string.cancel)) }
        Button(enabled = draft != null, onClick = { draft?.let(apply) }) { Text("Apply globally") }
    }
}

@Composable
private fun Option(
    title: String,
    detail: String,
    selected: Boolean,
    enabled: Boolean = true,
    choose: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = if (selected) colors.primary.copy(alpha = 0.14f) else colors.surfaceContainerHigh,
        border = if (selected) androidx.compose.foundation.BorderStroke(1.dp, colors.primary) else null,
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .selectable(selected, enabled = enabled, role = Role.RadioButton, onClick = choose)
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            RadioButton(selected, onClick = null, enabled = enabled)
            Column {
                Text(title, style = MaterialTheme.typography.titleSmall)
                Detail(detail)
            }
        }
    }
}
