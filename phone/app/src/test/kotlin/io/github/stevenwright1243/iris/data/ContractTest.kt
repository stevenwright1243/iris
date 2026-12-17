package io.github.stevenwright1243.iris.data

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Seam 4: the phone app reads every example the PC app's tests check its
// answers against.
class ContractTest {
    @Test
    fun `reads hosted choices and tolerates an older PC`() {
        val roles = ContractExamples.message("agent-settings.json") as AgentSettings
        assertEquals(listOf("default", "low", "high"), roles.hosted.single().efforts)
        val old =
            decodePcMessage(
                """{"type":"agentSettings","revision":"a","reasoner":{"inherit":true},"worker":{"inherit":true},"tools":"deterministic","engines":[]}""",
            ) as AgentSettings
        assertTrue(old.hosted.isEmpty())
        val skills = (ContractExamples.message("agent-skills.json") as AgentSettings).skills!!
        assertEquals(listOf("pstack-unslop"), skills.manual)
        assertEquals("off", skills.packs.single().state)
    }

    @Test
    fun `reads the full state`() {
        assertEquals(
            FullState(
                protocolVersion = PROTOCOL_VERSION,
                projects =
                    listOf(
                        Project(
                            "p-mobile-novels",
                            "mobile novels",
                            "C:\\AI\\mobile-novels",
                            "npm start",
                            0,
                            ProjectState.Running,
                            webAddress = "http://100.112.64.125:5173/",
                        ),
                        Project(
                            "p-hermit-purple",
                            "Hermit Purple",
                            "C:\\AI\\hermit-purple",
                            "npm run dev",
                            1,
                            ProjectState.Stopped,
                        ),
                    ),
                projectFolders = listOf("C:\\Iris-test\\projects"),
                shortcuts =
                    listOf(
                        Shortcut("autopilot", "Autopilot", ShortcutKind.Switch, ShortcutState.On),
                        Shortcut("basalt", "Basalt", ShortcutKind.App, ShortcutState.Off),
                        Shortcut("vram", "Dump VRAM", ShortcutKind.Action, ShortcutState.Off),
                    ),
            ),
            ContractExamples.message("full-state.json"),
        )
    }

    @Test
    fun `reads a shortcut in each state, with what the last taps came to`() {
        val shortcuts = (ContractExamples.message("full-state-every-state.json") as FullState).shortcuts
        assertEquals(
            listOf(ShortcutState.Busy, ShortcutState.Unknown, ShortcutState.Off, ShortcutState.Off),
            shortcuts.map { it.state },
        )
        assertEquals(
            listOf(
                null,
                null,
                ShortcutOutcome(
                    false,
                    "ComfyUI didn't work (exit code 1). " +
                        "What it printed is in logs\\shortcut-comfyui.log in the PC app's data folder.",
                ),
                ShortcutOutcome(true, "Freed 18.4 GB of VRAM."),
            ),
            shortcuts.map { it.outcome },
        )
    }

    @Test
    fun `reads a switch's warning, and the app that goes with it`() {
        val shortcuts = (ContractExamples.message("full-state-warning.json") as FullState).shortcuts
        assertEquals(
            listOf(
                Shortcut(
                    "voice",
                    "Voice",
                    ShortcutKind.Switch,
                    ShortcutState.On,
                    canWarn = true,
                    warning =
                        "AudioRelay on the phone has been disconnected from the PC for 30 seconds. " +
                            "Open it and tap Connect.",
                    phoneApp = "com.azefsw.audioconnect",
                    onPicturePage = true,
                ),
                Shortcut("quiet", "Quiet", ShortcutKind.Switch, ShortcutState.Off, canWarn = true),
            ),
            shortcuts,
        )
    }

