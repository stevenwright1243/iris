package io.github.stevenwright1243.iris.data

import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.websocket.WebSockets
import io.ktor.client.plugins.websocket.webSocket
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.websocket.Frame
import io.ktor.websocket.readText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf

// The phone app's connection to the PC app: one interface, so the screens'
// state holders can be tested with a fake one.

/** Where the connection to the PC app is. */
sealed interface PcLinkState {
    /** No PC address saved yet (the Settings screen sets it). */
    data object NoPcAddress : PcLinkState

    data object Connecting : PcLinkState

    data class Connected(
        val state: FullState,
    ) : PcLinkState

    /** The PC app answered, but won't let this phone in. */
    data class Refused(
        val message: String,
    ) : PcLinkState

    data class Unreachable(
        val reason: String,
    ) : PcLinkState
}

/** What became of a command sent to the PC app. */
sealed interface CommandAnswer {
    /** Done: the PC app's full state after it. */
    data class Done(
        val state: FullState,
    ) : CommandAnswer

    /** Not done: why, in the PC app's words, or why it couldn't be reached. */
    data class NotDone(
        val message: String,
    ) : CommandAnswer
}

interface PcLink {
    /** The connection's state, and the PC's full state while connected. */
    val state: Flow<PcLinkState>

    /** Asks the PC app to start a project. */
    suspend fun start(projectId: String): CommandAnswer

    /** Asks the PC app to stop a project. */
    suspend fun stop(projectId: String): CommandAnswer
}

/**
 * The real PC link: reads the full state (`GET /state`), then follows the
 * live WebSocket (`/live`) for every change, trying again every few seconds
 * when either fails; and sends commands (`POST /commands`) to the address
 * saved at the time. It connects only while something collects [state]
 * (the projects screen, while it's on screen). Ticket 14 adds pings,
 * backoff and a version check.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class KtorPcLink(
    private val pcAddress: Flow<String?>,
    private val client: HttpClient = HttpClient(OkHttp) { install(WebSockets) },
) : PcLink {
    override suspend fun start(projectId: String) = send(StartCommand(projectId))

    override suspend fun stop(projectId: String) = send(StopCommand(projectId))

    // Sends a command (`POST /commands`) to the PC's address as saved now.
    private suspend fun send(command: PcCommand): CommandAnswer {
        val address = pcAddress.first()?.trim()
        if (address.isNullOrBlank()) return CommandAnswer.NotDone("Set the PC's Tailscale name in Settings first.")
        return try {
            val answer =
                client.post("http://${withPort(address)}/commands") {
                    contentType(ContentType.Application.Json)
                    setBody(encodePcCommand(command))
                }
            when (val message = decodePcMessage(answer.bodyAsText())) {
                is FullState -> CommandAnswer.Done(message)
                is PcError -> CommandAnswer.NotDone(message.message)
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            CommandAnswer.NotDone("Couldn't reach the PC: ${failure.message ?: failure.javaClass.simpleName}")
        }
    }

    // `flatMapLatest`: a new address drops the old connection and starts one
    // to the new address.
    override val state: Flow<PcLinkState> =
        pcAddress.distinctUntilChanged().flatMapLatest { address ->
            if (address.isNullOrBlank()) flowOf(PcLinkState.NoPcAddress) else connection(withPort(address.trim()))
        }

    // `channelFlow`: Ktor may run the WebSocket's block on another coroutine,
    // and a channel flow (unlike a plain `flow`) may be sent to from there.
    private fun connection(host: String) =
        channelFlow {
            send(PcLinkState.Connecting)
            while (true) {
                try {
                    when (val message = decodePcMessage(client.get("http://$host/state").bodyAsText())) {
                        is PcError -> {
                            send(
                                if (message.code == "refused") {
                                    PcLinkState.Refused(message.message)
                                } else {
                                    PcLinkState.Unreachable(message.message)
                                },
                            )
                        }

                        is FullState -> {
                            send(PcLinkState.Connected(message))
                            client.webSocket("ws://$host/live") {
                                // A message this version can't read (from a
                                // newer PC app) is skipped, not fatal.
                                for (frame in incoming) {
                                    val text = (frame as? Frame.Text)?.readText() ?: continue
                                    val update = runCatching { decodePcMessage(text) }.getOrNull()
                                    if (update is FullState) send(PcLinkState.Connected(update))
                                }
                            }
                            send(PcLinkState.Unreachable("The PC app closed the connection."))
                        }
                    }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (failure: Exception) {
                    send(PcLinkState.Unreachable(failure.message ?: failure.javaClass.simpleName))
                }
                delay(RETRY_MS)
            }
        }

    private companion object {
        const val RETRY_MS = 5_000L

        // `hyte.tailnet.ts.net` → `hyte.tailnet.ts.net:4870`; an address that
        // names its port keeps it.
        fun withPort(address: String) = if (':' in address) address else "$address:$DEFAULT_PC_PORT"
    }
}
