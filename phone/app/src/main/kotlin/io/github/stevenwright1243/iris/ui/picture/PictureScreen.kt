package io.github.stevenwright1243.iris.ui.picture

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.wifi.WifiManager
import android.os.Build
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.LgMode
import io.github.stevenwright1243.iris.data.MouseButton
import io.github.stevenwright1243.iris.data.PhoneLog
import io.github.stevenwright1243.iris.data.PictureKeyName
import io.github.stevenwright1243.iris.data.PictureState
import io.github.stevenwright1243.iris.data.PictureTouchActions
import io.github.stevenwright1243.iris.data.QbittorrentAction
import io.github.stevenwright1243.iris.data.View
import io.github.stevenwright1243.iris.picture.WebRtcPicture
import io.github.stevenwright1243.iris.ui.folderbrowser.FolderBrowserDialog
import kotlinx.coroutines.launch
import org.webrtc.RendererCommon
import org.webrtc.SurfaceViewRenderer
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The picture page: the PC's picture (the part of the LG in view) and
 * sound, where a tap clicks the LG, a long press right-clicks, and slides
 * and pinches move the view; Hermit Purple's quadrant row (with its
 * Quadrants' apps panel, in the controls' place while open); the typing
 * row; its zoom pad; and the readout under them.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PictureScreen(
    viewModel: PictureViewModel,
    picture: WebRtcPicture,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val view by viewModel.view.collectAsStateWithLifecycle()
    val soundOn by viewModel.soundOn.collectAsStateWithLifecycle()
    val lowLatency by viewModel.lowLatency.collectAsStateWithLifecycle()
    // The typing box's text since the last tap or Enter. (`rememberSaveable`:
    // kept when the phone turns.)
    var typed by rememberSaveable { mutableStateOf("") }
    val dragMode by viewModel.dragMode.collectAsStateWithLifecycle()
    val hoverMode by viewModel.hoverMode.collectAsStateWithLifecycle()
    val clickMode by viewModel.clickMode.collectAsStateWithLifecycle()
    val bounds by viewModel.bounds.collectAsStateWithLifecycle()
    val scrollTaps = remember { ScrollTaps() }
    val lgMode by viewModel.lgMode.collectAsStateWithLifecycle()
    val notice by viewModel.notice.collectAsStateWithLifecycle()
    val quadrantChoices by viewModel.quadrantChoices.collectAsStateWithLifecycle()
    val modifiers by viewModel.modifiers.collectAsStateWithLifecycle()
    val webAddresses by viewModel.webAddresses.collectAsStateWithLifecycle()
    val protonVpn by viewModel.protonVpn.collectAsStateWithLifecycle()
    val watchHistory by viewModel.watchHistory.collectAsStateWithLifecycle()
    // Whether the Quadrants' apps panel is open (closed each time the page opens).
    var panelOpen by rememberSaveable { mutableStateOf(false) }
    // The app button's menu open, if any (one panel at a time), and what
    // the button shows: the app in focus on the PC.
    var appMenu by rememberSaveable { mutableStateOf<AppMenu?>(null) }
    val focusedApp by viewModel.focusedApp.collectAsStateWithLifecycle()
    // Crunchyroll or VLC, whichever had focus last: theater's subtitles and
    // dub change it while anything else has focus.
    var lastWatched by rememberSaveable { mutableStateOf<Watched?>(null) }
    val watched = watchedIn(focusedApp, lastWatched)
    LaunchedEffect(watched) { lastWatched = watched }
    val explorerFolders by viewModel.explorerFolders.collectAsStateWithLifecycle()
    val discordVoice by viewModel.discordVoice.collectAsStateWithLifecycle()
    val discordCall by viewModel.discordCall.collectAsStateWithLifecycle()
    val discordStreams by viewModel.discordStreams.collectAsStateWithLifecycle()
    val discordServers by viewModel.discordServers.collectAsStateWithLifecycle()
    val chromeGpu by viewModel.chromeGpu.collectAsStateWithLifecycle()
    val crunchyroll by viewModel.crunchyroll.collectAsStateWithLifecycle()
    val qbittorrent by viewModel.qbittorrent.collectAsStateWithLifecycle()
    val browsing by viewModel.folderBrowser.state.collectAsStateWithLifecycle()
    // `?.let`: only while the folder browser is open (File Explorer's menu's
    // Pick a folder).
    browsing?.let {
        FolderBrowserDialog(
            browsing = it,
            useLabel = stringResource(R.string.add_this_folder),
            onGo = viewModel.folderBrowser::go,
            onUse = viewModel::useFolder,
            onRetry = viewModel.folderBrowser::retry,
            onClose = viewModel.folderBrowser::close,
        )
    }
    val vlc by viewModel.vlc.collectAsStateWithLifecycle()
    val library by viewModel.library.collectAsStateWithLifecycle()
    val titleVideos by viewModel.titleVideos.collectAsStateWithLifecycle()
    val pageSwitch by viewModel.pageShortcut.state.collectAsStateWithLifecycle()
    val switchMessage by viewModel.pageShortcut.message.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    // A notice (the LG's resolution not changed) shows at the bottom, as
    // does why Voice didn't switch.
    LaunchedEffect(notice) {
        notice?.let {
            viewModel.noticeShown()
            snackbar.showSnackbar(it)
        }
    }
    LaunchedEffect(switchMessage) {
        switchMessage?.let {
            viewModel.pageShortcut.messageShown()
            snackbar.showSnackbar(it)
        }
    }
    // The mic button: Android's mic permission asked the first time it's
    // turned on; refused, it says why and stays off.
    val micOn by viewModel.micOn.collectAsStateWithLifecycle()
    val micArriving by viewModel.micArriving.collectAsStateWithLifecycle()
    val micContext = LocalContext.current
    val micRefused = stringResource(R.string.mic_refused)
    val micScope = rememberCoroutineScope()
    val askMic =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) viewModel.setMic(true) else micScope.launch { snackbar.showSnackbar(micRefused) }
        }
    val onMic = { on: Boolean ->
        val allowed =
            ContextCompat.checkSelfPermission(micContext, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        when {
            !on -> viewModel.setMic(false)
            allowed -> viewModel.setMic(true)
            else -> askMic.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
    val mic = MicButton(micOn, micArriving, onMic)
    WhileShowing()
    // Out of sight (screen off, the floating window closed), the call ends;
    // back in sight, it starts afresh. Floating counts as in sight.
    LifecycleStartEffect(viewModel) {
        viewModel.resume()
        onStopOrDispose { viewModel.pause() }
    }
    // Floating (picture-in-picture), the page shows only the picture, from
    // the top. Everything else is left out around it rather than the page
    // being built anew, so the picture's renderer carries on as it is.
    val floating = rememberIsInPictureInPicture()
    val scroll = rememberScrollState()
    LaunchedEffect(floating) {
        if (floating) scroll.scrollTo(0)
    }
    // Theater (Hermit Purple's): the controls hidden but keeping their room,
    // so the picture stays where it was, the whole LG shown, on a blurred,
    // darkened copy of it; a tap leaves, or shows the media buttons, and
    // does nothing on the PC.
    val theater by viewModel.theater.collectAsStateWithLifecycle()
    // Split screen with the Picture page showing turns theater on (the
    // user's idea, 2026-12-03); a tap still leaves it.
    val split = rememberIsInMultiWindow()
    LaunchedEffect(split) {
        if (split) viewModel.setTheater(true)
    }
    val inTheater = theater && !floating
    // Whether theater's media buttons show; hidden afresh each time theater
    // starts or the screen is split (`remember`'s keys: a change to either
    // starts it anew).
    var mediaShown by remember(inTheater, split) { mutableStateOf(false) }
    // How much of the window is in sight, in theater in split screen: the
    // app below covers this one's foot while its keyboard is up (the user's
    // video, 2026-12-08), and the picture moves and shrinks to stay in sight.
    val shown = rememberWindowShown(enabled = inTheater && split)
    // Back in theater leaves the page but not the picture: it floats over
    // the rest of the app (the user's ask, 2026-12-03), rather than theater
    // having to be left first.
    BackHandler(enabled = inTheater) {
        viewModel.floatInApp()
        onBack()
    }
    val hidden = Modifier.alpha(if (inTheater) 0f else 1f)
    // The picture's shape (width over height): 5K2K's until the first frame
    // says otherwise.
    var shape by remember { mutableFloatStateOf(2560f / 1080f) }
    // Theater starts from the top, where the picture sits.
    LaunchedEffect(inTheater) {
        if (inTheater) scroll.scrollTo(0)
    }
    // The apps with menus' logos, for their menus' buttons.
    val appLogos by viewModel.appLogos.collectAsStateWithLifecycle()
    CompositionLocalProvider(LocalAppLogos provides appLogos) {
        BoxWithConstraints(modifier) {
            // Theater's place in a window too short for the picture's own
            // place, or partly covered (null otherwise): the rule is
            // `theaterPlace`'s.
            val window = DpSize(maxWidth, maxHeight)
            val place = theaterPlace(window, shape, inTheater, shown = window.height * shown)
            // In theater the picture glides to its place rather than jumping
            // (the user's ask, 2026-12-09): when the app below slides over
            // Iris, when the window's size changes, and between its own place
            // (here as a place too: a third of the width and the gap down,
            // the width wide) and the theater's. `animateDpAsState` follows
            // its target a little behind, picking up from wherever it is when
            // the target moves again. A spring with no bounce, about 0.4 s.
            val target = place ?: TheaterPlace(DpSize(window.width, window.width / shape), window.width / 3 + PAGE_GAP)
            val glide = spring<Dp>(stiffness = Spring.StiffnessMediumLow, visibilityThreshold = Dp.VisibilityThreshold)
            val top by animateDpAsState(target.top, glide, label = "theater top")
            val width by animateDpAsState(target.size.width, glide, label = "theater width")
            val height by animateDpAsState(target.size.height, glide, label = "theater height")
            // To the phone log (while diagnostics are on): theater's window
            // and where the picture is going, each time either changes.
            if (inTheater) {
                val placeText =
                    "window ${window.width.value.roundToInt()}x${window.height.value.roundToInt()} dp · " +
                        "in sight ${(shown * 100).roundToInt()}% · " +
                        (if (place == null) "own place" else "theater place") +
                        " top ${target.top.value.roundToInt()} dp, " +
                        "${target.size.width.value.roundToInt()}x${target.size.height.value.roundToInt()} dp"
                LaunchedEffect(placeText) { PhoneLog.say("theater", placeText) }
            }
            if (inTheater) TheaterBackdrop(picture, Modifier.matchParentSize())
            PictureScaffold(
                inTheater = inTheater,
                snackbar = snackbar,
            ) { innerPadding ->
                // No top padding: the page starts at the screen's very top, under
                // the status bar, so the picture can sit where Hermit Purple's did.
                Column(
                    Modifier
                        .padding(bottom = innerPadding.calculateBottomPadding())
                        .verticalScroll(scroll, enabled = !floating && !inTheater),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    // Above the picture, as in Hermit Purple: a space a third of
                    // the screen's width tall (the user's ask, 2026-12-03: the
                    // picture's top exactly where Hermit Purple's is, which is
                    // where their mobile novels app shows its game), with the
                    // quadrant row at its foot. None while floating; in theater,
                    // the space above the picture's gliding place (less the
                    // column's spacing below it), none when that's the window's
                    // top.
                    if (inTheater) {
                        if (top > PAGE_GAP) Spacer(Modifier.height(top - PAGE_GAP))
                    } else if (!floating) {
                        BoxWithConstraints(Modifier.fillMaxWidth()) {
                            val width = maxWidth
                            Box(
                                Modifier.fillMaxWidth().height(width / 3).then(hidden),
                                contentAlignment = Alignment.BottomCenter,
                            ) {
                                QuadrantRow(
                                    view = view,
                                    choices = quadrantChoices,
                                    panelOpen = panelOpen,
                                    // Going to a quadrant, or the whole LG,
                                    // closes the panel or the app's menu (the
                                    // user's ask, 2026-12-04).
                                    onQuadrant = { quadrant ->
                                        panelOpen = false
                                        appMenu = null
                                        viewModel.bringQuadrantApp(quadrant)
                                    },
                                    onWhole = {
                                        panelOpen = false
                                        appMenu = null
                                        viewModel.showWholeLg()
                                    },
                                    onTheater = {
                                        panelOpen = false
                                        appMenu = null
                                        viewModel.setTheater(true)
                                    },
                                    onPanel = { open ->
                                        if (open) viewModel.askQuadrantChoices()
                                        panelOpen = open
                                        appMenu = null
                                    },
                                    // The gap to the picture is Hermit Purple's, 4%
                                    // of the width, less the column's own spacing.
                                    modifier =
                                        Modifier
                                            .padding(horizontal = 16.dp)
                                            .padding(bottom = (width * 0.04f - 8.dp).coerceAtLeast(0.dp)),
                                )
                            }
                        }
                    }
                    // Fingers on the picture go to the page's state holder, but a
                    // tap also starts the typing box afresh: typing after it goes
                    // somewhere new. (`by viewModel`: everything else is passed on.)
                    val touch =
                        remember(viewModel) {
                            object : PictureTouchActions by viewModel {
                                override fun click(
                                    x: Double,
                                    y: Double,
                                    button: MouseButton,
                                ) {
                                    viewModel.click(x, y, button)
                                    typed = ""
                                }
                            }
                        }
                    // Leaving the app floats the picture only in theater (the
                    // user's ask, 2026-12-03).
                    PictureView(
                        picture,
                        state,
                        view,
                        viewModel::showHere,
                        touch,
                        dragMode,
                        floats = theater,
                        floatButtons = rememberFloatButtons(viewModel),
                        shape = shape,
                        onShape = { shape = it },
                        size = if (inTheater) DpSize(width, height) else null,
                        modifier = Modifier.align(Alignment.CenterHorizontally),
                    )
                    if (floating) return@Column
                    Column(hidden, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        // The panel takes the controls' place, never the picture's, so
                        // the LG stays in sight (as in Hermit Purple).
                        if (panelOpen) {
                            QuadrantPanel(
                                choices = quadrantChoices,
                                onPlaceAll = {
                                    panelOpen = false
                                    viewModel.placeAll()
                                },
                                onClose = { panelOpen = false },
                                onPick = viewModel::setQuadrantApp,
                                modifier = Modifier.padding(horizontal = 16.dp),
                            ) {
                                PanelRows(
                                    protonVpn = protonVpn,
                                    actions = viewModel,
                                )
                                // The picture's settings and readout, folded away
                                // at the end (the user's ask, 2026-12-03), out
                                // of the controls' way.
                                Folded(stringResource(R.string.picture_settings)) {
                                    PictureSettings(
                                        lgMode = lgMode,
                                        onLgMode = viewModel::setLgResolution,
                                        soundOn = soundOn,
                                        onSoundOn = viewModel::setSoundOn,
                                        lowLatency = lowLatency,
                                        onLowLatency = viewModel::setLowLatency,
                                        readout = (state as? PictureState.Showing)?.readout,
                                    )
                                }
                            }
                            return@Column
                        }
                        // The app button's menu, in the controls' place.
                        val closeMenu = { appMenu = null }
                        when (appMenu) {
                            AppMenu.Chrome -> {
                                ChromeMenu(
                                    addresses = webAddresses.orEmpty(),
                                    gpu = chromeGpu,
                                    languages =
                                        if (focusedApp.isCrunchyroll) {
                                            crunchyrollLanguages(crunchyroll, viewModel)
                                        } else {
                                            null
                                        },
                                    actions = viewModel,
                                    // qBittorrent in Chrome's quadrant, with
                                    // its own menu in this one's place.
                                    onQbittorrent = {
                                        viewModel.qbittorrent(QbittorrentAction.Show)
                                        appMenu = AppMenu.Qbittorrent
                                    },
                                    onClose = closeMenu,
                                    onOpened = closeMenu,
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                )
                                return@Column
                            }

                            AppMenu.Explorer -> {
                                ExplorerMenu(
                                    menu = explorerFolders,
                                    modifiers = modifiers,
                                    actions = viewModel,
                                    onModifier = viewModel::tapModifier,
                                    onClose = closeMenu,
                                    onOpened = closeMenu,
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                )
                                return@Column
                            }

                            AppMenu.Vlc -> {
                                VlcPanel(
                                    vlc = vlc,
                                    library = library,
                                    titleVideos = titleVideos,
                                    watchHistory = watchHistory,
                                    actions = viewModel,
                                    onClose = closeMenu,
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                )
                                return@Column
                            }

                            AppMenu.Discord -> {
                                DiscordMenu(
                                    voice = discordVoice,
                                    call = discordCall,
                                    streams = discordStreams,
                                    servers = discordServers,
                                    actions = viewModel,
                                    onClose = closeMenu,
                                    onDone = closeMenu,
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                )
                                return@Column
                            }

                            AppMenu.Qbittorrent -> {
                                QbittorrentMenu(
                                    state = qbittorrent,
                                    protonVpn = protonVpn,
                                    actions = viewModel,
                                    panelActions = viewModel,
                                    onChrome = { appMenu = AppMenu.Chrome },
                                    onClose = closeMenu,
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                )
                                return@Column
                            }

                            null -> {}
                        }
                        TypingRow(
                            text = typed,
                            onTextChange = { typed = it },
                            onTyped = viewModel::typed,
                            onKey = viewModel::pressKey,
                            modifier = Modifier.padding(horizontal = 16.dp),
                            // The app button (the menu of the app in focus),
                            // after Enter (the user's ask, 2026-12-08).
                            trailing = {
                                AppKey(focusedApp, onOpen = { menu ->
                                    panelOpen = false
                                    appMenu = menu
                                })
                            },
                        )
                        ZoomPad(
                            view,
                            viewModel::chooseView,
                            Modifier.padding(horizontal = 16.dp),
                            left = leftGrid(viewModel, dragMode, hoverMode, clickMode, scrollTaps, pageSwitch, mic),
                            bounds = bounds,
                            onMiddle = viewModel::centreOrWhole,
                        )
                        KeysBar(modifiers, viewModel, Modifier.padding(horizontal = 16.dp))
                    }
                }
            }
            // Theater's taps, and the media buttons that a tap under the
            // picture shows (the user's ask, 2026-12-10). In split screen
            // any tap leaves, as before. The buttons are drawn after the
            // layer that takes the taps, so over it, and get their own.
            if (inTheater) {
                val strip = if (split) null else mediaStrip(window.height, target)
                TheaterTaps(Modifier.matchParentSize()) { y ->
                    when (theaterTap(y, strip, mediaShown)) {
                        TheaterTap.ShowMedia -> {
                            mediaShown = true
                        }

                        TheaterTap.HideMedia -> {
                            mediaShown = false
                        }

                        TheaterTap.Leave -> {
                            viewModel.setTheater(false)
                        }

                        TheaterTap.Nothing -> {}
                    }
                }
                if (mediaShown && strip != null) {
                    // The call's volumes, shown and hidden by the media
                    // buttons' people button; hidden again with them.
                    var callShown by remember { mutableStateOf(false) }
                    // At the strip's foot. (The box only places them: touches
                    // go through it to the layer under it.)
                    Box(
                        Modifier.fillMaxWidth().height(strip.endInclusive - PAGE_GAP),
                        contentAlignment = Alignment.BottomCenter,
                    ) {
                        TheaterControls(
                            // For what's being watched, whatever has focus;
                            // none without room for a second row.
                            languages =
                                when {
                                    strip.endInclusive - strip.start < KEY_HEIGHT * 2 + PAGE_GAP * 3 -> null
                                    watched == Watched.Crunchyroll -> crunchyrollLanguages(crunchyroll, viewModel)
                                    else -> vlcLanguages(vlc, viewModel)
                                },
                            voice = discordVoice,
                            callShown = callShown,
                            onCallShown = { callShown = it },
                            keys = viewModel,
                            discord = viewModel,
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                    if (callShown) {
                        // Under the media buttons, down to the screen's foot
                        // at most (it scrolls past that). This box, too,
                        // only places it.
                        Box(
                            Modifier
                                .fillMaxSize()
                                .navigationBarsPadding()
                                .padding(
                                    top = strip.endInclusive + PAGE_GAP,
                                    start = 16.dp,
                                    end = 16.dp,
                                    bottom = 16.dp,
                                ),
                        ) {
                            DiscordCallPanel(discordCall, viewModel, Modifier.fillMaxWidth())
                        }
                    }
                }
            }
        }
    }
}

// The picture's settings (the PC's sound, low-latency decoding) and the
// readout, in fixed-width type so its numbers line up.
@Composable
private fun PictureSettings(
    lgMode: LgMode?,
    onLgMode: (LgMode) -> Unit,
    soundOn: Boolean,
    onSoundOn: (Boolean) -> Unit,
    lowLatency: Boolean,
    onLowLatency: (Boolean) -> Unit,
    readout: List<String>?,
) {
    // The LG's resolution (moved here from the zoom pad, the user's ask,
    // 2026-12-03): what it's at, and a button for the other.
    val toFiveKTwoK = lgMode == LgMode.FourK
    ListItem(
        headlineContent = { Text(stringResource(R.string.lg_resolution)) },
        supportingContent = {
            Text(
                stringResource(
                    when (lgMode) {
                        LgMode.FourK -> R.string.lg_now_4k
                        LgMode.FiveKTwoK -> R.string.lg_now_5k2k
                        null -> R.string.lg_now_other
                    },
                ),
            )
        },
        trailingContent = {
            FilledTonalButton(onClick = { onLgMode(if (toFiveKTwoK) LgMode.FiveKTwoK else LgMode.FourK) }) {
                Text(stringResource(if (toFiveKTwoK) R.string.lg_set_5k2k else R.string.lg_set_4k))
            }
        },
    )
    ListItem(
        headlineContent = { Text(stringResource(R.string.picture_sound)) },
        trailingContent = { Switch(checked = soundOn, onCheckedChange = onSoundOn) },
    )
    ListItem(
        headlineContent = { Text(stringResource(R.string.picture_low_latency)) },
        supportingContent = { Text(stringResource(R.string.picture_low_latency_detail)) },
        trailingContent = { Switch(checked = lowLatency, onCheckedChange = onLowLatency) },
    )
    readout?.let { lines ->
        Text(
            lines.joinToString("\n"),
            Modifier.padding(vertical = 8.dp),
            style = MaterialTheme.typography.bodySmall,
            fontFamily = FontFamily.Monospace,
        )
    }
}

// The page's frame: the notices, and no title bar (the user's ask,
// 2026-12-03: the picture sits where Hermit Purple's did); see-through in
// theater, so the backdrop shows behind.
@Composable
private fun PictureScaffold(
    inTheater: Boolean,
    snackbar: SnackbarHostState,
    content: @Composable (PaddingValues) -> Unit,
) {
    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = if (inTheater) Color.Transparent else MaterialTheme.colorScheme.background,
        content = content,
    )
}

// The picture: the [view] of the LG (cut from each frame of the whole LG
// by the sink), as wide as the page and as tall as its shape needs (5K2K's
// until the first frame says otherwise), with what's happening written over
// it while it isn't showing, and taps on it clicking the LG while it is.
// The renderer is libwebrtc's SurfaceView (a SurfaceView draws video with
// the least work for the phone, and keeps drawing in picture-in-picture).
// Its box has the view's shape, so a point's fractions of the box are its
// fractions of the view.
@Composable
private fun PictureView(
    picture: WebRtcPicture,
    state: PictureState,
    view: View,
    onShowHere: () -> Unit,
    touch: PictureTouchActions,
    dragMode: Boolean = false,
    floats: Boolean = false,
    // Iris's own buttons in the floating window.
    floatButtons: List<FloatButton> = emptyList(),
    shape: Float,
    onShape: (Float) -> Unit,
    // Theater's size for it when the window is too short for its own place
    // (split screen); otherwise the page's width.
    size: DpSize? = null,
    modifier: Modifier = Modifier,
) {
    val shapeNow by rememberUpdatedState(shape)
    // The part of the LG shown, cut from each frame as it comes.
    SideEffect { picture.sink.view = view }
    Box(
        modifier
            .then(if (size != null) Modifier.size(size) else Modifier.fillMaxWidth().aspectRatio(shape))
            .background(Color.Black)
            // Leaving the app floats it, while it shows (theater mode).
            .floatsWhenLeft(enabled = floats && state is PictureState.Showing, shape = shape, buttons = floatButtons),
        contentAlignment = Alignment.Center,
    ) {
        AndroidView(
            factory = { context ->
                SurfaceViewRenderer(context).apply {
                    init(
                        picture.eglBase.eglBaseContext,
                        object : RendererCommon.RendererEvents {
                            override fun onFirstFrameRendered() {}

                            // On the renderer's own thread: the new shape is
                            // handed to the page's thread (`post`). Each cut
                            // of the view is the LG's shape give or take a
                            // pixel, so only a real change (the LG's
                            // resolution) reshapes the page.
                            override fun onFrameResolutionChanged(
                                width: Int,
                                height: Int,
                                rotation: Int,
                            ) {
                                if (width <= 0 || height <= 0) return
                                val now = width.toFloat() / height
                                post { if (abs(now - shapeNow) > shapeNow * 0.02f) onShape(now) }
                            }
                        },
                    )
                    setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FIT)
                    // Not Android's hardware scaler: it resizes the surface
                    // to each frame, and the view's cuts change size at every
                    // step of a pinch. The renderer scales them as it draws.
                    setEnableHardwareScaler(false)
                    picture.sink.target = this
                }
            },
            modifier = Modifier.fillMaxSize(),
            onRelease = { renderer ->
                if (picture.sink.target === renderer) picture.sink.target = null
                renderer.release()
            },
        )
        if (state is PictureState.Showing) {
            PictureTouch(touch, dragMode, Modifier.matchParentSize())
        }
        StateOverPicture(state, onShowHere)
    }
}

// The zoom pad's left grid, by row, beside its zoom buttons (the middle
// column): the LG's resolution and scroll up; hover mode, drag mode and
// full screen; the mic button (the phone's mic to the PC, 2026-12-09, in
// the place of the shortcut switch the PC app puts on this page: Voice,
// AudioRelay's, moved beside it until the mic button has been tried) and
// scroll down.
// (Hermit Purple's mouse hold, middle left, is left out: it kept the cursor
// off Apollo's virtual display, which Iris doesn't have. Its 4K and 5K2K
// buttons are one, by the user's choice, 2026-12-03, to leave room.)
@Composable
private fun leftGrid(
    viewModel: PictureViewModel,
    dragMode: Boolean,
    hoverMode: Boolean,
    clickMode: ClickMode,
    scrollTaps: ScrollTaps,
    pageSwitch: PageSwitch?,
    mic: MicButton,
): List<PadRow> {
    val hoverLabel = stringResource(R.string.hover_mode)
    // Hover mode (the user's ask, 2026-12-03): taps move the PC's cursor
    // without clicking; off, the cursor goes to the HP.
    val hover: @Composable RowScope.() -> Unit = {
        PadSwitch(ZoomPadIcons.Hover, hoverLabel, hoverMode, onChange = viewModel::setHoverMode)
    }
    val dragLabel = stringResource(R.string.drag_mode)
    val fillLabel = stringResource(R.string.fill_lg)
    // Each cell's type written out, so Kotlin knows these lambdas run in a row.
    val scrollUp: @Composable RowScope.() -> Unit = { ScrollButton(up = true, scrollTaps, viewModel::scroll) }
    val scrollDown: @Composable RowScope.() -> Unit = { ScrollButton(up = false, scrollTaps, viewModel::scroll) }
    val drag: @Composable RowScope.() -> Unit = {
        PadSwitch(ZoomPadIcons.DragMode, dragLabel, dragMode, onChange = viewModel::setDragMode)
    }
    // Fill (the user's pick, 2026-12-08: the maximize and full-screen
    // buttons in one): each tap a step, maximized on the LG, full screen,
    // out of full screen.
    val fill: @Composable RowScope.() -> Unit = {
        PadButton(ZoomPadIcons.Fill, fillLabel) { viewModel.fill() }
    }
    // Right-click mode, top left (in the LG's resolution button's place, which
    // moved to the panel's settings; the user's ask, 2026-12-03).
    // Since 2026-12-03 a click-mode button: each tap the next of off,
    // right-click, Shift held and Ctrl held (the user's ask).
    val clickLabel =
        stringResource(
            when (clickMode) {
                ClickMode.Off -> R.string.click_mode_off
                ClickMode.RightClick -> R.string.click_mode_right
                ClickMode.Shift -> R.string.click_mode_shift
                ClickMode.Ctrl -> R.string.click_mode_ctrl
            },
        )
    val shiftWords = stringResource(R.string.key_shift)
    val ctrlWords = stringResource(R.string.key_ctrl)
    val rightClick: @Composable RowScope.() -> Unit = {
        when (clickMode) {
            ClickMode.Off, ClickMode.RightClick -> {
                PadSwitch(ZoomPadIcons.RightClick, clickLabel, clickMode == ClickMode.RightClick) {
                    viewModel.nextClickMode()
                }
            }

            ClickMode.Shift -> {
                PadTextSwitch(shiftWords, clickLabel, on = true) { viewModel.nextClickMode() }
            }

            ClickMode.Ctrl -> {
                PadTextSwitch(ctrlWords, clickLabel, on = true) { viewModel.nextClickMode() }
            }
        }
    }
    // None while the PC is out of reach, or has none for this page.
    val shortcutSwitch: (@Composable RowScope.() -> Unit)? =
        pageSwitch?.let { switch ->
            { PadSwitch(ZoomPadIcons.Mic, switch.name, switch.on, switch.canTap) { viewModel.pageShortcut.tap() } }
        }
    // Lit while on; its dot once the PC says the mic is coming through.
    val micLabel =
        stringResource(
            when {
                !mic.on -> R.string.mic_off
                mic.arriving -> R.string.mic_on
                else -> R.string.mic_starting
            },
        )
    val micButton: @Composable RowScope.() -> Unit = {
        PadSwitch(ZoomPadIcons.Mic, micLabel, mic.on, dot = mic.arriving, onChange = mic.onChange)
    }
    return listOf(
        listOf(rightClick, null, scrollUp),
        listOf(hover, drag, fill),
        listOf(micButton, shortcutSwitch, scrollDown),
    )
}

/** The zoom pad's mic button: [on] (asked for), [arriving] (the PC says it's coming through). */
class MicButton(
    val on: Boolean,
    val arriving: Boolean,
    val onChange: (Boolean) -> Unit,
)

// What's happening, over the picture, while it isn't showing.
@Composable
private fun StateOverPicture(
    state: PictureState,
    onShowHere: () -> Unit,
) {
    val words =
        when (state) {
            PictureState.NoPcAddress -> stringResource(R.string.needs_pc_address)
            PictureState.Connecting -> stringResource(R.string.picture_connecting)
            is PictureState.Showing -> return
            PictureState.Replaced -> stringResource(R.string.picture_replaced)
            is PictureState.Failed -> state.message
            is PictureState.Lost -> stringResource(R.string.picture_lost, state.reason)
        }
    Column(
        Modifier.padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(words, color = Color.White, style = MaterialTheme.typography.bodyMedium)
        if (state == PictureState.Replaced) {
            Button(onClick = onShowHere) { Text(stringResource(R.string.picture_show_here)) }
        }
    }
}

// While the page shows: the screen stays on, the volume keys set the
// media volume (the PC's sound), and Wi-Fi stays in its low-latency mode
// (its power saving held packets back, bunching them, which made one
// developer's jitter buffer grow to 85-150 ms; the research note, 4.2).
@Composable
internal fun WhileShowing() {
    val context = LocalContext.current
    DisposableEffect(Unit) {
        val activity = context as? Activity
        activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val volumeBefore = activity?.volumeControlStream
        activity?.volumeControlStream = AudioManager.STREAM_MUSIC
        val wifi =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                context.applicationContext
                    .getSystemService(WifiManager::class.java)
                    ?.createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "Iris picture")
                    ?.apply { acquire() }
            } else {
                null
            }
        // `onDispose`: when the page goes, all three are put back.
        onDispose {
            activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            volumeBefore?.let { activity.volumeControlStream = it }
            wifi?.release()
        }
    }
}
