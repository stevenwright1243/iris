package io.github.stevenwright1243.iris.picture

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class T3ThreadHeaderTest {
    @get:Rule val ui = createAndroidComposeRule<ComponentActivity>()

    // Read real Android accessibility nodes from a stand-in for T3's
    // Compose toolbar, including an ellipsized title and a second line.
    private fun readHeader(button: String): String? {
        ui.setContent {
            Column(Modifier.fillMaxSize()) {
                Row(Modifier.fillMaxWidth().height(56.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("Iris")
                    }
                    IconButton(
                        onClick = {},
                        modifier = Modifier.size(48.dp).semantics { contentDescription = button },
                    ) {}
                }
                Text("Another thread")
            }
        }
        ui.waitForIdle()
        val automation = InstrumentationRegistry.getInstrumentation().uiAutomation
        automation.waitForIdle(300, 5_000)
        val root = checkNotNull(automation.rootInActiveWindow)
        return root.threadHeaderTitle(ui.activity.resources.displayMetrics.density)
    }

    private val title = "Make the Android app skip notifications when I am already viewing the thread"

    @Test
    fun readsTheFullTitleBesideTheFilesButton() {
        assertEquals(title, readHeader("Open files"))
    }

    @Test
    fun ignoresAThreadNameWithoutThreadControls() {
        assertEquals(null, readHeader("Search"))
    }
}
