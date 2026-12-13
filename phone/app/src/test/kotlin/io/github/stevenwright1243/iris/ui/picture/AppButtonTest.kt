package io.github.stevenwright1243.iris.ui.picture

import io.github.stevenwright1243.iris.ui.picture.apps.explorer.folderName
import org.junit.Assert.assertEquals
import org.junit.Test

class AppButtonTest {
    @Test
    fun `gives the apps with menus theirs, whatever the case, and nothing else one`() {
        assertEquals(AppMenu.Chrome, appMenuFor("chrome"))
        assertEquals(AppMenu.Explorer, appMenuFor("explorer"))
        assertEquals(AppMenu.Vlc, appMenuFor("vlc"))
        assertEquals(AppMenu.Vlc, appMenuFor("VLC"))
        assertEquals(AppMenu.Discord, appMenuFor("Discord"))
        assertEquals(AppMenu.Qbittorrent, appMenuFor("qbittorrent"))
        assertEquals(null, appMenuFor("notepad"))
        assertEquals(null, appMenuFor(null))
    }

    @Test
    fun `names a folder by its last part, a drive by its letter`() {
        assertEquals("Torrents", folderName("D:\\Torrents"))
        assertEquals("D:", folderName("D:\\"))
        assertEquals("share", folderName("\\\\server\\share"))
    }
}
