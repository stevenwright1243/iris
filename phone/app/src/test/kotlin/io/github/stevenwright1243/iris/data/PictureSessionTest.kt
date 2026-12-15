package io.github.stevenwright1243.iris.data

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ReceiveChannel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

// The picture's state holder at its seam: a fake `/picture` WebSocket that
// the test speaks for the PC app (with the contract's examples), and fake
// WebRTC calls that only record.
@OptIn(ExperimentalCoroutinesApi::class)
class PictureSessionTest {
    // One opening of `/picture`: what the PC app (the test) sends, what the
    // phone app sent, and how it ends (a close code, or an error).
    private class Connection(
        val host: String,
    ) {
        val toPhone = Channel<String>(Channel.UNLIMITED)

        // Everything sent but the asks for the app in focus and the
        // quadrants' apps, which every opening starts with (kept apart in
        // `everything`).
        val everything = mutableListOf<String>()
        val sent get() = everything.drop(2)
        val end = CompletableDeferred<Int?>()
    }

    private class FakeTransport : PictureTransport {
        val connections = mutableListOf<Connection>()

        override suspend fun followPicture(
            host: String,
            outgoing: ReceiveChannel<String>,
            onMessage: suspend (String) -> Unit,
        ): Int? {
            val connection = Connection(host)
            connections += connection
            return coroutineScope {
                val sending = launch { for (text in outgoing) connection.everything += text }
                val reading = launch { for (text in connection.toPhone) onMessage(text) }
                val code = connection.end.await()
                sending.cancel()
                reading.cancel()
                code
            }
        }
    }

    // The phone's answer as WebRTC first makes it: mono, as WebRTC's is.
    private val rawAnswer = "v=0\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10\r\n"
    private val stereoAnswer =
        "v=0\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;stereo=1;sprop-stereo=1;maxaveragebitrate=510000\r\n"

    private inner class FakeCall(
        val onCandidate: (PictureCandidate) -> Unit,
    ) : PictureCall {
        var offer: String? = null
        var used: String? = null
        val candidates = mutableListOf<PictureCandidate>()
        var soundOn: Boolean? = null
        var closed = false
        val samples = ArrayDeque<List<StatsEntry>>()

        override val decoderMode = "low-latency mode asked for"

        override suspend fun answer(offerSdp: String): String {
            offer = offerSdp
            return rawAnswer
        }

        override suspend fun useAnswer(sdp: String) {
            used = sdp
        }

        override fun addCandidate(candidate: PictureCandidate) {
            candidates += candidate
        }

        override fun setSoundOn(on: Boolean) {
            soundOn = on
        }

        var mic: Boolean? = null

        override fun setMic(on: Boolean) {
            mic = on
        }

        override suspend fun stats() = samples.removeFirstOrNull() ?: emptyList()

        override fun close() {
            closed = true
        }
    }

    private val transport = FakeTransport()
    private val calls = mutableListOf<FakeCall>()
    private val offerText = ContractExamples.text("picture-offer.json")

    private fun TestScope.session(address: String? = "hyte.tailnet.ts.net"): PictureSession {
        val session =
            PictureSession(
                flowOf(address),
                transport,
                { onCandidate -> FakeCall(onCandidate).also { calls += it } },
                retryMs = 1000,
                statsMs = 1000,
            )
        backgroundScope.launch { session.run() }
        runCurrent()
        return session
    }

    private val Connection.sentMessages get() = sent.map { it.asJson() }

    private fun String.asJson() =
        kotlinx.serialization.json.Json
            .parseToJsonElement(this)

    private fun example(name: String) = ContractExamples.text(name).asJson()

    @Test
    fun `waits for a PC address`() =
        runTest {
            val session = session(address = null)
            assertEquals(PictureState.NoPcAddress, session.state.value)
            assertEquals(emptyList<Connection>(), transport.connections)
        }

    @Test
    fun `opens the picture on the PC app's port`() =
        runTest {
            val session = session()
            assertEquals(listOf("hyte.tailnet.ts.net:4870"), transport.connections.map { it.host })
            assertEquals(PictureState.Connecting, session.state.value)
        }

