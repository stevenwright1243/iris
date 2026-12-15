package io.github.stevenwright1243.iris.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

// The picture's messages: the Kotlin side of the contract's `/picture`
// WebSocket (contract/README.md). They carry WebRTC's set-up between the
// phone app and the PC app's picture sender, the LG's size, and the
// viewer's clicks and keys; the picture and sound themselves go by WebRTC.

/** What the PC app sends on `/picture`. */
@Serializable
sealed interface PictureFromPc

/** What the phone app sends on `/picture`. */
@Serializable
sealed interface PictureFromPhone

/** The PC app's offer: what it will send (WebRTC's session description). */
@Serializable
@SerialName("offer")
data class PictureOffer(
    val sdp: String,
) : PictureFromPc

/** The phone app's answer to the offer: what it will take. */
@Serializable
@SerialName("answer")
data class PictureAnswer(
    val sdp: String,
) : PictureFromPhone

/**
 * An address one side can be reached at (WebRTC's ICE candidate), sent
 * either way; [sdpMid] and [sdpMLineIndex] say which media it's for.
 */
@Serializable
@SerialName("candidate")
data class PictureCandidate(
    val candidate: String,
    val sdpMid: String?,
    val sdpMLineIndex: Int?,
) : PictureFromPc,
    PictureFromPhone

/** The mouse button a click uses: left for a tap, right for a long press. */
@Serializable
enum class MouseButton {
    @SerialName("left")
    Left,

    @SerialName("right")
    Right,
}

/**
 * A click on the LG at [x], [y]: fractions (0 to 1) of the whole LG from its
 * top left, worked out from the view shown.
 */
@Serializable
@SerialName("click")
data class PictureClick(
    val x: Double,
    val y: Double,
    val button: MouseButton,
) : PictureFromPhone

/** Hover mode's tap: the PC's cursor moved to [x], [y] on the LG (fractions), no click. */
@Serializable
@SerialName("hover")
data class PictureHover(
    val x: Double,
    val y: Double,
) : PictureFromPhone

/** Hover mode turned off: the PC's cursor parked in the middle of its other monitor (the HP). */
@Serializable
@SerialName("parkCursor")
data object PictureParkCursor : PictureFromPhone

/** Text typed on the phone, for the program with keyboard focus on the PC. */
@Serializable
@SerialName("text")
data class PictureText(
    val text: String,
) : PictureFromPhone

/** The keys the phone app can press on the PC, beside typed text. */
@Serializable
enum class PictureKeyName {
    @SerialName("enter")
    Enter,

    @SerialName("backspace")
    Backspace,

    // The keys bar's extended keys and the F keys.
    @SerialName("esc")
    Esc,

    @SerialName("tab")
    Tab,

    @SerialName("delete")
    Delete,

    @SerialName("left")
    Left,

    @SerialName("up")
    Up,

    @SerialName("right")
    Right,

    @SerialName("down")
    Down,

    @SerialName("home")
    Home,

    @SerialName("end")
    End,

    @SerialName("pageUp")
    PageUp,

    @SerialName("pageDown")
    PageDown,

    @SerialName("insert")
    Insert,

    @SerialName("printScreen")
    PrintScreen,

    @SerialName("pause")
    Pause,

    @SerialName("f1")
    F1,

    @SerialName("f2")
    F2,

    @SerialName("f3")
    F3,

    @SerialName("f4")
    F4,

    @SerialName("f5")
    F5,

    @SerialName("f6")
    F6,

    @SerialName("f7")
    F7,

    @SerialName("f8")
    F8,

    @SerialName("f9")
    F9,

    @SerialName("f10")
    F10,

    @SerialName("f11")
    F11,

    @SerialName("f12")
    F12,

    // The PC's own volume (Windows' volume keys).
    @SerialName("volumeUp")
    VolumeUp,

    @SerialName("volumeDown")
    VolumeDown,

    @SerialName("volumeMute")
    VolumeMute,
}

/** The keys bar's sticky modifiers. */
@Serializable
enum class ModifierName {
    @SerialName("shift")
    Shift,

    @SerialName("ctrl")
    Ctrl,

    @SerialName("alt")
    Alt,

    @SerialName("win")
    Win,
}

/** A sticky modifier: off, on for the next action only, or held until tapped off. */
@Serializable
enum class ModifierState {
    @SerialName("off")
    Off,

    @SerialName("once")
    Once,

    @SerialName("locked")
    Locked,
}

