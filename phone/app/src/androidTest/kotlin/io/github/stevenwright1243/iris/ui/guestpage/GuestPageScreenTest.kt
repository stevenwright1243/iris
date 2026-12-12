package io.github.stevenwright1243.iris.ui.guestpage

import android.content.pm.PackageManager
import android.content.pm.PermissionInfo
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.Process
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs

// The guest page screen on a phone or emulator (`connectedDebugAndroidTest`,
// not in the checks). A page that sizes itself by the screen's height
// (`100dvh`, as mobile novels' does) must see the WebView's whole height: on
// 2026-12-12 it saw almost none, as the WebView had no layout params. A page
// that asks to be laid out at a set width (`<meta name="viewport"
// content="width=1080">`, as mobile novels' does) gets it, scaled to fit, as
// in Chrome. And Android 17's local network permission, which the page's
// picture needs on Wi-Fi.
class GuestPageScreenTest {
    @get:Rule val composeTestRule = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun thePageGetsItsWidthAndTheWholeHeight() {
        composeTestRule.setContent { GuestPageScreen("Test", TALL_PAGE, localNetwork = ALLOWED) }
        // Waits for the page to load and for its sizes to settle (they change
        // as the bars hide), saying what was seen last if they don't: 1080
        // wide, as tall as the WebView in the same proportion, and 100dvh
        // the page's whole height.
        var seen = "no answer from the page"
        val deadline = System.currentTimeMillis() + 15_000
        var matches = false
        while (!matches && System.currentTimeMillis() < deadline) {
            val answer = askPage(MEASURE)
            val webView = composeTestRule.runOnUiThread { findWebView(composeTestRule.activity.window.decorView) }
            if (answer != null && answer != "null" && webView != null) {
                val (width, height, dvh) = JSONArray(answer).let { a -> List(3) { a.getDouble(it) } }
                val (viewWidth, viewHeight) = composeTestRule.runOnUiThread { webView.width to webView.height }
                val expectedHeight = width * viewHeight / viewWidth
                seen = "WebView ${viewWidth}x$viewHeight px; page ${width}x$height, 100dvh $dvh"
                matches = abs(width - PAGE_WIDTH) < 2 && abs(height - expectedHeight) < 4 && abs(dvh - height) < 2
            }
            if (!matches) Thread.sleep(200)
        }
        assertTrue(seen, matches)
    }

    // The page can be inspected from the PC's Chrome: with WebView debugging
    // on, Iris's process opens the socket `chrome://inspect` finds it by.
    @Test
    fun thePageCanBeInspected() {
        composeTestRule.setContent { GuestPageScreen("Test", TALL_PAGE, localNetwork = ALLOWED) }
        composeTestRule.waitUntil(timeoutMillis = 15_000) { askPage(MEASURE).let { it != null && it != "null" } }
        val socket = "@webview_devtools_remote_${Process.myPid()}"
        // The shell can read the list of sockets; Iris itself can't.
        val sockets =
            InstrumentationRegistry
                .getInstrumentation()
                .uiAutomation
                .executeShellCommand("cat /proc/net/unix")
                .let { ParcelFileDescriptor.AutoCloseInputStream(it).bufferedReader().readText() }
        assertTrue("$socket not open", sockets.lines().any { it.endsWith(" $socket") })
    }

    // Android 17's local network permission: Iris asks for it, and Android
    // knows it as one it asks the user (a runtime permission), by that name.
    @Test
    fun irisAsksForTheLocalNetwork() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val info = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
        assertTrue(info.requestedPermissions.orEmpty().contains(LOCAL_NETWORK))
        assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.CINNAMON_BUN)
        val permission = context.packageManager.getPermissionInfo(LOCAL_NETWORK, 0)
        assertEquals(PermissionInfo.PROTECTION_DANGEROUS, permission.protection)
    }

    // Refused: the page still loads (it works on mobile data), with a
    // message saying what's missing; Allow asks again, Not now hides it.
    @Test
    fun aRefusalIsSaid() {
        var asked = false
        composeTestRule.setContent {
            GuestPageScreen("Test", TALL_PAGE, localNetwork = LocalNetworkAccess(LocalNetwork.Refused) { asked = true })
        }
        composeTestRule.onNodeWithText("Nearby devices", substring = true).assertIsDisplayed()
        composeTestRule.waitUntil(timeoutMillis = 15_000) { askPage(MEASURE).let { it != null && it != "null" } }
        composeTestRule.onNodeWithText("Allow").performClick()
        assertTrue(asked)
        composeTestRule.onNodeWithText("Not now").performClick()
        composeTestRule.onNodeWithText("Nearby devices", substring = true).assertDoesNotExist()
    }

    // The real thing, on a phone or emulator with Android 17 where Iris
    // hasn't got the permission: Android asks as the screen opens, and a no
    // (Back, here) brings up the message.
    @Test
    fun androidAsksAndANoIsSaid() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.CINNAMON_BUN)
        assumeTrue(context.checkSelfPermission(LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED)
        // Android's one-time "Viewing full screen" notice (the bars hide)
        // would take the Back instead: marked as seen.
        instrumentation.uiAutomation
            .executeShellCommand("settings put secure immersive_mode_confirmations confirmed")
            .close()
        composeTestRule.setContent { GuestPageScreen("Test", TALL_PAGE) }
        // Time for Android's question to show, then Back.
        Thread.sleep(3_000)
        instrumentation.uiAutomation.executeShellCommand("input keyevent KEYCODE_BACK").close()
        composeTestRule.waitUntil(timeoutMillis = 10_000) {
            composeTestRule.onAllNodesWithText("Nearby devices", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    // Runs `script` in the page and returns its answer (JSON), or null.
    private fun askPage(script: String): String? {
        var answer: String? = null
        val done = CountDownLatch(1)
        composeTestRule.runOnUiThread {
            val webView = findWebView(composeTestRule.activity.window.decorView)
            if (webView == null) {
                done.countDown()
            } else {
                webView.evaluateJavascript(script) {
                    answer = it
                    done.countDown()
                }
            }
        }
        done.await(5, TimeUnit.SECONDS)
        return answer
    }

    private fun findWebView(view: View): WebView? =
        when (view) {
            is WebView -> view
            is ViewGroup -> (0 until view.childCount).firstNotNullOfOrNull { findWebView(view.getChildAt(it)) }
            else -> null
        }
}

private const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"

private val ALLOWED = LocalNetworkAccess(LocalNetwork.Allowed) {}

// The width mobile novels' page asks for.
private const val PAGE_WIDTH = 1080.0

private val TALL_PAGE =
    "data:text/html," +
        Uri.encode(
            "<!doctype html><meta name=\"viewport\" content=\"width=1080, user-scalable=no\">" +
                "<body style=\"margin:0\"><div id=\"d\" style=\"height:100dvh\"></div></body>",
        )

// The answer comes back as JSON: an array, or null before the page loads.
private const val MEASURE =
    "document.getElementById('d') ? " +
        "[innerWidth, innerHeight, document.getElementById('d').getBoundingClientRect().height] : null"
