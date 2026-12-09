package io.github.stevenwright1243.iris.data

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test

// The phone log's sender: what reaches the PC, and when nothing does.
@OptIn(ExperimentalCoroutinesApi::class)
class PhoneLogTest {
    private class Sent : PhoneLogTransport {
        val posts = mutableListOf<Pair<String, PhoneLogMessage>>()

        override suspend fun postPhoneLog(
            host: String,
            body: String,
        ) {
            posts += host to Json.decodeFromString(PhoneLogMessage.serializer(), body)
        }
    }

    @After
    fun off() {
        PhoneLog.on = false
        PhoneLog.clear()
    }

    @Test
    fun `while on, a second's lines go to the PC in one message`() =
        runTest {
            val sent = Sent()
            backgroundScope.launch { sendPhoneLog(MutableStateFlow(true), MutableStateFlow("hyte"), sent) }
            runCurrent()
            PhoneLog.say("cover", "in sight 60%")
            PhoneLog.say("theater", "top 20 dp")
            advanceTimeBy(1001)
            assertEquals(1, sent.posts.size)
            val (host, message) = sent.posts.single()
            assertEquals("hyte:4870", host)
            assertEquals("phoneLog", message.type)
            assertEquals(listOf("log", "cover", "theater"), message.lines.map { it.tag })
            assertEquals("in sight 60%", message.lines[1].text)
        }

    @Test
    fun `while off, nothing is kept or sent`() =
        runTest {
            val sent = Sent()
            val enabled = MutableStateFlow(false)
            backgroundScope.launch { sendPhoneLog(enabled, MutableStateFlow("hyte"), sent) }
            runCurrent()
            PhoneLog.say("cover", "unseen")
            advanceTimeBy(5000)
            assertEquals(emptyList<Any>(), sent.posts)
            // Turned on later, the line said while off is gone.
            enabled.value = true
            runCurrent()
            advanceTimeBy(1001)
            assertEquals(
                listOf("log"),
                sent.posts
                    .single()
                    .second.lines
                    .map { it.tag },
            )
        }

    @Test
    fun `with no PC address saved, nothing is sent`() =
        runTest {
            val sent = Sent()
            backgroundScope.launch { sendPhoneLog(MutableStateFlow(true), MutableStateFlow(null), sent) }
            runCurrent()
            PhoneLog.say("cover", "unseen")
            advanceTimeBy(5000)
            assertEquals(emptyList<Any>(), sent.posts)
        }
}
