package io.github.stevenwright1243.iris.dictation

import io.github.stevenwright1243.iris.data.DictationAnswer
import io.github.stevenwright1243.iris.data.DictationFailed
import io.github.stevenwright1243.iris.data.DictationText
import io.github.stevenwright1243.iris.data.DictationTransport
import io.github.stevenwright1243.iris.data.PhoneLog
import io.github.stevenwright1243.iris.data.decodeDictationAnswer
import io.github.stevenwright1243.iris.data.withPort
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ReceiveChannel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.CoroutineContext
import kotlin.math.roundToInt

// The mic goes on this long after the user finishes, so a last word still
// being said isn't cut off.
private const val LINGER_MS = 300L

// One dictation ends by itself after this long.
private const val LONGEST_MS = 5 * 60_000L

// How long the PC has to answer once the user has finished.
private const val ANSWER_MS = 60_000L

// How long a short message stays on the button.
private const val SAYS_MS = 2500L

// Less speech than this is a slip of the finger: 0.3 s.
private const val LEAST_BYTES = (0.3 * SAMPLE_RATE * 2).toInt()

// The most pieces of sound (a 25th of a second each) waiting for the bars,
// how many go to each number in the log, and the most numbers there.
private const val FOR_BARS = 8
private const val BARS_LOG_PIECES = 6
private const val BARS_LOG_MOST = 160

/** The phone's mic. */
fun interface SpeechSource {
    /**
     * Records until cancelled, handing out each piece as it's heard (from
     * any thread): 16-bit numbers, one channel, [SAMPLE_RATE] a second.
     * Throws if the mic can't be had.
     */
    suspend fun record(onPiece: (ByteArray) -> Unit)
}

/** Something short the button says. */
enum class DictationSays {
    /** The mic couldn't be had (its permission, mostly). */
    NoMic,

    /** The mic gave nothing but silence, which a real one never does: Android held it back. */
    NoSound,

    NoWords,

    /** The app wouldn't take the text, so it's on the clipboard. */
    Copied,
}

/** Where a dictation stands. */
sealed interface DictationState {
    data object Idle : DictationState

    /** Recording, until the user taps ✓ or ✕. */
    data object Listening : DictationState

    /** Waiting on the PC's text. */
    data object Working : DictationState

    /** It didn't work, and the speech is kept to try again: why, in the PC's words, or null when it can't be reached. */
    data class Failed(
        val message: String?,
    ) : DictationState

    data class Says(
        val what: DictationSays,
    ) : DictationState
}

/**
 * Dictating on the phone: records the user, sends it to the PC as it's
 * spoken, and hands the text that comes back to [putIn] (which answers
 * whether it went in; it's on the clipboard otherwise). Called on one thread
 * (the main one), which [scope] runs on; only the bars' part, from [newEar]
 * on, runs on [hearing].
 */
