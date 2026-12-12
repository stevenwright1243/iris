package io.github.stevenwright1243.iris.ui.guestpage

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.net.toUri
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import io.github.stevenwright1243.iris.R
import kotlinx.coroutines.delay

// A guest page's screen (ADR 0005): the page a guest project serves on the
// PC (mobile novels' phone page), shown inside Iris in a WebView. Iris only
// hosts it: the page works the same in Chrome, and Iris adds nothing to it
// (no bridge into the page). What hosting it here gives: the screen stays
// awake while it shows (a plain-http page can't ask for that itself), a muted
// video plays without a tap, and it opens from Iris's own row.
//
// The page is loaded from the project's web address as is; it must name the
// PC by its full Tailscale name (`hyte.<tailnet>.ts.net`), as Iris may
// speak plain http only to those (network_security_config.xml), and as the
// page's own server checks the name. Until the page answers (the project
// still starting), the screen says so and tries again every few seconds.

// How long between tries while the page doesn't answer.
private const val RETRY_MILLIS = 3_000L

// How long the page may take to load before the screen says the PC hasn't
// answered. A connection the PC's firewall drops gets no answer at all, and
// WebView waits minutes before calling it an error.
private const val SLOW_MILLIS = 10_000L

@Composable
fun GuestPageScreen(
    name: String,
    address: String,
    modifier: Modifier = Modifier,
    // Android 17's local network permission (LocalNetworkAccess.kt); tests
    // pass a fixed answer.
    localNetwork: LocalNetworkAccess = rememberLocalNetworkAccess(),
) {
    // The screen stays on while the page shows (`keepScreenOn` on Iris's
    // own view; taken off again when this screen goes).
    val view = LocalView.current
    DisposableEffect(view) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
    // The phone's status bar and navigation bar are hidden while the page
    // shows, so the page has the whole screen (the user's ask). A swipe in
    // from the top or bottom edge shows them for a moment (and Back still
    // works); they're back for good when this screen goes.
    val window = LocalActivity.current?.window
    DisposableEffect(window) {
        val bars = window?.let { WindowCompat.getInsetsController(it, it.decorView) }
        bars?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        bars?.hide(WindowInsetsCompat.Type.systemBars())
        onDispose { bars?.show(WindowInsetsCompat.Type.systemBars()) }
    }
    // What the screen shows over the page while it isn't showing: null once
    // the page has loaded; otherwise "opening", or why it didn't load.
    var cover by remember { mutableStateOf<Cover?>(Cover.Opening) }
    // Counts the loads that didn't work, so each one starts a new wait
    // before the next try (a `LaunchedEffect` runs again when its key changes).
    var failures by remember { mutableIntStateOf(0) }
    // A new WebView each time Android ends the page's renderer (it ran out
    // of memory, say), as that one can't be used again.
    var renderer by remember { mutableIntStateOf(0) }
    var webView by remember { mutableStateOf<WebView?>(null) }
    LaunchedEffect(failures) {
        if (failures > 0) {
            delay(RETRY_MILLIS)
            webView?.loadUrl(address)
        }
    }
    // The page first loads once Android's question about the local network
    // is answered, either way (on mobile data the page works without it);
    // asked again later (Allow), the page stays.
    var answered by remember { mutableStateOf(false) }
    LaunchedEffect(localNetwork.state) {
        if (localNetwork.state != LocalNetwork.Asking) answered = true
    }
    // Allowed after a no: the page loads again, as its picture's connection
    // (WebRTC) can't recover from the sends it had refused.
    var wasRefused by remember { mutableStateOf(false) }
    LaunchedEffect(localNetwork.state) {
        when (localNetwork.state) {
            LocalNetwork.Refused -> {
                wasRefused = true
            }

            LocalNetwork.Allowed -> {
                if (wasRefused) webView?.reload()
                wasRefused = false
            }

            LocalNetwork.Asking -> {}
        }
    }
    // Whether "Not now" hid the message about the local network.
    var notNow by remember { mutableStateOf(false) }
    // Whether the page has been opening for longer than SLOW_MILLIS. Starts
    // again each time the cover changes, so it counts only the current wait
    // (not the time Android's question shows).
    var slow by remember { mutableStateOf(false) }
    LaunchedEffect(cover, answered) {
        slow = false
        if (cover == Cover.Opening && answered) {
            delay(SLOW_MILLIS)
            slow = true
        }
    }

    // Kept clear of the keyboard, of the bars only if they show anyway, and
    // of the camera's cutout only at the sides (turned sideways): with the
    // bars gone, the page goes to the screen's top and bottom edges.
    Box(modifier.fillMaxSize().background(Color.Black).windowInsetsPadding(pageInsets)) {
        // `key`: everything inside is made afresh when `renderer` changes.
        if (answered) {
            key(renderer) {
                AndroidView(
                    factory = { context ->
                        pageView(
                            context,
                            address,
                            PageEvents(
                                onLoaded = { cover = null },
                                onFailed = { why ->
                                    cover = why
                                    failures++
                                },
                                onRendererGone = {
                                    cover = Cover.Opening
                                    renderer++
                                },
                            ),
                        ).also { webView = it }
                    },
                    modifier = Modifier.fillMaxSize(),
                    // The WebView is ended when it leaves the screen, so the
                    // page's connection to the PC closes with it.
                    onRelease = { it.destroy() },
                )
            }
        }
        cover?.let { CoverView(name, it, slow) }
        if (localNetwork.state == LocalNetwork.Refused && !notNow) {
            LocalNetworkRefused(name, onAllow = localNetwork.ask, onNotNow = { notNow = true })
        }
    }
}

