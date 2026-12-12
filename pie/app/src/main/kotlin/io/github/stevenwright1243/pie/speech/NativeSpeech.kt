package io.github.stevenwright1243.pie.speech

/**
 * transcribe.cpp, the speech engine, through Pie's bridge to it
 * (`app/src/main/cpp/pie_speech.c`). `external`: the function's body is in
 * that C library, which `System.loadLibrary` loads the first time this is
 * used. `@JvmStatic`: each is a plain (static) function to C, as the bridge
 * expects.
 */
internal object NativeSpeech {
    init {
        System.loadLibrary("pie_speech")
    }

    /** Loads the model at [path] and opens a session on it; its handle. Throws an IOException if it can't. */
    @JvmStatic
    external fun open(
        path: String,
        threads: Int,
    ): Long

    /** The text heard in [samples] (16 kHz, one channel, -1 to 1), as UTF-8. Throws an IOException if it fails. */
    @JvmStatic
    external fun run(
        session: Long,
        samples: FloatArray,
    ): ByteArray

    /** Frees the session and its model. */
    @JvmStatic
    external fun close(session: Long)
}
