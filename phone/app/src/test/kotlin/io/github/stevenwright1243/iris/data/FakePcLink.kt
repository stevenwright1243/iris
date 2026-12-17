package io.github.stevenwright1243.iris.data

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow

/** What [FakePcLink] answers when asked to list a folder it was not given. */
const val NO_SUCH_FOLDER = "That folder doesn't exist on the PC."

/**
 * A PC link for the state holders' tests: it records every command sent to
 * the PC app and holds each one until the test answers it.
 *
 * It has the same few members as [PcLink]; the named calls (`start`, `stop`...)
 * are extension functions over [send], so they land in [sent] too. The
 * read-only lists below (`started`, `tapped`...) are views of [sent], so a
 * test can check one kind of command.
 */
class FakePcLink : PcLink {
    override val state = MutableStateFlow<PcLinkState>(PcLinkState.Connecting)

    private val commands = mutableListOf<PcCommand>()

    /** Every command sent, in order. */
    val sent: List<PcCommand> get() = commands
    private var answer = CompletableDeferred<CommandAnswer>()

    /** Answers the command waiting for one. */
    fun answer(answer: CommandAnswer) {
        this.answer.complete(answer)
        this.answer = CompletableDeferred()
    }

    override suspend fun send(command: PcCommand): CommandAnswer {
        commands += command
        return answer.await()
    }

    /** The projects asked to start, and to stop, in order. */
    val started get() = sent.filterIsInstance<StartCommand>().map { it.projectId }
    val stopped get() = sent.filterIsInstance<StopCommand>().map { it.projectId }

    /** The shortcut taps asked for, in order: `<id> <do>`. */
    val tapped get() = sent.filterIsInstance<ShortcutCommand>().map { "${it.shortcutId} ${it.doing}" }

    /** The threads asked to be settled, in order. */
    val settled get() = sent.filterIsInstance<SettleThreadCommand>().map { it.threadId }

    /** What the thread watch was asked to be turned to, in order. */
    val threadWatchAsked get() = sent.filterIsInstance<SetThreadWatchCommand>().map { it.on }

    /**
     * The folders asked to be hidden (true) or shown (false), in order, each
     * by its name (the last part of its path), as the tests name them.
     */
    val hidings: List<Pair<String, Boolean>>
        get() =
            sent.mapNotNull {
                when (it) {
                    is HideFolderCommand -> it.folder.substringAfterLast('\\') to true
                    is ShowFolderCommand -> it.folder.substringAfterLast('\\') to false
                    else -> null
                }
            }

    /** The scan's answer, once a test gives it. */
    val scanned = CompletableDeferred<ScanAnswer>()

    override suspend fun agents(command: AgentCommand): AgentAnswer = error("Unexpected agent command")

    override suspend fun scan(): ScanAnswer = scanned.await()

    /** The folders the PC has, by path; any other can't be listed. */
    val listings = mutableMapOf<String, ListingAnswer>()

    override suspend fun listFolder(folder: String): ListingAnswer =
        listings[folder] ?: ListingAnswer.NotDone(NO_SUCH_FOLDER)

    /** The icons asked for, as `<id>?<tag>`; each answered with those bytes. */
    val iconsAsked = mutableListOf<String>()

    override suspend fun shortcutIcon(
        shortcutId: String,
        tag: String,
    ): ByteArray {
        iconsAsked += "$shortcutId?$tag"
        return "$shortcutId?$tag".toByteArray()
    }
}
