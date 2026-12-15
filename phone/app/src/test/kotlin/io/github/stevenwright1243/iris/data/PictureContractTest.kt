package io.github.stevenwright1243.iris.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

// Seam 4: the picture's messages, read and written as the contract's
// examples show them (the PC app's tests send and expect the same files).
class PictureContractTest {
    @Test
    fun `reads the PC app's offer`() {
        val offer = decodePictureFromPc(ContractExamples.text("picture-offer.json")) as PictureOffer
        assertEquals(true, offer.sdp.startsWith("v=0\r\n"))
    }

    @Test
    fun `reads a candidate from the PC app`() {
        assertEquals(
            PictureCandidate(
                "candidate:1467250027 1 udp 2122260223 100.64.0.1 52314 typ host generation 0 ufrag hK3p network-id 1",
                "0",
                0,
            ),
            decodePictureFromPc(ContractExamples.text("picture-candidate.json")),
        )
    }

    @Test
    fun `reads the sender's stats`() {
        assertEquals(
            SenderStats(
                encoder = "MediaFoundationVideoEncodeAccelerator (NVIDIA H.264 Encoder MFT)",
                width = 2560,
                height = 1080,
                fps = 37,
                mbps = 0.4,
                encodeMs = 7.4,
                limitedBy = "none",
                sound = "stereo",
            ),
            decodePictureFromPc(ContractExamples.text("picture-sender-stats.json")),
        )
    }

    @Test
    fun `reads the LG's size`() {
        assertEquals(PictureLg(5120, 2160), decodePictureFromPc(ContractExamples.text("picture-lg.json")))
    }

    @Test
    fun `reads the active monitor, and one it doesn't know as the LG`() {
        assertEquals(
            PictureActiveMonitor(ActiveMonitor.Hp),
            decodePictureFromPc(ContractExamples.text("picture-active-monitor.json")),
        )
        assertEquals(
            PictureActiveMonitor(ActiveMonitor.Lg),
            decodePictureFromPc("""{"type":"activeMonitor","monitor":"tv"}"""),
        )
    }

    @Test
    fun `reads why the picture can't be sent`() {
        assertEquals(
            PictureError(
                "pictureFailed",
                "The PC app couldn't send the picture: Windows doesn't offer the LG for capture.",
            ),
            decodePictureFromPc(ContractExamples.text("picture-failed.json")),
        )
    }

    @Test
    fun `reads the quadrants' apps and the programs open`() {
        assertEquals(
            QuadrantChoices(
                QuadrantApps(
                    topLeft = QuadrantAppInfo("chrome", CHROME, open = true),
                    topRight =
                        QuadrantAppInfo(
                            "Discord",
                            "C:\\Users\\me\\AppData\\Local\\Discord\\app-1.0.9268\\Discord.exe",
                            open = false,
                        ),
                ),
                listOf(OpenProgram(CHROME, "chrome", "New Tab - Google Chrome")),
            ),
            decodePictureFromPc(ContractExamples.text("picture-quadrant-choices.json")),
        )
    }

    @Test
    fun `reads the sticky modifiers' states`() {
        assertEquals(
            PictureModifiers(shift = ModifierState.Once),
            decodePictureFromPc(ContractExamples.text("picture-modifiers.json")),
        )
    }

    @Test
    fun `writes an extended key by the PC app's name for it`() {
        assertEquals(
            Json.parseToJsonElement("""{"type":"key","key":"pageDown","times":1}"""),
            Json.parseToJsonElement(encodePictureFromPhone(PictureKey(PictureKeyName.PageDown, 1))),
        )
    }

    @Test
    fun `reads the panel's web addresses, Proton VPN and watch history`() {
        assertEquals(
            PictureWebAddresses(
                listOf(
                    WebAddress(
                        "7c1e2b3a-0d4f-4a5b-9c6d-1e2f3a4b5c6d",
                        "Iris on GitHub",
                        "https://github.com/stevenwright1243/iris",
                    ),
                ),
            ),
            decodePictureFromPc(ContractExamples.text("picture-web-addresses.json")),
        )
        assertEquals(
            PictureProtonVpn(installed = true, running = false),
            decodePictureFromPc(ContractExamples.text("picture-proton-vpn.json")),
        )
        val history = decodePictureFromPc(ContractExamples.text("picture-watch-history.json")) as PictureWatchHistory
        assertEquals(
            WatchedVideo(
                "D:\\Torrents\\Show S01\\Show.S01E02.1080p.mkv",
                "Show - S01E02 - The Second One",
                "2026-12-03T09:38:48.615Z",
            ),
            history.videos.first(),
        )
    }

