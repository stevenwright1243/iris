package io.github.stevenwright1243.iris.ui.picture

import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.systemGestures
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.BlurredEdgeTreatment
import androidx.compose.ui.draw.blur
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.app.MultiWindowModeChangedInfo
import androidx.core.util.Consumer
import io.github.stevenwright1243.iris.picture.Backdrop
import io.github.stevenwright1243.iris.picture.WebRtcPicture

// Theater (Hermit Purple's, the user's choice over full screen sideways):
// the controls hidden, the whole LG shown where the picture was, on a
// backdrop of the LG itself, blurred and darkened; a tap leaves, or under
// the picture shows the media buttons (`theaterTap`).

// How much smaller than the screen the backdrop is sampled (Hermit
// Purple's, from the user's mobile novels app), how much it's blurred, and
// how dark it's washed over: lighter than Hermit Purple's 55%, so its
// colour comes through (Mobile Novels' themes wash 30-50%).
private const val SHRINK = 24
private val BLUR = 36.dp
private const val TINT = 0.38f

/**
 * The backdrop: the LG's middle, tiny ([Backdrop]) and stretched over the
 * page, which blurs it, with a dark wash over it. Sampled only while shown.
 */
@Composable
fun TheaterBackdrop(
    picture: WebRtcPicture,
    modifier: Modifier = Modifier,
) {
    BoxWithConstraints(modifier.background(Color.Black)) {
        // Even sizes, which the frame's colour planes split evenly.
        val width = (constraints.maxWidth / SHRINK / 2 * 2).coerceAtLeast(2)
        val height = (constraints.maxHeight / SHRINK / 2 * 2).coerceAtLeast(2)
        var image by remember { mutableStateOf<ImageBitmap?>(null) }
        DisposableEffect(picture, width, height) {
            val main = Handler(Looper.getMainLooper())
            picture.sink.backdrop =
                Backdrop(width, height) { pixels ->
                    val bitmap = Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888)
                    main.post { image = bitmap.asImageBitmap() }
                }
            onDispose { picture.sink.backdrop = null }
        }
        image?.let {
            // Stretched, then a real Gaussian blur over it on the graphics
            // card (Android 12 and later; earlier, only the stretch softens
            // it), as TikTok and Instagram do behind their videos (the user's
            // pick, 2026-12-03). Its edges held, so they don't fade to black.
            Image(
                it,
                contentDescription = null,
                contentScale = ContentScale.FillBounds,
                filterQuality = FilterQuality.Low,
                modifier = Modifier.fillMaxSize().blur(BLUR, BlurredEdgeTreatment.Rectangle),
            )
        }
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = TINT)))
    }
}

/**
 * Laid over the whole page in theater: a tap anywhere goes to [onTap], with
 * how far down the page it was (what it does is `theaterTap`'s), and does
 * nothing else (it never reaches the picture, where it could click the LG
 * and pause the video): its touch is taken before anything under it sees it.
 * Only a real tap counts: one finger down and up again without moving
 * (Android's touch slop), starting outside Android's own gesture strips (the
 * bottom edge's swipe up, the sides' Back). A touch there is often Android's
 * to take back, and the page then sees it end like a lift: the swipe up into
 * split screen left theater that way (the user's video, 2026-12-03). Any
 * other touch is taken too, but does nothing.
 */
@Composable
fun TheaterTaps(
    modifier: Modifier = Modifier,
    onTap: (y: Dp) -> Unit,
) {
    val tapped by rememberUpdatedState(onTap)
    val density = LocalDensity.current
    val gestures = WindowInsets.systemGestures
    val direction = LocalLayoutDirection.current
    val strips by rememberUpdatedState(
        listOf(
            gestures.getLeft(density, direction),
            gestures.getTop(density),
            gestures.getRight(density, direction),
            gestures.getBottom(density),
        ),
    )
    Box(
        modifier.pointerInput(Unit) {
            awaitEachGesture {
                val down = awaitFirstDown(pass = PointerEventPass.Initial)
                down.consume()
                val (left, top, right, bottom) = strips
                val at = down.position
                var tap =
                    at.x >= left && at.y >= top && at.x <= size.width - right && at.y <= size.height - bottom
                // Every move and the lift taken too, until the last finger is up.
                do {
                    val event = awaitPointerEvent(PointerEventPass.Initial)
                    for (change in event.changes) {
                        val moved = (change.position - at).getDistance() > viewConfiguration.touchSlop
                        if (change.id != down.id || moved) tap = false
                        change.consume()
                    }
                } while (event.changes.any { it.pressed })
                if (tap) tapped(at.y.toDp())
            }
        },
    )
}

/** Whether the app shows in split screen (or another window beside others), not floating. */
@Composable
fun rememberIsInMultiWindow(): Boolean {
    val activity = LocalActivity.current as? ComponentActivity ?: return false
    var split by remember { mutableStateOf(activity.isInMultiWindowMode && !activity.isInPictureInPictureMode) }
    DisposableEffect(activity) {
        val listener =
            Consumer<MultiWindowModeChangedInfo> {
                split = it.isInMultiWindowMode && !activity.isInPictureInPictureMode
            }
        activity.addOnMultiWindowModeChangedListener(listener)
        onDispose { activity.removeOnMultiWindowModeChangedListener(listener) }
    }
    return split
}
