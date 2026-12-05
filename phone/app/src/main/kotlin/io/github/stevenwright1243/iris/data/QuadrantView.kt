package io.github.stevenwright1243.iris.data

// The view a quadrant button shows: its quarter of the LG, except File
// Explorer's quadrant, which goes straight to its file list at 4× (the
// user's ask, 2026-12-05). That view is the user's own, measured from their
// screenshot with File Explorer filling the quadrant on the LG at 4K
// (3840 × 2160): its top-left 337 pixels across and 200 down the quadrant,
// so the list's column headers sit at the picture's top.
private val EXPLORER_IN_QUARTER = View(337.0 / 3840, 200.0 / 2160, 0.25)

/**
 * The view [quadrant]'s button shows, by its app as [choices] says (null
 * until the PC app has said: then its quarter).
 */
fun quadrantView(
    quadrant: Quadrant,
    choices: QuadrantChoices?,
): View {
    val quarter = View.quarter(right = quadrant.right, bottom = quadrant.bottom)
    val exe =
        choices
            ?.quadrants
            ?.get(quadrant)
            ?.exe
            ?.substringAfterLast('\\')
    return if (exe.equals("explorer.exe", ignoreCase = true)) {
        View(quarter.x + EXPLORER_IN_QUARTER.x, quarter.y + EXPLORER_IN_QUARTER.y, EXPLORER_IN_QUARTER.size)
    } else {
        quarter
    }
}
