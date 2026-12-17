package io.github.stevenwright1243.iris.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

// What the PC app sends the phone app: the Kotlin side of the contract. The
// repo's `contract/` folder shows each message by example; the unit tests
// parse those same files, as the PC app's tests do.

/** The protocol version this phone app was built for. */
const val PROTOCOL_VERSION = 1

/** The PC app's port unless the PC's address names another. */
const val DEFAULT_PC_PORT = 4870

// `sealed`: these are the only kinds of message. Each is told apart by its
// `type` field, which kotlinx.serialization reads to pick the class whose
// `@SerialName` matches.
@Serializable
sealed interface PcMessage

/** Everything the phone app shows, sent whole on every change. */
@Serializable
@SerialName("fullState")
data class FullState(
    val protocolVersion: Int,
    val projects: List<Project>,
    /** Where the PC app looks for projects to add. */
    val projectFolders: List<String> = emptyList(),
    /** The shortcut buttons, in the PC app's order; none from an older PC app. */
    val shortcuts: List<Shortcut> = emptyList(),
    /** The PC app's watch on T3 Code's threads; off from an older PC app, which doesn't send it. */
    val threadWatch: ThreadWatch = ThreadWatch(),
    /** The LG, as its shortcut switch says; null without such a switch, or from an older PC app. */
    val lg: LgState? = null,
    /** The video playing on the PC, or the last one played while still open; null if none, or from an older PC app. */
    val nowPlaying: NowPlaying? = null,
    /** Discord on the PC, while its window is open; null otherwise, or from an older PC app. */
    val discord: DiscordInfo? = null,
    /** What the AI stack holds of the PC; null while not read (or no stack file). */
    val resources: Resources? = null,
    /** The user's own words for dictation to get right, as they write them. */
    val dictationWords: List<String> = emptyList(),
    /** How dictations are written; formal from a PC app that doesn't say. */
    val dictationStyle: DictationStyle = DictationStyle.Formal,
) : PcMessage

/** How dictations are written. */
@Serializable
enum class DictationStyle {
    /** Capitals and punctuation. */
    @SerialName("formal")
    Formal,

    /** Capitals, less punctuation. */
    @SerialName("casual")
    Casual,

    /** No capitals, and no punctuation but question marks. */
    @SerialName("veryCasual")
    VeryCasual,
}

/** Memory in use and in all, in MiB. */
@Serializable
data class MemoryAmount(
    val usedMiB: Long,
    val totalMiB: Long,
)

/** One running engine of the AI stack, and what it holds. */
@Serializable
data class EngineUse(
    val id: String,
    val name: String,
    /** "gpu" or "cpu": where it runs its models. */
    val device: String,
    /** The RAM its processes hold now. */
    val ramMiB: Long,
    /** What it's working on now, in a word ("rendering"); null while idle. */
    val doing: String? = null,
    /** On the GPU, what it holds there, in words; null if nothing. */
    val holds: String? = null,
)

/** One of the heaviest apps on the PC: all the processes of one program, added up. */
@Serializable
data class HeavyApp(
    /** What [CloseAppCommand] names it by. */
    val id: String,
    val name: String,
    /** The RAM its processes hold now. */
    val ramMiB: Long,
    /** The graphics card's memory they hold; null if none or the PC can't say. */
    val gpuMiB: Long? = null,
    /** Chrome's line: a OneTab button beside it sends [OneTabCommand]. */
    val oneTab: Boolean = false,
)

/** What the PC holds in use (the main screen's header and Resources panel). */
@Serializable
data class Resources(
    /** The graphics card's memory; null if the PC can't say. */
    val gpu: MemoryAmount? = null,
    val ram: MemoryAmount,
    /** The processor's use, 0 to 100; null until read twice. */
    val cpuPercent: Int? = null,
    /** The engines running, in the stack file's order. */
    val engines: List<EngineUse> = emptyList(),
    /** The heaviest apps on the PC, heaviest first. */
    val apps: List<HeavyApp> = emptyList(),
    val activity: JobActivity? = null,
)

@Serializable
data class JobActivity(
    val jobs: List<Reservation> = emptyList(),
    val unavailable: Boolean = false,
    val conflict: String? = null,
    val reported: String? = null,
)

@Serializable
data class Reservation(
    val engine: String,
    val owner: String,
    val project: String,
    val workload: String,
    val ramMiB: Long,
    val gpu: String? = null,
)

/** The LG's state, as its shortcut switch says. */
@Serializable
enum class LgState {
    @SerialName("on")
    On,

    @SerialName("off")
    Off,

