package io.github.stevenwright1243.iris.ui.picture.apps

import io.github.stevenwright1243.iris.data.View

/**
 * What an app's menu may ask of the picture's view, which the picture
 * session keeps: Discord's streams show the whole LG while watched, and
 * qBittorrent's latest download shows File Explorer's quarter. The session
 * gives each such holder one of these.
 */
interface ViewControl {
    /** Where the zoom pad keeps the view now (the session's `bounds`). */
    val currentBounds: View

    /** The part of the LG in view now. */
    val currentView: View

    /** Shows [view] of the LG, and keeps the zoom pad's bounds to [bounds]. */
    fun show(
        bounds: View,
        view: View,
    )
}
