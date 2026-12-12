package io.github.stevenwright1243.pie.speech

import io.github.stevenwright1243.pie.data.PhoneLog
import io.github.stevenwright1243.pie.data.SpeechModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/** One model file: where it's fetched from, and what it must be once fetched. */
data class ModelInfo(
    val fileName: String,
    val url: String,
    val bytes: Long,
    val sha256: String,
)

/** The models Pie knows (Cohere Transcribe 2, in GGUF files; Q4 and Q8: its numbers in 4 or 8 bits). */
val MODELS: Map<SpeechModel, ModelInfo> =
    mapOf(
        SpeechModel.NanoQ8 to
            ModelInfo(
                fileName = "cohere-transcribe-2.0-nano-Q8_0.gguf",
                url =
                    "https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/main/" +
                        "cohere-transcribe-2.0-nano-Q8_0.gguf",
                bytes = 527_797_280L,
                sha256 = "2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89",
            ),
        SpeechModel.Nano to
            ModelInfo(
                fileName = "cohere-transcribe-2.0-nano-Q4_K_M.gguf",
                url =
                    "https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/main/" +
                        "cohere-transcribe-2.0-nano-Q4_K_M.gguf",
                bytes = 334_728_224L,
                sha256 = "96685bb54510d43e6cd7c729d02931a232466721cc4de3cec5d5d4f3438bcf81",
            ),
        SpeechModel.Full to
            ModelInfo(
                fileName = "cohere-transcribe-2.0-Q4_K_M.gguf",
                url =
                    "https://huggingface.co/handy-computer/cohere-transcribe-2.0-gguf/resolve/main/" +
                        "cohere-transcribe-2.0-Q4_K_M.gguf",
                bytes = 1_404_711_296L,
                sha256 = "27ce7f9d9a69bf00353e8d69a17a4a79f070fad993a3e836ab76514589da8890",
            ),
    )

/** Where a model stands on the phone. */
sealed interface ModelState {
    data object NotThere : ModelState

    /** Being fetched; [fraction] is 0 to 1. */
    data class Downloading(
        val fraction: Float,
    ) : ModelState

    /** Fetched, and its fingerprint being checked. */
    data object Checking : ModelState

    data class Ready(
        val file: File,
    ) : ModelState

    data class Failed(
        val message: String,
    ) : ModelState
}

/**
 * Fetches a file into [part], carrying on from where [part] ends if it
 * already holds the start of it. Calls [onProgress] with the bytes [part]
 * holds as it goes; throws IOException if it can't.
 */
fun interface ModelDownloader {
    suspend fun fetch(
        url: String,
        part: File,
        onProgress: (Long) -> Unit,
    )
}

/** The fingerprint (SHA-256, as lowercase hex) of [file]: read in pieces, as a model is too big for memory. */
fun sha256Of(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
        val piece = ByteArray(1 shl 20)
        while (true) {
            val read = input.read(piece)
            if (read < 0) break
            digest.update(piece, 0, read)
        }
    }
    // `joinToString`: each byte as two hex digits (`%02x`).
    return digest.digest().joinToString("") { "%02x".format(it) }
}

/**
 * The speech models on the phone. They're fetched when the user asks (they're
 * too big for the app itself) into [folder], which isn't backed up: they can
 * be fetched again. The work runs in [scope], the app's own, so leaving the
 * screen doesn't stop a download. Each lands under its own name only once its
 * fingerprint is right; until then it's a `.part` file, which a later
 * download carries on from.
 */
class ModelStore(
    private val folder: File,
    private val scope: CoroutineScope,
    private val downloader: ModelDownloader,
    private val catalog: Map<SpeechModel, ModelInfo> = MODELS,
    // Where the fingerprint is worked out (a big file takes seconds).
    private val io: CoroutineDispatcher = Dispatchers.IO,
) {
    private val states = SpeechModel.entries.associateWith { MutableStateFlow<ModelState>(lookAt(it)) }
    private val jobs = mutableMapOf<SpeechModel, Job>()

    private fun info(model: SpeechModel) = catalog.getValue(model)

    private fun finalFile(model: SpeechModel) = File(folder, info(model).fileName)

    private fun partFile(model: SpeechModel) = File(folder, info(model).fileName + ".part")

    // A file in its place has passed its check (it's only put there after),
    // so it's trusted if it's the right size.
    private fun lookAt(model: SpeechModel): ModelState {
        val file = finalFile(model)
        return if (file.isFile && file.length() == info(model).bytes) ModelState.Ready(file) else ModelState.NotThere
    }

    fun state(model: SpeechModel): StateFlow<ModelState> = states.getValue(model).asStateFlow()

    /** The model's file, if it's ready to use. */
    fun readyFile(model: SpeechModel): File? = (states.getValue(model).value as? ModelState.Ready)?.file

    /** Starts fetching [model]; nothing if it's being fetched or is there already. */
    fun download(model: SpeechModel) {
        val now = states.getValue(model).value
        if (now is ModelState.Downloading || now == ModelState.Checking || now is ModelState.Ready) return
        jobs[model] = scope.launch { fetchAndCheck(model) }
    }

    /** Stops a download; what's fetched so far is kept for next time. */
    fun cancel(model: SpeechModel) {
        jobs.remove(model)?.cancel()
    }

    /** Takes the model off the phone, with any part of it. */
    fun delete(model: SpeechModel) {
        jobs.remove(model)?.cancel()
        finalFile(model).delete()
        partFile(model).delete()
        states.getValue(model).value = ModelState.NotThere
    }

    private suspend fun fetchAndCheck(model: SpeechModel) {
        val info = info(model)
        val state = states.getValue(model)
        val part = partFile(model)
        try {
            folder.mkdirs()
            state.value = ModelState.Downloading(fractionOf(part.length(), info.bytes))
            // Only a change of a hundredth is news to the screen.
            var shown = -1
            downloader.fetch(info.url, part) { have ->
                val fraction = fractionOf(have, info.bytes)
                if ((fraction * 100).toInt() != shown) {
                    shown = (fraction * 100).toInt()
                    state.value = ModelState.Downloading(fraction)
                }
            }
            state.value = ModelState.Checking
            val right = withContext(io) { part.length() == info.bytes && sha256Of(part) == info.sha256 }
            if (!right) {
                // Not what was asked for: not worth keeping, or carrying on from.
                part.delete()
                state.value = ModelState.Failed("The download was damaged, so it was thrown away. Try again.")
                return
            }
            val final = finalFile(model)
            final.delete()
            if (!part.renameTo(final)) throw IOException("Couldn't put the model in its place.")
            state.value = ModelState.Ready(final)
        } catch (cancelled: CancellationException) {
            state.value = lookAt(model)
            throw cancelled
        } catch (failure: Exception) {
            PhoneLog.say("model", "$model: $failure")
            state.value = ModelState.Failed(failure.message ?: "The download stopped. Try again.")
        }
    }

    private fun fractionOf(
        have: Long,
        total: Long,
    ) = (have.toFloat() / total).coerceIn(0f, 1f)
}
