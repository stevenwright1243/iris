package io.github.stevenwright1243.iris.ui.picture

import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import io.github.stevenwright1243.iris.picture.Backdrop
import io.github.stevenwright1243.iris.picture.WebRtcPicture

// Theater (Hermit Purple's, the user's choice over full screen sideways):
// the controls hidden, the whole LG shown where the picture was, on a
// backdrop of the LG itself, blurred and darkened; any tap leaves.

// How much smaller than the screen the backdrop is sampled, and how dark it's
// washed over (Hermit Purple's, from the user's mobile novels app).
private const val SHRINK = 24
private const val TINT = 0.55f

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
            // Smoothed as it's stretched: the blur.
            Image(
                it,
                contentDescription = null,
                contentScale = ContentScale.FillBounds,
                filterQuality = FilterQuality.Low,
                modifier = Modifier.fillMaxSize(),
            )
        }
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = TINT)))
    }
}

/**
 * Laid over the whole page in theater: a tap anywhere leaves it, and does
 * nothing else (it never reaches the picture, where it could click the LG
 * and pause the video): its touch is taken before anything under it sees it.
 */
@Composable
fun LeavesTheater(
    modifier: Modifier = Modifier,
    onLeave: () -> Unit,
) {
    val leave by rememberUpdatedState(onLeave)
    Box(
        modifier.pointerInput(Unit) {
            awaitEachGesture {
                awaitFirstDown(pass = PointerEventPass.Initial).consume()
                // Every move and the lift taken too, until the last finger is up.
                do {
                    val event = awaitPointerEvent(PointerEventPass.Initial)
                    event.changes.forEach { it.consume() }
                } while (event.changes.any { it.pressed })
                leave()
            }
        },
    )
}
