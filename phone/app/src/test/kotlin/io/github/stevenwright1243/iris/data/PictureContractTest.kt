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
    fun `writes its answer, candidates, views, clicks and keys as the examples show`() {
        val sent =
            mapOf(
                "picture-answer.json" to PictureAnswer(sdpOf("picture-answer.json")),
                "picture-candidate.json" to
                    PictureCandidate(
                        "candidate:1467250027 1 udp 2122260223 100.64.0.1 52314 typ host generation 0 ufrag hK3p network-id 1",
                        "0",
                        0,
                    ),
                "picture-view.json" to PictureViewRequest(View.Q1),
                "picture-click.json" to PictureClick(0.25, 0.75, MouseButton.Left),
                "picture-text.json" to PictureText("Héllo 👋"),
                "picture-key.json" to PictureKey(PictureKeyName.Backspace, 2),
            )
        for ((file, message) in sent) {
            assertEquals(
                file,
                Json.parseToJsonElement(ContractExamples.text(file)),
                Json.parseToJsonElement(encodePictureFromPhone(message)),
            )
        }
    }

    @Test
    fun `puts a point on each view where it is on the LG`() {
        assertEquals(0.5 to 0.25, View.Whole.onLg(0.5, 0.25))
        assertEquals(0.25 to 0.125, View.Q1.onLg(0.5, 0.25))
        assertEquals(0.75 to 0.125, View.Q2.onLg(0.5, 0.25))
        assertEquals(0.25 to 0.625, View.Q3.onLg(0.5, 0.25))
        assertEquals(1.0 to 1.0, View.Q4.onLg(1.0, 1.0))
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
