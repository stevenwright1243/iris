package io.github.stevenwright1243.pie.speech

import io.github.stevenwright1243.pie.data.SpeechModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException

// The model store, with small made-up "models" and a downloader that writes
// them from memory: no network.
@OptIn(ExperimentalCoroutinesApi::class)
class ModelStoreTest {
    // JUnit makes the folder before each test and deletes it after.
    @get:Rule
    val temporary = TemporaryFolder()

    private val content = "a pretend model".toByteArray()

    private fun info(sha: String = sha256OfBytes(content)) =
        ModelInfo("tiny.gguf", "https://example.test/tiny", content.size.toLong(), sha)

    private fun sha256OfBytes(bytes: ByteArray): String {
        val file = temporary.newFile()
        file.writeBytes(bytes)
        return sha256Of(file)
    }

    private val seen = mutableListOf<Long>()

    // Writes [content] to the part file (as a download does), or fails.
    private var fails: IOException? = null
    private val downloader =
        ModelDownloader { _, part, onProgress ->
            fails?.let { throw it }
            // Carries on from what's there, as the real one does.
            val have = if (part.isFile) part.length().toInt() else 0
            part.appendBytes(content.copyOfRange(have, content.size))
            onProgress(part.length())
            seen += part.length()
        }

    private fun TestScope.store(info: ModelInfo = info()) =
        ModelStore(
            File(temporary.root, "models"),
            backgroundScope,
            downloader,
            SpeechModel.entries.associateWith { info },
            io = Dispatchers.Unconfined,
        )

    @Test
    fun `the fingerprint is SHA-256 in lowercase hex`() {
        val file = temporary.newFile()
        file.writeText("abc")
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", sha256Of(file))
    }

    @Test
    fun `downloads, checks and puts the model in its place`() =
        runTest {
            val store = store()
            assertEquals(ModelState.NotThere, store.state(SpeechModel.Nano).value)
            store.download(SpeechModel.Nano)
            runCurrent()
            val ready = store.state(SpeechModel.Nano).value as ModelState.Ready
            assertEquals("tiny.gguf", ready.file.name)
            assertTrue(content.contentEquals(ready.file.readBytes()))
            assertFalse(File(ready.file.path + ".part").exists())
            assertEquals(ready.file, store.readyFile(SpeechModel.Nano))
        }

    @Test
    fun `throws away a download with the wrong fingerprint`() =
        runTest {
            val store = store(info(sha = "0".repeat(64)))
            store.download(SpeechModel.Nano)
            runCurrent()
            assertTrue(store.state(SpeechModel.Nano).value is ModelState.Failed)
            val folder = File(temporary.root, "models")
            assertEquals(emptyList<String>(), folder.list()!!.toList())
        }

    @Test
    fun `keeps what it has when the download fails, and carries on from it`() =
        runTest {
            val folder = File(temporary.root, "models").apply { mkdirs() }
            File(folder, "tiny.gguf.part").writeBytes(content.copyOfRange(0, 5))
            fails = IOException("The connection dropped.")
            val store = store()
            store.download(SpeechModel.Nano)
            runCurrent()
            assertEquals(ModelState.Failed("The connection dropped."), store.state(SpeechModel.Nano).value)
            assertEquals(5L, File(folder, "tiny.gguf.part").length())
            fails = null
            store.download(SpeechModel.Nano)
            runCurrent()
            assertTrue(store.state(SpeechModel.Nano).value is ModelState.Ready)
        }

    @Test
    fun `finds a model that's there already, and deletes it`() =
        runTest {
            val folder = File(temporary.root, "models").apply { mkdirs() }
            File(folder, "tiny.gguf").writeBytes(content)
            val store = store()
            assertTrue(store.state(SpeechModel.Nano).value is ModelState.Ready)
            store.delete(SpeechModel.Nano)
            assertEquals(ModelState.NotThere, store.state(SpeechModel.Nano).value)
            assertFalse(File(folder, "tiny.gguf").exists())
        }

    @Test
    fun `a file of the wrong size isn't taken for the model`() =
        runTest {
            val folder = File(temporary.root, "models").apply { mkdirs() }
            File(folder, "tiny.gguf").writeBytes(content.copyOfRange(0, 3))
            assertEquals(ModelState.NotThere, store().state(SpeechModel.Nano).value)
        }

    @Test
    fun `the real models are the two it knows`() {
        assertEquals(334_728_224L, MODELS.getValue(SpeechModel.Nano).bytes)
        assertEquals(1_404_711_296L, MODELS.getValue(SpeechModel.Full).bytes)
        assertTrue(MODELS.values.all { it.sha256.length == 64 && it.url.startsWith("https://huggingface.co/") })
    }
}