    @Test
    fun `reads the thread watch, with its news`() {
        assertEquals(
            ThreadWatch(
                on = true,
                working = 2,
                waiting = 1,
                active =
                    listOf(
                        ActiveThread(
                            "t-port",
                            "Hermit Purple page port",
                            "Iris",
                            ActiveThreadKind.Waiting,
                            "https://app.t3.codes/threads/env-1/t-port",
                        ),
                        ActiveThread(
                            "t-a",
                            "Install the Basalt model",
                            "basalt test",
                            ActiveThreadKind.Working,
                            "https://app.t3.codes/threads/env-1/t-a",
                        ),
                        ActiveThread(
                            "t-b",
                            "T3 row on the home screen",
                            "Iris",
                            ActiveThreadKind.Working,
                            "https://app.t3.codes/threads/env-1/t-b",
                        ),
                    ),
                news =
                    listOf(
                        ThreadNews(
                            "t-port|waiting:request-7",
                            "t-port",
                            "Hermit Purple page port",
                            "Iris",
                            ThreadNewsKind.Waiting,
                            "2026-12-03T11:02:43.176Z",
                            link = "https://app.t3.codes/threads/env-1/t-port",
                        ),
                        ThreadNews(
                            "t-lag|finished:run-8",
                            "t-lag",
                            "Fix laggy back navigation",
                            "Iris",
                            ThreadNewsKind.Finished,
                            "2026-12-03T10:56:51.646Z",
                            link = "https://app.t3.codes/threads/env-1/t-lag",
                        ),
                        ThreadNews(
                            "t-notepad|failed:run-9",
                            "t-notepad",
                            "Type Hello in Notepad",
                            "",
                            ThreadNewsKind.Failed,
                            "2026-12-03T10:41:28.432Z",
                            detail =
                                "This thread's workspace folder no longer exists or is not a directory: C:\\AI\\gone.",
                        ),
                    ),
                recent =
                    listOf(
                        ThreadNews(
                            "t-lag|finished:run-8",
                            "t-lag",
                            "Fix laggy back navigation",
                            "Iris",
                            ThreadNewsKind.Finished,
                            "2026-12-03T10:56:51.646Z",
                            link = "https://app.t3.codes/threads/env-1/t-lag",
                        ),
                        ThreadNews(
                            "t-notepad|failed:run-9",
                            "t-notepad",
                            "Type Hello in Notepad",
                            "",
                            ThreadNewsKind.Failed,
                            "2026-12-03T10:41:28.432Z",
                            detail =
                                "This thread's workspace folder no longer exists or is not a directory: C:\\AI\\gone.",
                        ),
                        ThreadNews(
                            "t-old|finished:run-1",
                            "t-old",
                            "Tidy the settings page",
                            "Iris",
                            ThreadNewsKind.Finished,
                            "2026-11-30T09:00:00.000Z",
                            link = "https://app.t3.codes/threads/env-1/t-old",
                        ),
                    ),
            ),
            (ContractExamples.message("full-state-threads.json") as FullState).threadWatch,
        )
    }

    @Test
    fun `reads the PC's status for the Hermit Purple row`() {
        val state = ContractExamples.message("full-state-pc-status.json") as FullState
        assertEquals(LgState.Off, state.lg)
        assertEquals(NowPlaying("Frieren Episode 3 Reaction", "Chrome", playing = true), state.nowPlaying)
        assertEquals(
            DiscordInfo(muted = false, deafened = false, voice = DiscordVoiceChannel("General", "serfer", live = true)),
            state.discord,
        )
        // From an older PC app: none of it.
        val older = ContractExamples.message("full-state.json") as FullState
        assertEquals(null, older.lg)
        assertEquals(null, older.nowPlaying)
        assertEquals(null, older.discord)
    }

    @Test
    fun `reads why the thread watch can't read T3 Code's threads`() {
        assertEquals(
            ThreadWatch(
                on = true,
                recent = emptyList(),
                problem = "T3 Code isn't running on the PC (Iris looks for it in C:\\Iris-test\\t3).",
            ),
            (ContractExamples.message("full-state-threads-problem.json") as FullState).threadWatch,
        )
    }

    @Test
    fun `reads a thread watch that's off, or missing from an older PC app, as off`() {
        val example = ContractExamples.text("full-state.json")
        assertEquals(ThreadWatch(), (decodePcMessage(example) as FullState).threadWatch)
        val older = example.replace(",\n  \"threadWatch\": { \"on\": false }", "")
        assertTrue("the example has no thread watch to take out", older != example)
        assertEquals(ThreadWatch(), (decodePcMessage(older) as FullState).threadWatch)
    }

    @Test
    fun `reads a kind of thread news it doesn't know, from a newer PC app, as unknown`() {
        val newer =
            ContractExamples
                .text("full-state-threads.json")
                .replace("\"what\": \"finished\"", "\"what\": \"paused\"")
        val news = (decodePcMessage(newer) as FullState).threadWatch.news
        assertEquals(
            listOf(ThreadNewsKind.Waiting, ThreadNewsKind.Unknown, ThreadNewsKind.Failed),
            news.map { it.what },
        )
    }