/** A tap on a sticky modifier (a quick second tap locks it). */
@Serializable
@SerialName("modifier")
data class PictureModifier(
    val modifier: ModifierName,
) : PictureFromPhone

/** The click-mode button: [modifier] held down on the PC ([held]) or let go. */
@Serializable
@SerialName("holdModifier")
data class PictureHoldModifier(
    val modifier: ModifierName,
    val held: Boolean,
) : PictureFromPhone

/** Each sticky modifier's state, from the PC app whenever one changes. */
@Serializable
@SerialName("modifiers")
data class PictureModifiers(
    val shift: ModifierState = ModifierState.Off,
    val ctrl: ModifierState = ModifierState.Off,
    val alt: ModifierState = ModifierState.Off,
    val win: ModifierState = ModifierState.Off,
) : PictureFromPc {
    operator fun get(modifier: ModifierName): ModifierState =
        when (modifier) {
            ModifierName.Shift -> shift
            ModifierName.Ctrl -> ctrl
            ModifierName.Alt -> alt
            ModifierName.Win -> win
        }
}

/**
 * The keys bar's shortcuts: key combinations, but [ShowLgDesktop] and
 * [CloseExplorer], which the PC app does itself.
 */
@Serializable
enum class ShortcutName {
    @SerialName("copy")
    Copy,

    @SerialName("cut")
    Cut,

    @SerialName("paste")
    Paste,

    @SerialName("undo")
    Undo,

    @SerialName("redo")
    Redo,

    @SerialName("selectAll")
    SelectAll,

    @SerialName("save")
    Save,

    @SerialName("find")
    Find,

    @SerialName("refresh")
    Refresh,

    @SerialName("fullScreen")
    FullScreen,

    @SerialName("newTab")
    NewTab,

    @SerialName("closeTab")
    CloseTab,

    @SerialName("reopenTab")
    ReopenTab,

    @SerialName("switchWindow")
    SwitchWindow,

    @SerialName("closeWindow")
    CloseWindow,

    @SerialName("showLgDesktop")
    ShowLgDesktop,

    @SerialName("fileExplorer")
    FileExplorer,

    @SerialName("closeExplorer")
    CloseExplorer,

    @SerialName("taskManager")
    TaskManager,

    @SerialName("screenshot")
    Screenshot,

    /** Windows' media play/pause, to the app in focus. */
    @SerialName("playPause")
    PlayPause,

    /** The skip buttons, for the app in focus: 5 seconds back or forward, back to the start, or the next video. */
    @SerialName("back5")
    Back5,

    @SerialName("forward5")
    Forward5,

    @SerialName("restart")
    Restart,

    @SerialName("nextMedia")
    NextMedia,

    /** Play/pause held: past the intro (Crunchyroll's Skip Intro, VLC's next chapter). */
    @SerialName("skipIntro")
    SkipIntro,
}

/** The zoom pad's middle button: where is the window in focus? */
@Serializable
@SerialName("askFocusedWindow")
data object PictureAskFocusedWindow : PictureFromPhone

/** A point on the LG, as fractions of it. */
@Serializable
data class LgPoint(
    val x: Double = 0.0,
    val y: Double = 0.0,
)

/** The middle of the window in focus on the LG, or null with none there. */
@Serializable
@SerialName("focusedWindow")
data class PictureFocusedWindow(
    val middle: LgPoint? = null,
) : PictureFromPc

/** Asked as Hermit Purple opens: is the front-most app on the LG full screen? */
@Serializable
@SerialName("askLgFullScreen")
data object PictureAskLgFullScreen : PictureFromPhone

/** Whether the front-most app on the LG is full screen there. */
@Serializable
@SerialName("lgFullScreen")
data class PictureLgFullScreen(
    val fullScreen: Boolean = false,
) : PictureFromPc

/** The whole-LG button: the front-most app on the LG gets focus. */
@Serializable
@SerialName("focusLgFront")
data object PictureFocusLgFront : PictureFromPhone

/** A shortcut, with the sticky modifiers that are on. */
@Serializable
@SerialName("shortcut")
data class PictureShortcut(
    val shortcut: ShortcutName,
) : PictureFromPhone

/**
 * The zoom pad's scroll buttons: the mouse wheel turned [notches] notches
 * (1 to 10 either way; positive is up) at [x], [y] on the LG (fractions).
 */
@Serializable
@SerialName("scroll")
data class PictureScroll(
    val x: Double,
    val y: Double,
    val notches: Int,
) : PictureFromPhone

