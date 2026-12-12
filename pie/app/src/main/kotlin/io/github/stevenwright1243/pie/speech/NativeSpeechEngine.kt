package io.github.stevenwright1243.pie.speech

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File

// The model is let go after this long with nothing dictated, as on the PC:
// it holds hundreds of megabytes meanwhile.
private const val IDLE_MS = 10 * 60_000L

// The most threads the engine gets. A thread on a slow core holds the rest up
// at each step, and more than four fast ones helped little in Offline Voice
// Input's measurements; worth measuring on the S24 (the speed test).
private const val MOST_THREADS = 4

// A core counts as fast when it runs at least this share of the fastest's
// top speed. The S24's Snapdragon 8 Gen 3 has one core at 3.4 GHz, five at
// 2.9 to 3.2 and two slow ones at 2.3.
private const val FAST_SHARE = 0.7

/**
 * The speech engine on the phone: transcribe.cpp ([NativeSpeech]) on the
 * processor, with the model [modelFile] gives (it throws, in words for the
 * user, if there's none). The model is loaded when the user begins to speak
 * ([warm]), kept while they dictate, and let go after [idleMs] of nothing.
 * One thing at a time: the engine's session takes one piece of speech at
 * once.
 */
class NativeSpeechEngine(
    private val scope: CoroutineScope,
    private val modelFile: suspend () -> File,
    private val idleMs: Long = IDLE_MS,
) : SpeechEngine {
    private val lock = Mutex()

    // The open session's handle (0: none), and which file it was loaded from.
    private var session = 0L
    private var loadedFrom: File? = null
    private var idle: Job? = null

    override fun warm() {
        scope.launch(Dispatchers.Default) {
            // A model that won't load is said when the user's speech is heard.
            runCatching { lock.withLock { ready() } }
        }
    }

    override suspend fun hear(samples: FloatArray): String =
        withContext(Dispatchers.Default) {
            lock.withLock {
                val handle = ready()
                try {
                    NativeSpeech.run(handle, samples).toString(Charsets.UTF_8).trim()
                } finally {
                    letGoLater()
                }
            }
        }

    /** The speed test: hears [samples] as a dictation would, timing the loading (0 if it was loaded) and the hearing. */
    suspend fun timed(samples: FloatArray): Timing =
        withContext(Dispatchers.Default) {
            lock.withLock {
                val loadsBefore = loads
                val handle = ready()
                val loadMs = if (loads != loadsBefore) lastLoadMs else 0L
                val started = System.nanoTime()
                try {
                    val text = NativeSpeech.run(handle, samples).toString(Charsets.UTF_8).trim()
                    Timing(loadMs, (System.nanoTime() - started) / 1_000_000, threadCount(), text)
                } finally {
                    letGoLater()
                }
            }
        }

    // How many times a model has been loaded, and how long the last took.
    private var loads = 0
    private var lastLoadMs = 0L

    // The session, loaded if need be; under [lock].
    private suspend fun ready(): Long {
        val file = modelFile()
        if (session != 0L && loadedFrom == file) return session
        unload()
        val started = System.nanoTime()
        session = NativeSpeech.open(file.absolutePath, threadCount())
        lastLoadMs = (System.nanoTime() - started) / 1_000_000
        loads++
        loadedFrom = file
        letGoLater()
        return session
    }

    private fun letGoLater() {
        idle?.cancel()
        idle =
            scope.launch {
                delay(idleMs)
                lock.withLock { unload() }
            }
    }

    private fun unload() {
        if (session != 0L) NativeSpeech.close(session)
        session = 0L
        loadedFrom = null
    }

    override fun close() {
        idle?.cancel()
        scope.launch { lock.withLock { unload() } }
    }
}

/** What the speed test found: milliseconds to load the model (0: it was loaded) and to hear the speech, with how many threads, and what was heard. */
data class Timing(
    val loadMs: Long,
    val hearMs: Long,
    val threads: Int,
    val text: String,
)

/** How many threads the engine gets on this phone: one per fast core, at most [MOST_THREADS]. */
fun threadCount(): Int = fastCores(coreSpeeds())

/** How many of the cores, given each one's top speed, are fast ones, from 1 to [MOST_THREADS]. */
fun fastCores(topSpeeds: List<Long>): Int {
    val fastest = topSpeeds.maxOrNull() ?: return MOST_THREADS
    return topSpeeds.count { it >= fastest * FAST_SHARE }.coerceIn(1, MOST_THREADS)
}

// Each core's top speed, in kHz, as Linux reports it; the cores it won't
// say are left out.
private fun coreSpeeds(): List<Long> =
    (0 until Runtime.getRuntime().availableProcessors()).mapNotNull { core ->
        runCatching {
            File("/sys/devices/system/cpu/cpu$core/cpufreq/cpuinfo_max_freq").readText().trim().toLong()
        }.getOrNull()
    }
