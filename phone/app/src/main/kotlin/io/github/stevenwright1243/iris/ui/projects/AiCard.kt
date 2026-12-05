package io.github.stevenwright1243.iris.ui.projects

import io.github.stevenwright1243.iris.data.EngineUse
import io.github.stevenwright1243.iris.data.Resources
import java.util.Locale
import kotlin.math.roundToInt

// What the AI row says, worked out from what the PC app reads of the AI
// stack (the user's ask, 2026-12-05): the PC's memory and processor in use,
// each engine running and what it holds, and a warning when two engines
// hold the graphics card at once (what makes renders slow). The words are
// written here, like the view model's messages, so tests can read them.

/** The AI row's words and bars. */
data class AiCard(
    /** "GPU 28/32 GB · RAM 80/94 GB · CPU 35%". */
    val use: String,
    /**
     * [use] at its widest: three digits for each amount of memory and two
     * for the processor ("GPU 888/888 GB · RAM 888/888 GB · CPU 88%"). The
     * row picks the font size at which this fits in one line, so [use] is
     * never cut short and doesn't change size as the numbers do.
     */
    val widestUse: String,
    /** Who holds what, in a line: "ComfyUI rendering · llama.cpp CPU on the CPU, answering". */
    val summary: String,
    /** Two engines holding the GPU at once; null otherwise. */
    val warning: String?,
    /** How full each is, 0 to 1 (null: not known). */
    val gpuFull: Float?,
    val ramFull: Float,
    val cpuFull: Float?,
    /** One line for each engine running. */
    val engines: List<String>,
)

// MiB as whole GB, and as GB with one decimal (1024 MiB to the GB, as
// Windows counts them).
private fun wholeGb(mib: Long) = (mib / 1024.0).roundToInt()

private fun gb(mib: Long) = String.format(Locale.ROOT, "%.1f GB", mib / 1024.0)

// Whether an engine holds the GPU now: it's on the GPU and holds something
// there or is working.
private fun EngineUse.onGpu() = device == "gpu" && (holds != null || doing != null)

// An engine in a short phrase, for the summary.
private fun EngineUse.phrase() =
    when {
        device == "cpu" -> "$name on the CPU" + (doing?.let { ", $it" } ?: "")
        doing != null -> "$name $doing"
        holds != null -> "$name holds $holds"
        else -> "$name idle"
    }

// An engine's line in the dropdown: where it runs, what it's doing and
// holds there, and the RAM it holds.
private fun EngineUse.line(): String {
    val what = listOfNotNull(doing, holds).joinToString(", ").ifEmpty { "idle" }
    return "$name · on the ${device.uppercase(Locale.ROOT)}: $what · ${gb(ramMiB)} RAM"
}

/** The AI row from what the PC app read. */
fun aiCardOf(resources: Resources): AiCard {
    val use =
        listOfNotNull(
            resources.gpu?.let { "GPU ${wholeGb(it.usedMiB)}/${wholeGb(it.totalMiB)} GB" },
            "RAM ${wholeGb(resources.ram.usedMiB)}/${wholeGb(resources.ram.totalMiB)} GB",
            resources.cpuPercent?.let { "CPU $it%" },
        ).joinToString(" · ")
    // The same parts with the widest numbers they're made to fit (8 is as
    // wide as any digit).
    val widestUse =
        listOfNotNull(
            resources.gpu?.let { "GPU 888/888 GB" },
            "RAM 888/888 GB",
            resources.cpuPercent?.let { "CPU 88%" },
        ).joinToString(" · ")
    val sharing = resources.engines.filter { it.onGpu() }.map { it.name }
    return AiCard(
        use = use,
        widestUse = widestUse,
        summary =
            resources.engines
                .joinToString(" · ") { it.phrase() }
                .ifEmpty { "No AI engine running" },
        warning =
            if (sharing.size >= 2) {
                "${sharing.dropLast(1).joinToString(", ")} and ${sharing.last()} both hold the GPU"
            } else {
                null
            },
        gpuFull = resources.gpu?.let { it.usedMiB.toFloat() / it.totalMiB.coerceAtLeast(1) },
        ramFull = resources.ram.usedMiB.toFloat() / resources.ram.totalMiB.coerceAtLeast(1),
        cpuFull = resources.cpuPercent?.let { it / 100f },
        engines = resources.engines.map { it.line() },
    )
}
