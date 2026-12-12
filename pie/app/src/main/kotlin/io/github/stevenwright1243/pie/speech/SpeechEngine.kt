package io.github.stevenwright1243.pie.speech

/**
 * What turns speech into text, on the phone: [NativeSpeechEngine] in the
 * app; tests can stand something simpler in its place.
 */
interface SpeechEngine {
    /** The user has begun to speak: load the model if it isn't loaded. */
    fun warm()

    /** Text heard in [samples] (16 kHz mono, -1..1). Throws with a message for the user. */
    suspend fun hear(samples: FloatArray): String

    fun close()
}