    /** Couldn't be told, or a word this version doesn't know. */
    @SerialName("unknown")
    Unknown,
}

/** A video on the PC, in a web browser or VLC: playing now, or the last one that played. */
@Serializable
data class NowPlaying(
    val title: String,
    /** The app it's in, for the user: "Chrome", "VLC"... */
    val app: String,
    val playing: Boolean,
)

/** Discord on the PC: muted and deafened (null when unknown), and the voice channel it's in, if any. */
@Serializable
data class DiscordInfo(
    val muted: Boolean? = null,
    val deafened: Boolean? = null,
    val voice: DiscordVoiceChannel? = null,
)

/** The voice channel Discord is in, its server, and whether it's streaming there. */
@Serializable
data class DiscordVoiceChannel(
    val channel: String,
    val server: String = "",
    val live: Boolean = false,
)

/**
 * The PC app's watch on T3 Code's threads (each a conversation with a coding
 * agent, in T3 Code on the PC): whether it's [on], and while it is, how many
 * threads are [working] and how many are [waiting] on the user now, and the
 * [news]. While the PC app can't read T3 Code's threads, [problem] says why,
 * in words for the user.
 */
@Serializable
data class ThreadWatch(
    val on: Boolean = false,
    val working: Int = 0,
    val waiting: Int = 0,
    /** The threads waiting on the user, then those working; none from an older PC app. */
    val active: List<ActiveThread> = emptyList(),
    /** Newest first: the threads that have stopped since the watch was turned on. */
    val news: List<ThreadNews> = emptyList(),
    /**
     * Newest first: the threads that stopped last, whenever that was, so the
     * same after the PC app starts again; not news, so never told. Null
     * from an older PC app.
     */
    val recent: List<ThreadNews>? = null,
    val problem: String? = null,
)

/** A thread working, or waiting on the user, now ([what]). */
@Serializable
data class ActiveThread(
    val threadId: String,
    /** The thread's title in T3 Code. */
    val title: String,
    /** Its project's title in T3 Code; blank if T3 Code names none. */
    val project: String = "",
    val what: ActiveThreadKind = ActiveThreadKind.Unknown,
    /** The thread's own page (https), to open; null if the PC app doesn't know it. */
    val link: String? = null,
)

/** Whether an active thread is working or waiting on the user. */
@Serializable
enum class ActiveThreadKind {
    @SerialName("working")
    Working,

    @SerialName("waiting")
    Waiting,

    /** Never sent: what a kind this version can't read becomes. */
    Unknown,
}

/** One piece of thread news: a thread that has stopped, and why ([what]). At most one per thread. */
@Serializable
data class ThreadNews(
    /** Tells this piece of news from any other, so each is told once. */
    val id: String,
    val threadId: String,
    /** The thread's title in T3 Code. */
    val title: String,
    /** Its project's title in T3 Code; blank if T3 Code names none. */
    val project: String = "",
    val what: ThreadNewsKind = ThreadNewsKind.Unknown,
    /** When it stopped (an ISO time); blank if T3 Code doesn't say. */
    val at: String = "",
    /** Why it failed, or what it waits on the user for; null when there's no more to say. */
    val detail: String? = null,
    /** The thread's own page (https), to open; null if the PC app doesn't know it. */
    val link: String? = null,
)

/** Why a thread is in the news. */
@Serializable
enum class ThreadNewsKind {
    @SerialName("finished")
    Finished,

    @SerialName("failed")
    Failed,

    /** Waiting on the user: a question to answer, something to approve. */
    @SerialName("waiting")
    Waiting,

    /** Never sent: what a kind this version can't read becomes. */
    Unknown,
}

/** One button in the shortcut grid: one tap does one thing on the PC. */
@Serializable
data class Shortcut(
    val id: String,
    val name: String,
    val kind: ShortcutKind = ShortcutKind.Unknown,
    val state: ShortcutState = ShortcutState.Unknown,
    /** A tag that changes with its icon (`GET /shortcuts/<id>/icon`); null if it has none. */
    val icon: String? = null,
    /** What its last tap came to, when that's worth saying; shown once it stops being busy. */
    val outcome: ShortcutOutcome? = null,
    /** A switch that can warn while it's on: worth watching in the background then. */
    val canWarn: Boolean = false,
    /** What needs the user, in words for them, while it's on; null when nothing does. */
    val warning: String? = null,
    /** The Android app that goes with it (a package name), which its warning opens; null if none. */
    val phoneApp: String? = null,
    /** Shown on the Picture page (under the LG's resolution button) instead of in the shortcut grid. */
    val onPicturePage: Boolean = false,
    /**
     * What's at work that a tap would cut short, in words for the user (Stop
     * AI's "ComfyUI is rendering."): asked about first, offering now or when
     * idle. Null when nothing is.
     */
    val askFirst: String? = null,
)

