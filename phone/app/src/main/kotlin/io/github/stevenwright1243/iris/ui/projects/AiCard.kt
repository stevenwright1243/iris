package io.github.stevenwright1243.iris.ui.projects

import io.github.stevenwright1243.iris.data.EngineUse
import io.github.stevenwright1243.iris.data.HeavyApp
import io.github.stevenwright1243.iris.data.Resources
import java.util.Locale
import kotlin.math.roundToInt

// What the main screen's header and its Resources panel say (once the
// Resources row, and before that the AI row), worked out from what the PC
// app reads (the user's asks, 2026-12-05): the PC's memory and processor in
// use, each engine running and what it holds, a warning when two engines
// hold the graphics card at once (what makes renders slow), and the
// heaviest apps with a Close app button. The words are written here, like
// the view model's messages, so tests can read them.

/** One heavy app's line in the dropdown: its [text], and whether its Close app was [pressed]. */
data class AppLine(
    /** The app's id, as [io.github.stevenwright1243.iris.data.CloseAppCommand] names it. */
    val id: String,
    /** "chrome · 1.3 GB RAM · 0.3 GB GPU". */
    val text: String,
    /** Close app was pressed and the app is still listed: the button reads Force close. */
    val pressed: Boolean,
    /** Chrome's: a OneTab button beside Close app sends every window's tabs to OneTab. */
    val oneTab: Boolean = false,
)

/** The header's Resources words, and its panel's bars. */
data class AiCard(
    /** "GPU 28/32 GB · RAM 80/94 GB · CPU 35%". */
    val use: String,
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
    /** One line for each heavy app, heaviest first. */
    val apps: List<AppLine>,
    val activity: List<String> = emptyList(),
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

// A heavy app's line: its name, the RAM it holds, and the GPU memory when it
// holds any.
private fun HeavyApp.line(): String = "$name · ${gb(ramMiB)} RAM" + (gpuMiB?.let { " · ${gb(it)} GPU" } ?: "")

/**
 * The Resources row from what the PC app read. [pressed] holds the ids of the
 * apps whose Close app was pressed and which are still listed.
 */
fun aiCardOf(
    resources: Resources,
    pressed: Set<String> = emptySet(),
): AiCard {
    val use =
        listOfNotNull(
            resources.gpu?.let { "GPU ${wholeGb(it.usedMiB)}/${wholeGb(it.totalMiB)} GB" },
            "RAM ${wholeGb(resources.ram.usedMiB)}/${wholeGb(resources.ram.totalMiB)} GB",
            resources.cpuPercent?.let { "CPU $it%" },
        ).joinToString(" · ")
    val sharing = resources.engines.filter { it.onGpu() }.map { it.name }
    return AiCard(
        use = use,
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
        activity =
            buildList {
                resources.activity?.let { activity ->
                    if (activity.unavailable) {
                        add("Reservations unavailable.")
                    } else if (activity.jobs.isEmpty()) {
                        add("No cooperating jobs reserved.")
                    }
                    activity.jobs.forEach { job ->
                        val device = job.gpu?.let { "GPU $it" } ?: "CPU"
                        add(
                            "${job.project} · ${job.owner} · ${job.workload} on ${job.engine} · $device · ${gb(
                                job.ramMiB,
                            )} RAM reserved",
                        )
                    }
                    activity.conflict?.let { add("Recent conflict · $it") }
                    activity.reported?.let { add("Recent response · $it") }
                    add("Games and other unregistered jobs can still use memory.")
                }
            },
        apps = resources.apps.map { AppLine(it.id, it.line(), it.id in pressed, it.oneTab) },
    )
}
