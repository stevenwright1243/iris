package io.github.stevenwright1243.iris.ui.picture.apps.discord

import io.github.stevenwright1243.iris.data.DiscordStream
import org.junit.Assert.assertEquals
import org.junit.Test

/** Which of Discord's streams start out ticked. */
class DiscordStreamsTest {
    private val taco = DiscordStream("taco00442", "Taco")
    private val amy = DiscordStream("amy", "Amy")

    @Test
    fun `those being watched are ticked, or the only one there is`() {
        assertEquals(setOf("amy"), tickedAtFirst(listOf(taco, amy.copy(watching = true))))
        assertEquals(setOf("taco00442"), tickedAtFirst(listOf(taco)))
        assertEquals(emptySet<String>(), tickedAtFirst(listOf(taco, amy)))
        assertEquals(emptySet<String>(), tickedAtFirst(emptyList()))
    }
}