    @Test
    fun `writes the thread watch command as the example shows it`() {
        assertEquals(
            Json.parseToJsonElement(ContractExamples.text("set-thread-watch.json")),
            Json.parseToJsonElement(encodePcCommand(SetThreadWatchCommand(true))),
        )
    }

    @Test
    fun `writes the settle command as the example shows it`() {
        assertEquals(
            Json.parseToJsonElement(ContractExamples.text("settle-thread.json")),
            Json.parseToJsonElement(encodePcCommand(SettleThreadCommand("t-lag"))),
        )
    }

    @Test
    fun `reads the heavy apps in the resources`() {
        val resources = (ContractExamples.message("full-state-resources.json") as FullState).resources!!
        assertEquals(
            "Studio",
            resources.activity!!
                .jobs
                .single()
                .owner,
        )
        assertEquals("GPU reserved by Studio", resources.activity.conflict)
        val apps = resources.apps
        assertEquals(
            listOf(
                HeavyApp("c:\\iris-test\\llama-cpu\\llama-server.exe", "llama.cpp CPU", 50_000),
                HeavyApp("c:\\iris-test\\comfyui\\python.exe", "ComfyUI", 4000),
                HeavyApp("c:\\iris-test\\basalt\\basalt.exe", "Basalt", 2048),
                HeavyApp("c:\\program files\\google\\chrome\\application\\chrome.exe", "chrome", 1500, oneTab = true),
            ),
            apps,
        )
    }

    @Test
    fun `writes the OneTab command as the example shows it`() {
        assertEquals(
            Json.parseToJsonElement(ContractExamples.text("one-tab.json")),
            Json.parseToJsonElement(encodePcCommand(OneTabCommand)),
        )
    }

    @Test
    fun `writes the close app commands as the examples show them`() {
        val app = "c:\\program files\\google\\chrome\\application\\chrome.exe"
        assertEquals(
            Json.parseToJsonElement(ContractExamples.text("close-app.json")),
            Json.parseToJsonElement(encodePcCommand(CloseAppCommand(app))),
        )
        assertEquals(
            Json.parseToJsonElement(ContractExamples.text("close-app-by-force.json")),
            Json.parseToJsonElement(encodePcCommand(CloseAppCommand(app, force = true))),
        )
    }

    @Test
    fun `reads a shortcut kind or state it doesn't know, from a newer PC app, as unknown`() {
        val newer =
            ContractExamples
                .text("full-state.json")
                .replace("\"kind\": \"switch\", \"state\": \"on\"", "\"kind\": \"dial\", \"state\": \"half\"")
        val autopilot = (decodePcMessage(newer) as FullState).shortcuts.first()
        assertEquals(ShortcutKind.Unknown, autopilot.kind)
        assertEquals(ShortcutState.Unknown, autopilot.state)
    }

    @Test
    fun `reads an engine starting, and Stop AI asking first`() {
        val starting = (ContractExamples.message("full-state-starting.json") as FullState).shortcuts.single()
        assertEquals(ShortcutState.Starting, starting.state)
        val stopAi = (ContractExamples.message("full-state-ask-first.json") as FullState).shortcuts.first()
        assertEquals("llama.cpp CPU is answering and ComfyUI is rendering.", stopAi.askFirst)
    }

    @Test
    fun `writes the graceful Stop AI as the example shows it`() {
        assertEquals(
            Json.parseToJsonElement(ContractExamples.text("shortcut-when-idle.json")),
            Json.parseToJsonElement(encodePcCommand(ShortcutCommand("stop-ai", "runWhenIdle"))),
        )
    }

    @Test
    fun `writes the shortcut command as the example shows it`() {
        assertEquals(
            Json.parseToJsonElement(ContractExamples.text("shortcut.json")),
            Json.parseToJsonElement(encodePcCommand(ShortcutCommand("basalt", "open"))),
        )
    }

    @Test
    fun `reads a state it doesn't know, from a newer PC app, as unknown`() {
        val example = ContractExamples.text("full-state.json")
        val newer = example.replace("\"state\": \"stopped\"", "\"state\": \"sleeping\"")
        val projects = (decodePcMessage(newer) as FullState).projects
        assertEquals(listOf(ProjectState.Running, ProjectState.Unknown), projects.map { it.state })
    }