/** A switch (on and off), an app (opened and closed) or an action (one command). */
@Serializable
enum class ShortcutKind {
    @SerialName("switch")
    Switch,

    @SerialName("app")
    App,

    @SerialName("action")
    Action,

    /** Never sent: what a kind this version can't read becomes. */
    Unknown,
}

/** On (a switch on, an app running), off, busy with a tap, or unknown. */
@Serializable
enum class ShortcutState {
    @SerialName("on")
    On,

    @SerialName("off")
    Off,

    @SerialName("busy")
    Busy,

    /** An app running whose health address doesn't answer yet (an engine loading its model); a tap closes it. */
    @SerialName("starting")
    Starting,

    /** Sent for a switch the PC app can't tell; also what a state this version can't read becomes. */
    @SerialName("unknown")
    Unknown,
}

/** What a tap came to: why it didn't work ([ok] false), or what an action said. */
@Serializable
data class ShortcutOutcome(
    val ok: Boolean,
    val text: String,
)

/** One of the user's projects on the PC. */
@Serializable
data class Project(
    val id: String,
    val name: String,
    val folder: String,
    val command: String,
    val order: Int,
    // A default, so a state this version doesn't know (from a newer PC app),
    // or none at all (an older one), reads as Unknown; see `json` below.
    val state: ProjectState = ProjectState.Unknown,
    /** Why the last start didn't work, in the PC app's words; only when failed. */
    val failure: String? = null,
    /** The page it serves (http or https), for the Open button; null if it has none. */
    val webAddress: String? = null,
    /**
     * A guest page (ADR 0005, mobile novels): shown as a row of its own,
     * its Open showing [webAddress] inside Iris rather than in the browser.
     */
    val guestPage: Boolean = false,
)

/** Whether a project is running on the PC, however it was started. */
@Serializable
enum class ProjectState {
    @SerialName("running")
    Running,

    @SerialName("stopped")
    Stopped,

    /** Asked to start, and not yet seen running. */
    @SerialName("starting")
    Starting,

    /** The last start didn't work (`Project.failure` says why). */
    @SerialName("failed")
    Failed,

    /** Asked to stop, and not yet gone. */
    @SerialName("stopping")
    Stopping,

    /** Never sent by the PC app: what a state this version can't read becomes. */
    Unknown,
}

/** The answer to a scan: the folders the PC app could add as projects. */
@Serializable
@SerialName("candidates")
data class Candidates(
    val candidates: List<Candidate>,
) : PcMessage

/** A folder the PC app found that could be a project. */
@Serializable
data class Candidate(
    val folder: String,
    /** The folder's name, what to call it unless the user says otherwise. */
    val name: String,
    /** The commands found in it: its package.json's scripts, then launcher files. */
    val commands: List<String> = emptyList(),
    /** Whether it's a project already (one project per folder). */
    val added: Boolean = false,
    /** Whether the user hid it; shown apart, to show again. */
    val hidden: Boolean = false,
)

/**
 * The folders in a folder on the PC, for the folder browser. The drives are
 * the listing of `""`, whose [parent] is null; a drive's parent is `""`.
 */
@Serializable
@SerialName("folderListing")
data class FolderListing(
    val folder: String,
    val parent: String? = null,
    /** The folders in it, by name; never files. */
    val folders: List<FolderEntry> = emptyList(),
    /** The commands found in it, as the PC app finds them for found folders. */
    val commands: List<String> = emptyList(),
) : PcMessage

/** A folder in a [FolderListing]: its name, and its full path to go into it. */
@Serializable
data class FolderEntry(
    val name: String,
    val folder: String,
)

/** An error, with a code to act on and words for the user. */
@Serializable
@SerialName("error")
data class PcError(
    val code: String,
    val message: String,
) : PcMessage

// Fields this version doesn't know (from a newer PC app) are skipped, and
// (`coerceInputValues`) a value it doesn't know in a field with a default,
// such as a new project state, becomes that default.
private val json =
    Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
    }

/** Reads one message from the PC app; throws if it isn't one. */
fun decodePcMessage(text: String): PcMessage = json.decodeFromString(PcMessage.serializer(), text)

