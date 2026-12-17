package io.github.stevenwright1243.iris.ui.agents

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.click
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.test.platform.app.InstrumentationRegistry
import io.github.stevenwright1243.iris.data.AgentAnswer
import io.github.stevenwright1243.iris.data.AgentCommand
import io.github.stevenwright1243.iris.data.AgentEngine
import io.github.stevenwright1243.iris.data.AgentProfile
import io.github.stevenwright1243.iris.data.AgentProject
import io.github.stevenwright1243.iris.data.AgentSettings
import io.github.stevenwright1243.iris.data.EngineModel
import io.github.stevenwright1243.iris.data.GetAgentSettings
import io.github.stevenwright1243.iris.data.HostedModel
import io.github.stevenwright1243.iris.data.ProjectState
import io.github.stevenwright1243.iris.data.SetAgent
import io.github.stevenwright1243.iris.data.SetCollection
import io.github.stevenwright1243.iris.data.SkillInventory
import io.github.stevenwright1243.iris.data.SkillPack
import io.github.stevenwright1243.iris.ui.projects.AiCard
import io.github.stevenwright1243.iris.ui.projects.ProjectRow
import io.github.stevenwright1243.iris.ui.projects.ProjectsScreen
import io.github.stevenwright1243.iris.ui.projects.ProjectsUiState
import io.github.stevenwright1243.iris.ui.projects.ThreadsCard
import io.github.stevenwright1243.iris.ui.projects.ThreadsCardLook
import io.github.stevenwright1243.iris.ui.settings.SettingsScreen
import io.github.stevenwright1243.iris.ui.theme.IrisTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import java.io.File

class AgentPickerTest {
    @get:Rule val ui = createAndroidComposeRule<ComponentActivity>()

    private val settings =
        AgentSettings(
            "a".repeat(64),
            AgentProfile(false, "codex", "gpt-6.3-astra", "high"),
            AgentProfile(false, "codex", "gpt-6.3-astra", "low"),
            "deterministic",
            listOf(
                AgentEngine("basalt", "gpu", "unreachable", listOf(EngineModel("hemmingway-1.5"))),
                AgentEngine("llama-cpu", "cpu", "online", listOf(EngineModel("Qwen4-35B-A3B.gguf", "loaded"))),
            ),
            hosted = listOf(HostedModel("codex", "gpt-6.3-astra", listOf("low", "high"))),
        )

    private val calls = mutableListOf<AgentCommand>()
    private var online by mutableStateOf(true)
    private var open by mutableStateOf(false)
    private val summary = "2 working · 1 waiting on you"

    private fun show() {
        ui.setContent {
            IrisTheme(darkTheme = true) {
                ProjectsScreen(
                    ProjectsUiState.Projects(
                        projects = listOf(ProjectRow("1", "Basalt", ProjectState.Stopped, canStart = true)),
                        guests =
                            listOf(
                                ProjectRow(
                                    "2",
                                    "mobile novels",
                                    ProjectState.Running,
                                    canStop = true,
                                    webAddress = "http://example.invalid/",
                                ),
                            ),
                        threads = ThreadsCard(summary, ThreadsCardLook.On),
                        ai =
                            AiCard(
                                "GPU 4/32 GB · RAM 59/94 GB · CPU 18%",
                                "llama on the CPU",
                                null,
                                null,
                                0.63f,
                                null,
                                emptyList(),
                                emptyList(),
                            ),
                    ),
                    onOpenSettings = {},
                    onAgents = { open = true },
                )
                if (open) {
                    AgentPicker(online, { command ->
                        calls += command
                        when (command) {
                            is GetAgentSettings -> AgentAnswer.Loaded(settings)
                            else -> AgentAnswer.Failed("Settings changed on the PC.")
                        }
                    }) { open = false }
                }
            }
        }
    }

    private fun text(value: String) = ui.onNodeWithText(value)

