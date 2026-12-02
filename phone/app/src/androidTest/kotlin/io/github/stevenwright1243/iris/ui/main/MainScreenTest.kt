package io.github.stevenwright1243.iris.ui.main

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import org.junit.Before
import org.junit.Rule
import org.junit.Test

// UI tests for the main screen. These run on a phone or emulator
// (`connectedDebugAndroidTest`), not in the checks.
class MainScreenTest {
    @get:Rule val composeTestRule = createAndroidComposeRule<ComponentActivity>()

    @Before
    fun setup() {
        composeTestRule.setContent { MainScreen(LINES) }
    }

    @Test
    fun showsEachLine() {
        LINES.forEach { composeTestRule.onNodeWithText(it).assertExists() }
    }
}

private val LINES = listOf("mobile novels", "hermit purple", "iris")