/**
 * The protocol version of a full state, read on its own so it's found even
 * when the rest can't be read (a PC app too new or too old); null for any
 * other message, or text that isn't one. (`as?` gives null instead of
 * failing when the value isn't of that kind.)
 */
fun protocolVersionOf(text: String): Int? {
    val message = runCatching { json.parseToJsonElement(text) }.getOrNull() as? JsonObject ?: return null
    val type = (message["type"] as? JsonPrimitive)?.contentOrNull
    return if (type == "fullState") (message["protocolVersion"] as? JsonPrimitive)?.intOrNull else null
}

// What the phone app asks the PC app to do (`POST /commands`), each tagged
// with its `type`, as the messages are.
@Serializable
sealed interface PcCommand

// On demand only. The PC owns the settings and resolves the engine catalog.
@Serializable
sealed interface AgentCommand : PcCommand

@Serializable
@SerialName("getAgentSettings")
data class GetAgentSettings(
    val projectId: String? = null,
    val skills: Boolean = false,
) : AgentCommand

@Serializable
@SerialName("setCollection")
data class SetCollection(
    val projectId: String,
    val pack: String,
    val enabled: Boolean,
    val revision: String,
) : AgentCommand

@Serializable
data class SkillPack(
    val name: String,
    val state: String,
    val skills: List<String>,
)

@Serializable
data class SkillInventory(
    val revision: String,
    val globalSkills: List<String>,
    val projectSkills: List<String>,
    val manual: List<String>,
    val parked: List<String>,
    val packs: List<SkillPack>,
)

@Serializable
@SerialName("setAgent")
data class SetAgent(
    val revision: String,
    val role: String,
    val choice: String,
    val engine: String? = null,
    val model: String? = null,
    val provider: String? = null,
    val effort: String? = null,
    val projectId: String? = null,
) : AgentCommand

@Serializable
@SerialName("agentSettings")
data class AgentSettings(
    val revision: String,
    val reasoner: AgentProfile,
    val worker: AgentProfile,
    val tools: String,
    val engines: List<AgentEngine>,
    val local: LocalModel? = null,
    val catalogUnavailable: Boolean = false,
    val projectId: String? = null,
    val projects: List<AgentProject> = emptyList(),
    val overrides: List<String> = emptyList(),
    val hosted: List<HostedModel> = emptyList(),
    val notices: List<String> = emptyList(),
    val skills: SkillInventory? = null,
) : PcMessage

@Serializable
data class AgentProject(
    val id: String,
    val name: String,
)

@Serializable
data class HostedModel(
    val provider: String,
    val model: String,
    val efforts: List<String>,
)

@Serializable
data class AgentProfile(
    val inherit: Boolean = false,
    val provider: String = "",
    val model: String = "",
    val effort: String = "",
)

@Serializable
data class LocalModel(
    val engine: String,
    val model: String,
)

@Serializable
data class AgentEngine(
    val engine: String,
    val device: String,
    val status: String,
    val models: List<EngineModel>,
)

@Serializable
data class EngineModel(
    val id: String,
    val state: String? = null,
)

/**
 * Tap a shortcut: [doing] is `on` or `off` for a switch, `open` or `close` for
 * an app, `run` for an action. Asking for what already is changes nothing.
 */
@Serializable
@SerialName("shortcut")
data class ShortcutCommand(
    val shortcutId: String,
    @SerialName("do") val doing: String,
) : PcCommand

/** Keep these as the words for dictation to get right, in place of the ones before. */
@Serializable
@SerialName("setDictationWords")
data class SetDictationWordsCommand(
    val words: List<String>,
) : PcCommand

/**
 * Add one word to the words for dictation to get right, the others kept:
 * written as [word], and [heard], if any, is what dictation writes in its
 * place ("mellow", for "Melo"). `heard` is left out of the JSON while null.
 */
@Serializable
@SerialName("addDictationWord")
data class AddDictationWordCommand(
    val word: String,
    val heard: String? = null,
) : PcCommand

/** Have dictations written in this style from now on, the phone's and the PC's. */
@Serializable
@SerialName("setDictationStyle")
data class SetDictationStyleCommand(
    val style: DictationStyle,
) : PcCommand

/** Turn the PC app's watch on T3 Code's threads on or off. */
@Serializable
@SerialName("setThreadWatch")
data class SetThreadWatchCommand(
    val on: Boolean,
) : PcCommand

/** Settle a thread in T3 Code, by its id, as T3 Code's own Settle does. */
@Serializable
@SerialName("settleThread")
data class SettleThreadCommand(
    val threadId: String,
) : PcCommand

