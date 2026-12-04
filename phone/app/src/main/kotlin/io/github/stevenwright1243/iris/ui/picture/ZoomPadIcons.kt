package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.data.Direction

// The zoom pad's icons: Hermit Purple's own (line drawings on a 24-unit
// square, from its phone-view.html), drawn as lines 2 units wide. `Icon`
// colours them to fit the button.

private fun lineIcon(
    name: String,
    pathData: String,
): ImageVector =
    ImageVector
        .Builder(name, 24.dp, 24.dp, 24f, 24f)
        .addPath(
            pathData = PathParser().parsePathString(pathData).toNodes(),
            stroke = SolidColor(Color.Black),
            strokeLineWidth = 2f,
            strokeLineCap = StrokeCap.Round,
            strokeLineJoin = StrokeJoin.Round,
        ).build()

/** The keys bar's media buttons, drawn as the zoom pad's are. */
object MediaIcons {
    // A speaker, which the volume icons share.
    private const val SPEAKER = "M4 9h4l5-4v14l-5-4H4z"

    val PlayPause = lineIcon("playPause", "M4 6v12l8-6zM16 6v12M20 6v12")
    val VolumeUp = lineIcon("volumeUp", "${SPEAKER}M16 12h6M19 9v6")
    val VolumeDown = lineIcon("volumeDown", "${SPEAKER}M16 12h6")
    val Mute = lineIcon("mute", "${SPEAKER}M16 9l5 6M21 9l-5 6")
}

object ZoomPadIcons {
    val ZoomIn = lineIcon("zoomIn", "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13M15.5 15.5 20 20M8 10.5h5M10.5 8v5")
    val ZoomOut = lineIcon("zoomOut", "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13M15.5 15.5 20 20M8 10.5h5")
    val ScrollUp = lineIcon("scrollUp", "M12 20V5M6 11l6-6 6 6M5 3h14")
    val ScrollDown = lineIcon("scrollDown", "M12 4v15M6 13l6 6 6-6M5 21h14")
    val FullScreen =
        lineIcon("fullScreen", "M10 10 4 4M4 9V4h5M14 10l6-6M15 4h5v5M10 14l-6 6M4 15v5h5M14 14l6 6M20 15v5h-5")
    val DragMode = lineIcon("dragMode", "M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3")
    val MouseHold = lineIcon("mouseHold", "M12 6a4 4 0 0 1 4 4v5a4 4 0 0 1-8 0v-5a4 4 0 0 1 4-4zM12 9v2M3 3h18v18H3z")
    val Res4k = lineIcon("res4k", "M2 12h7M6 9l3 3-3 3M22 12h-7M18 9l-3 3 3 3M12 6v12")
    val Res5k2k = lineIcon("res5k2k", "M10 12H2M5 9l-3 3 3 3M14 12h8M19 9l3 3-3 3M12 6v12")

    /** A mouse pointer with motion lines, for hover mode (moving the cursor without clicking). */
    val Hover = lineIcon("hover", "M5 3l13 7-5.5 1.5L10 17zM15 16l2 2M18 13h3M13 19v2")

    /** A film camera (two reels on a body, the lens to the right), for theater. */
    val Theater =
        lineIcon(
            "theater",
            "M9.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M16.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0" +
                "M3 10h13v9H3zM16 13l5-3v9l-5-3",
        )

    /** A microphone, for Voice (the phone's mic as the PC's), the Picture page's shortcut switch. */
    val Mic = lineIcon("mic", "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3M8 21h8")

    /** The D-pad's arrow for each direction: chevrons, and corners between them. */
    fun arrow(direction: Direction): ImageVector = arrows.getValue(direction)

    private val arrows =
        mapOf(
            Direction.Up to lineIcon("up", "M6 15l6-6 6 6"),
            Direction.Down to lineIcon("down", "M6 9l6 6 6-6"),
            Direction.Left to lineIcon("left", "M15 6l-6 6 6 6"),
            Direction.Right to lineIcon("right", "M9 6l6 6-6 6"),
            Direction.UpLeft to lineIcon("upLeft", "M7 17V7h10"),
            Direction.UpRight to lineIcon("upRight", "M7 7h10v10"),
            Direction.DownLeft to lineIcon("downLeft", "M7 7v10h10"),
            Direction.DownRight to lineIcon("downRight", "M17 7v10H7"),
        )
}
