package io.github.stevenwright1243.iris.ui.editproject

import org.junit.Assert.assertEquals
import org.junit.Test

// The Edit project form's checks: a web address is optional, but only a web
// page's can be saved (the PC app refuses anything else too).
class EditFormTest {
    private fun form(webAddress: String) = EditForm("SillyTavern", "Start.bat", webAddress)

    @Test
    fun `saves with no web address, or a web page's`() {
        for (address in listOf("", "  ", "http://100.112.64.125:8000/", "HTTPS://hyte.example.ts.net/ ")) {
            assertEquals(address, true, form(address).canSave)
            assertEquals(address, false, form(address).badWebAddress)
        }
    }

    @Test
    fun `won't save an address that isn't a web page's`() {
        for (address in listOf("100.112.64.125:8000", "file:///sdcard/x", "intent://x", "http://a b")) {
            assertEquals(address, false, form(address).canSave)
            assertEquals(address, true, form(address).badWebAddress)
        }
    }
}