    @Test
    fun `reads a project with no state, from an older PC app, as unknown`() {
        val example = ContractExamples.text("full-state.json")
        val older = example.replace(",\n      \"state\": \"running\"", "")
        val projects = (decodePcMessage(older) as FullState).projects
        assertEquals(listOf(ProjectState.Unknown, ProjectState.Stopped), projects.map { it.state })
    }

    @Test
    fun `reads the refusal`() {
        val refused = ContractExamples.message("refused.json") as PcError
        assertEquals("refused", refused.code)
        assertEquals(true, refused.message.startsWith("This device isn't allowed"))
    }

    @Test
    fun `reads a project in each state, with why the failed one failed`() {
        val projects = (ContractExamples.message("full-state-every-state.json") as FullState).projects
        assertEquals(
            listOf(
                ProjectState.Running,
                ProjectState.Stopped,
                ProjectState.Starting,
                ProjectState.Failed,
                ProjectState.Stopping,
            ),
            projects.map { it.state },
        )
        assertEquals(listOf(null, null, null, null), (projects.take(3) + projects[4]).map { it.failure })
        assertEquals(
            "It stopped straight away (exit code 1). " +
                "What it printed is in logs\\p-basalt.log in the PC app's data folder.",
            projects[3].failure,
        )
    }

    @Test
    fun `writes the start command as the example shows it`() {
        assertEquals(
            Json.parseToJsonElement(ContractExamples.text("start.json")),
            Json.parseToJsonElement(encodePcCommand(StartCommand("p-hermit-purple"))),
        )
    }

    @Test
    fun `writes the stop command as the example shows it`() {
        assertEquals(
            Json.parseToJsonElement(ContractExamples.text("stop.json")),
            Json.parseToJsonElement(encodePcCommand(StopCommand("p-mobile-novels"))),
        )
    }

    @Test
    fun `reads each error a command can be answered with`() {
        assertEquals(
            listOf(
                "badRequest",
                "unknownProject",
                "alreadyRunning",
                "notRunning",
                "badCommand",
                "settingsBusy",
                "saveFailed",
                "unknownShortcut",
                "shortcutBusy",
                "badCommand",
                "settleFailed",
            ),
            listOf(
                "bad-request.json",
                "unknown-project.json",
                "already-running.json",
                "not-running.json",
                "bad-command.json",
                "settings-busy.json",
                "save-failed.json",
                "unknown-shortcut.json",
                "shortcut-busy.json",
                "wrong-for-shortcut.json",
                "settle-failed.json",
            ).map {
                (ContractExamples.message(it) as PcError).code
            },
        )
    }

    @Test
    fun `reads the candidates a scan finds`() {
        assertEquals(
            Candidates(
                listOf(
                    Candidate(
                        "C:\\Iris-test\\projects\\mobile-novels",
                        "mobile-novels",
                        listOf("npm start", "npm run build"),
                        added = true,
                    ),
                    Candidate("C:\\Iris-test\\projects\\notes", "notes", emptyList(), added = false, hidden = true),
                    Candidate(
                        "C:\\Iris-test\\projects\\serplora",
                        "serplora",
                        listOf("npm run dev", "npm run test"),
                        added = false,
                    ),
                    Candidate(
                        "C:\\Iris-test\\projects\\studio",
                        "studio",
                        listOf("start-studio.bat", "powershell -NoProfile -File serve.ps1"),
                        added = false,
                    ),
                ),
            ),
            ContractExamples.message("candidates.json"),
        )
    }

    @Test
    fun `reads a folder listing, and the drives, which have no parent`() {
        val projects = ContractExamples.message("folder-listing.json") as FolderListing
        assertEquals("C:\\Iris-test", projects.parent)
        assertEquals(listOf("mobile-novels", "notes", "serplora", "studio"), projects.folders.map { it.name })
        assertEquals("C:\\Iris-test\\projects\\notes", projects.folders[1].folder)
        assertEquals(
            FolderListing("", null, listOf(FolderEntry("C:", "C:\\"), FolderEntry("D:", "D:\\"))),
            ContractExamples.message("folder-listing-drives.json"),
        )
    }

