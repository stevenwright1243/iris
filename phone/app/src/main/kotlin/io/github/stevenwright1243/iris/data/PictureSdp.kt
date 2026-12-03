package io.github.stevenwright1243.iris.data

// WebRTC's Opus sound is mono, at 32 kbps a channel, unless the answer asks
// for stereo; and the phone's own answer also sets up its decoder, so it's
// amended here, before it's used and sent (as the picture trial and
// Vibepollo do).
private const val STEREO = "stereo=1;sprop-stereo=1;maxaveragebitrate=510000"

/** [sdp] (the phone's answer) asking for the PC's sound in stereo. */
fun withStereoSound(sdp: String): String {
    // Opus's payload number, from its `a=rtpmap` line. (`?.groupValues`:
    // the match's parts, if it matched; `?: return`: give back the answer
    // as it is if it didn't.)
    val payload =
        Regex("""a=rtpmap:(\d+) opus/48000/2""", RegexOption.IGNORE_CASE)
            .find(sdp)
            ?.groupValues
            ?.get(1) ?: return sdp
    val fmtp = Regex("""a=fmtp:$payload ([^\r\n]*)""")
    return fmtp.replace(sdp) { line ->
        if ("stereo=1" in line.value) line.value else "${line.value};$STEREO"
    }
}