/** Where a drag is: going down, moving, or lifting. */
@Serializable
enum class DragStage {
    @SerialName("start")
    Start,

    @SerialName("move")
    Move,

    @SerialName("end")
    End,
}

/** The LG's two resolutions, both at 165 Hz, with their sizes in real pixels. */
@Serializable
enum class LgMode(
    val width: Int,
    val height: Int,
) {
    @SerialName("4k")
    FourK(3840, 2160),

    @SerialName("5k2k")
    FiveKTwoK(5120, 2160),
}

/** The zoom pad's resolution buttons: the LG to [mode]. */
@Serializable
@SerialName("lgResolution")
data class PictureLgResolution(
    val mode: LgMode,
) : PictureFromPhone

/**
 * The zoom pad's mic button: the phone's mic [on] (sent on the picture's
 * connection; the PC app makes the virtual mic the helper plays it into
 * Windows' default) or off (Windows' devices from before come back).
 */
@Serializable
@SerialName("mic")
data class PictureMic(
    val on: Boolean,
) : PictureFromPhone

/**
 * The monitor the picture shows, taps land on and the window buttons
 * (quadrants, Place all, Fill) act on: the LG, or the HP.
 */
@Serializable
enum class ActiveMonitor {
    @SerialName("lg")
    Lg,

    @SerialName("hp")
    Hp,
}

/**
 * The quadrant row's monitor switch: [monitor] made the active monitor
 * (the HP turned to landscape and the LG kept at 5K2K; or the HP as it was).
 * No window moves. The PC app answers with [PictureActiveMonitor].
 */
@Serializable
@SerialName("setActiveMonitor")
data class PictureSetActiveMonitor(
    val monitor: ActiveMonitor,
) : PictureFromPhone

/**
 * The active monitor, from the PC app: after each [PictureSetActiveMonitor]
 * (also one that failed), and as the picture opens while it's the HP (it
 * starts as the LG each time). One this version doesn't know reads as the LG.
 */
@Serializable
@SerialName("activeMonitor")
data class PictureActiveMonitor(
    val monitor: ActiveMonitor = ActiveMonitor.Lg,
) : PictureFromPc

/**
 * The size of the monitor the picture shows now (the active monitor), from
 * the PC app: when the picture opens and after it changes.
 */
@Serializable
@SerialName("lg")
data class PictureLg(
    val width: Int = 0,
    val height: Int = 0,
) : PictureFromPc

/** A drag on the LG (drag mode) at [x], [y] (fractions of the LG). */
@Serializable
@SerialName("drag")
data class PictureDrag(
    val stage: DragStage,
    val x: Double,
    val y: Double,
) : PictureFromPhone

/** A key pressed [times] times (1 to 200) on the PC. */
@Serializable
@SerialName("key")
data class PictureKey(
    val key: PictureKeyName,
    val times: Int,
) : PictureFromPhone

/**
 * What the PC app's encoder is doing, once a second while connected, for the
 * readout: its name, the size and rate sent, the time to encode a frame,
 * what's holding it back (`none`, `bandwidth`, `cpu` or `other`), whether
 * the sound goes in stereo (`stereo`, `mono` or `none`), and whether the
 * phone's mic is arriving and playing into the virtual mic ([mic]; only the
 * picture helper says).
 */
@Serializable
@SerialName("senderStats")
data class SenderStats(
    val encoder: String = "",
    val width: Int = 0,
    val height: Int = 0,
    val fps: Int = 0,
    val mbps: Double = 0.0,
    val encodeMs: Double = 0.0,
    val limitedBy: String = "",
    val sound: String = "",
    val mic: Boolean = false,
) : PictureFromPc

/** The LG's four quarters, each of which can have an app; [right] and [bottom] say which. */
@Serializable
enum class Quadrant(
    val right: Boolean,
    val bottom: Boolean,
) {
    @SerialName("topLeft")
    TopLeft(false, false),

    @SerialName("topRight")
    TopRight(true, false),

    @SerialName("bottomLeft")
    BottomLeft(false, true),

    @SerialName("bottomRight")
    BottomRight(true, true),
}

/**
 * A quadrant button: the quadrant's app brought forward to fill its quarter
 * of the LG, in front with keyboard focus (started first if it isn't open).
 */
@Serializable
@SerialName("quadrantApp")
data class PictureQuadrantApp(
    val quadrant: Quadrant,
) : PictureFromPhone

