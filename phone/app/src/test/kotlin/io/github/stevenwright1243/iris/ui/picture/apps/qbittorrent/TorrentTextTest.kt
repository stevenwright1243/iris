package io.github.stevenwright1243.iris.ui.picture.apps.qbittorrent

import org.junit.Assert.assertEquals
import org.junit.Test

class TorrentTextTest {
    @Test
    fun `writes speeds in qBittorrent's units`() {
        assertEquals("0 B/s", speedText(0))
        assertEquals("1000 B/s", speedText(1000))
        assertEquals("1.0 KiB/s", speedText(1024))
        assertEquals("3.1 MiB/s", speedText(3_250_000))
        assertEquals("1.5 GiB/s", speedText(1_610_612_736))
    }

    @Test
    fun `writes how much is done to one decimal, never 100 too soon`() {
        assertEquals("0.0%", percentText(0.0))
        assertEquals("42.5%", percentText(0.425))
        assertEquals("99.9%", percentText(0.9999))
        assertEquals("100.0%", percentText(1.0))
    }
}
