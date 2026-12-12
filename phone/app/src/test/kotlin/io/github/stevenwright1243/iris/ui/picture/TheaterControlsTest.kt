package io.github.stevenwright1243.iris.ui.picture

import io.github.stevenwright1243.iris.data.PictureDiscordVoice
import org.junit.Assert.assertEquals
import org.junit.Test

// How theater's Discord mute button looks (discordMicLook, TheaterControls.kt).
class TheaterControlsTest {
    @Test
    fun `shows deafened over muted, since deafening mutes too`() {
        assertEquals(DiscordMicLook.Deafened, discordMicLook(PictureDiscordVoice(true, muted = true, deafened = true)))
        assertEquals(DiscordMicLook.Muted, discordMicLook(PictureDiscordVoice(true, muted = true, deafened = false)))
    }

    @Test
    fun `shows open until the PC app says otherwise`() {
        assertEquals(DiscordMicLook.Open, discordMicLook(null))
        assertEquals(DiscordMicLook.Open, discordMicLook(PictureDiscordVoice(found = false)))
        assertEquals(DiscordMicLook.Open, discordMicLook(PictureDiscordVoice(true, muted = false, deafened = false)))
    }
}
