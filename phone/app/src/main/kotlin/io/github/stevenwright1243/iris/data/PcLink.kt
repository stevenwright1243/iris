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

/** What became of a scan for projects to add. */
sealed interface ScanAnswer {
    /** The folders the PC app found. */
    data class Found(
        val candidates: List<Candidate>,
    ) : ScanAnswer

    /** Not done: why, in the PC app's words, or why it couldn't be reached. */
    data class NotDone(
        val message: String,
    ) : ScanAnswer
}

interface PcLink {
    /** The connection's state, and the PC's full state while connected. */
    val state: Flow<PcLinkState>

    /** Asks the PC app to start a project. */
    suspend fun start(projectId: String): CommandAnswer

    /** Asks the PC app to stop a project. */
    suspend fun stop(projectId: String): CommandAnswer

    /** Asks the PC app what projects it could add, from its project folders. */
    suspend fun scan(): ScanAnswer

    /** Asks the PC app to add a project. */
    suspend fun addProject(
        name: String,
        folder: String,
        command: String,
    ): CommandAnswer

    /** Asks the PC app to look in another folder for projects. */
    suspend fun addProjectFolder(folder: String): CommandAnswer

    /** Asks the PC app to stop looking in a project folder. */
    suspend fun removeProjectFolder(folder: String): CommandAnswer

    /** Asks the PC app to rename a project and change its command. */
    suspend fun editProject(
        projectId: String,
        name: String,
        command: String,
    ): CommandAnswer

    /** Asks the PC app to put the projects in this order. */
    suspend fun reorderProjects(projectIds: List<String>): CommandAnswer

    /** Asks the PC app to take a project off its list (it isn't stopped). */
    suspend fun removeProject(projectId: String): CommandAnswer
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

    override suspend fun addProject(
        name: String,
        folder: String,
        command: String,
    ) = send(AddProjectCommand(name, folder, command))

    override suspend fun addProjectFolder(folder: String) = send(AddProjectFolderCommand(folder))

    override suspend fun removeProjectFolder(folder: String) = send(RemoveProjectFolderCommand(folder))

    override suspend fun editProject(
        projectId: String,
        name: String,
        command: String,
    ) = send(EditProjectCommand(projectId, name, command))

    override suspend fun reorderProjects(projectIds: List<String>) = send(ReorderProjectsCommand(projectIds))

    override suspend fun removeProject(projectId: String) = send(RemoveProjectCommand(projectId))

    override suspend fun scan(): ScanAnswer =
        when (val posted = post(ScanCommand)) {
            is Posted.Failed -> {
                ScanAnswer.NotDone(posted.reason)
            }

            is Posted.Answered -> {
                when (val message = posted.message) {
                    is Candidates -> ScanAnswer.Found(message.candidates)
                    is PcError -> ScanAnswer.NotDone(message.message)
                    is FullState -> ScanAnswer.NotDone(UNEXPECTED)
                }
            }
        }

    // Sends a command that answers with the new full state.
    private suspend fun send(command: PcCommand): CommandAnswer =
        when (val posted = post(command)) {
            is Posted.Failed -> {
                CommandAnswer.NotDone(posted.reason)
            }

            is Posted.Answered -> {
                when (val message = posted.message) {
                    is FullState -> CommandAnswer.Done(message)
                    is PcError -> CommandAnswer.NotDone(message.message)
                    is Candidates -> CommandAnswer.NotDone(UNEXPECTED)
                }
            }
        }

    // What came of posting a command: the PC app's answer, or why there was
    // none.
    private sealed interface Posted {
        data class Answered(
            val message: PcMessage,
        ) : Posted

        data class Failed(
            val reason: String,
        ) : Posted
    }

    // Sends a command (`POST /commands`) to the PC's address as saved now.
    private suspend fun post(command: PcCommand): Posted {
        val address = pcAddress.first()?.trim()
        if (address.isNullOrBlank()) return Posted.Failed("Set the PC's Tailscale name in Settings first.")
        return try {
            val answer =
                client.post("http://${withPort(address)}/commands") {
                    contentType(ContentType.Application.Json)
                    setBody(encodePcCommand(command))
                }
            Posted.Answered(decodePcMessage(answer.bodyAsText()))
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            Posted.Failed("Couldn't reach the PC: ${failure.message ?: failure.javaClass.simpleName}")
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

                        is Candidates -> {
                            send(PcLinkState.Unreachable(UNEXPECTED))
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

        // An answer of the wrong kind (a PC app that doesn't follow the
        // contract).
        const val UNEXPECTED = "The PC app's answer wasn't what was asked for."

        // `hyte.tailnet.ts.net` → `hyte.tailnet.ts.net:4870`; an address that
        // names its port keeps it.
        fun withPort(address: String) = if (':' in address) address else "$address:$DEFAULT_PC_PORT"
    }
}