/**
 * [quadrant]'s app, just asked for, is full screen on the LG, and was only
 * brought to the front.
 */
@Serializable
@SerialName("quadrantFullScreen")
data class PictureQuadrantFullScreen(
    val quadrant: Quadrant,
) : PictureFromPc

/**
 * The zoom pad's Fill button, for the program window in focus, a step a
 * tap: maximized on the LG; then full screen (F11, or F in Chrome and VLC);
 * then out of full screen again. The PC app picks the step.
 */
@Serializable
@SerialName("fill")
data object PictureFill : PictureFromPhone

/** Place all: every quadrant's app brought forward in turn. */
@Serializable
@SerialName("placeAll")
data object PicturePlaceAll : PictureFromPhone

/** Asks for the quadrants' apps and the programs open now ([QuadrantChoices]). */
@Serializable
@SerialName("askQuadrantChoices")
data object PictureAskQuadrantChoices : PictureFromPhone

/** Picks a quadrant's app: an open program's [exe], or null for none. Answered with [QuadrantChoices]. */
@Serializable
@SerialName("setQuadrantApp")
data class PictureSetQuadrantApp(
    val quadrant: Quadrant,
    val exe: String?,
) : PictureFromPhone

/** A program with a window open on the PC: its [exe], [name] and front window's [title]. */
@Serializable
data class OpenProgram(
    val exe: String = "",
    val name: String = "",
    val title: String = "",
)

/**
 * A quadrant's app: its [name], its program's [exe] (the open program's own
 * path while it's [open], so it matches one of the programs listed).
 */
@Serializable
data class QuadrantAppInfo(
    val name: String = "",
    val exe: String = "",
    val open: Boolean = false,
)

/** Each quadrant's app (null: none). */
@Serializable
data class QuadrantApps(
    val topLeft: QuadrantAppInfo? = null,
    val topRight: QuadrantAppInfo? = null,
    val bottomLeft: QuadrantAppInfo? = null,
    val bottomRight: QuadrantAppInfo? = null,
) {
    operator fun get(quadrant: Quadrant): QuadrantAppInfo? =
        when (quadrant) {
            Quadrant.TopLeft -> topLeft
            Quadrant.TopRight -> topRight
            Quadrant.BottomLeft -> bottomLeft
            Quadrant.BottomRight -> bottomRight
        }
}

/** The quadrants' apps and the programs open now, front first. */
@Serializable
@SerialName("quadrantChoices")
data class QuadrantChoices(
    val quadrants: QuadrantApps = QuadrantApps(),
    val programs: List<OpenProgram> = emptyList(),
) : PictureFromPc

/** A saved web address. */
@Serializable
data class WebAddress(
    val id: String = "",
    val name: String = "",
    val url: String = "",
)

/** The saved web addresses, in order. */
@Serializable
@SerialName("webAddresses")
data class PictureWebAddresses(
    val addresses: List<WebAddress> = emptyList(),
) : PictureFromPc

/** Opens what was typed in Chrome as a new tab; saved first, with [name], if [save]. */
@Serializable
@SerialName("openWebAddress")
data class PictureOpenWebAddress(
    val address: String,
    val save: Boolean,
    val name: String,
) : PictureFromPhone

/** Removes a saved web address. */
@Serializable
@SerialName("removeWebAddress")
data class PictureRemoveWebAddress(
    val id: String,
) : PictureFromPhone

/** Whether Proton VPN is installed and running. */
@Serializable
@SerialName("protonVpn")
data class PictureProtonVpn(
    val installed: Boolean = false,
    val running: Boolean = false,
) : PictureFromPc

/** What Proton VPN's row asks for. */
@Serializable
enum class ProtonVpnDo {
    @SerialName("start")
    Start,

    @SerialName("quit")
    Quit,
}

/** Starts or quits Proton VPN. */
@Serializable
@SerialName("protonVpnDo")
data class PictureProtonVpnDo(
    @SerialName("do") val what: ProtonVpnDo,
) : PictureFromPhone

/** A video played in VLC: its [file], VLC's [name] for it, and when ([watchedAt], ISO). */
@Serializable
data class WatchedVideo(
    val file: String = "",
    val name: String = "",
    val watchedAt: String = "",
)

/** The last videos played in VLC, newest first. */
@Serializable
@SerialName("watchHistory")
data class PictureWatchHistory(
    val videos: List<WatchedVideo> = emptyList(),
) : PictureFromPc

