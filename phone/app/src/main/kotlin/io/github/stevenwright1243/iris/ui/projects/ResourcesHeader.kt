package io.github.stevenwright1243.iris.ui.projects

import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.EngineUse
import io.github.stevenwright1243.iris.data.HeavyApp
import io.github.stevenwright1243.iris.data.MemoryAmount
import io.github.stevenwright1243.iris.data.Resources
import io.github.stevenwright1243.iris.ui.theme.IrisTheme
import kotlin.math.roundToInt

// What the PC holds in use, in the main screen's header (the user's ask,
// 2026-12-12; before, a Resources row of its own at the top of the list, and
// before that the AI row: the name AiCard stays). Iris's icon, then who
// holds what, and under it the GPU, RAM and CPU in use (or a warning when two
// engines share the GPU). Tapped, a panel opens under the header: a bar for each, a line
// per engine, and a line per heavy app with a Close app button. Stop AI is in
// the shortcut grid.

// The panel: a deep blue-grey, as the Resources row was.
private val PANEL = Color(0xFF141B26)

/**
 * The header's title: Iris's icon and, beside it, [card]'s two lines (Iris's
 * name while there's no card, as before connecting). A tap on either runs
 * [onToggle], which opens or closes the panel; [open] says which, for
 * TalkBack.
 */
@Composable
internal fun ResourcesHeader(
    card: AiCard?,
    open: Boolean,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
) {
    // Only tappable while there's something to open.
    val tap =
        if (card == null) {
            Modifier
        } else {
            Modifier.clickable(
                onClickLabel = stringResource(if (open) R.string.ai_close else R.string.ai_open),
                onClick = onToggle,
            )
        }
    Row(
        modifier.then(tap).padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Image(
            painterResource(R.drawable.iris_icon),
            contentDescription = stringResource(R.string.app_name),
            modifier = Modifier.size(40.dp).clip(RoundedCornerShape(10.dp)),
        )
        if (card == null) {
            Text(stringResource(R.string.app_name), style = MaterialTheme.typography.titleLarge)
        } else {
            Column {
                // The first line: how the PC stands, who holds what (the
                // user's ask, 2026-12-12: before, it was the second line).
                Text(
                    card.summary,
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                // Under it: what's in use, or a warning in its place, in the
                // error colour.
                Text(
                    card.warning ?: card.use,
                    style = MaterialTheme.typography.bodyMedium,
                    color =
                        if (card.warning != null) {
                            MaterialTheme.colorScheme.error
                        } else {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        },
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/**
 * The panel under the header, open: [card]'s bars, engines and heavy apps,
 * each app with its Close app button ([onCloseApp]), and Chrome with OneTab
 * ([onOneTab]). With many apps it scrolls, so the list under it keeps some
 * room.
 */
@Composable
internal fun ResourcesPanel(
    card: AiCard,
    onCloseApp: (appId: String) -> Unit,
    modifier: Modifier = Modifier,
    onOneTab: () -> Unit = {},
) {
    // The app's dark colours inside, whatever the phone's theme, as it's
    // always on a dark panel.
    IrisTheme(darkTheme = true) {
        Surface(shape = RoundedCornerShape(16.dp), color = PANEL, modifier = modifier.fillMaxWidth()) {
            Column(
                Modifier
                    .heightIn(max = 440.dp)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                // A warning took the header's first line, so what's in use
                // is said here.
                if (card.warning != null) {
                    Text(card.use, style = MaterialTheme.typography.bodyMedium, color = Color.White)
                }
                // `?.let`: a bar only when the PC could say (`it` is the value).
                card.gpuFull?.let { UseBar(stringResource(R.string.ai_gpu), it) }
                UseBar(stringResource(R.string.ai_ram), card.ramFull)
                card.cpuFull?.let { UseBar(stringResource(R.string.ai_cpu), it) }
                card.engines.forEach {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.85f))
                }
                if (card.activity.isNotEmpty()) {
                    Text("Activity", style = MaterialTheme.typography.titleSmall)
                    card.activity.forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
                }
                card.apps.forEach { AppRow(it, onCloseApp, onOneTab) }
            }
        }
    }
}

// One heavy app: its line of text, and its button. Once pressed, the button
// says "Force close" (the words change, never the colour alone). Chrome's
// has OneTab before it.
@Composable
private fun AppRow(
    app: AppLine,
    onCloseApp: (appId: String) -> Unit,
    onOneTab: () -> Unit,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            app.text,
            Modifier.weight(1f),
            style = MaterialTheme.typography.bodySmall,
            color = Color.White.copy(alpha = 0.85f),
        )
        if (app.oneTab) {
            OutlinedButton(onClick = onOneTab) {
                Text(stringResource(R.string.ai_one_tab))
            }
        }
        OutlinedButton(onClick = { onCloseApp(app.id) }) {
            Text(stringResource(if (app.pressed) R.string.ai_force_close else R.string.ai_close_app))
        }
    }
}

// One bar: what it measures, a line that fills, and how full in words.
// Nearly full (what slows renders) it turns red and says so, never by
// colour alone.
@Composable
private fun UseBar(
    label: String,
    full: Float,
) {
    val nearlyFull = full > NEARLY_FULL
    val percent = (full.coerceIn(0f, 1f) * 100).roundToInt()
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(label, Modifier.width(40.dp), style = MaterialTheme.typography.labelMedium, color = Color.White)
        LinearProgressIndicator(
            progress = { full.coerceIn(0f, 1f) },
            modifier = Modifier.weight(1f),
            color = if (nearlyFull) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
        )
        Text(
            if (nearlyFull) stringResource(R.string.ai_nearly_full, percent) else "$percent%",
            style = MaterialTheme.typography.labelMedium,
            color = if (nearlyFull) MaterialTheme.colorScheme.error else Color.White,
        )
    }
}

// Past this much, a bar counts as nearly full.
private const val NEARLY_FULL = 0.9f

private val PREVIEW_CARD =
    Resources(
        gpu = MemoryAmount(28_672, 32_768),
        ram = MemoryAmount(81_920, 96_256),
        cpuPercent = 35,
        engines =
            listOf(
                EngineUse("llama-cpu", "llama.cpp CPU", "cpu", 50_483, doing = "answering"),
                EngineUse("comfyui", "ComfyUI", "gpu", 4000, doing = "rendering", holds = "models, 17.2 GB"),
            ),
        apps =
            listOf(
                HeavyApp("chrome", "chrome", 6758, oneTab = true),
                HeavyApp("llama", "llama.cpp CPU", 50_000),
            ),
    )

@Preview(showBackground = true)
@Composable
fun ResourcesHeaderPreview() {
    IrisTheme {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ResourcesHeader(aiCardOf(PREVIEW_CARD), open = true, onToggle = {})
            ResourcesPanel(aiCardOf(PREVIEW_CARD), onCloseApp = {})
        }
    }
}