    @Test
    fun `writes the project commands as the examples show them`() {
        // Each example, and the command that should be written the same.
        val commands =
            mapOf(
                "get-agent-settings.json" to GetAgentSettings(),
                "get-skills.json" to GetAgentSettings("c".repeat(64), skills = true),
                "set-collection.json" to SetCollection("c".repeat(64), "sample", true, "b".repeat(64)),
                "set-agent.json" to
                    SetAgent(
                        "a".repeat(64),
                        "worker",
                        "hosted",
                        model = "example-model",
                        provider = "codex",
                        effort = "high",
                    ),
                "select-local-ai.json" to SetAgent("a".repeat(64), "local-ai", "select", "llama-cpu", "example.gguf"),
                "set-dictation-style.json" to SetDictationStyleCommand(DictationStyle.VeryCasual),
                "set-dictation-words.json" to SetDictationWordsCommand(listOf("Snowball", "Hyte")),
                "add-dictation-word.json" to AddDictationWordCommand("Melo", "mellow"),
                "scan.json" to ScanCommand,
                "list-folder.json" to ListFolderCommand("C:\\Iris-test\\projects"),
                "add-project.json" to AddProjectCommand("serplora", "C:\\Iris-test\\projects\\serplora", "npm run dev"),
                "add-project-folder.json" to AddProjectFolderCommand("C:\\Iris-test\\more-projects"),
                "remove-project-folder.json" to RemoveProjectFolderCommand("C:\\Iris-test\\projects"),
                "hide-folder.json" to HideFolderCommand("C:\\Iris-test\\projects\\notes"),
                "show-folder.json" to ShowFolderCommand("C:\\Iris-test\\projects\\notes"),
                "edit-project.json" to
                    EditProjectCommand(
                        "p-hermit-purple",
                        "Hermit Purple (built)",
                        "npm start",
                        "https://hyte.example.ts.net/",
                    ),
                "reorder-projects.json" to ReorderProjectsCommand(listOf("p-hermit-purple", "p-mobile-novels")),
                "remove-project.json" to RemoveProjectCommand("p-hermit-purple"),
            )
        for ((file, command) in commands) {
            assertEquals(
                Json.parseToJsonElement(ContractExamples.text(file)),
                Json.parseToJsonElement(encodePcCommand(command)),
            )
        }
    }

    // Catches an example added to contract/ that this side can't read: each
    // is a message from the PC app or a command to it, or one of the
    // picture's messages either way. (`runCatching`: the decode's result, or
    // the error it threw, as a value.)
    @Test
    fun `reads every example in the contract folder`() {
        val names = ContractExamples.names()
        assertTrue("no examples found", names.isNotEmpty())
        val unreadable =
            names.filter { name ->
                val text = ContractExamples.text(name)
                runCatching { decodePcMessage(text) }.isFailure &&
                    runCatching { Json.decodeFromString(PcCommand.serializer(), text) }.isFailure &&
                    runCatching { decodePictureFromPc(text) }.isFailure &&
                    runCatching { Json.decodeFromString(PictureFromPhone.serializer(), text) }.isFailure &&
                    runCatching { Json.decodeFromString(PhoneLogMessage.serializer(), text) }.isFailure &&
                    runCatching { decodeDictationAnswer(text) }.isFailure &&
                    Json.parseToJsonElement(text) != Json.parseToJsonElement(DICTATION_END)
            }
        assertEquals(emptyList<String>(), unreadable)
    }

    @Test
    fun `reads the answers to a dictation`() {
        assertEquals(
            DictationText("Is Tailscale up? Ask Snowball.", pressEnter = true),
            decodeDictationAnswer(ContractExamples.text("dictation-text.json")),
        )
        assertEquals(
            DictationFailed("The speech engine stopped. Try again."),
            decodeDictationAnswer(ContractExamples.text("dictation-failed.json")),
        )
    }

    @Test
    fun `writes the phone log as the example shows it`() {
        val lines =
            listOf(
                PhoneLogLine(
                    "2026-12-09T12:06:41.250Z",
                    "cover",
                    "page 0-1203 · seen I0:0-1203 w1:720-2340 · in sight 60%",
                ),
                PhoneLogLine(
                    "2026-12-09T12:06:41.420Z",
                    "theater",
                    "window 384x428 dp · place top 20 dp, 384x216 dp",
                ),
            )
        assertEquals(
            Json.parseToJsonElement(ContractExamples.text("phone-log.json")),
            Json.parseToJsonElement(encodePhoneLog(lines)),
        )
    }

    @Test
    fun `skips fields it doesn't know, from a newer PC app`() {
        val example = ContractExamples.text("full-state.json")
        val newer = example.replace("\"order\": 1", "\"order\": 1, \"colour\": \"purple\"")
        assertEquals(ContractExamples.message("full-state.json"), decodePcMessage(newer))
    }
}