/** Plays a video from the watch history again in VLC. */
@Serializable
@SerialName("playWatched")
data class PicturePlayWatched(
    val file: String,
) : PictureFromPhone

/** One of VLC's audio or subtitle tracks: VLC's [id] (-1 is Disable), its menu [name], whether [playing]. */
@Serializable
data class VlcTrack(
    val id: Int = 0,
    val name: String = "",
    val playing: Boolean = false,
)

/** What VLC says: not answering, nothing open, or the open video's file, tracks and volume. */
@Serializable
enum class VlcStateName {
    @SerialName("noVlc")
    NoVlc,

    @SerialName("nothingOpen")
    NothingOpen,

    @SerialName("open")
    Open,
}

/** VLC's state for its panel. */
@Serializable
@SerialName("vlc")
data class PictureVlc(
    val state: VlcStateName = VlcStateName.NoVlc,
    val file: String = "",
    val audio: List<VlcTrack> = emptyList(),
    val subtitles: List<VlcTrack> = emptyList(),
    val volume: Int? = null,
) : PictureFromPc

/** VLC's volume after a volume button (percent). */
@Serializable
@SerialName("vlcVolume")
data class PictureVlcVolume(
    val volume: Int = 0,
) : PictureFromPc

/** The VLC panel's buttons. */
@Serializable
enum class VlcButton {
    @SerialName("back5")
    Back5,

    @SerialName("playPause")
    PlayPause,

    @SerialName("forward5")
    Forward5,

    @SerialName("volumeDown")
    VolumeDown,

    @SerialName("volumeUp")
    VolumeUp,

    @SerialName("openFile")
    OpenFile,

    @SerialName("openFiles")
    OpenFiles,

    @SerialName("enqueue")
    Enqueue,

    @SerialName("close")
    Close,

    @SerialName("previousVideo")
    PreviousVideo,

    @SerialName("previousChapter")
    PreviousChapter,

    @SerialName("nextChapter")
    NextChapter,

    @SerialName("nextVideo")
    NextVideo,
}

@Serializable
@SerialName("askVlc")
data object PictureAskVlc : PictureFromPhone

@Serializable
@SerialName("vlcButton")
data class PictureVlcButton(
    val button: VlcButton,
) : PictureFromPhone

/** Audio or subtitles. */
@Serializable
enum class TrackKind {
    @SerialName("audio")
    Audio,

    @SerialName("subtitles")
    Subtitles,
}

@Serializable
@SerialName("vlcTrack")
data class PictureVlcTrack(
    val kind: TrackKind,
    val id: Int,
) : PictureFromPhone

/** A title in the video library: a folder with [videos] in it, or a film. */
@Serializable
data class LibraryTitle(
    val path: String = "",
    val name: String = "",
    val videos: Int = 0,
    val addedAt: String = "",
)

/** The video after the last one watched. */
@Serializable
data class UpNext(
    val file: String = "",
    val name: String = "",
    val title: String = "",
)

@Serializable
@SerialName("askLibrary")
data object PictureAskLibrary : PictureFromPhone

/** The video library (none [found] without its folder). */
@Serializable
@SerialName("videoLibrary")
data class PictureVideoLibrary(
    val folder: String = "",
    val found: Boolean = false,
    val titles: List<LibraryTitle> = emptyList(),
    val upNext: UpNext? = null,
) : PictureFromPc

@Serializable
@SerialName("askTitle")
data class PictureAskTitle(
    val path: String,
) : PictureFromPhone

/** A video in a title: its subfolder's heading in [group] (`""` for none). */
@Serializable
data class LibraryVideo(
    val file: String = "",
    val name: String = "",
    val group: String = "",
    val watched: Boolean = false,
)

/** A title's videos, in order. */
@Serializable
@SerialName("titleVideos")
data class PictureTitleVideos(
    val path: String = "",
    val videos: List<LibraryVideo> = emptyList(),
) : PictureFromPc

@Serializable
@SerialName("playFromLibrary")
data class PicturePlayFromLibrary(
    val file: String,
) : PictureFromPhone

/** Something to tell the user over the picture ("Starting Discord…"). */
@Serializable
@SerialName("notice")
data class PictureNotice(
    val message: String = "",
) : PictureFromPc

/** Why the picture can't be sent (`pictureFailed`), in words for the user. */
@Serializable
@SerialName("error")
data class PictureError(
    val code: String,
    val message: String,
) : PictureFromPc

