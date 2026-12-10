package io.github.stevenwright1243.iris.dictation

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
    fun `moves the bars as far for a quiet voice as for a loud one`() {
        val quiet = VoiceLevel()
        val loud = VoiceLevel()
        assertEquals(1f, quiet.of(0.05f, 0.04f), 0f)
        assertEquals(1f, loud.of(0.5f, 0.04f), 0f)
        assertEquals(loud.of(0.2f, 0.04f), quiet.of(0.02f, 0.04f), 0.01f)
        // Nobody speaking: only the room.
        assertTrue(VoiceLevel().of(0.002f, 0.04f) < 0.25f)
    }
}
