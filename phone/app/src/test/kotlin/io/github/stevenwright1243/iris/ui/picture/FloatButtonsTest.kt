package io.github.stevenwright1243.iris.ui.picture

import io.github.stevenwright1243.iris.data.PictureFocusedApp
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

// When the floating window shows play/pause and skip (isWatching, FloatButtons.kt).
class FloatButtonsTest {
    @Test
    fun `counts VLC and Crunchyroll as watching`() {
        assertTrue(isWatching(PictureFocusedApp(name = "vlc")))
        assertTrue(isWatching(PictureFocusedApp(name = "chrome", site = "crunchyroll")))
    }

    @Test
    fun `doesn't count anything else, Chrome on other sites included`() {
        assertFalse(isWatching(PictureFocusedApp(name = "chrome")))
        assertFalse(isWatching(PictureFocusedApp(name = "explorer")))
        assertFalse(isWatching(PictureFocusedApp()))
    }
}
