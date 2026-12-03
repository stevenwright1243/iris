package io.github.stevenwright1243.iris.ui.picture

import org.junit.Assert.assertEquals
import org.junit.Test

// What the typing box sends for each change the phone's keyboard makes.
class TypingChangeTest {
    @Test
    fun `new letters at the end go as text`() {
        assertEquals(TypingChange(0, "lo"), typingChange("hel", "hello"))
    }

    @Test
    fun `a letter deleted goes as a Backspace`() {
        assertEquals(TypingChange(1, ""), typingChange("hello", "hell"))
    }

    @Test
    fun `a correction backs up to where it differs and types the rest`() {
        assertEquals(TypingChange(3, "he "), typingChange("teh ", "the "))
    }

    @Test
    fun `an emoji is one character`() {
        assertEquals(TypingChange(1, "!"), typingChange("hi 👋", "hi !"))
    }

    @Test
    fun `no change sends nothing`() {
        assertEquals(TypingChange(0, ""), typingChange("same", "same"))
    }
}
