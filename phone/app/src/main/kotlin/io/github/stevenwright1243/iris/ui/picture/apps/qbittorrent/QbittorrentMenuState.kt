package io.github.stevenwright1243.iris.ui.picture.apps.qbittorrent

import io.github.stevenwright1243.iris.data.PictureAskQbittorrent
import io.github.stevenwright1243.iris.data.PictureFromPc
import io.github.stevenwright1243.iris.data.PictureFromPhone
import io.github.stevenwright1243.iris.data.PictureQbittorrent
import io.github.stevenwright1243.iris.data.PictureQbittorrentDo
import io.github.stevenwright1243.iris.data.QbittorrentAction
import io.github.stevenwright1243.iris.data.Quadrant
import io.github.stevenwright1243.iris.data.View
import io.github.stevenwright1243.iris.ui.picture.apps.ViewControl
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * qBittorrent's menu state, as the PC app last said it (null until it has),
 * and what the menu asks of the PC. [send] is the picture session's way to
 * the PC app; [viewControl] is its view; [explorerQuadrant] says which
 * quadrant has File Explorer as its app, if any.
 */
class QbittorrentMenuState(
    private val send: (PictureFromPhone) -> Unit,
    private val viewControl: ViewControl,
    private val explorerQuadrant: () -> Quadrant?,
) {
    private val mutableState = MutableStateFlow<PictureQbittorrent?>(null)
    val state: StateFlow<PictureQbittorrent?> = mutableState.asStateFlow()

    /** Asks for qBittorrent's state, and Proton VPN's unless [torrentsOnly] (the menu's refresh). */
    fun ask(torrentsOnly: Boolean = false) = send(PictureAskQbittorrent(torrentsOnly))

    /**
     * A qBittorrent menu button. The latest download's folder also shows
     * File Explorer's quadrant (the user's ask, 2026-12-12; the picture
     * stayed on qBittorrent's before), the PC app bringing File Explorer
     * forward there: its whole quarter, not File Explorer's own closer view,
     * since a single file is shown selected, often at the bottom of the list.
     */
    fun act(action: QbittorrentAction) {
        send(PictureQbittorrentDo(action))
        val explorer = explorerQuadrant()
        if (action == QbittorrentAction.OpenLatest && explorer != null) {
            val quarter = View.quarter(right = explorer.right, bottom = explorer.bottom)
            viewControl.show(quarter, quarter)
        }
    }

    /** Takes the PC app's message if it is qBittorrent's; the session routes only those here. */
    fun accept(message: PictureFromPc) {
        if (message is PictureQbittorrent) mutableState.value = message
    }
}
