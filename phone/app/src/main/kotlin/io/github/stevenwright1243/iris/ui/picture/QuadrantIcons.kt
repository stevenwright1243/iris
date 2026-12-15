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
     * The monitor switch: two monitors on stands, overlapping (the user's
     * pick, 2026-12-15, over a monitor with its name in it): the [active]
     * one in front, solid, and the other behind it as an outline, cut away
     * round the front one with a gap. The LG is wide, the HP narrow and
     * upright (24 units square, lines as the zoom pad's).
     */
    fun monitors(active: ActiveMonitor): ImageVector = if (active == ActiveMonitor.Hp) hpActive else lgActive

    private val lgActive =
        monitorsIcon(
            "lgActive",
            // The HP behind, upper left.
            back = "M3 2.8h6a1 1 0 0 1 1 1v10.4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.8a1 1 0 0 1 1-1z",
            // The whole canvas less the front LG and a gap round it (the
            // inner square drawn the other way round, so it's a hole).
            notFront = "M0 0h24v24H0z M5.4 5.4v19h19v-19z",
            // The LG's screen, neck and foot.
            front =
                "M8.5 7h12.5a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H8.5" +
                    "A1.5 1.5 0 0 1 7 15.5v-7A1.5 1.5 0 0 1 8.5 7z" +
                    "M13.75 17h2v2.6h-2z M12 19.4h5.5a.8.8 0 0 1 0 1.6H12a.8.8 0 0 1 0-1.6z",
        )

    private val hpActive =
        monitorsIcon(
            "hpActive",
            // The LG behind, upper right, with its neck and foot.
            back =
                "M9 2.8h12a1 1 0 0 1 1 1v7.7a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3.8a1 1 0 0 1 1-1z" +
                    "M15 12.5v2.8 M12.6 15.3h4.8",
            notFront = "M0 0h24v24H0z M0 4.4v20h12.6v-20z",
            // The HP's screen, neck and foot.
            front =
                "M3.3 6h6.4a1.3 1.3 0 0 1 1.3 1.3v10a1.3 1.3 0 0 1-1.3 1.3H3.3" +
                    "A1.3 1.3 0 0 1 2 17.3v-10A1.3 1.3 0 0 1 3.3 6z" +
                    "M5.6 18.6h1.8v1.8H5.6z M4.25 20.2h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5z",
        )

    // The `back` monitor's outline, kept only within `notFront`, and the
    // `front` one solid.
    private fun monitorsIcon(
        name: String,
        back: String,
        notFront: String,
        front: String,
    ): ImageVector =
        ImageVector
            .Builder(name, 24.dp, 24.dp, 24f, 24f)
            .addGroup(clipPathData = PathParser().parsePathString(notFront).toNodes())
            .addPath(
                pathData = PathParser().parsePathString(back).toNodes(),
                stroke = SolidColor(Color.Black),
                strokeLineWidth = 1.6f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ).clearGroup()
            .addPath(pathData = PathParser().parsePathString(front).toNodes(), fill = SolidColor(Color.Black))
            .build()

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