class Dictation(
    private val scope: CoroutineScope,
    private val pcAddress: Flow<String?>,
    private val mic: SpeechSource,
    private val transport: DictationTransport,
    private val newEar: () -> VoiceEar,
    private val hearing: CoroutineContext = Dispatchers.Default,
    private val putIn: suspend (DictationText) -> Boolean,
) {
    private val stateNow = MutableStateFlow<DictationState>(DictationState.Idle)
    val state: StateFlow<DictationState> = stateNow.asStateFlow()

    private val loudnessNow = MutableStateFlow(0f)

    /** How loud the user is just now, 0 to 1, for them ([VoiceLevel]); 0 while they don't speak. */
    val loudness: StateFlow<Float> = loudnessNow.asStateFlow()

    private val micOnNow = MutableStateFlow(false)

    /** Whether the mic is on: from [start] until a moment after [finish], or [cancel]. */
    val micOn: StateFlow<Boolean> = micOnNow.asStateFlow()

    // What the user has said: all of it, to send again if need be, and the
    // same on its way to the PC.
    private class Speech {
        val pieces = mutableListOf<ByteArray>()
        val live = Channel<ByteArray>(Channel.UNLIMITED)
        var loudest = 0f

        // How loud each piece was, for the log.
        val loud = mutableListOf<Float>()

        // The same on its way to the bars: the oldest is left out if they
        // can't keep up.
        val forBars = Channel<ByteArray>(FOR_BARS, BufferOverflow.DROP_OLDEST)

        // How high they stood, and how sure the voice sense was of speech
        // (each 0 to 9), each quarter of a second, for the log. (A
        // StringBuffer: two threads may have it at once.)
        val bars = StringBuffer()
        val sure = StringBuffer()
    }

    private var speech: Speech? = null
    private var recording: Job? = null
    private var barsMoving: Job? = null
    private var sending: Deferred<DictationAnswer?>? = null
    private var limit: Job? = null

    // Waiting on the PC, or on a short message's time.
    private var after: Job? = null

    /** Starts listening; nothing if it's already busy. */
    fun start() {
        if (stateNow.value == DictationState.Listening || stateNow.value == DictationState.Working) return
        cancel()
        val said = Speech()
        speech = said
        stateNow.value = DictationState.Listening
        micOnNow.value = true
        recording =
            scope.launch {
                try {
                    mic.record { piece ->
                        said.pieces += piece
                        said.live.trySend(piece)
                        said.forBars.trySend(piece)
                        val loud = loudnessOf(piece)
                        if (loud > said.loudest) said.loudest = loud
                        said.loud += loud
                    }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (failure: Exception) {
                    PhoneLog.say("dictation", "no mic: $failure")
                    cancel()
                    say(DictationSays.NoMic)
                }
            }
        barsMoving = scope.launch(hearing) { moveBars(said) }
        sending = scope.async { ask(said.live) }
        limit =
            scope.launch {
                delay(LONGEST_MS)
                finish()
            }
    }

    private suspend fun moveBars(said: Speech) {
        try {
            val ear = newEar()
            var count = 0
            var highest = 0f
            var surest = 0f
            for (piece in said.forBars) {
                val heard = ear.hear(piece)
                loudnessNow.value = heard.level
                highest = maxOf(highest, heard.level)
                surest = maxOf(surest, heard.sure)
                if (++count % BARS_LOG_PIECES == 0) {
                    said.bars.append((highest * 9).roundToInt())
                    said.sure.append((surest * 9).roundToInt())
                    highest = 0f
                    surest = 0f
                }
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            // Only the bars are lost: the dictation goes on.
            PhoneLog.say("dictation", "no bars: $failure")
        }
    }

    private fun logBars(said: Speech) {
        PhoneLog.say("dictation", "bars ${said.bars.toString().takeLast(BARS_LOG_MOST)}")
        PhoneLog.say("dictation", "sure ${said.sure.toString().takeLast(BARS_LOG_MOST)}")
    }

    /** The user has finished speaking: gets the text and puts it in. */
    fun finish() {
        val said = speech ?: return
        if (stateNow.value !is DictationState.Listening) return
        stateNow.value = DictationState.Working
        limit?.cancel()
        after =
            scope.launch {
                delay(LINGER_MS)
                recording?.cancelAndJoin()
                micOnNow.value = false
                barsMoving?.cancel()
                said.live.close()
                val bytes = said.pieces.sumOf { it.size }
                // Its quiet parts (a fifth of it is quieter): the room, or
                // what's left of the music.
                val quiet = said.loud.sorted().let { it.getOrNull(it.size / 5) }
                PhoneLog.say("dictation", "heard $bytes bytes, loudest ${said.loudest}, quiet $quiet")
                logBars(said)
                when {
                    bytes < LEAST_BYTES -> {
                        drop()
                        stateNow.value = DictationState.Idle
                    }

                    said.loudest == 0f -> {
                        drop()
                        say(DictationSays.NoSound)
                    }

                    else -> {
                        settle(said, withTimeoutOrNull(ANSWER_MS) { sending?.await() })
                    }
                }
            }
    }

    /** Drops the dictation, whatever it's at. */
    fun cancel() {
        if (stateNow.value is DictationState.Listening) speech?.let(::logBars)
        after?.cancel()
        drop()
        stateNow.value = DictationState.Idle
    }

    /** Sends speech that didn't get through again. */
    fun retry() {
        val said = speech ?: return
        if (stateNow.value !is DictationState.Failed) return
        stateNow.value = DictationState.Working
        after = scope.launch { settle(said, null) }
    }

    private fun drop() {
        recording?.cancel()
        barsMoving?.cancel()
        sending?.cancel()
        limit?.cancel()
        speech = null
        micOnNow.value = false
        loudnessNow.value = 0f
    }

    private fun say(what: DictationSays) {
        stateNow.value = DictationState.Says(what)
        after =
            scope.launch {
                delay(SAYS_MS)
                stateNow.value = DictationState.Idle
            }
    }

    // What to make of the PC's answer; with none (the connection was lost
    // on the way), it's all sent once more first.
    private suspend fun settle(
        said: Speech,
        first: DictationAnswer?,
    ) {
        val answer = first ?: withTimeoutOrNull(ANSWER_MS) { ask(wholeOf(said)) }
        PhoneLog.say("dictation", "answer: ${answer?.let { it::class.simpleName }}, first time ${first != null}")
        when (answer) {
            is DictationText -> {
                drop()
                when {
                    answer.text.isEmpty() && !answer.pressEnter -> say(DictationSays.NoWords)
                    putIn(answer) -> stateNow.value = DictationState.Idle
                    else -> say(DictationSays.Copied)
                }
            }

            is DictationFailed -> {
                stateNow.value = DictationState.Failed(answer.message)
            }

            null -> {
                stateNow.value = DictationState.Failed(null)
            }
        }
    }

    private fun wholeOf(said: Speech): ReceiveChannel<ByteArray> {
        val all = Channel<ByteArray>(Channel.UNLIMITED)
        for (piece in said.pieces) all.trySend(piece)
        all.close()
        return all
    }

    // Sends the speech to the PC as it comes, until there's no more; the
    // PC's answer, or null if it couldn't be reached.
    private suspend fun ask(pieces: ReceiveChannel<ByteArray>): DictationAnswer? =
        try {
            val address = pcAddress.first()?.trim()
            if (address.isNullOrEmpty()) {
                null
            } else {
                decodeDictationAnswer(transport.dictate(withPort(address), pieces))
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            PhoneLog.say("dictation", "not sent: $failure")
            null
        }
}
