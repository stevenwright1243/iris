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
// colours them to fit the button. (Also the quadrant row's HP view icon.)

internal fun lineIcon(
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

    // 5 seconds back or forward: two triangles, as a player's rewind and fast forward.
    val Back5 = lineIcon("back5", "M11 6v12l-8-6zM21 6v12l-8-6z")
    val Forward5 = lineIcon("forward5", "M3 6v12l8-6zM13 6v12l8-6z")
    val VolumeUp = lineIcon("volumeUp", "${SPEAKER}M16 12h6M19 9v6")
    val VolumeDown = lineIcon("volumeDown", "${SPEAKER}M16 12h6")
    val Mute = lineIcon("mute", "${SPEAKER}M16 9l5 6M21 9l-5 6")

    /** A screen with lines of text at its foot. */
    val Subtitles = lineIcon("subtitles", "M3 5h18v14H3zM7 11h3M14 11h3M7 15h6M16 15h1")

    /** Two alphabets, for the dub. Lucide's "languages" icon (ISC licence). */
    val Dub =
        lineIcon("dub", "M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6")

    /** The list's mark by the one playing. */
    val Tick = lineIcon("tick", "M5 12l5 5 9-10")

    // Discord's mute and deafen: a microphone or headphones, crossed out
    // while on. The headphones are Lucide's (ISC licence).
    private const val HEADPHONES =
        "M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1" +
            "a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"
    private const val CROSSED_OUT = "M3 3l18 18"
    val MicOff = lineIcon("micOff", "${ZoomPadIcons.MIC}$CROSSED_OUT")
    val Headphones = lineIcon("headphones", HEADPHONES)
    val HeadphonesOff = lineIcon("headphonesOff", "$HEADPHONES$CROSSED_OUT")

    /** Two people, for the call's volumes. Lucide's "users" icon (ISC licence). */
    val People =
        lineIcon(
            "people",
            "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" +
                "M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
        )
}

object ZoomPadIcons {
    // A microphone, which Discord's mute icon shares.
    internal const val MIC = "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"

    val ZoomIn = lineIcon("zoomIn", "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13M15.5 15.5 20 20M8 10.5h5M10.5 8v5")
    val ZoomOut = lineIcon("zoomOut", "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13M15.5 15.5 20 20M8 10.5h5")
    val ScrollUp = lineIcon("scrollUp", "M12 20V5M6 11l6-6 6 6M5 3h14")
    val ScrollDown = lineIcon("scrollDown", "M12 4v15M6 13l6 6 6-6M5 21h14")

    /** Four arrows reaching for the corners, for Fill. */
    val Fill =
        lineIcon("fill", "M10 10 4 4M4 9V4h5M14 10l6-6M15 4h5v5M10 14l-6 6M4 15v5h5M14 14l6 6M20 15v5h-5")
    val DragMode = lineIcon("dragMode", "M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3")
    val MouseHold = lineIcon("mouseHold", "M12 6a4 4 0 0 1 4 4v5a4 4 0 0 1-8 0v-5a4 4 0 0 1 4-4zM12 9v2M3 3h18v18H3z")

    /** A mouse with its right button marked, for right-click mode. */
    val RightClick =
        lineIcon(
            "rightClick",
            "M12 3a6 6 0 0 1 6 6v6a6 6 0 0 1-12 0V9a6 6 0 0 1 6-6zM6 10h12M12 3v7M14.5 5v3M16.5 6.5v2",
        )

    /**
     * The pointing-hand cursor, for hover mode (moving the cursor without
     * clicking; the user's pick, 2026-12-03). Lucide's "pointer" icon (ISC
     * licence).
     */
    val Hover =
        lineIcon(
            "hover",
            "M22 14a8 8 0 0 1-8 8M18 11v-1a2 2 0 0 0-2-2a2 2 0 0 0-2 2M14 10V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v1" +
                "M10 9.5V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v10" +
                "M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15",
        )

    /** A film camera (two reels on a body, the lens to the right), for theater. */
    val Theater =
        lineIcon(
            "theater",
            "M9.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M16.5 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0" +
                "M3 10h13v9H3zM16 13l5-3v9l-5-3",
        )

    /** A microphone, for Voice (the phone's mic as the PC's), the Picture page's shortcut switch. */
    val Mic = lineIcon("mic", MIC)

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
