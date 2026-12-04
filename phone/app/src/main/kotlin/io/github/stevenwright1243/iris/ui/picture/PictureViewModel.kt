package io.github.stevenwright1243.iris.ui.picture

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.stevenwright1243.iris.data.DragStage
import io.github.stevenwright1243.iris.data.LgMode
import io.github.stevenwright1243.iris.data.ModifierName
import io.github.stevenwright1243.iris.data.ModifierState
import io.github.stevenwright1243.iris.data.MouseButton
import io.github.stevenwright1243.iris.data.PcLink
import io.github.stevenwright1243.iris.data.PictureKeyName
import io.github.stevenwright1243.iris.data.PictureSession
import io.github.stevenwright1243.iris.data.PictureTransport
import io.github.stevenwright1243.iris.data.ProtonVpnDo
import io.github.stevenwright1243.iris.data.Quadrant
import io.github.stevenwright1243.iris.data.ShortcutName
import io.github.stevenwright1243.iris.data.View
import io.github.stevenwright1243.iris.data.VlcButton
import io.github.stevenwright1243.iris.data.VlcTrackKind
import io.github.stevenwright1243.iris.picture.WebRtcPicture
import io.github.stevenwright1243.iris.watch.WarningWatch
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * The picture page's state holder: the picture session (PictureSession
 * decides everything) for as long as the page is open, plus the decoder
 * switch, which takes effect with a fresh call. Fingers on the picture come
 * here (`PictureTouchActions`): taps click, slides and pinches move the
 * view by its rules (View.kt).
 */
