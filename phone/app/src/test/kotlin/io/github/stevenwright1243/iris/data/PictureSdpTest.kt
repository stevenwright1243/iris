package io.github.stevenwright1243.iris.data

import org.junit.Assert.assertEquals
import org.junit.Test

// The phone's answer, amended to ask for the PC's sound in stereo (the
// picture trial found the phone's own answer must ask, not the PC's copy).
class PictureSdpTest {
    private val opusAnswer =
        "v=0\r\n" +
            "m=audio 9 UDP/TLS/RTP/SAVPF 111 63\r\n" +
            "a=rtpmap:111 opus/48000/2\r\n" +
            "a=fmtp:111 minptime=10;useinbandfec=1\r\n" +
            "a=rtpmap:63 red/48000/2\r\n" +
            "a=fmtp:63 111/111\r\n"

    @Test
    fun `asks for stereo at up to 510 kbps on Opus's line`() {
        assertEquals(
            "v=0\r\n" +
                "m=audio 9 UDP/TLS/RTP/SAVPF 111 63\r\n" +
                "a=rtpmap:111 opus/48000/2\r\n" +
                "a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=510000\r\n" +
                "a=rtpmap:63 red/48000/2\r\n" +
                "a=fmtp:63 111/111\r\n",
            withStereoSound(opusAnswer),
        )
    }

    @Test
    fun `leaves an answer with no Opus as it is`() {
        val noSound = "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 102\r\na=rtpmap:102 H264/90000\r\n"
        assertEquals(noSound, withStereoSound(noSound))
    }

    @Test
    fun `doesn't ask twice`() {
        val once = withStereoSound(opusAnswer)
        assertEquals(once, withStereoSound(once))
    }

    // The phone's mic: the same payload number, but sent by the phone.
    private val micSection =
        "\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n" +
            "a=mid:2\r\n" +
            "a=sendonly\r\n" +
            "a=rtpmap:111 opus/48000/2\r\n" +
            "a=fmtp:111 minptime=10;useinbandfec=1\r\n"

    @Test
    fun `leaves the mic the phone sends in mono`() {
        val answer = opusAnswer.removeSuffix("\r\n") + micSection
        val amended = withStereoSound(answer)
        assertEquals(1, Regex("maxaveragebitrate").findAll(amended).count())
        assert(amended.endsWith(micSection))
    }

    @Test
    fun `finds the offer's stream for the mic`() {
        val offer =
            "v=0\r\n" +
                "m=video 9 UDP/TLS/RTP/SAVPF 45\r\na=mid:0\r\na=sendonly\r\n" +
                "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=mid:1\r\na=sendonly\r\n" +
                "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=mid:Xk2\r\na=recvonly\r\n"
        assertEquals("Xk2", micMid(offer))
        assertEquals(null, micMid(offer.replace("a=recvonly", "a=sendonly")))
    }
}
