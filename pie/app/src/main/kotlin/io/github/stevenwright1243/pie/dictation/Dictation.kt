package io.github.stevenwright1243.pie.dictation

import io.github.stevenwright1243.pie.data.DictationAnswer
import io.github.stevenwright1243.pie.data.DictationFailed
import io.github.stevenwright1243.pie.data.DictationText
import io.github.stevenwright1243.pie.data.PhoneLog
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.CoroutineContext
import kotlin.math.roundToInt

// The mic goes on this long after the user finishes, so a last word still
// being said isn't cut off.
private const val LINGER_MS = 300L

// One dictation ends by itself after this long.
private const val LONGEST_MS = 5 * 60_000L

// How long the phone has to work the words out once the user has finished.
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

    /** Recording; [held]: until the user's finger leaves the button. */
    data class Listening(
        val held: Boolean,
    ) : DictationState

    /** The phone is working out what was said. */
    data object Working : DictationState

    /** It didn't work, and the speech is kept to try again: why, in words for the user. */
    data class Failed(
        val message: String,
    ) : DictationState

    data class Says(
        val what: DictationSays,
    ) : DictationState
}

/**
 * Dictating on the phone: records the user, and once they've finished, has
 * [hear] turn the whole recording into text, which goes to [putIn] (it
 * answers whether it went in; it's on the clipboard otherwise). Called on one
 * thread (the main one), which [scope] runs on; only the bars' part, from
 * [newEar] on, runs on [hearing].
 *
 * [warm] is called as the user begins to speak, so the speech engine can
 * load its model while they talk. [hear] is given all the recording (16-bit
 * little-endian numbers, one channel, [SAMPLE_RATE] a second) and answers with
 * the text, or a [DictationFailed] saying why not; it shouldn't throw (one
 * that does is taken as a failure all the same).
 */
class Dictation(
    private val scope: CoroutineScope,
    private val mic: SpeechSource,
    private val warm: () -> Unit,
    private val hear: suspend (ByteArray) -> DictationAnswer,
    private val newEar: () -> VoiceEar,
    private val hearing: CoroutineContext = Dispatchers.Default,
    private val putIn: suspend (DictationText) -> Boolean,
) {
    private val stateNow = MutableStateFlow<DictationState>(DictationState.Idle)
    val state: StateFlow<DictationState> = stateNow.asStateFlow()

    private val loudnessNow = MutableStateFlow(0f)

    /** How loud the user is just now, 0 to 1, for them ([VoiceLevel]); 0 while they don't speak. */
    val loudness: StateFlow<Float> = loudnessNow.asStateFlow()

    // What the user has said: all of it, to work out (and to try again if
    // need be).
    private class Speech {
        val pieces = mutableListOf<ByteArray>()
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

        // All the pieces as one recording.
        fun whole(): ByteArray {
            val all = ByteArray(pieces.sumOf { it.size })
            var at = 0
            for (piece in pieces) {
                piece.copyInto(all, at)
                at += piece.size
            }
            return all
        }
    }

    private var speech: Speech? = null
    private var recording: Job? = null
    private var barsMoving: Job? = null
    private var limit: Job? = null

    // Working the words out, or on a short message's time.
    private var after: Job? = null

    /** Starts listening; nothing if it's already busy. */
    fun start(held: Boolean) {
        if (stateNow.value is DictationState.Listening || stateNow.value == DictationState.Working) return
        cancel()
        val said = Speech()
        speech = said
        stateNow.value = DictationState.Listening(held)
        // The engine starts loading its model now, while the user speaks.
        try {
            warm()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            // Not fatal: `hear` loads it again, and says if it can't.
            PhoneLog.say("dictation", "not warmed: $failure")
        }
        recording =
            scope.launch {
                try {
                    mic.record { piece ->
                        said.pieces += piece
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

    /** The user has finished speaking: works out the text and puts it in. */
    fun finish() {
        val said = speech ?: return
        if (stateNow.value !is DictationState.Listening) return
        stateNow.value = DictationState.Working
        limit?.cancel()
        after =
            scope.launch {
                delay(LINGER_MS)
                recording?.cancelAndJoin()
                barsMoving?.cancel()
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
                        settle(said)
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

    /** Works out speech that didn't come out again. */
    fun retry() {
        val said = speech ?: return
        if (stateNow.value !is DictationState.Failed) return
        stateNow.value = DictationState.Working
        after = scope.launch { settle(said) }
    }

    private fun drop() {
        recording?.cancel()
        barsMoving?.cancel()
        limit?.cancel()
        speech = null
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

    // Has the words worked out, and does what comes of it.
    private suspend fun settle(said: Speech) {
        val answer = answerFor(said.whole())
        PhoneLog.say("dictation", "answer: ${answer::class.simpleName}")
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
        }
    }

    // [hear]'s answer, under the time limit; a failure of any kind (but a
    // cancelled dictation) is an answer too, so the speech is kept to try again.
    private suspend fun answerFor(recording: ByteArray): DictationAnswer =
        try {
            withTimeoutOrNull(ANSWER_MS) { hear(recording) }
                ?: DictationFailed("Working out the words took too long. Try again.")
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            PhoneLog.say("dictation", "not heard: $failure")
            DictationFailed(failure.message ?: "Couldn't work out the words. Try again.")
        }
}
