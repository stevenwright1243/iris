package io.github.stevenwright1243.iris.data

import java.util.Locale
import kotlin.math.roundToInt

/**
 * One entry of WebRTC's stats report (an RTCStats): its [id], its [type]
 * (`inbound-rtp`, `codec`, `candidate-pair`...), when it was taken (in
 * microseconds) and its values by name. Plain data, so the readout can be
 * tested without WebRTC itself.
 */
data class StatsEntry(
    val id: String,
    val type: String,
    val timestampUs: Double,
    val members: Map<String, Any?>,
)

// A value as a number, whatever kind of number WebRTC's Java side handed
// over (Long, Double, BigInteger...); 0 if missing.
private fun StatsEntry.number(name: String) = (members[name] as? Number)?.toDouble() ?: 0.0

private fun StatsEntry.text(name: String) = members[name] as? String

private fun inbound(
    entries: List<StatsEntry>,
    kind: String,
) = entries.find { it.type == "inbound-rtp" && it.text("kind") == kind }

// Numbers as the trial's page wrote them, the same in every language.
private fun Double.oneDecimal() = String.format(Locale.ROOT, "%.1f", this)

private fun Double.whole() = roundToInt().toString()

/**
 * The readout under the picture: what WebRTC measured over the last second
 * ([before] a second ago, or null for the first sample, and [now]) with
 * what the PC app's encoder said ([sender]), and how the phone's decoder
 * was asked to work ([decoderMode]). The delay estimate adds the PC's
 * encode time, half the round trip, the phone's jitter buffer and its
 * decode time; capture and the screens' own refresh aren't in it.
 */
fun readout(
    before: List<StatsEntry>?,
    now: List<StatsEntry>,
    sender: SenderStats?,
    decoderMode: String,
): List<String> {
    val video = inbound(now, "video") ?: return listOf("No picture yet")
    val earlier = before ?: return listOf("Starting the readout…")
    val videoBefore = inbound(earlier, "video") ?: return listOf("Starting the readout…")

    // Each count's growth over the second, and the second's real length.
    fun grew(
        name: String,
        entry: StatsEntry = video,
        old: StatsEntry = videoBefore,
    ) = entry.number(name) - old.number(name)
    val seconds = (video.timestampUs - videoBefore.timestampUs) / 1_000_000
    val emitted = grew("jitterBufferEmittedCount")
    val bufferMs = if (emitted > 0) grew("jitterBufferDelay") / emitted * 1000 else 0.0
    val decoded = grew("framesDecoded")
    val decodeMs = if (decoded > 0) grew("totalDecodeTime") / decoded * 1000 else 0.0
    val pair =
        now.find {
            it.type == "candidate-pair" && it.members["nominated"] == true &&
                it.text("state") == "succeeded"
        }
    val roundTripMs = (pair?.number("currentRoundTripTime") ?: 0.0) * 1000
    val remote = now.find { it.id == pair?.text("remoteCandidateId") }
    val encodeMs = sender?.encodeMs ?: 0.0
    val estimate = encodeMs + roundTripMs / 2 + bufferMs + decodeMs
    val mbps = grew("bytesReceived") * 8 / seconds / 1_000_000
    val network = (roundTripMs / 2).whole()
    val size = "${video.number("frameWidth").whole()}x${video.number("frameHeight").whole()}"
    val fps = (decoded / seconds).whole()
    val losses = "lost ${grew("packetsLost").whole()}, dropped ${grew("framesDropped").whole()}"
    val decoder = video.text("decoderImplementation") ?: "unknown"
    val path = "${remote?.text("candidateType") ?: "?"} ${remote?.text("protocol") ?: ""}"
    return listOfNotNull(
        "Delay estimate: ${estimate.whole()} ms (encode ${encodeMs.oneDecimal()} + network $network " +
            "+ buffer ${bufferMs.whole()} + decode ${decodeMs.oneDecimal()})",
        "Picture: $size at $fps fps, ${mbps.oneDecimal()} Mbps, $losses",
        sender?.let { "PC encoder: ${it.encoder} (${it.fps} fps sent, limited by ${it.limitedBy})" },
        "Phone decoder: $decoder ($decoderMode)",
    ) + soundLines(earlier, now, sender, seconds) + "Path: $path, round trip ${roundTripMs.whole()} ms"
}

// The sound's lines: stereo or mono as each end has it, the bitrate, how
// long its jitter buffer holds it, and its gaps (each a cut-out) since the
// call began, so a screenshot after a cut shows it.
private fun soundLines(
    before: List<StatsEntry>,
    now: List<StatsEntry>,
    sender: SenderStats?,
    seconds: Double,
): List<String> {
    val sound = inbound(now, "audio") ?: return listOf("Sound: none")
    val soundBefore = inbound(before, "audio") ?: return listOf("Sound: starting")

    fun grew(name: String) = sound.number(name) - soundBefore.number(name)
    val codec = now.find { it.id == sound.text("codecId") }
    val plays = if ("stereo=1" in (codec?.text("sdpFmtpLine") ?: "")) "stereo" else "mono"
    val emitted = grew("jitterBufferEmittedCount")
    val bufferMs = if (emitted > 0) grew("jitterBufferDelay") / emitted * 1000 else 0.0
    val kbps = grew("bytesReceived") * 8 / seconds / 1000
    val sends = sender?.sound ?: "?"
    val jitterMs = (sound.number("jitter") * 1000).whole()
    val gaps = sound.number("concealmentEvents").whole()
    val lost = sound.number("packetsLost").whole()
    return listOf(
        "Sound: PC sends $sends, phone plays $plays, ${kbps.whole()} kbps, buffer ${bufferMs.whole()} ms, jitter $jitterMs ms",
        "Sound gaps since the start: $gaps, packets lost $lost",
    )
}