    // Optional captures are confined to this instrumented app's cache.
    private fun capture(name: String) {
        if (InstrumentationRegistry.getArguments().getString("capture") != "true") return
        ui.waitForIdle()
        val test = InstrumentationRegistry.getInstrumentation()
        test.uiAutomation.waitForIdle(250, 3000)
        val bitmap = test.uiAutomation.takeScreenshot()
        File(test.targetContext.cacheDir, "$name.png").outputStream().use {
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    @Test
    fun controlsStaySeparateAndAStaleEditNeedsReview() {
        show()
        text(summary).assertIsDisplayed()
        ui.onNodeWithContentDescription("New thread in T3 Code").assertIsDisplayed()
        capture("home")
        text("Agents").assertIsDisplayed().performClick()
        text("No AI").assertIsDisplayed()
        text("Local AI").assertIsDisplayed()
        capture("roles")
        text("Worker").performClick()
        text("Apply globally").assertIsNotEnabled()
        text("High effort").performClick()
        assertEquals(listOf(GetAgentSettings()), calls)
        capture("edit")
        text("Apply globally").performScrollTo().performClick()
        text("Settings changed on the PC.").assertIsDisplayed()
        text("Apply globally").assertDoesNotExist()
        text("Refresh").performClick()
        text("Low").assertIsDisplayed()
        assertEquals(
            listOf(
                GetAgentSettings(),
                SetAgent(
                    settings.revision,
                    "worker",
                    "hosted",
                    model = "gpt-6.3-astra",
                    provider = "codex",
                    effort = "high",
                ),
                GetAgentSettings(),
            ),
            calls,
        )
        ui.onNodeWithContentDescription("Close").performClick()
        // Hit the arrow itself. The containing band's center can be inside Agents.
        ui.onNodeWithContentDescription("Show the threads").performClick()
        ui.waitUntil(3000) { text("No threads working, waiting or finished lately.").isDisplayed() }
        ui.onNodeWithText("T3 Code", useUnmergedTree = true).performTouchInput { click() }
        ui.onNodeWithContentDescription("Show the threads").assertIsDisplayed()
    }

    @Test
    fun localChoiceIsExplicitAndReconnectOnlyReads() {
        show()
        text("Agents").performClick()
        text("Local AI").performClick()
        text("hemmingway-1.5").assertIsNotEnabled()
        text("Apply globally").assertIsNotEnabled()
        text("Qwen4-35B-A3B.gguf · loaded").performClick()
        text("Apply globally").assertIsEnabled()
        capture("local")
        ui.runOnIdle { online = false }
        text("Apply globally").assertDoesNotExist()
        ui.runOnIdle { online = true }
        text("Local AI").assertIsDisplayed().performClick()
        text("Apply globally").assertIsNotEnabled()
        assertEquals(listOf(GetAgentSettings(), GetAgentSettings()), calls)
        text("Qwen4-35B-A3B.gguf · loaded").performClick()
        text("Apply globally").performScrollTo().performClick()
        ui.waitForIdle()
        assertEquals(SetAgent(settings.revision, "local-ai", "select", "llama-cpu", "Qwen4-35B-A3B.gguf"), calls.last())
    }

    @Test
    fun settingsEntryWorksWithoutThreadWatch() {
        ui.setContent {
            IrisTheme {
                SettingsScreen(null, null, {}, onAgents = { open = true })
                if (open) AgentPicker(true, { AgentAnswer.Loaded(settings) }) { open = false }
            }
        }
        text("Agent settings").performScrollTo().performClick()
        text("Reasoner").assertIsDisplayed()
        text("Tools").assertIsDisplayed()
    }

    @Test
    fun projectChoicesAndCollectionPreviewStayScoped() {
        val id = "c".repeat(64)
        val revision = "d".repeat(64)
        val roles =
            settings.copy(
                projects = listOf(AgentProject(id, "Studio")),
                hosted = settings.hosted + HostedModel("other", "demo", listOf("default")),
            )
        val inventory =
            SkillInventory(
                revision,
                listOf("pstack-unslop"),
                emptyList(),
                listOf("pstack-unslop"),
                emptyList(),
                listOf(SkillPack("sample", "off", listOf("one"))),
            )
        ui.setContent {
            IrisTheme {
                AgentPicker(true, { command ->
                    calls += command
                    val project =
                        when (command) {
                            is GetAgentSettings -> command.projectId
                            is SetAgent -> command.projectId
                            is SetCollection -> command.projectId
                        }
                    AgentAnswer.Loaded(
                        roles.copy(
                            projectId = project,
                            skills =
                                if (command is GetAgentSettings &&
                                    command.skills
                                ) {
                                    inventory
                                } else {
                                    null
                                },
                        ),
                    )
                }) {}
            }
        }
        text("Global defaults · Change scope").performClick()
        text("Studio").performClick()
        text("Worker").performClick()
        text("Change model").performScrollTo().performClick()
        text("other · demo").performScrollTo().performClick()
        text("Default effort").performScrollTo().performClick()
        text("Apply to project").performScrollTo().performClick()
        ui.waitForIdle()
        assertEquals(
            SetAgent(
                settings.revision,
                "worker",
                "hosted",
                model = "demo",
                provider = "other",
                effort = "default",
                projectId = id,
            ),
            calls.last(),
        )
        text("Skills and collections").performScrollTo().performClick()
        text("sample · off · 1 skill").performScrollTo().performClick()
        text("Enable sample for Studio?").assertIsDisplayed()
        assertEquals(GetAgentSettings(id, skills = true), calls.last())
        text("Enable collection").performClick()
        ui.waitForIdle()
        assertEquals(SetCollection(id, "sample", true, revision), calls.last())
    }
}
