package io.github.stevenwright1243.iris.dictation

import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.text.InputType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// What dictation makes of the field in use: pure logic.
class TextFieldTest {
    @Test
    fun `is offered for text, not for passwords or numbers`() {
        val text = InputType.TYPE_CLASS_TEXT
        assertFalse(notForDictation(text))
        assertFalse(notForDictation(text or InputType.TYPE_TEXT_FLAG_MULTI_LINE))
        assertFalse(notForDictation(text or InputType.TYPE_TEXT_VARIATION_URI))
        // A terminal, which says nothing.
        assertFalse(notForDictation(InputType.TYPE_NULL))
        assertTrue(notForDictation(text or InputType.TYPE_TEXT_VARIATION_PASSWORD))
        assertTrue(notForDictation(text or InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD))
        assertTrue(notForDictation(text or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD))
        assertTrue(notForDictation(InputType.TYPE_CLASS_NUMBER))
        assertTrue(notForDictation(InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD))
        assertTrue(notForDictation(InputType.TYPE_CLASS_PHONE))
    }

    @Test
    fun `joins what's there with a space, where one's wanted`() {
        assertEquals("Hello.", spacedAfter(null, "Hello."))
        assertEquals("Hello.", spacedAfter("", "Hello."))
        assertEquals(" Hello.", spacedAfter(".", "Hello."))
        assertEquals("Hello.", spacedAfter(" ", "Hello."))
        assertEquals("Hello.", spacedAfter("\n", "Hello."))
        assertEquals("Hello.", spacedAfter("(", "Hello."))
        assertEquals("\nHello.", spacedAfter(".", "\nHello."))
    }

    @Test
    fun `knows its text when the field shows it, spaces and new lines aside`() {
        assertTrue(endsWithText("Before. Hello there.", " Hello there."))
        assertTrue(endsWithText("One Two", "One\nTwo"))
        assertFalse(endsWithText("Message", "Hello"))
        assertFalse(endsWithText("", "Hello"))
    }

    @Test
    fun `tells how loud speech is`() {
        assertEquals(0f, loudnessOf(ByteArray(3200)), 0f)
        // Every number -16384 (its bytes 0x00, 0xC0): half of full loudness.
        val half = ByteArray(3200) { if (it % 2 == 0) 0 else 0xC0.toByte() }
        assertEquals(0.5f, loudnessOf(half), 0.001f)
    }

    @Test
    fun `cancels the echo of what's playing out loud, outside a call`() {
        val speaker = listOf(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)
        val headphones = listOf(AudioDeviceInfo.TYPE_WIRED_HEADPHONES)
        assertTrue(cancelsEcho(playing = true, AudioManager.MODE_NORMAL, speaker))
        assertFalse(cancelsEcho(playing = false, AudioManager.MODE_NORMAL, speaker))
        assertFalse(cancelsEcho(playing = true, AudioManager.MODE_NORMAL, headphones))
        assertFalse(cancelsEcho(playing = true, AudioManager.MODE_IN_COMMUNICATION, speaker))
    }

    @Test
    fun `mutes a phone call while dictating, unless the user muted it`() {
        assertTrue(mutesCall(AudioManager.MODE_IN_CALL, muted = false))
        assertFalse(mutesCall(AudioManager.MODE_IN_CALL, muted = true))
        assertFalse(mutesCall(AudioManager.MODE_NORMAL, muted = false))
        assertFalse(mutesCall(AudioManager.MODE_IN_COMMUNICATION, muted = false))
    }
}