    @Test
    fun `answers the PC's offer asking for stereo`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            runCurrent()
            val call = calls.single()
            assertEquals((decodePictureFromPc(offerText) as PictureOffer).sdp, call.offer)
            assertEquals(stereoAnswer, call.used)
            assertEquals(
                listOf(encodePictureFromPhone(PictureAnswer(stereoAnswer)).asJson()),
                connection.sentMessages,
            )
            assertEquals(true, call.soundOn)
            assertTrue(session.state.value is PictureState.Showing)
        }

    @Test
    fun `passes candidates both ways`() =
        runTest {
            session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            connection.toPhone.send(ContractExamples.text("picture-candidate.json"))
            runCurrent()
            val call = calls.single()
            assertEquals(listOf(decodePictureFromPc(ContractExamples.text("picture-candidate.json"))), call.candidates)
            call.onCandidate(decodePictureFromPc(ContractExamples.text("picture-candidate.json")) as PictureCandidate)
            runCurrent()
            assertEquals(example("picture-candidate.json"), connection.sentMessages.last())
        }

    @Test
    fun `keeps the view chosen, from the top-left quarter, telling the PC nothing`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            runCurrent()
            assertEquals(View.quarter(right = false, bottom = false), session.view.value)
            session.chooseView(View.WHOLE)
            connection.toPhone.send(offerText)
            runCurrent()
            assertEquals(View.WHOLE, session.view.value)
            // Only the two answers: the PC sends the whole LG whatever the view.
            assertEquals(2, connection.sent.size)
        }

    @Test
    fun `clicks the LG where the picture was tapped, by the view shown`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            runCurrent()
            // Half across and half down the first quarter: a quarter of the LG.
            session.click(0.5, 0.5, MouseButton.Left)
            session.chooseView(View.quarter(right = true, bottom = true))
            // Past the corner (a finger slid off the picture): kept to it.
            session.click(1.2, -0.1, MouseButton.Right)
            runCurrent()
            assertEquals(
                listOf(
                    encodePictureFromPhone(PictureClick(0.25, 0.25, MouseButton.Left)).asJson(),
                    encodePictureFromPhone(PictureClick(1.0, 0.5, MouseButton.Right)).asJson(),
                ),
                connection.sentMessages.drop(1),
            )
        }

    @Test
    fun `types and presses keys, at most 200 presses a message`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            runCurrent()
            session.type("Héllo 👋")
            session.type("")
            session.pressKey(PictureKeyName.Backspace, 2)
            session.pressKey(PictureKeyName.Enter, 450)
            runCurrent()
            assertEquals(
                listOf(
                    example("picture-text.json"),
                    example("picture-key.json"),
                    encodePictureFromPhone(PictureKey(PictureKeyName.Enter, 200)).asJson(),
                    encodePictureFromPhone(PictureKey(PictureKeyName.Enter, 200)).asJson(),
                    encodePictureFromPhone(PictureKey(PictureKeyName.Enter, 50)).asJson(),
                ),
                connection.sentMessages.drop(1),
            )
        }

    @Test
    fun `scrolls where the user last aimed if it's in view, else the view's middle`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            runCurrent()
            // Nowhere aimed yet: the middle of the top-left quarter.
            session.scroll(3)
            // A tap a fifth of the way into it aims there.
            session.click(0.2, 0.2, MouseButton.Left)
            session.scroll(-1)
            // Out of view once the bottom-right quarter shows; at most 10.
            session.chooseView(View.quarter(right = true, bottom = true))
            session.scroll(20)
            runCurrent()
            assertEquals(
                listOf(
                    encodePictureFromPhone(PictureScroll(0.25, 0.25, 3)).asJson(),
                    encodePictureFromPhone(PictureScroll(0.1, 0.1, -1)).asJson(),
                    encodePictureFromPhone(PictureScroll(0.75, 0.75, 10)).asJson(),
                ),
                connection.sentMessages.filter { it.toString().contains("\"scroll\"") },
            )
        }

    @Test
    fun `drags on the LG by the view shown`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            runCurrent()
            session.drag(DragStage.Start, 0.5, 0.5)
            session.drag(DragStage.End, 1.0, 0.5)
            runCurrent()
            assertEquals(
                listOf(
                    example("picture-drag.json"),
                    encodePictureFromPhone(PictureDrag(DragStage.End, 0.5, 0.25)).asJson(),
                ),
                connection.sentMessages.drop(1),
            )
        }

    @Test
    fun `knows the LG's resolution, and asks for the other`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(ContractExamples.text("picture-lg.json"))
            connection.toPhone.send(offerText)
            runCurrent()
            assertEquals(LgMode.FiveKTwoK, session.lgMode.value)
            session.setLgResolution(LgMode.FourK)
            runCurrent()
            assertEquals(example("picture-lg-resolution.json"), connection.sentMessages.last())
            connection.toPhone.send("""{"type":"lg","width":2560,"height":1440}""")
            runCurrent()
            assertEquals(null, session.lgMode.value)
        }

    @Test
    fun `tells why the LG's resolution wasn't changed, and the picture goes on`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            connection.toPhone.send(ContractExamples.text("picture-lg-failed.json"))
            runCurrent()
            assertTrue(session.state.value is PictureState.Showing)
            assertEquals("The LG's resolution wasn't changed: the LG doesn't take that mode.", session.notice.value)
            session.noticeShown()
            assertEquals(null, session.notice.value)
        }

    @Test
    fun `a quadrant button shows its quarter and asks for its app, picture or not`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            runCurrent()
            session.bringQuadrantApp(Quadrant.TopRight)
            runCurrent()
            assertTrue(session.view.value.same(View.quarter(right = true, bottom = false)))
            assertEquals(listOf(example("picture-quadrant-app.json")), connection.sentMessages)
            // Fill shows the whole LG, where the app goes.
            session.fill()
            runCurrent()
            assertTrue(session.view.value.same(View.WHOLE))
            assertTrue(session.bounds.value.same(View.WHOLE))
            assertEquals(example("picture-fill.json"), connection.sentMessages.last())
        }

    @Test
    fun `the monitor switch asks for the other monitor, as the PC last said, which a new opening forgets`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            runCurrent()
            session.bringQuadrantApp(Quadrant.TopRight)
            session.switchMonitor()
            runCurrent()
            assertEquals(example("picture-set-active-monitor.json"), connection.sentMessages.last())
            // The whole picture, which is about to be the HP.
            assertTrue(session.view.value.same(View.WHOLE))
            assertTrue(session.bounds.value.same(View.WHOLE))
            assertEquals(ActiveMonitor.Lg, session.activeMonitor.value)
            connection.toPhone.send(ContractExamples.text("picture-active-monitor.json"))
            runCurrent()
            assertEquals(ActiveMonitor.Hp, session.activeMonitor.value)
            session.switchMonitor()
            runCurrent()
            assertEquals(
                """{"type":"setActiveMonitor","monitor":"lg"}""".asJson(),
                connection.sentMessages.last(),
            )
            // Lost and opened again: the LG until the PC says it's the HP.
            connection.end.complete(null)
            advanceTimeBy(1_500)
            runCurrent()
            assertEquals(2, transport.connections.size)
            assertEquals(ActiveMonitor.Lg, session.activeMonitor.value)
        }

    @Test
    fun `File Explorer's quadrant button goes to its own view, kept in its quarter`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            runCurrent()
            // Every opening asks for the quadrants' apps.
            assertEquals(example("picture-ask-quadrant-choices.json"), connection.everything[1].asJson())
            connection.toPhone.send(
                """{"type":"quadrantChoices","quadrants":{"bottomLeft":{"name":"explorer","exe":"C:\\Windows\\explorer.exe","open":true}},"programs":[]}""",
            )
            runCurrent()
            session.bringQuadrantApp(Quadrant.BottomLeft)
            assertTrue(session.view.value.same(View(337.0 / 3840, 0.5 + 200.0 / 2160, 0.25)))
            assertTrue(session.bounds.value.same(View.quarter(right = false, bottom = true)))
            // Another quadrant shows its quarter.
            session.bringQuadrantApp(Quadrant.TopRight)
            assertTrue(session.view.value.same(View.quarter(right = true, bottom = false)))
        }

    @Test
    fun `the latest download's folder shows File Explorer's whole quarter`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            runCurrent()
            connection.toPhone.send(
                """{"type":"quadrantChoices","quadrants":{"bottomLeft":{"name":"explorer","exe":"C:\\Windows\\explorer.exe","open":true}},"programs":[]}""",
            )
            runCurrent()
            session.bringQuadrantApp(Quadrant.TopLeft)
            session.qbittorrent.act(QbittorrentAction.Stop)
            assertTrue(session.view.value.same(View.quarter(right = false, bottom = false)))
            session.qbittorrent.act(QbittorrentAction.OpenLatest)
            runCurrent()
            assertTrue(session.view.value.same(View.quarter(right = false, bottom = true)))
            assertTrue(session.bounds.value.same(View.quarter(right = false, bottom = true)))
            assertEquals(
                """{"type":"qbittorrentDo","do":"openLatest"}""".asJson(),
                connection.sentMessages.last(),
            )
        }

    @Test
    fun `a quadrant's full-screen app shows the whole LG, unless another quadrant was picked since`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            runCurrent()
            session.bringQuadrantApp(Quadrant.TopLeft)
            connection.toPhone.send(ContractExamples.text("picture-quadrant-full-screen.json"))
            runCurrent()
            assertTrue(session.view.value.same(View.WHOLE))
            assertTrue(session.bounds.value.same(View.WHOLE))
            session.bringQuadrantApp(Quadrant.TopLeft)
            session.bringQuadrantApp(Quadrant.TopRight)
            connection.toPhone.send(ContractExamples.text("picture-quadrant-full-screen.json"))
            runCurrent()
            assertTrue(session.view.value.same(View.quarter(right = true, bottom = false)))
        }

    @Test
    fun `opened on a full-screen app, shows the whole LG, but a lost connection leaves the view`() =
        runTest {
            val session = session()
            session.pause()
            runCurrent()
            session.resume()
            runCurrent()
            val opened = transport.connections.last()
            val ask = """{"type":"askLgFullScreen"}""".asJson()
            assertEquals(listOf(ask), opened.sentMessages)
            opened.toPhone.send(ContractExamples.text("picture-lg-full-screen.json"))
            runCurrent()
            assertTrue(session.view.value.same(View.WHOLE))
            assertTrue(session.bounds.value.same(View.WHOLE))
            // Zoomed in since, then lost and tried again: not asked.
            session.chooseView(View.quarter(right = true, bottom = true))
            opened.end.complete(null)
            advanceTimeBy(1_500)
            assertEquals(emptyList<Any>(), transport.connections.last().sentMessages)
            assertTrue(session.view.value.same(View.quarter(right = true, bottom = true)))
        }

    @Test
    fun `opened on a full-screen app, a view the user has moved meanwhile stays`() =
        runTest {
            val session = session()
            session.pause()
            runCurrent()
            session.resume()
            runCurrent()
            session.bringQuadrantApp(Quadrant.TopRight)
            transport.connections
                .last()
                .toPhone
                .send(ContractExamples.text("picture-lg-full-screen.json"))
            runCurrent()
            assertTrue(session.view.value.same(View.quarter(right = true, bottom = false)))
        }

    @Test
    fun `the middle button centres on the window in focus, then shows the whole LG`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            runCurrent()
            session.centreOrWhole()
            runCurrent()
            assertEquals(listOf("""{"type":"askFocusedWindow"}""".asJson()), connection.sentMessages)
            // The top-left quarter, centred on the window three quarters across.
            connection.toPhone.send(ContractExamples.text("picture-focused-window.json"))
            runCurrent()
            assertTrue(session.view.value.same(View(0.5, 0.0, 0.5)))
            session.centreOrWhole()
            assertTrue(session.view.value.same(View.WHOLE))
            assertEquals(1, connection.sentMessages.size)
        }

    @Test
    fun `a quadrant button keeps the middle button inside its quadrant`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            runCurrent()
            session.bringQuadrantApp(Quadrant.TopLeft)
            assertTrue(session.bounds.value.same(View.quarter(right = false, bottom = false)))
            session.chooseView(View(0.0, 0.0, 0.25))
            session.centreOrWhole()
            runCurrent()
            // The window three quarters across is outside the quadrant: the
            // view goes as far right as the quadrant lets it, and centres
            // on its middle a quarter down.
            connection.toPhone.send(ContractExamples.text("picture-focused-window.json"))
            runCurrent()
            assertTrue(session.view.value.same(View(0.25, 0.125, 0.25)))
            // A second press: the quadrant, not the whole LG.
            session.centreOrWhole()
            assertTrue(session.view.value.same(View.quarter(right = false, bottom = false)))
            session.showWholeLg()
            assertTrue(session.bounds.value.same(View.WHOLE))
        }

    @Test
    fun `asks for the app in focus first, follows it, and keeps File Explorer's folders`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            runCurrent()
            assertEquals("""{"type":"watchFocusedApp"}""".asJson(), connection.everything.first().asJson())
            connection.toPhone.send(ContractExamples.text("picture-focused-app.json"))
            connection.toPhone.send(ContractExamples.text("picture-explorer-folders.json"))
            connection.toPhone.send(ContractExamples.text("picture-app-icons.json"))
            runCurrent()
            assertTrue(session.appLogos.value.chrome != null)
            assertEquals(null, session.appLogos.value.vlc)
            assertEquals("Discord", session.focusedApp.value.name)
            assertTrue(session.focusedApp.value.icon != null)
            assertEquals(
                listOf("C:\\Users\\me\\Desktop", "D:\\Torrents"),
                session.explorer.folders.value
                    ?.folders,
            )
            assertEquals(
                listOf("D:\\Torrents\\Gurren Lagann (2007)\\Season 1", "D:\\Torrents\\Spirited Away (2001)"),
                session.explorer.folders.value
                    ?.recent,
            )
            session.explorer.add("D:\\Torrents")
            session.explorer.remove("D:\\Torrents")
            session.explorer.open("D:\\Torrents")
            session.explorer.add(null)
            session.explorer.playSelection()
            runCurrent()
            assertEquals(
                listOf(
                    example("picture-add-explorer-folder.json"),
                    example("picture-remove-explorer-folder.json"),
                    example("picture-open-explorer-folder.json"),
                    """{"type":"addExplorerFolder"}""".asJson(),
                    example("picture-play-explorer-selection.json"),
                ),
                connection.sentMessages,
            )
        }

    @Test
    fun `keeps Discord's call, and sets a person's volume and mute`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(ContractExamples.text("picture-discord-call.json"))
            runCurrent()
            val call = session.discord.call.value
            assertEquals(DiscordCallState.InCall, call?.state)
            assertEquals("General", call?.channel)
            assertEquals(
                listOf(
                    DiscordCallPerson("1085405870457897030", "teq", 100, false),
                    DiscordCallPerson("247862359812964352", "Wildflower", 62, true),
                ),
                call?.people,
            )
            session.discord.setPerson("1085405870457897030", volume = 80)
            session.discord.askCall(approve = true)
            runCurrent()
            assertEquals(
                listOf(
                    example("picture-set-discord-person.json"),
                    """{"type":"askDiscordCall","approve":true}""".asJson(),
                ),
                connection.sentMessages,
            )
        }

    @Test
    fun `keeps Discord's streams, and shows the whole LG while any is watched`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(ContractExamples.text("picture-discord-streams.json"))
            runCurrent()
            val streams = session.discord.streams.value
            assertEquals(DiscordStreamsState.InCall, streams?.state)
            assertEquals(
                listOf(
                    DiscordStream("taco00442", "Taco", watching = true, volume = 75),
                    DiscordStream("wildflower", "Wildflower", watching = false, volume = null),
                ),
                streams?.streams,
            )
            val quarter = View.quarter(right = true, bottom = false)
            session.bringQuadrantApp(Quadrant.TopRight)
            session.discord.actOnStreams(DiscordStreamsAction.Watch, listOf("taco00442", "wildflower"))
            assertTrue(session.view.value.same(View.WHOLE))
            // One of the two still watched: still the whole LG.
            session.discord.actOnStreams(DiscordStreamsAction.Close, listOf("wildflower"))
            assertTrue(session.view.value.same(View.WHOLE))
            session.discord.actOnStreams(DiscordStreamsAction.Close, listOf("taco00442"))
            assertTrue(session.view.value.same(quarter))
            assertTrue(session.bounds.value.same(quarter))
            session.discord.setStream("taco00442", 60)
            session.discord.askStreams(show = true)
            runCurrent()
            assertEquals(
                listOf(
                    example("picture-quadrant-app.json"),
                    example("picture-discord-streams-do.json"),
                    """{"type":"discordStreamsDo","do":"close","streams":["wildflower"]}""".asJson(),
                    """{"type":"discordStreamsDo","do":"close","streams":["taco00442"]}""".asJson(),
                    example("picture-set-discord-stream.json"),
                    """{"type":"askDiscordStreams","show":true}""".asJson(),
                ),
                connection.sentMessages,
            )
        }

    @Test
    fun `keeps the servers' voice channels the PC lists, and asks and joins by their link`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            assertNull(session.discord.servers.value)
            connection.toPhone.send(ContractExamples.text("picture-discord-servers.json"))
            runCurrent()
            assertEquals(
                listOf(
                    DiscordServerChannel("General", "serfer", "https://discord.com/channels/1/2"),
                    DiscordServerChannel("Games", "Friends", "https://discord.com/channels/3/4"),
                ),
                session.discord.servers.value
                    ?.servers,
            )
            session.discord.askServers()
            session.discord.join("https://discord.com/channels/1/2")
            runCurrent()
            assertEquals(
                listOf(example("picture-ask-discord-servers.json"), example("picture-discord-join.json")),
                connection.sentMessages,
            )
        }

    @Test
    fun `keeps Discord's voice state and Chrome's graphics switch, and asks for their changes`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(ContractExamples.text("picture-discord-voice.json"))
            connection.toPhone.send(ContractExamples.text("picture-chrome-gpu.json"))
            runCurrent()
            assertEquals(
                true,
                session.discord.voice.value
                    ?.muted,
            )
            assertEquals(
                false,
                session.chrome.gpu.value
                    ?.on,
            )
            session.discord.act(DiscordAction.Mute)
            session.chrome.setGpu(false)
            runCurrent()
            assertEquals(
                listOf(example("picture-discord.json"), example("picture-set-chrome-gpu.json")),
                connection.sentMessages,
            )
        }

    @Test
    fun `keeps Crunchyroll's languages until it asks again, and changes them`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send("""{"type":"focusedApp","name":"chrome","site":"crunchyroll"}""")
            connection.toPhone.send(ContractExamples.text("picture-crunchyroll.json"))
            runCurrent()
            assertEquals("crunchyroll", session.focusedApp.value.site)
            assertEquals(
                PictureCrunchyroll(
                    CrunchyrollState.Open,
                    audio = listOf(CrunchyrollTrack("Japanese", playing = true), CrunchyrollTrack("Français")),
                    subtitles = listOf(CrunchyrollTrack("English", playing = true), CrunchyrollTrack("None")),
                ),
                session.crunchyroll.state.value,
            )
            session.crunchyroll.pick(TrackKind.Subtitles, "English")
            session.crunchyroll.ask()
            runCurrent()
            assertEquals(null, session.crunchyroll.state.value)
            assertEquals(
                listOf(example("picture-crunchyroll-track.json"), """{"type":"askCrunchyroll"}""".asJson()),
                connection.sentMessages,
            )
        }

    @Test
    fun `keeps the quadrants' choices, and shows the PC's notices`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            session.askQuadrantChoices()
            runCurrent()
            assertEquals(listOf(example("picture-ask-quadrant-choices.json")), connection.sentMessages)
            connection.toPhone.send(ContractExamples.text("picture-quadrant-choices.json"))
            connection.toPhone.send(ContractExamples.text("picture-notice.json"))
            runCurrent()
            assertEquals(
                "chrome",
                session.quadrantChoices.value
                    ?.quadrants
                    ?.get(Quadrant.TopLeft)
                    ?.name,
            )
            assertEquals("Starting Discord…", session.notice.value)
        }

    @Test
    fun `ends the call while out of sight, and starts afresh when seen again`() =
        runTest {
            val session = session()
            transport.connections
                .single()
                .toPhone
                .send(offerText)
            runCurrent()
            session.pause()
            runCurrent()
            assertEquals(true, calls.single().closed)
            advanceTimeBy(60_000)
            assertEquals(1, transport.connections.size)
            session.resume()
            runCurrent()
            assertEquals(2, transport.connections.size)
        }

    @Test
    fun `the mic button sends the mic and has the PC switch to it, lit once it arrives`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            runCurrent()
            assertEquals(false, calls.single().mic)
            session.setMic(true)
            runCurrent()
            assertEquals(true, calls.single().mic)
            assertEquals(example("picture-mic.json"), connection.sentMessages.last())
            assertEquals(false, session.micArriving.value)
            connection.toPhone.send("""{"type":"senderStats","mic":true}""")
            runCurrent()
            assertEquals(true, session.micArriving.value)
            session.setMic(false)
            runCurrent()
            assertEquals(false, calls.single().mic)
            assertEquals(false, session.micArriving.value)
            assertEquals("""{"type":"mic","on":false}""".asJson(), connection.sentMessages.last())
        }

    @Test
    fun `keeps the call for the mic while out of sight, and asks for it again on a new opening`() =
        runTest {
            val session = session()
            transport.connections
                .single()
                .toPhone
                .send(offerText)
            runCurrent()
            session.setMic(true)
            session.pause()
            runCurrent()
            assertEquals(false, calls.single().closed)
            // The PC lost meanwhile: tried again, out of sight, mic asked for first.
            transport.connections
                .single()
                .end
                .complete(null)
            advanceTimeBy(1_500)
            runCurrent()
            val again = transport.connections[1]
            assertEquals(example("picture-mic.json"), again.sentMessages.first())
            again.toPhone.send(offerText)
            runCurrent()
            assertEquals(true, calls.last().mic)
            // Mic off while out of sight: the call ends.
            session.setMic(false)
            runCurrent()
            assertEquals(true, calls.last().closed)
        }

    @Test
    fun `sends no clicks or keys before a call shows the picture`() =
        runTest {
            val session = session()
            session.click(0.5, 0.5, MouseButton.Left)
            session.type("a")
            runCurrent()
            assertEquals(emptyList<Any>(), transport.connections.single().sentMessages)
        }

    @Test
    fun `turns the sound off and on`() =
        runTest {
            val session = session()
            transport.connections
                .single()
                .toPhone
                .send(offerText)
            runCurrent()
            session.setSoundOn(false)
            assertEquals(false, calls.single().soundOn)
            assertEquals(false, session.soundOn.value)
        }

    @Test
    fun `says why when the PC app can't send the picture`() =
        runTest {
            val session = session()
            transport.connections
                .single()
                .toPhone
                .send(ContractExamples.text("picture-failed.json"))
            runCurrent()
            assertEquals(
                PictureState.Failed("The PC app couldn't send the picture: Windows doesn't offer the LG for capture."),
                session.state.value,
            )
        }

    @Test
    fun `stays off when another viewer takes over, until asked to show here`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            runCurrent()
            connection.end.complete(4000)
            runCurrent()
            assertEquals(PictureState.Replaced, session.state.value)
            assertEquals(true, calls.single().closed)
            advanceTimeBy(60_000)
            assertEquals(1, transport.connections.size)
            session.showHere()
            runCurrent()
            assertEquals(2, transport.connections.size)
        }

    @Test
    fun `tries again a second after losing the PC`() =
        runTest {
            val session = session()
            transport.connections
                .single()
                .end
                .completeExceptionally(IOException("Software caused connection abort"))
            runCurrent()
            assertEquals(PictureState.Lost("Software caused connection abort"), session.state.value)
            advanceTimeBy(999)
            assertEquals(1, transport.connections.size)
            advanceTimeBy(2)
            assertEquals(2, transport.connections.size)
        }

    @Test
    fun `starts afresh when asked, for a new decoder setting`() =
        runTest {
            val session = session()
            transport.connections
                .single()
                .toPhone
                .send(offerText)
            runCurrent()
            session.reconnect()
            runCurrent()
            assertEquals(true, calls.single().closed)
            assertEquals(2, transport.connections.size)
        }

    @Test
    fun `shows the readout once a second`() =
        runTest {
            val session = session()
            val connection = transport.connections.single()
            connection.toPhone.send(offerText)
            connection.toPhone.send(ContractExamples.text("picture-sender-stats.json"))
            runCurrent()
            val video = { at: Double ->
                listOf(
                    StatsEntry(
                        "v",
                        "inbound-rtp",
                        at,
                        mapOf(
                            "kind" to "video",
                            "decoderImplementation" to "c2.qti.avc.decoder",
                        ),
                    ),
                )
            }
            calls.single().samples.addAll(listOf(video(1e6), video(2e6)))
            advanceTimeBy(2001)
            val readout = (session.state.value as PictureState.Showing).readout
            assertEquals(
                "PC encoder: MediaFoundationVideoEncodeAccelerator (NVIDIA H.264 Encoder MFT) (37 fps sent, limited by none)",
                readout[2],
            )
            assertEquals("Phone decoder: c2.qti.avc.decoder (low-latency mode asked for)", readout[3])
        }
}
