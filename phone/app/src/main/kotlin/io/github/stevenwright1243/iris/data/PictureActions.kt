package io.github.stevenwright1243.iris.data

// What the picture page's buttons and fingers ask for, as the page's
// composables see it. They live here, beside PictureSession, which answers
// them itself: the page's state holder passes them on to the session
// (`by session`) rather than writing each one out again.

/**
 * What fingers on the picture do. Points and distances are fractions (0 to
 * 1) of the picture.
 */
interface PictureTouchActions {
    /** A tap (left) or a long press lifting (right) at [x], [y]. */
    fun click(
        x: Double,
        y: Double,
        button: MouseButton,
    )

    /** One finger sliding the picture by [byX], [byY]: moves the view. */
    fun pan(
        byX: Double,
        byY: Double,
    )

    /** Two fingers spreading by [factor] around [atX], [atY], having slid by [byX], [byY]: zooms the view. */
    fun pinch(
        factor: Double,
        atX: Double,
        atY: Double,
        byX: Double,
        byY: Double,
    )

    /** One finger dragging on the LG in drag mode, at [x], [y]. */
    fun drag(
        stage: DragStage,
        x: Double,
        y: Double,
    )
}

/** What the keys bar does on the PC. */
interface KeysBarActions {
    fun pressKey(key: PictureKeyName)

    fun pressShortcut(shortcut: ShortcutName)

    fun tapModifier(modifier: ModifierName)
}

/** What the rows under the tiles do on the PC. */
interface PanelRowActions {
    fun openWebAddress(
        address: String,
        save: Boolean,
        name: String,
    )

    fun removeWebAddress(id: String)

    fun askChromeGpu()

    fun setChromeGpu(on: Boolean)

    fun protonVpn(what: ProtonVpnDo)
}

/** What the VLC panel does on the PC. */
interface VlcPanelActions {
    fun askVlc()

    fun vlcButton(button: VlcButton)

    fun vlcTrack(
        kind: TrackKind,
        id: Int,
    )

    fun askLibrary()

    fun askTitle(path: String)

    fun playFromLibrary(file: String)

    /** Plays a video from the watch history again. */
    fun playWatched(file: String)
}

/** What Crunchyroll's language buttons do on the PC. */
interface CrunchyrollActions {
    fun askCrunchyroll()

    fun crunchyrollTrack(
        kind: TrackKind,
        name: String,
    )
}

/**
 * What File Explorer's menu asks of the PC. (The menu's folder browser is
 * the phone's own, so it is not here: see `ExplorerMenuActions`.)
 */
interface ExplorerFolderActions {
    fun askExplorerFolders()

    /** Adds [folder], or (null) the folder File Explorer in focus shows. */
    fun addExplorerFolder(folder: String?)

    fun removeExplorerFolder(folder: String)

    fun openExplorerFolder(folder: String)

    /** Plays the files selected in File Explorer in VLC, the first now and the rest queued. */
    fun playExplorerSelection()
}

/** What qBittorrent's menu (and Chrome's menu's qBittorrent button) does on the PC. */
interface QbittorrentMenuActions {
    /** Asks for qBittorrent's state, and Proton VPN's unless [torrentsOnly] (the menu's refresh). */
    fun askQbittorrent(torrentsOnly: Boolean = false)

    fun qbittorrent(action: QbittorrentAction)
}

/** What Discord's menu does on the PC. */
interface DiscordMenuActions {
    fun askDiscord()

    fun discord(action: DiscordAction)

    /** Asks for the people in Discord's call; with [approve], Discord asks the user to let Iris in first. */
    fun askDiscordCall(approve: Boolean = false)

    /** Sets one person's volume (Discord's percent) or mute, as the PC hears them. */
    fun setDiscordPerson(
        id: String,
        volume: Int? = null,
        muted: Boolean? = null,
    )

    /** Asks for the streams in Discord's call; with [show], Discord opens the call's page first if it shows another. */
    fun askDiscordStreams(show: Boolean = false)

    /** Watches just the streams [ids], or closes them, back to the call's page. */
    fun discordStreams(
        action: DiscordStreamsAction,
        ids: List<String>,
    )

    /** Sets a watched stream's volume (Discord's percent). */
    fun setDiscordStream(
        id: String,
        volume: Int,
    )

    /** Asks for the voice channels of the servers joined most recently. */
    fun askDiscordServers()

    /** Joins one of them, by the link the PC app listed. */
    fun joinDiscordServer(link: String)
}
