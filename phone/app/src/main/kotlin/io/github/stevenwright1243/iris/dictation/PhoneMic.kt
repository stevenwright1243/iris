package io.github.stevenwright1243.iris.dictation

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.IOException
import kotlin.math.sqrt

/** Speech as it goes to the PC: this many 16-bit numbers a second, one channel. */
const val SAMPLE_RATE = 16_000

// A 25th of a second, two bytes a number: short, so the button's bars keep
// up with the voice.
private const val PIECE_BYTES = SAMPLE_RATE / 25 * 2

/**
 * The phone's mic, for dictation. Recorded from Iris's accessibility
 * service, which Android lets use the mic with another app in front (it's
 * bound by the system); as voice recognition, the kind Android lets a
 * service record during another app's call.
 */
class PhoneSpeechSource : SpeechSource {
    // The permission is looked at before (DictationOverlay); without it,
    // Android refuses the recorder, which is an error here like any other.
    @SuppressLint("MissingPermission")
    override suspend fun record(onPiece: (ByteArray) -> Unit) =
        withContext(Dispatchers.IO) {
            val least =
                AudioRecord.getMinBufferSize(
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                )
            val recorder =
                AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    // A second's room, so a busy phone loses nothing.
                    maxOf(least, SAMPLE_RATE * 2),
                )
            try {
                if (recorder.state != AudioRecord.STATE_INITIALIZED) throw IOException("The mic wouldn't open.")
                recorder.startRecording()
                if (recorder.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
                    throw IOException("The mic wouldn't record.")
                }
                val piece = ByteArray(PIECE_BYTES)
                while (true) {
                    // Throws once the dictation's over.
                    ensureActive()
                    val read = recorder.read(piece, 0, piece.size)
                    if (read < 0) throw IOException("The mic stopped ($read).")
                    if (read > 0) onPiece(piece.copyOf(read))
                }
            } finally {
                if (recorder.state == AudioRecord.STATE_INITIALIZED) recorder.stop()
                recorder.release()
            }
        }
}

/** How loud [piece] is (16-bit little-endian numbers), 0 to 1. */
fun loudnessOf(piece: ByteArray): Float {
    val count = piece.size / 2
    if (count == 0) return 0f
    var sum = 0.0
    for (i in 0 until count) {
        // Two bytes to a number: the low one first, the high one's sign kept.
        val sample = (piece[2 * i].toInt() and 0xff) or (piece[2 * i + 1].toInt() shl 8)
        sum += (sample / 32768.0) * (sample / 32768.0)
    }
    return sqrt(sum / count).toFloat()
}
