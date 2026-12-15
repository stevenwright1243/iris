package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.data.ActiveMonitor
import io.github.stevenwright1243.iris.data.Quadrant

// The quadrant row's icons: Hermit Purple's own (its phone-view.html), on
// the LG's shape (64 by 27 units): the LG's frame as a line, the part shown
// filled at half strength. `Icon` colours them to fit the button; the
// half-strength fill keeps its alpha under the colour.

private fun lgIcon(
    name: String,
    part: String,
    lines: String? = null,
): ImageVector {
    val builder = ImageVector.Builder(name, 40.dp, 17.dp, 64f, 27f)
    builder.addPath(
        pathData = PathParser().parsePathString(part).toNodes(),
        fill = SolidColor(Color.Black),
        fillAlpha = 0.45f,
    )
    val outline = "M1 1h62v25H1z" + (lines ?: "")
    builder.addPath(
        pathData = PathParser().parsePathString(outline).toNodes(),
        stroke = SolidColor(Color.Black),
        strokeLineWidth = 2f,
        strokeLineCap = StrokeCap.Round,
        strokeLineJoin = StrokeJoin.Round,
    )
    return builder.build()
}

object QuadrantIcons {
    /** A quarter of the LG, filled. */
    fun quadrant(quadrant: Quadrant): ImageVector = quadrants.getValue(quadrant)

    private val quadrants =
        mapOf(
            Quadrant.TopLeft to lgIcon("topLeft", "M0 0h32v13.5H0z"),
            Quadrant.TopRight to lgIcon("topRight", "M32 0h32v13.5H32z"),
            Quadrant.BottomLeft to lgIcon("bottomLeft", "M0 13.5h32V27H0z"),
            Quadrant.BottomRight to lgIcon("bottomRight", "M32 13.5h32V27H32z"),
        )

    /** The whole LG, filled. */
    val Whole = lgIcon("whole", "M0 0h64v27H0z")

    /**
     * The monitor switch: the two monitors as they sit on the desk, a small
     * upright HP on the left (upright whichever way it's turned, so the icon
     * always reads the same) and the wide LG on the right, their feet in
     * line; the [active] one filled in, the other an outline (24 units
     * square, lines as the zoom pad's).
     */
    fun monitors(active: ActiveMonitor): ImageVector = if (active == ActiveMonitor.Hp) hpActive else lgActive

    private const val HP = "M2 8h5v11H2z"
    private const val LG = "M10.5 13H22v6H10.5z"
    private val hpActive = monitorsIcon("hpActive", HP)
    private val lgActive = monitorsIcon("lgActive", LG)

    // Both monitors' outlines, with `filled` filled in wholly (not at half
    // strength as a quadrant is: the HP's inside is only 3 units wide).
    private fun monitorsIcon(
        name: String,
        filled: String,
    ): ImageVector =
        ImageVector
            .Builder(name, 24.dp, 24.dp, 24f, 24f)
            .addPath(pathData = PathParser().parsePathString(filled).toNodes(), fill = SolidColor(Color.Black))
            .addPath(
                pathData = PathParser().parsePathString(HP + LG).toNodes(),
                stroke = SolidColor(Color.Black),
                strokeLineWidth = 2f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ).build()

    /** The Quadrants' apps panel: three sliders (24 units square, like the zoom pad's). */
    val Settings: ImageVector =
        ImageVector
            .Builder("settings", 24.dp, 24.dp, 24f, 24f)
            .addPath(
                pathData =
                    PathParser()
                        .parsePathString(
                            "M3 6h11M18 6h3M3 12h5M12 12h9M3 18h13M20 18h1" +
                                // Circles: around (16, 6), (10, 12) and (18, 18).
                                "M18 6a2 2 0 1 0-4 0 2 2 0 0 0 4 0M12 12a2 2 0 1 0-4 0 2 2 0 0 0 4 0" +
                                "M20 18a2 2 0 1 0-4 0 2 2 0 0 0 4 0",
                        ).toNodes(),
                stroke = SolidColor(Color.Black),
                strokeLineWidth = 2f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ).build()
}
