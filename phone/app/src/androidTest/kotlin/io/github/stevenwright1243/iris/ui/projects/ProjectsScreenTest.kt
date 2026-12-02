package io.github.stevenwright1243.iris.ui.projects

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import org.junit.Before
import org.junit.Rule
import org.junit.Test

// UI tests for the projects screen. These run on a phone or emulator
// (`connectedDebugAndroidTest`), not in the checks.
class ProjectsScreenTest {
    @get:Rule val composeTestRule = createAndroidComposeRule<ComponentActivity>()

    @Before
    fun setup() {
        composeTestRule.setContent { ProjectsScreen(ProjectsUiState.Projects(PROJECTS), onOpenSettings = {}) }
    }

    @Test
    fun showsEachProject() {
        PROJECTS.forEach { composeTestRule.onNodeWithText(it.name).assertExists() }
    }
}

private val PROJECTS =
    listOf(
        ProjectRow("1", "mobile novels"),
        ProjectRow("2", "Hermit Purple"),
        ProjectRow("3", "Iris"),
    )
