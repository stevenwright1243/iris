package io.github.stevenwright1243.iris.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import java.net.URLEncoder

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

    /** The PC app speaks protocol [pcVersion], not this phone app's ([PROTOCOL_VERSION]). */
    data class VersionMismatch(
        val pcVersion: Int,
    ) : PcLinkState

    /** The PC app can't be reached, and hasn't been since [since] (milliseconds since 1970). */
    data class Unreachable(
        val reason: String,
        val since: Long,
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

/** What became of asking for a folder's listing. */
sealed interface ListingAnswer {
    data class Listed(
        val listing: FolderListing,
    ) : ListingAnswer

    /** Not done: why, in the PC app's words, or why it couldn't be reached. */
    data class NotDone(
        val message: String,
    ) : ListingAnswer
}

sealed interface AgentAnswer {
    data class Loaded(
        val settings: AgentSettings,
    ) : AgentAnswer

    data class Failed(
        val message: String,
    ) : AgentAnswer
}

interface PcLink {
    suspend fun agents(command: AgentCommand): AgentAnswer

    /** The connection's state, and the PC's full state while connected. */
    val state: Flow<PcLinkState>

    /**
     * Sends a command to the PC app; answered with the PC app's full state
     * after it, or with why it wasn't done. The named calls below (`start`,
     * `stop`...) are one-line helpers over this.
     */
    suspend fun send(command: PcCommand): CommandAnswer

    /** Asks the PC app what projects it could add, from its project folders. */
    suspend fun scan(): ScanAnswer

    /** Asks the PC app for the folders in [folder] (`""`: the drives). */
    suspend fun listFolder(folder: String): ListingAnswer

    /** A shortcut's icon (a PNG) in the version [tag] names, or null if it can't be had. */
    suspend fun shortcutIcon(
        shortcutId: String,
        tag: String,
    ): ByteArray?
}

// The named calls below are extension functions: functions added to `PcLink`
// from outside it, called like members (`pcLink.start(id)`). They keep the
// interface small, so a fake PC link has only a few members to write; a caller
// in another package imports each one (`import ...data.start`).

/** Asks the PC app to start a project. */
suspend fun PcLink.start(projectId: String): CommandAnswer = send(StartCommand(projectId))

/** Asks the PC app to stop a project. */
suspend fun PcLink.stop(projectId: String): CommandAnswer = send(StopCommand(projectId))

/** Asks the PC app to add a project. */
suspend fun PcLink.addProject(
    name: String,
    folder: String,
    command: String,
): CommandAnswer = send(AddProjectCommand(name, folder, command))

/** Asks the PC app to look in another folder for projects. */
suspend fun PcLink.addProjectFolder(folder: String): CommandAnswer = send(AddProjectFolderCommand(folder))

/** Asks the PC app to stop looking in a project folder. */
suspend fun PcLink.removeProjectFolder(folder: String): CommandAnswer = send(RemoveProjectFolderCommand(folder))

/** Asks the PC app to hide a found folder ([hidden]), or show it again. */
suspend fun PcLink.setFolderHidden(
    folder: String,
    hidden: Boolean,
): CommandAnswer = send(if (hidden) HideFolderCommand(folder) else ShowFolderCommand(folder))

/** Asks the PC app to rename a project and change its command and web address (blank: none). */
suspend fun PcLink.editProject(
    projectId: String,
    name: String,
    command: String,
    webAddress: String,
): CommandAnswer = send(EditProjectCommand(projectId, name, command, webAddress))

/** Asks the PC app to put the projects in this order. */
suspend fun PcLink.reorderProjects(projectIds: List<String>): CommandAnswer = send(ReorderProjectsCommand(projectIds))

/** Asks the PC app to take a project off its list (it isn't stopped). */
suspend fun PcLink.removeProject(projectId: String): CommandAnswer = send(RemoveProjectCommand(projectId))

/** Taps a shortcut: [doing] is `on`, `off`, `open`, `close` or `run`. */
suspend fun PcLink.shortcut(
    shortcutId: String,
    doing: String,
): CommandAnswer = send(ShortcutCommand(shortcutId, doing))

/** Asks the PC app to keep these as the words for dictation to get right. */
suspend fun PcLink.setDictationWords(words: List<String>): CommandAnswer = send(SetDictationWordsCommand(words))

/**
 * Asks the PC app to add one word to those, written as [word]; [heard], if
 * any, is what dictation writes in its place, to be swapped for it.
 */
suspend fun PcLink.addDictationWord(
    word: String,
    heard: String?,
): CommandAnswer = send(AddDictationWordCommand(word, heard))

/** Asks the PC app to write dictations in this style. */
suspend fun PcLink.setDictationStyle(style: DictationStyle): CommandAnswer = send(SetDictationStyleCommand(style))

/** Asks the PC app to turn its watch on T3 Code's threads on or off. */
suspend fun PcLink.setThreadWatch(on: Boolean): CommandAnswer = send(SetThreadWatchCommand(on))

/**
 * Asks the PC app to settle a thread in T3 Code. Answered once T3 Code
 * has, or with why not (T3 Code's own words when it refused).
 */
suspend fun PcLink.settleThread(threadId: String): CommandAnswer = send(SettleThreadCommand(threadId))

/**
 * Asks the PC app to close one of the heavy apps (by its id): its windows
 * asked to close, or with [force] its processes ended. Answered with the
 * full state, or with why not.
 */
suspend fun PcLink.closeApp(
    app: String,
    force: Boolean,
): CommandAnswer = send(CloseAppCommand(app, force))

/**
 * Asks the PC app to send every Chrome window's tabs to OneTab. Answered
 * with the full state once OneTab's page shows, or with why not.
 */
suspend fun PcLink.oneTab(): CommandAnswer = send(OneTabCommand)

/**
 * The real PC link: its connection is [pcConnection] to the address saved
 * (reconnecting with backoff, the version check, unreachable since), and it
 * sends commands (`POST /commands`) to the address saved at the time, both
 * through [transport]. It connects only while something collects [state]
 * (the projects screen, while it's on screen).
 */
@OptIn(ExperimentalCoroutinesApi::class)
class RealPcLink(
    private val pcAddress: Flow<String?>,
    private val transport: PcTransport = KtorPcTransport(),
) : PcLink {
    override suspend fun shortcutIcon(
        shortcutId: String,
        tag: String,
    ): ByteArray? {
        val address = pcAddress.first()?.trim()
        if (address.isNullOrBlank()) return null
        // `encode`: an id with odd characters still makes one path; the tag
        // makes each version of the icon its own address.
        val path = "/shortcuts/${URLEncoder.encode(shortcutId, "UTF-8")}/icon?v=$tag"
        return try {
            transport.getBytes(withPort(address), path)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            null
        }
    }

    override suspend fun agents(command: AgentCommand): AgentAnswer =
        when (val posted = post(command)) {
            is Posted.Failed -> {
                AgentAnswer.Failed(
                    if (command is SetAgent) {
                        "Couldn’t confirm the change. Refresh to check the saved choices."
                    } else {
                        posted.reason
                    },
                )
            }

            is Posted.Answered -> {
                when (val message = posted.message) {
                    is AgentSettings -> {
                        AgentAnswer.Loaded(message)
                    }

                    is PcError -> {
                        AgentAnswer.Failed(
                            if (message.code == "badRequest") {
                                "Update the PC app to use Agent settings."
                            } else {
                                message.message
                            },
                        )
                    }

                    else -> {
                        AgentAnswer.Failed(UNEXPECTED)
                    }
                }
            }
        }

    override suspend fun scan(): ScanAnswer =
        when (val posted = post(ScanCommand)) {
            is Posted.Failed -> {
                ScanAnswer.NotDone(posted.reason)
            }

            is Posted.Answered -> {
                when (val message = posted.message) {
                    is Candidates -> ScanAnswer.Found(message.candidates)
                    is PcError -> ScanAnswer.NotDone(message.message)
                    else -> ScanAnswer.NotDone(UNEXPECTED)
                }
            }
        }

    override suspend fun listFolder(folder: String): ListingAnswer =
        when (val posted = post(ListFolderCommand(folder))) {
            is Posted.Failed -> {
                ListingAnswer.NotDone(posted.reason)
            }

            is Posted.Answered -> {
                when (val message = posted.message) {
                    is FolderListing -> ListingAnswer.Listed(message)
                    is PcError -> ListingAnswer.NotDone(message.message)
                    else -> ListingAnswer.NotDone(UNEXPECTED)
                }
            }
        }

    // Sends a command that answers with the new full state.
    override suspend fun send(command: PcCommand): CommandAnswer =
        when (val posted = post(command)) {
            is Posted.Failed -> {
                CommandAnswer.NotDone(posted.reason)
            }

            is Posted.Answered -> {
                when (val message = posted.message) {
                    is FullState -> CommandAnswer.Done(message)
                    is PcError -> CommandAnswer.NotDone(message.message)
                    else -> CommandAnswer.NotDone(UNEXPECTED)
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
            val answer = transport.postCommand(withPort(address), encodePcCommand(command))
            Posted.Answered(decodePcMessage(answer))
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
            if (address.isNullOrBlank()) {
                flowOf(PcLinkState.NoPcAddress)
            } else {
                pcConnection(withPort(address.trim()), transport)
            }
        }
}

/**
 * The PC app's `name:port`: `hyte.tailnet.ts.net` → `hyte.tailnet.ts.net:4870`;
 * an address that names its port keeps it.
 */
fun withPort(address: String) = if (':' in address) address else "$address:$DEFAULT_PC_PORT"