class PictureViewModel(
    pcAddress: Flow<String?>,
    transport: PictureTransport,
    private val picture: WebRtcPicture,
    pcLink: PcLink,
    warningWatch: WarningWatch,
) : ViewModel(),
    PictureTouchActions,
    KeysBarActions,
    PanelRowActions,
    VlcPanelActions {
    private val session = PictureSession(pcAddress, transport, picture)

    /** The shortcut switch shown in the zoom pad (Voice), under the LG's resolution button. */
    val pageShortcut = PageShortcut(pcLink, warningWatch, viewModelScope)

    val state = session.state
    val view = session.view
    val soundOn = session.soundOn

    private val mutableLowLatency = MutableStateFlow(picture.lowLatency)
    val lowLatency = mutableLowLatency.asStateFlow()

    init {
        // Out of sight until the page or the floating player shows it
        // (`resume`): this state holder lives as long as the app's screen,
        // and the call runs only while something shows the picture.
        session.pause()
        viewModelScope.launch { session.run() }
    }

    fun chooseView(view: View) = session.chooseView(view)

    fun setSoundOn(on: Boolean) = session.setSoundOn(on)

    fun showHere() = session.showHere()

    // What fingers on the picture do (PictureTouch).
    // In hover mode, a tap or long press only moves the PC's cursor there;
    // in the right-click mode, it right-clicks (in the Shift and Ctrl modes
    // it clicks as usual, with the key held on the PC).
    override fun click(
        x: Double,
        y: Double,
        button: MouseButton,
    ) = when {
        mutableHoverMode.value -> session.hover(x, y)
        mutableClickMode.value == ClickMode.RightClick -> session.click(x, y, MouseButton.Right)
        else -> session.click(x, y, button)
    }

    // The click-mode button (the user's ask, 2026-12-03), each tap the next:
    // off, right-click, Shift held, Ctrl held, off again.
    private val mutableClickMode = MutableStateFlow(ClickMode.Off)
    val clickMode = mutableClickMode.asStateFlow()

    // Whether the PC app has said the mode's key is held since the mode
    // began: until it has, word that it isn't is old (the PC's answer to
    // letting go of the last mode's key, which came after the tap: that
    // dropped Shift-to-Ctrl back to off, the user's video, 2026-12-03).
    private var heldSeen = false

    fun nextClickMode() {
        val now = mutableClickMode.value
        val next = ClickMode.entries[(now.ordinal + 1) % ClickMode.entries.size]
        now.held?.let { session.holdModifier(it, held = false) }
        next.held?.let { session.holdModifier(it, held = true) }
        heldSeen = false
        mutableClickMode.value = next
    }

    init {
        // The PC app lets go of held keys after two idle minutes, or for a
        // new connection: once the mode's key has been seen held, the
        // button follows it back to off.
        viewModelScope.launch {
            session.modifiers.collect { states ->
                val held = mutableClickMode.value.held ?: return@collect
                if (states[held] == ModifierState.Locked) {
                    heldSeen = true
                } else if (heldSeen) {
                    heldSeen = false
                    mutableClickMode.value = ClickMode.Off
                }
            }
        }
    }

    override fun pan(
        byX: Double,
        byY: Double,
    ) = session.chooseView(view.value.pan(byX, byY))

    // Hermit Purple's pinch: the slide moves the view, then the spread
    // zooms it around the fingers.
    override fun pinch(
        factor: Double,
        atX: Double,
        atY: Double,
        byX: Double,
        byY: Double,
    ) = session.chooseView(view.value.pan(byX, byY).zoomAround(factor, atX, atY))

    override fun drag(
        stage: DragStage,
        x: Double,
        y: Double,
    ) = session.drag(stage, x, y)

    // Drag mode: a one-finger slide on the picture drags on the LG instead
    // of moving the view. Off each time the page opens, as in Hermit Purple.
    private val mutableDragMode = MutableStateFlow(false)
    val dragMode = mutableDragMode.asStateFlow()

    fun setDragMode(on: Boolean) {
        mutableDragMode.value = on
    }

    // Hover mode (the user's ask, 2026-12-03): a tap moves the PC's cursor
    // without clicking, so hover effects show; turned off, the cursor goes
    // to the HP, out of the LG's way.
    private val mutableHoverMode = MutableStateFlow(false)
    val hoverMode = mutableHoverMode.asStateFlow()

    fun setHoverMode(on: Boolean) {
        if (!on && mutableHoverMode.value) session.parkCursor()
        mutableHoverMode.value = on
    }

    /** The zoom pad's scroll buttons: [notches] of the wheel, positive up. */
    fun scroll(notches: Int) = session.scroll(notches)

    val lgMode = session.lgMode
    val notice = session.notice

    fun setLgResolution(mode: LgMode) = session.setLgResolution(mode)

    fun noticeShown() = session.noticeShown()

    // The quadrant buttons, the maximize button, and the Quadrants' apps
    // panel (Hermit Purple's settings panel).
    val quadrantChoices = session.quadrantChoices

    fun bringQuadrantApp(quadrant: Quadrant) = session.bringQuadrantApp(quadrant)

    fun maximize() = session.maximize()

    fun showWholeLg() = session.showWholeLg()

    /** The zoom pad's middle button: centre on the window in focus, then the whole LG. */
    fun centreOrWhole() = session.centreOrWhole()

    fun placeAll() = session.placeAll()

    fun askQuadrantChoices() = session.askQuadrantChoices()

    val webAddresses = session.webAddresses
    val protonVpn = session.protonVpn
    val watchHistory = session.watchHistory

    override fun openWebAddress(
        address: String,
        save: Boolean,
        name: String,
    ) = session.openWebAddress(address, save, name)

    override fun removeWebAddress(id: String) = session.removeWebAddress(id)

    override fun protonVpn(what: ProtonVpnDo) = session.protonVpn(what)

    override fun playWatched(file: String) = session.playWatched(file)

    // The VLC panel and its video library.
    val vlc = session.vlc
    val library = session.library
    val titleVideos = session.titleVideos

    override fun askVlc() = session.askVlc()

    override fun vlcButton(button: VlcButton) = session.vlcButton(button)

    override fun vlcTrack(
        kind: VlcTrackKind,
        id: Int,
    ) = session.vlcTrack(kind, id)

    override fun askLibrary() = session.askLibrary()

    override fun askTitle(path: String) = session.askTitle(path)

    override fun playFromLibrary(file: String) = session.playFromLibrary(file)

    fun setQuadrantApp(
        quadrant: Quadrant,
        exe: String?,
    ) = session.setQuadrantApp(quadrant, exe)

    // How many places show the picture now (the page, the in-app floating
    // player): it goes out of sight only when none does, so handing it from
    // the page to the floating player doesn't end the call.
    private var showing = 0

    /** One place showing the picture has gone out of sight: the call ends once none shows it. */
    fun pause() {
        showing = (showing - 1).coerceAtLeast(0)
        if (showing == 0) session.pause()
    }

    /** A place shows the picture again: it starts afresh if it had stopped. */
    fun resume() {
        showing++
        session.resume()
    }

    // Theater (the keys bar's button), kept here rather than on the page so
    // the page opens in it again from the in-app floating player; and that
    // floating player, which Back from theater leaves over the rest of the
    // app (the user's ask, 2026-12-03).
    private val mutableTheater = MutableStateFlow(false)
    val theater = mutableTheater.asStateFlow()
    private val mutableFloatingInApp = MutableStateFlow(false)
    val floatingInApp = mutableFloatingInApp.asStateFlow()

    fun setTheater(on: Boolean) {
        if (on) chooseView(View.WHOLE)
        mutableTheater.value = on
    }

    /** Back from theater: the picture floats over the app instead of ending. */
    fun floatInApp() {
        mutableFloatingInApp.value = true
    }

    /** The floating player tapped (back to the page, in theater) or closed. */
    fun stopFloatingInApp() {
        mutableFloatingInApp.value = false
    }

    /** What a change to the typing box sends: Backspaces, then the new text. */
    fun typed(change: TypingChange) {
        session.pressKey(PictureKeyName.Backspace, change.backspaces)
        session.type(change.text)
    }

    override fun pressKey(key: PictureKeyName) = session.pressKey(key)

    // The keys bar: its sticky modifiers' states (from the PC app), taps on
    // them, and its shortcuts.
    val modifiers = session.modifiers

    override fun tapModifier(modifier: ModifierName) = session.tapModifier(modifier)

    override fun pressShortcut(shortcut: ShortcutName) = session.pressShortcut(shortcut)

    /** Android's low-latency decoding on or off, for the next call, which starts now. */
    fun setLowLatency(on: Boolean) {
        picture.lowLatency = on
        mutableLowLatency.value = on
        session.reconnect()
    }
}

/** The click-mode button's modes, in the order its taps go through them; [held]: the key held on the PC. */
enum class ClickMode(
    val held: ModifierName?,
) {
    Off(null),
    RightClick(null),
    Shift(ModifierName.Shift),
    Ctrl(ModifierName.Ctrl),
}
