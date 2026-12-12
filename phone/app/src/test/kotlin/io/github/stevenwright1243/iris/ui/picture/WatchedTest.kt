package io.github.stevenwright1243.iris.ui.picture

import io.github.stevenwright1243.iris.data.PictureFocusedApp
import org.junit.Assert.assertEquals
import org.junit.Test

// Which app theater's subtitles and dub change (watchedIn, Languages.kt).
class WatchedTest {
    private val crunchyroll = PictureFocusedApp(name = "chrome", site = "crunchyroll")
    private val vlc = PictureFocusedApp(name = "vlc")
    private val explorer = PictureFocusedApp(name = "explorer")

    @Test
    fun `is the app in focus when it's Crunchyroll or VLC`() {
        assertEquals(Watched.Crunchyroll, watchedIn(crunchyroll, Watched.Vlc))
        assertEquals(Watched.Vlc, watchedIn(vlc, Watched.Crunchyroll))
    }

    @Test
    fun `is the last of them in focus while anything else has it`() {
        assertEquals(Watched.Vlc, watchedIn(explorer, Watched.Vlc))
        assertEquals(Watched.Crunchyroll, watchedIn(PictureFocusedApp(name = "chrome"), Watched.Crunchyroll))
        assertEquals(Watched.Vlc, watchedIn(PictureFocusedApp(), Watched.Vlc))
    }

    @Test
    fun `is Crunchyroll before either has had focus`() {
        assertEquals(Watched.Crunchyroll, watchedIn(explorer, null))
    }
}