// Said over the page when the local network permission was refused, with
// what it costs; "Allow" asks again (or opens Iris's settings), "Not now"
// hides it until the page is opened again.
@Composable
private fun LocalNetworkRefused(
    name: String,
    onAllow: () -> Unit,
    onNotNow: () -> Unit,
) {
    Box(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.BottomCenter) {
        Surface(
            shape = MaterialTheme.shapes.large,
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
        ) {
            Column(Modifier.padding(start = 20.dp, top = 16.dp, end = 12.dp, bottom = 8.dp)) {
                Text(
                    stringResource(R.string.guest_page_local_network, name),
                    style = MaterialTheme.typography.bodyMedium,
                )
                Row(Modifier.align(Alignment.End)) {
                    TextButton(onClick = onNotNow) { Text(stringResource(R.string.guest_page_local_network_not_now)) }
                    TextButton(onClick = onAllow) { Text(stringResource(R.string.guest_page_local_network_allow)) }
                }
            }
        }
    }
}

private val pageInsets: WindowInsets
    @Composable get() =
        WindowInsets.systemBars
            .union(WindowInsets.ime)
            .union(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))

/** What covers the page while it isn't showing. */
private sealed interface Cover {
    /** Loading, the first time (or after the renderer ended). */
    data object Opening : Cover

    /** The last try didn't load: no answer ([why], in Android's words), or [status], an HTTP error. */
    data class Waiting(
        val why: String,
        val status: Int? = null,
    ) : Cover
}