/** Asks the PC app to tell the app in focus now and at each change, for the app button. */
@Serializable
@SerialName("watchFocusedApp")
data object PictureWatchFocusedApp : PictureFromPhone

/**
 * The app in focus on the PC: its program's [name] (no `.exe`), its [exe],
 * and its [icon] as a PNG in base64; all null with none in focus. While
 * it's Chrome showing Crunchyroll, [site] is `crunchyroll`.
 */
@Serializable
@SerialName("focusedApp")
data class PictureFocusedApp(
    val name: String? = null,
    val exe: String? = null,
    val icon: String? = null,
    val site: String? = null,
) : PictureFromPc

/**
 * File Explorer's menu: its folder shortcuts, full paths, in order, and the
 * folders of the videos last watched in VLC ([recent], newest first).
 */
@Serializable
@SerialName("explorerFolders")
data class PictureExplorerFolders(
    val folders: List<String> = emptyList(),
    val recent: List<String> = emptyList(),
) : PictureFromPc

/** The apps with menus' logos: their programs' icons as PNGs in base64, null if not found. */
@Serializable
data class AppLogos(
    val chrome: String? = null,
    val discord: String? = null,
    val explorer: String? = null,
    val vlc: String? = null,
    val qbittorrent: String? = null,
)

/** The logos of the apps with menus, for their menus' buttons. */
@Serializable
@SerialName("appIcons")
data class PictureAppIcons(
    val icons: AppLogos = AppLogos(),
) : PictureFromPc

@Serializable
@SerialName("askExplorerFolders")
data object PictureAskExplorerFolders : PictureFromPhone

/** Adds a folder shortcut: [folder] picked on the phone, or (null) the one File Explorer in focus shows. */
@Serializable
@SerialName("addExplorerFolder")
data class PictureAddExplorerFolder(
    val folder: String? = null,
) : PictureFromPhone

@Serializable
@SerialName("removeExplorerFolder")
data class PictureRemoveExplorerFolder(
    val folder: String,
) : PictureFromPhone

/** Opens a folder shortcut in the File Explorer window in focus. */
@Serializable
@SerialName("openExplorerFolder")
data class PictureOpenExplorerFolder(
    val folder: String,
) : PictureFromPhone

/** Plays the files selected in File Explorer in focus in VLC: the first now, the rest queued. */
@Serializable
@SerialName("playExplorerSelection")
data object PicturePlayExplorerSelection : PictureFromPhone

/** Discord's menu's actions. */
@Serializable
enum class DiscordAction {
    @SerialName("mute")
    Mute,

    @SerialName("deafen")
    Deafen,

    @SerialName("online")
    Online,

    @SerialName("idle")
    Idle,

    @SerialName("doNotDisturb")
    DoNotDisturb,

    @SerialName("invisible")
    Invisible,

    @SerialName("goLiveChrome")
    GoLiveChrome,

    @SerialName("goLiveVlc")
    GoLiveVlc,

    /** Joins the voice channel Discord was last seen in. */
    @SerialName("reconnect")
    Reconnect,

    /** Leaves the voice channel Discord is in. */
    @SerialName("disconnect")
    Disconnect,
}

@Serializable
@SerialName("askDiscord")
data object PictureAskDiscord : PictureFromPhone

@Serializable
@SerialName("discord")
data class PictureDiscord(
    @SerialName("do") val what: DiscordAction,
) : PictureFromPhone

/** Whether Discord is [found], [muted] and [deafened] (null: couldn't tell). */
@Serializable
@SerialName("discordVoice")
data class PictureDiscordVoice(
    val found: Boolean = false,
    val muted: Boolean? = null,
    val deafened: Boolean? = null,
) : PictureFromPc

/**
 * Asks for the people in Discord's call, through Discord's local API; with
 * [approve], Discord first asks the user to let Iris's Discord app in, if it
 * hasn't yet.
 */
@Serializable
@SerialName("askDiscordCall")
data class PictureAskDiscordCall(
    val approve: Boolean = false,
) : PictureFromPhone

/** Sets one person's [volume] (Discord's percent, 0 to 200) or mute, as the PC hears them. */
@Serializable
@SerialName("setDiscordPerson")
data class PictureSetDiscordPerson(
    val id: String,
    val volume: Int? = null,
    val muted: Boolean? = null,
) : PictureFromPhone

/** Where Discord's call stands. */
@Serializable
enum class DiscordCallState {
    @SerialName("inCall")
    InCall,

    @SerialName("notInVoice")
    NotInVoice,

