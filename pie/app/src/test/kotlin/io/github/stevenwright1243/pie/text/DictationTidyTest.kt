package io.github.stevenwright1243.pie.text

import io.github.stevenwright1243.pie.data.DictationStyle
import io.github.stevenwright1243.pie.data.DictationText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// What the user dictated, tidied (DictationTidy.kt): pure logic. Every test
// is the PC app's (pc/src/dictation-text.test.ts), with the same words and
// the same answers.
class DictationTidyTest {
    private val formal = HowToWrite(emptyList(), DictationStyle.Formal)

    private fun tidy(
        heard: String,
        words: List<String> = emptyList(),
    ) = tidyDictation(heard, HowToWrite(words, DictationStyle.Formal)).text

    private fun inStyle(
        style: DictationStyle,
        heard: String,
        words: List<String> = emptyList(),
    ) = tidyDictation(heard, HowToWrite(words, style)).text

    // --- a dictation -----------------------------------------------------------

    @Test
    fun `loses its ums, and the next word starts the sentence`() {
        assertEquals("We could leave on Friday.", tidy("Um, we could leave on Friday."))
        assertEquals("I was thinking about it.", tidy("I was, um, thinking about it."))
        assertEquals("Next weekend. We could go.", tidy("Next weekend. Uh, we could go."))
        assertEquals("We left, and then came back.", tidy("We left, um and then came back."))
        assertEquals("Yes. Then we go.", tidy("Yes. Um. Then we go."))
        assertEquals("That is all.", tidy("That is all, um."))
        assertEquals("", tidy("Um."))
    }

    @Test
    fun `keeps words that only look like them`() {
        val said = "Uh-huh, the ER was busy, and her umbrella broke."
        assertEquals(said, tidy(said))
    }

    @Test
    fun `loses a stuttered little word, not one said twice on purpose`() {
        assertEquals("I think the door is open.", tidy("I, I think the the door is open."))
        assertEquals(
            "It was very very good, and he had had enough.",
            tidy("It was very very good, and he had had enough."),
        )
    }

    @Test
    fun `starts a new line or paragraph when told to`() {
        assertEquals("Hello there.\nHow are you?", tidy("Hello there. New line. How are you?"))
        assertEquals("Milk\nEggs.", tidy("Milk, new line, eggs."))
        assertEquals(
            "First part.\n\nSecond part.",
            tidy("First part. New paragraph. Second part."),
        )
        assertEquals("Add a new line of code.", tidy("Add a new line of code."))
    }

    @Test
    fun `presses Enter when told to at the end, and only then`() {
        assertEquals(DictationText("Run the tests.", true), tidyDictation("Run the tests. Press enter.", formal))
        assertEquals(DictationText("Sounds good", true), tidyDictation("Sounds good, press enter", formal))
        assertEquals(DictationText("", true), tidyDictation("Press enter.", formal))
        assertEquals(
            DictationText("Then press enter to go on.", false),
            tidyDictation("Then press enter to go on.", formal),
        )
    }

    @Test
    fun `has the user's words as they write them, whole words only`() {
        assertEquals(
            "Is Tailscale up? Ask Claude Code, or Claude. The tailscales.",
            tidy(
                "Is tailscale up? Ask claude code, or claude. The tailscales.",
                listOf("Tailscale", "Claude Code", "Claude"),
            ),
        )
        assertEquals(
            "Ask SillyTavern or ComfyUI, on GitHub. The comfy uis.",
            tidy("Ask silly tavern or Comfy UI, on git-hub. The comfy uis."),
        )
        assertEquals("I paid in a dollar shop.", tidy("I paid in a dollar shop.", listOf("A\$AP")))
    }

    @Test
    fun `has the user's words for what's heard in their place`() {
        val words = listOf("Melo = mellow, mello", "CUA=Kua", "Melocet")
        assertEquals(
            "Melo's here. Tell Melo and Melocet: CUA driver, not Kuala.",
            tidy("Mellow's here. Tell mello and melocet: kua driver, not Kuala.", words),
        )
        // Very casual, where only the user's own words keep their capitals.
        assertEquals("feeling Melo claude", inStyle(DictationStyle.VeryCasual, "Feeling mellow, Claude.", words))
        // A line with no word before its equals sign is no word.
        assertEquals("An equals sign.", tidy("An equals sign.", listOf(" = sign")))
    }

    @Test
    fun `of nothing heard is nothing`() {
        assertEquals(
            DictationText("", false),
            tidyDictation("  ", HowToWrite(listOf("Iris"), DictationStyle.Formal)),
        )
    }

    // --- a dictation in the user's style --------------------------------------

    // Wispr Flow's own example, from the user's screenshot.
    private val lunch = "Hey, are you free for lunch tomorrow? Let’s do 12 if that works for you."

    @Test
    fun `is as heard when formal`() {
        assertEquals(lunch, inStyle(DictationStyle.Formal, lunch))
    }

    @Test
    fun `has less punctuation when casual`() {
        assertEquals(
            "Hey are you free for lunch tomorrow? Let’s do 12 if that works for you",
            inStyle(DictationStyle.Casual, lunch),
        )
        assertEquals("I'm home. Call me okay?", inStyle(DictationStyle.Casual, "I'm home. Call me, okay?"))
        assertEquals("One\nTwo", inStyle(DictationStyle.Casual, "One. New line. Two."))
    }

    @Test
    fun `has no capitals, and only question marks, when very casual`() {
        assertEquals(
            "hey are you free for lunch tomorrow? let’s do 12 if that works for you",
            inStyle(DictationStyle.VeryCasual, lunch),
        )
        assertEquals(
            "i'm home ask claude it knows",
            inStyle(DictationStyle.VeryCasual, "I'm home. Ask Claude: it knows!"),
        )
        assertEquals(
            "i asked Snowball",
            inStyle(DictationStyle.VeryCasual, "I asked snowball.", listOf("Snowball")),
        )
    }

    @Test
    fun `keeps the marks inside numbers, names and times`() {
        val said = "It costs 1,000.50 at example.com by 5:30 p.m."
        assertEquals(said, inStyle(DictationStyle.Casual, said))
        assertEquals(
            "it costs 1,000.50 at example.com by 5:30 pm",
            inStyle(DictationStyle.VeryCasual, said),
        )
    }

    @Test
    fun `still presses Enter when told to`() {
        assertEquals(
            DictationText("On my way", true),
            tidyDictation("On my way. Press enter.", HowToWrite(emptyList(), DictationStyle.Casual)),
        )
    }

    // --- the words to get right ------------------------------------------------

    @Test
    fun `the words are Pie's own and the user's, whose spelling wins`() {
        val words = wordsWith(listOf("IRIS", "Snowball")).map { it.write }
        assertTrue(words.contains("Tailscale"))
        assertTrue(words.contains("Snowball"))
        assertTrue(words.contains("IRIS"))
        assertFalse(words.contains("Iris"))
    }
}