    @Test
    fun `reads VLC's state, its volume, the library and a title's videos`() {
        val vlc = decodePictureFromPc(ContractExamples.text("picture-vlc.json")) as PictureVlc
        assertEquals(VlcStateName.Open, vlc.state)
        assertEquals(VlcTrack(2, "Japanese Opus 2.0 @ 192 kb/s - [Japanese]", playing = true), vlc.audio[1])
        assertEquals(100, vlc.volume)
        assertEquals(PictureVlcVolume(105), decodePictureFromPc(ContractExamples.text("picture-vlc-volume.json")))
        val library = decodePictureFromPc(ContractExamples.text("picture-video-library.json")) as PictureVideoLibrary
        assertEquals(true, library.found)
        assertEquals("Show S01", library.titles.single().name)
        assertEquals("Show S01E02", library.upNext?.name)
        val title = decodePictureFromPc(ContractExamples.text("picture-title-videos.json")) as PictureTitleVideos
        assertEquals(listOf(true, false), title.videos.map { it.watched })
    }

    @Test
    fun `reads qBittorrent's state`() {
        assertEquals(
            PictureQbittorrent(
                QbittorrentState.Running,
                active = 2,
                resumable = 2,
                latest = "Spirited Away (2001)",
                downloading = listOf(DownloadingTorrent("Princess Mononoke (1997)", 0.425, 3_250_000)),
            ),
            decodePictureFromPc(ContractExamples.text("picture-qbittorrent.json")),
        )
    }

    @Test
    fun `asks for qBittorrent's state, and for its torrents alone`() {
        assertEquals("""{"type":"askQbittorrent"}""", encodePictureFromPhone(PictureAskQbittorrent()))
        assertEquals(
            """{"type":"askQbittorrent","torrentsOnly":true}""",
            encodePictureFromPhone(PictureAskQbittorrent(torrentsOnly = true)),
        )
    }

    @Test
    fun `reads a notice`() {
        assertEquals(
            PictureNotice("Starting Discord…"),
            decodePictureFromPc(ContractExamples.text("picture-notice.json")),
        )
    }

    @Test
    fun `writes its answer, candidates, clicks and keys as the examples show`() {
        val sent =
            mapOf(
                "picture-answer.json" to PictureAnswer(sdpOf("picture-answer.json")),
                "picture-candidate.json" to
                    PictureCandidate(
                        "candidate:1467250027 1 udp 2122260223 100.64.0.1 52314 typ host generation 0 ufrag hK3p network-id 1",
                        "0",
                        0,
                    ),
                "picture-click.json" to PictureClick(0.25, 0.75, MouseButton.Left),
                "picture-text.json" to PictureText("Héllo 👋"),
                "picture-key.json" to PictureKey(PictureKeyName.Backspace, 2),
                "picture-scroll.json" to PictureScroll(0.5, 0.5, -3),
                "picture-drag.json" to PictureDrag(DragStage.Start, 0.25, 0.25),
                "picture-lg-resolution.json" to PictureLgResolution(LgMode.FourK),
                "picture-mic.json" to PictureMic(on = true),
                "picture-set-active-monitor.json" to PictureSetActiveMonitor(ActiveMonitor.Hp),
                "picture-shortcut.json" to PictureShortcut(ShortcutName.Copy),
                "picture-focus-lg-front.json" to PictureFocusLgFront,
                "picture-hover.json" to PictureHover(0.25, 0.75),
                "picture-vlc-button.json" to PictureVlcButton(VlcButton.VolumeUp),
                "picture-vlc-track.json" to PictureVlcTrack(TrackKind.Subtitles, 4),
                "picture-crunchyroll-track.json" to PictureCrunchyrollTrack(TrackKind.Subtitles, "English"),
                "picture-play-from-library.json" to
                    PicturePlayFromLibrary("D:\\Torrents\\Show S01\\Show.S01E02.1080p.mkv"),
                "picture-open-web-address.json" to
                    PictureOpenWebAddress("github.com/stevenwright1243/iris", save = true, name = "Iris on GitHub"),
                "picture-remove-web-address.json" to PictureRemoveWebAddress("7c1e2b3a-0d4f-4a5b-9c6d-1e2f3a4b5c6d"),
                "picture-proton-vpn-do.json" to PictureProtonVpnDo(ProtonVpnDo.Start),
                "picture-qbittorrent-do.json" to PictureQbittorrentDo(QbittorrentAction.Pause),
                "picture-play-watched.json" to PicturePlayWatched("D:\\Torrents\\Show S01\\Show.S01E01.1080p.mkv"),
                "picture-modifier.json" to PictureModifier(ModifierName.Shift),
                "picture-quadrant-app.json" to PictureQuadrantApp(Quadrant.TopRight),
                "picture-fill.json" to PictureFill,
                "picture-place-all.json" to PicturePlaceAll,
                "picture-ask-quadrant-choices.json" to PictureAskQuadrantChoices,
                "picture-set-quadrant-app.json" to PictureSetQuadrantApp(Quadrant.BottomLeft, CHROME),
            )
        for ((file, message) in sent) {
            assertEquals(
                file,
                Json.parseToJsonElement(ContractExamples.text(file)),
                Json.parseToJsonElement(encodePictureFromPhone(message)),
            )
        }
    }

    private companion object {
        const val CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
    }

    // The answer example's description, read as plain JSON (the phone app
    // never reads an answer, only writes one), so the test can write it back.
    private fun sdpOf(file: String): String =
        Json
            .parseToJsonElement(ContractExamples.text(file))
            .jsonObject
            .getValue("sdp")
            .jsonPrimitive
            .content
}
