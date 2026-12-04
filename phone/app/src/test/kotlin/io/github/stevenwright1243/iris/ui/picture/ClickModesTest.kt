package io.github.stevenwright1243.iris.ui.picture

import io.github.stevenwright1243.iris.data.ModifierName
import org.junit.Assert.assertEquals
import org.junit.Test

class ClickModesTest {
    private val asked = mutableListOf<Pair<ModifierName, Boolean>>()
    private val modes = ClickModes { modifier, held -> asked += modifier to held }

    @Test
    fun `cycles off, right-click, Shift, Ctrl, off, holding and letting go`() {
        assertEquals(ClickMode.RightClick, modes.next())
        assertEquals(ClickMode.Shift, modes.next())
        assertEquals(ClickMode.Ctrl, modes.next())
        assertEquals(ClickMode.Off, modes.next())
        assertEquals(
            listOf(
                ModifierName.Shift to true,
                ModifierName.Shift to false,
                ModifierName.Ctrl to true,
                ModifierName.Ctrl to false,
            ),
            asked,
        )
    }

    @Test
    fun `goes back to off, asking nothing, when the connection ends`() {
        modes.next()
        modes.next()
        asked.clear()
        assertEquals(ClickMode.Off, modes.connectionEnded())
        assertEquals(emptyList<Any>(), asked)
        // And starts from off again.
        assertEquals(ClickMode.RightClick, modes.next())
    }
}