    @SerialName("noDiscord")
    NoDiscord,

    /** No Discord app's id and secret in the PC's `discord-api.json`. */
    @SerialName("notSetUp")
    NotSetUp,

    /** Discord hasn't let Iris's app in yet. */
    @SerialName("needsApproval")
    NeedsApproval,

    /** Discord is asking the user now, in its window. */
    @SerialName("approving")
    Approving,

    @SerialName("failed")
    Failed,
}

/** One person in Discord's call: their [volume] (Discord's percent) and mute, as the PC hears them. */
@Serializable
data class DiscordCallPerson(
    val id: String,
    val name: String,
    val volume: Int = 100,
    val muted: Boolean = false,
)

/** Discord's call: its [channel]'s name and the [people] in it (the user left out), by name. */
@Serializable
@SerialName("discordCall")
data class PictureDiscordCall(
    val state: DiscordCallState = DiscordCallState.Failed,
    val channel: String? = null,
    val people: List<DiscordCallPerson> = emptyList(),
) : PictureFromPc

/**
 * Asks for the streams in Discord's call. With [show] (the menu's Streams
 * just opened), Discord opens the call's page first if it shows another.
 */
@Serializable
@SerialName("askDiscordStreams")
data class PictureAskDiscordStreams(
    val show: Boolean = false,
) : PictureFromPhone

/** What can be done with Discord's streams. */
@Serializable
enum class DiscordStreamsAction {
    /** Just those streams: one fills the LG, several share the call's page. */
    @SerialName("watch")
    Watch,

    /** Stops watching them, back to the call's page. */
    @SerialName("close")
    Close,
}

@Serializable
@SerialName("discordStreamsDo")
data class PictureDiscordStreamsDo(
    @SerialName("do") val what: DiscordStreamsAction,
    /** Their ids. */
    val streams: List<String>,
) : PictureFromPhone

/** Sets a watched stream's [volume] (Discord's percent, 0 to 200). */
@Serializable
@SerialName("setDiscordStream")
data class PictureSetDiscordStream(
    val id: String,
    val volume: Int,
) : PictureFromPhone

/** Where the streams in Discord's call stand. */
@Serializable
enum class DiscordStreamsState {
    @SerialName("inCall")
    InCall,

    @SerialName("notInVoice")
    NotInVoice,

    @SerialName("noDiscord")
    NoDiscord,

    /** Discord's window shows something other than the call. */
    @SerialName("notShown")
    NotShown,

    @SerialName("failed")
    Failed,
}

/**
 * A stream in Discord's call; its [volume] (Discord's percent, 0 muted) is
 * null while it isn't watched, or when it couldn't be read.
 */
@Serializable
data class DiscordStream(
    val id: String,
    val name: String,
    val watching: Boolean = false,
    val volume: Int? = null,
)

/** The [streams] in Discord's call (the user's own left out), by name. */
@Serializable
@SerialName("discordStreams")
data class PictureDiscordStreams(
    val state: DiscordStreamsState = DiscordStreamsState.Failed,
    val streams: List<DiscordStream> = emptyList(),
) : PictureFromPc

/** Asks for the voice channels of the servers the user joined most recently. */
@Serializable
@SerialName("askDiscordServers")
data object PictureAskDiscordServers : PictureFromPhone

/** Joins one of those voice channels, by its [link] as listed (the PC app knows no other). */
@Serializable
@SerialName("discordJoin")
data class PictureDiscordJoin(
    val link: String,
) : PictureFromPhone

/** A server's voice channel the user joined: its [channel]'s name, the [server]'s and its web address. */
@Serializable
data class DiscordServerChannel(
    val channel: String,
    val server: String = "",
    val link: String,
)

/** The voice channels of the last servers joined, one per server, newest first. */
@Serializable
@SerialName("discordServers")
data class PictureDiscordServers(
    val servers: List<DiscordServerChannel> = emptyList(),
) : PictureFromPc

@Serializable
@SerialName("askChromeGpu")
data object PictureAskChromeGpu : PictureFromPhone

/** Turns Chrome's graphics acceleration on or off (Chrome restarts with its tabs). */
@Serializable
@SerialName("setChromeGpu")
data class PictureSetChromeGpu(
    val on: Boolean,
) : PictureFromPhone

/** Whether Chrome's graphics acceleration is on; null without Chrome's settings. */
@Serializable
@SerialName("chromeGpu")
data class PictureChromeGpu(
    val on: Boolean? = null,
) : PictureFromPc

