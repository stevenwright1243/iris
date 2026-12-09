package io.github.stevenwright1243.iris.data

// WebRTC's Opus sound is mono, at 32 kbps a channel, unless the answer asks
// for stereo; and the phone's own answer also sets up its decoder, so it's
// amended here, before it's used and sent (as the picture trial and
// Vibepollo do).
private const val STEREO = "stereo=1;sprop-stereo=1;maxaveragebitrate=510000"

// An SDP's sections: the session's lines, then one per `m=` line (each
// starting with it). Joined again, they're the SDP as it was.
private fun sections(sdp: String): List<String> = sdp.split(Regex("""(?=\r?\nm=)"""))

/**
 * [sdp] (the phone's answer) asking for the PC's sound in stereo. Only the
 * sound the phone receives: the phone's mic, which it sends (`a=sendonly`),
 * stays mono at WebRTC's usual rate.
 */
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
    return sections(sdp).joinToString("") { section ->
        if ("a=sendonly" in section) {
            section
        } else {
            fmtp.replace(section) { line ->
                if ("stereo=1" in line.value) line.value else "${line.value};$STEREO"
            }
        }
    }
}

/**
 * The `mid` of the PC's offer's stream for the phone's mic: its one audio
 * section the PC only receives (`a=recvonly`); null in an offer without one
 * (a PC app from before the mic, or Chromium sending).
 */
fun micMid(offerSdp: String): String? =
    sections(offerSdp)
        .firstOrNull { it.trimStart().startsWith("m=audio") && "a=recvonly" in it }
        ?.let {
            Regex("""a=mid:([^\r\n]+)""")
                .find(it)
                ?.groupValues
                ?.get(1)
                ?.trim()
        }