/**
 * Close one of the heavy apps, by its id: its windows are asked to close, or
 * with [force] (the second press) its processes are ended. `force` is left
 * out of the JSON while false, as the example shows.
 */
@Serializable
@SerialName("closeApp")
data class CloseAppCommand(
    val app: String,
    val force: Boolean = false,
) : PcCommand

/** Send the tabs of every Chrome window to OneTab (the Chrome extension). */
@Serializable
@SerialName("oneTab")
data object OneTabCommand : PcCommand

/** Start a project, by its id. */
@Serializable
@SerialName("start")
data class StartCommand(
    val projectId: String,
) : PcCommand

/** Stop a project, by its id: its windows asked to close, then the rest ended. */
@Serializable
@SerialName("stop")
data class StopCommand(
    val projectId: String,
) : PcCommand

/** Look in the project folders for projects to add; answered with [Candidates]. */
@Serializable
@SerialName("scan")
data object ScanCommand : PcCommand

/** List the folders in a folder on the PC (`""`: the drives); answered with [FolderListing]. */
@Serializable
@SerialName("listFolder")
data class ListFolderCommand(
    val folder: String,
) : PcCommand

/** Add a project: a folder and the command that starts it, with a name. */
@Serializable
@SerialName("addProject")
data class AddProjectCommand(
    val name: String,
    val folder: String,
    val command: String,
) : PcCommand

/** Add a folder for the PC app to look in for projects. */
@Serializable
@SerialName("addProjectFolder")
data class AddProjectFolderCommand(
    val folder: String,
) : PcCommand

/** Stop looking in a project folder; nothing in it is touched. */
@Serializable
@SerialName("removeProjectFolder")
data class RemoveProjectFolderCommand(
    val folder: String,
) : PcCommand

/** Hide a folder from those the PC app finds to add; one hidden already stays as it is. */
@Serializable
@SerialName("hideFolder")
data class HideFolderCommand(
    val folder: String,
) : PcCommand

/** Show a hidden folder again among those the PC app finds to add. */
@Serializable
@SerialName("showFolder")
data class ShowFolderCommand(
    val folder: String,
) : PcCommand

/**
 * Rename a project and change its command and web address; its id and folder
 * stay. A blank name means the folder's; a blank web address, none.
 */
@Serializable
@SerialName("editProject")
data class EditProjectCommand(
    val projectId: String,
    val name: String,
    val command: String,
    val webAddress: String,
) : PcCommand

/** Put these projects first, in this order; any left out follow, in the order they had. */
@Serializable
@SerialName("reorderProjects")
data class ReorderProjectsCommand(
    val projectIds: List<String>,
) : PcCommand

/** Take a project off the list; nothing on the PC is stopped or deleted. */
@Serializable
@SerialName("removeProject")
data class RemoveProjectCommand(
    val projectId: String,
) : PcCommand

/** Writes a command as the PC app reads it. */
fun encodePcCommand(command: PcCommand): String = json.encodeToString(PcCommand.serializer(), command)

// Dictation (`/dictate`): the phone app's end, after the speech, and the PC
// app's one answer.

/** What the phone app sends once the user has finished speaking. */
const val DICTATION_END = """{"type":"dictationEnd"}"""

@Serializable
sealed interface DictationAnswer

/** What the user said, to put in the field (`""` for nothing), and whether to press Enter after it. */
@Serializable
@SerialName("dictationText")
data class DictationText(
    val text: String,
    val pressEnter: Boolean = false,
) : DictationAnswer

/** Why it couldn't be told, in words for the user. */
@Serializable
@SerialName("dictationFailed")
data class DictationFailed(
    val message: String,
) : DictationAnswer

/** Reads the PC app's answer to a dictation; throws if it isn't one. */
fun decodeDictationAnswer(text: String): DictationAnswer = json.decodeFromString(DictationAnswer.serializer(), text)

/**
 * What the phone app saw, for the agent working on it (`POST /phone-log`,
 * PhoneLog.kt): the PC app adds each line to phone-log.txt. [at] is when
 * (ISO 8601, UTC), [tag] which part of the app.
 */
@Serializable
data class PhoneLogMessage(
    // Always "phoneLog": a plain field, as this message has no sealed parent
    // to write it.
    val type: String,
    val lines: List<PhoneLogLine>,
)

@Serializable
data class PhoneLogLine(
    val at: String,
    val tag: String,
    val text: String,
)

fun encodePhoneLog(lines: List<PhoneLogLine>): String =
    json.encodeToString(PhoneLogMessage.serializer(), PhoneLogMessage("phoneLog", lines))
