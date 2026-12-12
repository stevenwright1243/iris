package io.github.stevenwright1243.iris.ui.guestpage

import android.net.Uri
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

// The guest page screen on a phone or emulator (`connectedDebugAndroidTest`,
// not in the checks). A page that sizes itself by the screen's height
// (`100dvh`, as mobile novels' does) must see the WebView's whole height: on
// 2026-12-12 it saw almost none, as the WebView had no layout params.
class GuestPageScreenTest {
    @get:Rule val composeTestRule = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun thePageSeesTheWholeHeight() {
        composeTestRule.setContent { GuestPageScreen("Test", TALL_PAGE) }
        // Waits for the page to load and report a height.
        lateinit var sizes: JSONArray
        composeTestRule.waitUntil(timeoutMillis = 15_000) {
            val answer = askPage(MEASURE)
            answer != null && answer != "null" && JSONArray(answer).also { sizes = it }.getDouble(0) > 0
        }
        val webView = composeTestRule.runOnUiThread { findWebView(composeTestRule.activity.window.decorView) }
        val density = composeTestRule.activity.resources.displayMetrics.density
        val viewHeight = webView!!.height / density
        assertEquals("innerHeight", viewHeight.toDouble(), sizes.getDouble(0), 2.0)
        assertEquals("100dvh", viewHeight.toDouble(), sizes.getDouble(1), 2.0)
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

private val TALL_PAGE =
    "data:text/html," +
        Uri.encode("<!doctype html><body style=\"margin:0\"><div id=\"d\" style=\"height:100dvh\"></div></body>")

// The answer comes back as JSON: an array, or null before the page loads.
private const val MEASURE =
    "document.getElementById('d') ? " +
        "[innerHeight, document.getElementById('d').getBoundingClientRect().height] : null"
