package io.github.stevenwright1243.iris.data

import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.websocket.WebSockets
import io.ktor.client.plugins.websocket.webSocket
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.client.statement.readRawBytes
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.websocket.Frame
import io.ktor.websocket.readText
import kotlinx.coroutines.channels.ReceiveChannel
import kotlinx.coroutines.launch
import java.io.IOException
import java.util.concurrent.TimeUnit

// How the bytes travel between the phone app and the PC app, and nothing
// else: what to make of them, and when to try again, is the PC link's
// (PcConnection.kt). Tests put a scripted transport in its place.

/** The ways the phone app talks to the PC app at `host` (`name:port`). */
interface PcTransport {
    /** `GET /state`: the answer's body, whatever its HTTP status. Throws if the PC can't be reached. */
    suspend fun getState(host: String): String

    /**
     * Follows `/live`, handing each text message to [onMessage] as it comes.
     * Returns when the PC app closes it; throws if it fails, including when
     * the PC stops answering pings.
     */
    suspend fun followLive(
        host: String,
        onMessage: suspend (String) -> Unit,
    )

    /** `POST /commands` with [body]: the answer's body. Throws if the PC can't be reached. */
    suspend fun postCommand(
        host: String,
        body: String,
    ): String

    /** `GET` [path]: the answer's bytes, or null if it isn't there (any status but 200). Throws if the PC can't be reached. */
    suspend fun getBytes(
        host: String,
        path: String,
    ): ByteArray?
}

/** How a dictation reaches the PC app. */
fun interface DictationTransport {
    /**
     * Opens `/dictate` and sends [speech] as it comes, until it's closed;
     * the PC app's answer ([decodeDictationAnswer]). Throws if the PC can't
     * be reached.
     */
    suspend fun dictate(
        host: String,
        speech: ReceiveChannel<ByteArray>,
    ): String
}

/**
 * The real transport: Ktor's client on OkHttp. OkHttp pings the WebSocket
 * every [PING_SECONDS] and fails it when a ping goes unanswered that long,
 * so a connection lost without a word (Wi-Fi gone, the PC asleep) is
 * noticed within about twice that.
 */
class KtorPcTransport(
    private val client: HttpClient =
        HttpClient(OkHttp) {
            engine { config { pingInterval(PING_SECONDS, TimeUnit.SECONDS) } }
            install(WebSockets)
        },
) : PcTransport,
    PictureTransport,
    PhoneLogTransport,
    DictationTransport {
    override suspend fun dictate(
        host: String,
        speech: ReceiveChannel<ByteArray>,
    ): String {
        var answer: String? = null
        client.webSocket("ws://$host/dictate") {
            // Sent as it's spoken, beside waiting for the answer below.
            val sending =
                launch {
                    for (piece in speech) send(Frame.Binary(true, piece))
                    send(Frame.Text(DICTATION_END))
                }
            for (frame in incoming) {
                (frame as? Frame.Text)?.let { answer = it.readText() }
            }
            sending.cancel()
        }
        return answer ?: throw IOException("The PC app didn't answer.")
    }

    override suspend fun postPhoneLog(
        host: String,
        body: String,
    ) {
        client.post("http://$host/phone-log") {
            contentType(ContentType.Application.Json)
            setBody(body)
        }
    }

    override suspend fun getState(host: String) = client.get("http://$host/state").bodyAsText()

    override suspend fun followPicture(
        host: String,
        outgoing: ReceiveChannel<String>,
        onMessage: suspend (String) -> Unit,
    ): Int? {
        var code: Int? = null
        client.webSocket("ws://$host/picture") {
            // Sends each outgoing text while the socket is open; `launch`
            // runs it beside the reading below.
            val sending = launch { for (text in outgoing) send(Frame.Text(text)) }
            for (frame in incoming) {
                (frame as? Frame.Text)?.let { onMessage(it.readText()) }
            }
            sending.cancel()
            code = closeReason.await()?.code?.toInt()
        }
        return code
    }

    override suspend fun followLive(
        host: String,
        onMessage: suspend (String) -> Unit,
    ) {
        client.webSocket("ws://$host/live") {
            for (frame in incoming) {
                // `as?`: only text frames; anything else is skipped.
                (frame as? Frame.Text)?.let { onMessage(it.readText()) }
            }
        }
    }

    override suspend fun postCommand(
        host: String,
        body: String,
    ) = client
        .post("http://$host/commands") {
            contentType(ContentType.Application.Json)
            setBody(body)
        }.bodyAsText()

    override suspend fun getBytes(
        host: String,
        path: String,
    ): ByteArray? {
        val response = client.get("http://$host$path")
        return if (response.status == HttpStatusCode.OK) response.readRawBytes() else null
    }

    private companion object {
        const val PING_SECONDS = 20L
    }
}
