package io.github.stevenwright1243.iris.data

// What the picture page's buttons and fingers ask for, as the page's
// composables see it. They live here, beside PictureSession, which answers
// them itself: the page's state holder passes them on to the session
// (`by session`) rather than writing each one out again.
//
// What each app's menu asks of the PC is not here: each app has its own state
// holder, with its asks, in its package under ui/picture/apps/ (the session
// owns them and routes the PC app's messages to them).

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

/**
 * What the page asks of the picture as it shows: which part of the LG is in
 * view (the zoom pad's buttons), the LG's resolution, the sound and mic, the
 * picture taken back here, and the notice shown.
 */
interface ViewActions {
    /** Shows [view] instead; it needs nothing from the PC. */
    fun chooseView(view: View)

    /** The zoom pad's scroll buttons: [notches] of the wheel, positive up. */
    fun scroll(notches: Int)

    /** The zoom pad's middle button: centre on the window in focus, then the whole LG. */
    fun centreOrWhole()

    /** The zoom pad's Fill button: maximized on the LG, then full screen, then out of it. */
    fun fill()

    /** The quadrant row's monitor switch: the other monitor made the active one. */
    fun switchMonitor()

    /** The whole-LG button: shows the whole LG, and the PC app gives the front-most app on it focus. */
    fun showWholeLg()

    /** The zoom pad's resolution buttons: the LG to [mode]; the picture then starts afresh. */
    fun setLgResolution(mode: LgMode)

    fun setSoundOn(on: Boolean)

    /** The mic button: the phone's mic sent to the PC, which makes it Windows' mic ([on]), or both stopped. */
    fun setMic(on: Boolean)

    /** After another viewer took over: take the picture back. */
    fun showHere()

    /** The notice has been shown. */
    fun noticeShown()
}

/** What the quadrant buttons and the Quadrants' apps panel ask of the PC. */
interface QuadrantActions {
    /** A quadrant button: shows that quarter of the LG, and has the PC app bring the quadrant's app forward into it. */
    fun bringQuadrantApp(quadrant: Quadrant)

    /** Place all: the whole LG, so the apps are seen landing in their quadrants. */
    fun placeAll()

    /** Asks the PC app for the quadrants' apps afresh. */
    fun askQuadrantChoices()

    /** Picks [quadrant]'s app: an open program's [exe], or null for none. */
    fun setQuadrantApp(
        quadrant: Quadrant,
        exe: String?,
    )
}
