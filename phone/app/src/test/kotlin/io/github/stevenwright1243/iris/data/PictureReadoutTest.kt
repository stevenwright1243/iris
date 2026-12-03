package io.github.stevenwright1243.iris.data

import org.junit.Assert.assertEquals
import org.junit.Test
import java.math.BigInteger

// The readout under the picture: WebRTC's counts, a second apart, as the
// trial's page showed them.
class PictureReadoutTest {
    // Two samples a second apart: 37 frames, 50 kB of picture, 8 ms of
    // jitter buffer and 8.1 ms of decoding a frame; 64 kB of sound, 87 ms
    // of its buffer. (WebRTC's Java side hands some counts over as
    // BigInteger, so one is here.)
    private fun sample(
        at: Double,
        frames: Int,
        bytes: Int,
        soundBytes: Int,
    ) = listOf(
        StatsEntry(
            "video",
            "inbound-rtp",
            at,
            mapOf(
                "kind" to "video",
                "framesDecoded" to frames.toLong(),
                "bytesReceived" to BigInteger.valueOf(bytes.toLong()),
                "packetsLost" to 0,
                "framesDropped" to 0L,
                "jitterBufferDelay" to frames * 0.008,
                "jitterBufferEmittedCount" to BigInteger.valueOf(frames.toLong()),
                "totalDecodeTime" to frames * 0.0081,
                "frameWidth" to 2560L,
                "frameHeight" to 1080L,
                "decoderImplementation" to "c2.qti.avc.decoder",
            ),
        ),
        StatsEntry(
            "sound",
            "inbound-rtp",
            at,
            mapOf(
                "kind" to "audio",
                "codecId" to "opus",
                "bytesReceived" to soundBytes.toLong(),
                "jitterBufferDelay" to soundBytes / 64_000.0 * 48_000 * 0.087,
                "jitterBufferEmittedCount" to BigInteger.valueOf(soundBytes / 64_000L * 48_000),
                "jitter" to 0.006,
                "concealmentEvents" to 4L,
                "packetsLost" to 0,
            ),
        ),
        StatsEntry("opus", "codec", at, mapOf("sdpFmtpLine" to "minptime=10;stereo=1;useinbandfec=1")),
        StatsEntry(
            "pair",
            "candidate-pair",
            at,
            mapOf(
                "nominated" to true,
                "state" to "succeeded",
                "currentRoundTripTime" to 0.082,
                "remoteCandidateId" to "pc",
            ),
        ),
        StatsEntry("pc", "remote-candidate", at, mapOf("candidateType" to "host", "protocol" to "udp")),
    )

    private val sender =
        SenderStats(
            encoder = "MediaFoundationVideoEncodeAccelerator (NVIDIA H.264 Encoder MFT)",
            width = 2560,
            height = 1080,
            fps = 37,
            mbps = 0.4,
            encodeMs = 7.5,
            limitedBy = "none",
            sound = "stereo",
        )

    @Test
    fun `reads a second's picture, sound and path`() {
        val before = sample(at = 1_000_000.0, frames = 100, bytes = 500_000, soundBytes = 64_000)
        val after = sample(at = 2_000_000.0, frames = 137, bytes = 550_000, soundBytes = 128_000)
        assertEquals(
            listOf(
                "Delay estimate: 65 ms (encode 7.5 + network 41 + buffer 8 + decode 8.1)",
                "Picture: 2560x1080 at 37 fps, 0.4 Mbps, lost 0, dropped 0",
                "PC encoder: MediaFoundationVideoEncodeAccelerator (NVIDIA H.264 Encoder MFT) (37 fps sent, limited by none)",
                "Phone decoder: c2.qti.avc.decoder (low-latency mode asked for)",
                "Sound: PC sends stereo, phone plays stereo, 512 kbps, buffer 87 ms, jitter 6 ms",
                "Sound gaps since the start: 4, packets lost 0",
                "Path: host udp, round trip 82 ms",
            ),
            readout(before, after, sender, decoderMode = "low-latency mode asked for"),
        )
    }

    @Test
    fun `waits for a second sample`() {
        assertEquals(
            listOf("Starting the readout…"),
            readout(null, sample(1.0, 1, 1, 1), sender, "low-latency mode asked for"),
        )
    }

    @Test
    fun `says so when no picture has arrived`() {
        assertEquals(listOf("No picture yet"), readout(emptyList(), emptyList(), null, "low-latency mode asked for"))
    }
}
