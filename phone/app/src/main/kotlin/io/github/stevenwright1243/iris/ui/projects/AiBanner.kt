package io.github.stevenwright1243.iris.ui.projects

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.EngineUse
import io.github.stevenwright1243.iris.data.HeavyApp
import io.github.stevenwright1243.iris.data.MemoryAmount
import io.github.stevenwright1243.iris.data.Resources
import io.github.stevenwright1243.iris.ui.theme.IrisTheme
import kotlin.math.roundToInt

// The Resources row (once the AI row; the names AiBanner and AiCard stay),
// the first on the main screen (the user's asks, 2026-12-05): what the PC
// holds in use, read every few seconds while connected. Under its title, the
// GPU, RAM and CPU in use, then who holds what (or a warning when two
// engines share the GPU). Tapped, it opens into a bar for each, a line per
// engine, and a line per heavy app with a Close app button. Stop AI is in
// the shortcut grid.

// The band: a deep blue-grey, to go with the chip's blue.
private val AI_BAND = Color(0xFF141B26)

@Composable
internal fun AiBanner(
    card: AiCard,
    onCloseApp: (appId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    // Open or closed, kept across rotations (`rememberSaveable`).
    var open by rememberSaveable { mutableStateOf(false) }
    val chip = painterResource(R.drawable.ai_stack_icon)
    // What's in use, in the usual size and one line that runs on to the
    // right when it's long (`runsOn`); a warning takes its place as it is.
    val first = card.warning?.let { BannerLine(it) } ?: BannerLine(card.use, runsOn = true)
    BannerRow(
        icon = chip,
        title = stringResource(R.string.ai_title),
        lines = listOf(first, BannerLine(card.summary)),
        // The chip again, big and faint, on the right.
        art = BannerArt(chip, 150.dp, 150.dp, past = 30.dp, alpha = 0.35f, solidFrom = 0.6f),
        modifier = modifier,
        band = AI_BAND,
        subtitleWarns = card.warning != null,
        expanded = open,
        onClick = { open = !open },
        clickLabel = stringResource(if (open) R.string.ai_close else R.string.ai_open),
    ) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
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
            card.apps.forEach { AppRow(it, onCloseApp) }
        }
    }
}

// One heavy app: its line of text, and its button. Once pressed, the button
// says "Force close" (the words change, never the colour alone).
@Composable
private fun AppRow(
    app: AppLine,
    onCloseApp: (appId: String) -> Unit,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            app.text,
            Modifier.weight(1f),
            style = MaterialTheme.typography.bodySmall,
            color = Color.White.copy(alpha = 0.85f),
        )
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

@Preview(showBackground = true)
@Composable
fun AiBannerPreview() {
    IrisTheme {
        AiBanner(
            aiCardOf(
                Resources(
                    gpu = MemoryAmount(28_672, 32_768),
                    ram = MemoryAmount(81_920, 96_256),
                    cpuPercent = 35,
                    engines =
                        listOf(
                            EngineUse("llama-cpu", "llama.cpp CPU", "cpu", 50_483, doing = "answering"),
                            EngineUse(
                                "comfyui",
                                "ComfyUI",
                                "gpu",
                                4000,
                                doing = "rendering",
                                holds = "models, 17.2 GB",
                            ),
                        ),
                    apps =
                        listOf(
                            HeavyApp("chrome", "chrome", 1331, gpuMiB = 307),
                            HeavyApp("llama", "llama.cpp CPU", 50_000),
                        ),
                ),
            ),
            onCloseApp = {},
            modifier = Modifier.padding(12.dp),
        )
    }
}