@Composable
private fun CoverView(
    name: String,
    cover: Cover,
    slow: Boolean,
) {
    Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
        Column(
            Modifier.padding(32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            CircularProgressIndicator()
            val lines =
                when (cover) {
                    Cover.Opening -> {
                        listOfNotNull(
                            stringResource(R.string.guest_page_opening, name),
                            if (slow) stringResource(R.string.guest_page_slow) else null,
                        )
                    }

                    is Cover.Waiting -> {
                        listOf(
                            stringResource(R.string.guest_page_waiting, name),
                            cover.status?.let { stringResource(R.string.guest_page_refused, it) } ?: cover.why,
                        )
                    }
                }
            lines.forEach {
                Text(
                    it,
                    color = Color.White.copy(alpha = 0.85f),
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

/** What the WebView tells the screen. */
private class PageEvents(
    val onLoaded: () -> Unit,
    val onFailed: (Cover.Waiting) -> Unit,
    val onRendererGone: () -> Unit,
)

// The WebView, set up for the page and loading it. JavaScript and the page's
// own storage are on (the page is an app); a video or sound may play without
// a tap. `@SuppressLint`: lint warns about JavaScript in a WebView, which is
// a risk for pages from anywhere; this one shows only the address the user
// gave, and links to anywhere else open in the browser.
@SuppressLint("SetJavaScriptEnabled")
private fun pageView(
    context: Context,
    address: String,
    events: PageEvents,
): WebView {
    val home = address.toUri()
    // The page can be inspected from the PC's Chrome (`chrome://inspect`:
    // its console, errors, network and WebRTC's stats) while the phone is
    // connected by adb, which needs the phone's own Wireless or USB debugging
    // on. Asked for by mobile novels after the long Wi-Fi picture hunt, when
    // none of that could be seen (2026-12-12). Every build, not only debug
    // ones (those don't turn it on by themselves): Iris is the user's own app.
    // It's for all of Iris's WebViews, as Android has one switch for them.
    WebView.setWebContentsDebuggingEnabled(true)
    return WebView(context).apply {
        // Fills its space, and says so: without layout params a view is
        // added as "wrap content", and then WebView sizes the page's screen
        // height (`100vh`, `100dvh`) to the page's content, which came out
        // as 0 for mobile novels' page (squashed to a strip, 2026-12-12).
        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        setBackgroundColor(android.graphics.Color.BLACK)
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        // The page's `<meta name="viewport">` honoured as Chrome does it:
        // mobile novels' asks to be laid out 1080 CSS px wide and scaled to
        // fit (its sizes were tuned that way); a WebView ignores the tag
        // without these two. A page with no tag is laid out 980 px wide, as
        // in Chrome. Zoom stays off (`builtInZoomControls`, false by default).
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        webViewClient = PageClient(home, events)
        webChromeClient = PageChromeClient()
        loadUrl(address)
    }
}

private class PageClient(
    private val home: Uri,
    private val events: PageEvents,
) : WebViewClient() {
    // Whether the load under way has gone wrong (Android still calls
    // `onPageFinished` for its error page).
    private var failed = false

    override fun onPageStarted(
        view: WebView,
        url: String?,
        favicon: Bitmap?,
    ) {
        failed = false
    }

    override fun onPageFinished(
        view: WebView,
        url: String?,
    ) {
        if (!failed) events.onLoaded()
    }

    // No answer (nothing on the port yet, the PC out of reach). Only the
    // page itself counts, not a picture or script it asks for.
    override fun onReceivedError(
        view: WebView,
        request: WebResourceRequest,
        error: WebResourceError,
    ) {
        if (!request.isForMainFrame || failed) return
        failed = true
        events.onFailed(Cover.Waiting(error.description.toString()))
    }

    // An answer that's an error (the page's server refusing this phone, say).
    override fun onReceivedHttpError(
        view: WebView,
        request: WebResourceRequest,
        errorResponse: WebResourceResponse,
    ) {
        if (!request.isForMainFrame || failed) return
        failed = true
        events.onFailed(Cover.Waiting(errorResponse.reasonPhrase.orEmpty(), errorResponse.statusCode))
    }

    // The page's own address (same scheme, host and port) stays in the
    // WebView; a link anywhere else opens in the browser.
    override fun shouldOverrideUrlLoading(
        view: WebView,
        request: WebResourceRequest,
    ): Boolean {
        val url = request.url
        if (url.scheme == home.scheme && url.host == home.host && url.port == home.port) return false
        val intent =
            Intent(Intent.ACTION_VIEW, url)
                .addCategory(Intent.CATEGORY_BROWSABLE)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        // `_`: the error isn't used.
        try {
            view.context.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            // No browser: the tap does nothing.
        }
        return true
    }

    // Android ended the page's renderer: this WebView can't be used again,
    // so the screen makes a new one (true: handled, rather than Iris
    // closing with it).
    override fun onRenderProcessGone(
        view: WebView,
        detail: RenderProcessGoneDetail,
    ): Boolean {
        events.onRendererGone()
        return true
    }
}

private class PageChromeClient : WebChromeClient() {
    // A video's picture before it plays: none, rather than WebView's grey
    // play button.
    override fun getDefaultVideoPoster(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
}
