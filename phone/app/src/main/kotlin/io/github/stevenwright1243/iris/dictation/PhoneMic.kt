package io.github.stevenwright1243.iris.dictation

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AudioEffect
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import androidx.annotation.RequiresApi
import io.github.stevenwright1243.iris.data.PhoneLog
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

// What only the user hears, not the mic. Not Bluetooth's usual kind (A2DP):
// Android doesn't say whether that's headphones or a speaker, and the
// user's music plays there.
private val HEADPHONES =
    setOf(
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_USB_HEADSET,
        AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_HEARING_AID,
    )

/**
 * Whether to have the phone take what it's playing out of what the mic
 * hears: only with something [playing] out loud ([outputs]: the kinds of
 * device it plays on), as the user's voice comes out a little the worse for
 * it; and not in a call ([mode]), whose app has the mic that way already.
 */
fun cancelsEcho(
    playing: Boolean,
    mode: Int,
    outputs: List<Int>,
): Boolean = playing && mode == AudioManager.MODE_NORMAL && outputs.any { it !in HEADPHONES }

/**
 * Whether to mute the user in a phone call while they dictate, so the other
 * end doesn't hear it (as Discord is, on the PC): only in a cellular call
 * ([mode]), and not if they've muted themselves ([muted]), which then stays
 * as they left it.
 */
fun mutesCall(
    mode: Int,
    muted: Boolean,
): Boolean = mode == AudioManager.MODE_IN_CALL && !muted

/**
 * The phone's mic, for dictation. Recorded from Iris's accessibility
 * service, which Android lets use the mic with another app in front (it's
 * bound by the system); as voice recognition, the kind Android lets a
 * service record during another app's call. While the phone plays something
 * out loud, if [ignorePlaying], it's recorded as a call's speech instead:
 * the kind whose echo the phone cancels.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
class PhoneSpeechSource(
    context: Context,
    private val ignorePlaying: () -> Boolean,
) : SpeechSource {
    private val audio = context.getSystemService(AudioManager::class.java)

    private fun cancelling(): Boolean {
        val playing = audio.isMusicActive
        val media = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build()
        val outputs = audio.getAudioDevicesForAttributes(media).map { it.type }
        val cancels = ignorePlaying() && cancelsEcho(playing, audio.mode, outputs)
        PhoneLog.say("dictation", "playing $playing on $outputs, mode ${audio.mode}, echo cancelled $cancels")
        return cancels
    }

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
            val cancelling = cancelling()
            val recorder =
                AudioRecord
                    .Builder()
                    .setAudioSource(
                        if (cancelling) {
                            MediaRecorder.AudioSource.VOICE_COMMUNICATION
                        } else {
                            MediaRecorder.AudioSource.VOICE_RECOGNITION
                        },
                    ).setAudioFormat(
                        AudioFormat
                            .Builder()
                            .setSampleRate(SAMPLE_RATE)
                            .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .build(),
                    )
                    // A second's room, so a busy phone loses nothing.
                    .setBufferSizeInBytes(maxOf(least, SAMPLE_RATE * 2))
                    // Android takes a call's speech for private, and keeps
                    // the mic from every other app meanwhile, unless told
                    // it isn't.
                    .setPrivacySensitive(false)
                    .build()
            val effects = mutableListOf<AudioEffect>()
            var callMuted = false
            try {
                callMuted = muteCall()
                if (cancelling) setEffects(recorder, effects)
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
                effects.forEach { it.release() }
                if (recorder.state == AudioRecord.STATE_INITIALIZED) recorder.stop()
                recorder.release()
                if (callMuted) {
                    audio.isMicrophoneMute = false
                    PhoneLog.say("dictation", "call unmuted")
                }
            }
        }

    // Mutes a phone call for the dictation (the dialer shows it muted);
    // whether it did. Android's one switch for that is the whole phone's mic,
    // which some phones may silence the dictation with too: then it hears
    // nothing, and says so (NoSound).
    private fun muteCall(): Boolean {
        if (!mutesCall(audio.mode, audio.isMicrophoneMute)) return false
        audio.isMicrophoneMute = true
        PhoneLog.say("dictation", "call muted: ${audio.isMicrophoneMute}")
        return true
    }

    // What the phone does to a call's speech: its echo cancelling on, and
    // its noise removal off, which the speech engine hears worse for. (Each
    // is null on a phone without it, so `?.also` skips it.) They go into
    // [effects], to be let go of at the end. Without them, the dictation
    // goes on.
    private fun setEffects(
        recorder: AudioRecord,
        effects: MutableList<AudioEffect>,
    ) {
        try {
            val session = recorder.audioSessionId
            val echo = AcousticEchoCanceler.create(session)?.also { effects += it }
            echo?.enabled = true
            val noise = NoiseSuppressor.create(session)?.also { effects += it }
            noise?.enabled = false
            PhoneLog.say("dictation", "echo canceller on: ${echo?.enabled}, noise remover on: ${noise?.enabled}")
        } catch (failure: RuntimeException) {
            PhoneLog.say("dictation", "no echo canceller: $failure")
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