/** One of Crunchyroll's dubs or subtitles: its language's [name] there, whether [playing]. */
@Serializable
data class CrunchyrollTrack(
    val name: String = "",
    val playing: Boolean = false,
)

/** Whether Crunchyroll's player has an episode open in Chrome. */
@Serializable
enum class CrunchyrollState {
    @SerialName("noPlayer")
    NoPlayer,

    @SerialName("open")
    Open,
}

/** Crunchyroll's dubs ([audio]) and [subtitles], for the episode open in Chrome. */
@Serializable
@SerialName("crunchyroll")
data class PictureCrunchyroll(
    val state: CrunchyrollState = CrunchyrollState.NoPlayer,
    val audio: List<CrunchyrollTrack> = emptyList(),
    val subtitles: List<CrunchyrollTrack> = emptyList(),
) : PictureFromPc

/** Asks for Crunchyroll's dubs and subtitles (its player's menu opens for a moment on the PC). */
@Serializable
@SerialName("askCrunchyroll")
data object PictureAskCrunchyroll : PictureFromPhone

/** Picks a dub or subtitles in Crunchyroll's player, by [name]. */
@Serializable
@SerialName("crunchyrollTrack")
data class PictureCrunchyrollTrack(
    val kind: TrackKind,
    val name: String,
) : PictureFromPhone

/** qBittorrent's menu's actions. */
@Serializable
enum class QbittorrentAction {
    /** qBittorrent into Chrome's quadrant (started if need be). */
    @SerialName("show")
    Show,

    /** Chrome's quadrant's app (Chrome) back to the front. */
    @SerialName("backToChrome")
    BackToChrome,

    @SerialName("stop")
    Stop,

    /** Stop, the PC app noting which and when, for Resume. */
    @SerialName("pause")
    Pause,

    /** Starts again only what Pause stopped in the last 24 hours. */
    @SerialName("resume")
    Resume,

    /** The latest download's folder, in File Explorer. */
    @SerialName("openLatest")
    OpenLatest,

    /** qBittorrent quits for real (not to the tray). */
    @SerialName("quit")
    Quit,
}

/**
 * Asks for qBittorrent's state, and Proton VPN's; with [torrentsOnly] (the
 * menu's refresh every few seconds), qBittorrent's alone.
 */
@Serializable
@SerialName("askQbittorrent")
data class PictureAskQbittorrent(
    val torrentsOnly: Boolean = false,
) : PictureFromPhone

@Serializable
@SerialName("qbittorrentDo")
data class PictureQbittorrentDo(
    @SerialName("do") val what: QbittorrentAction,
) : PictureFromPhone

/** How qBittorrent stands, for its menu. */
@Serializable
enum class QbittorrentState {
    @SerialName("notInstalled")
    NotInstalled,

    @SerialName("notRunning")
    NotRunning,

    /** Running, but its Web UI doesn't answer, so its torrents can't be seen. */
    @SerialName("noWebUi")
    NoWebUi,

    @SerialName("running")
    Running,
}

/** A torrent downloading: its [name], how much is done ([progress], 0 to 1), and its [speed] in bytes a second. */
@Serializable
data class DownloadingTorrent(
    val name: String = "",
    val progress: Double = 0.0,
    val speed: Long = 0,
)

/**
 * qBittorrent's [state]; how many torrents aren't stopped ([active]), how
 * many Pause stopped in the last 24 hours ([resumable]), the name of the
 * one that finished downloading last ([latest]), and the torrents
 * downloading now ([downloading]).
 */
@Serializable
@SerialName("qbittorrent")
data class PictureQbittorrent(
    val state: QbittorrentState = QbittorrentState.NotRunning,
    val active: Int = 0,
    val resumable: Int = 0,
    val latest: String? = null,
    val downloading: List<DownloadingTorrent> = emptyList(),
) : PictureFromPc

// As for the PC app's other messages: fields this version doesn't know are
// skipped, and an unknown value in a field with a default becomes it.
private val pictureJson =
    Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
    }

/** Reads one message from the PC app on `/picture`; throws if it isn't one. */
fun decodePictureFromPc(text: String): PictureFromPc = pictureJson.decodeFromString(PictureFromPc.serializer(), text)

/** The text of a message to the PC app on `/picture`. */
fun encodePictureFromPhone(message: PictureFromPhone): String =
    pictureJson.encodeToString(PictureFromPhone.serializer(), message)
