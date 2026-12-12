package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.PictureState
import io.github.stevenwright1243.iris.data.View
import io.github.stevenwright1243.iris.picture.WebRtcPicture
import org.webrtc.RendererCommon
import org.webrtc.SurfaceViewRenderer
import kotlin.math.roundToInt

// The in-app floating player (the user's ask, 2026-12-03): Back from
// theater leaves the Picture page but keeps the picture playing, with its
// sound, in a small window over the rest of the app, like YouTube's. It
// can be dragged anywhere; a tap opens the page again, in theater; ✕ ends
// it. Leaving the app while it shows floats it in Android's own
// picture-in-picture window, which it then fills.

/**
 * The floating player, laid over the whole app. [floating]: the app is in
 * Android's picture-in-picture window, which the picture then fills.
 */
@Composable
fun FloatingPlayer(
    viewModel: PictureViewModel,
    picture: WebRtcPicture,
    floating: Boolean,
    onOpen: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    WhileShowing()
    // In sight while it shows (the page counts the same way), so handing the
    // picture over from the page doesn't end the call.
    LifecycleStartEffect(viewModel) {
        viewModel.resume()
        onStopOrDispose { viewModel.pause() }
    }
    var shape by remember { mutableFloatStateOf(2560f / 1080f) }
    if (floating) {
        Box(modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
            Renderer(picture, Modifier.fillMaxWidth().aspectRatio(shape)) { shape = it }
        }
        return
    }
    BoxWithConstraints(modifier.fillMaxSize().systemBarsPadding().padding(12.dp)) {
        val density = LocalDensity.current
        val width = maxWidth * 0.6f
        val widthPx = with(density) { width.toPx() }
        val heightPx = widthPx / shape
        val roomX = constraints.maxWidth - widthPx
        val roomY = constraints.maxHeight - heightPx
        // Where it sits, from the top left; the bottom right at first.
        var at by remember { mutableStateOf<Offset?>(null) }
        val now = at ?: Offset(roomX, roomY)
        Box(
            Modifier
                .offset { IntOffset(now.x.roundToInt(), now.y.roundToInt()) }
                .size(width, with(density) { heightPx.toDp() })
                .shadow(8.dp, RoundedCornerShape(12.dp))
                .clip(RoundedCornerShape(12.dp))
                .background(Color.Black)
                // Floats when the user leaves the app, as the page does in theater.
                .floatsWhenLeft(
                    enabled = state is PictureState.Showing,
                    shape = shape,
                    buttons = rememberFloatButtons(viewModel),
                ).pointerInput(roomX, roomY) {
                    detectDragGestures { change, by ->
                        change.consume()
                        val from = at ?: Offset(roomX, roomY)
                        at = Offset((from.x + by.x).coerceIn(0f, roomX), (from.y + by.y).coerceIn(0f, roomY))
                    }
                }.pointerInput(Unit) { detectTapGestures { onOpen() } },
        ) {
            Renderer(picture, Modifier.fillMaxSize()) { shape = it }
            val closeLabel = stringResource(R.string.close_floating_picture)
            IconButton(
                onClick = { viewModel.stopFloatingInApp() },
                modifier =
                    Modifier
                        .align(Alignment.TopEnd)
                        .padding(4.dp)
                        .size(32.dp)
                        .background(Color.Black.copy(alpha = 0.5f), CircleShape)
                        .semantics { contentDescription = closeLabel },
            ) {
                Text("✕", color = Color.White)
            }
        }
    }
}

// The whole LG, drawn by libwebrtc's renderer as on the page; [onShape] is
// told the picture's shape when it changes (the LG's resolution).
@Composable
private fun Renderer(
    picture: WebRtcPicture,
    modifier: Modifier,
    onShape: (Float) -> Unit,
) {
    SideEffect { picture.sink.view = View.WHOLE }
    AndroidView(
        factory = { context ->
            SurfaceViewRenderer(context).apply {
                init(
                    picture.eglBase.eglBaseContext,
                    object : RendererCommon.RendererEvents {
                        override fun onFirstFrameRendered() {}

                        override fun onFrameResolutionChanged(
                            width: Int,
                            height: Int,
                            rotation: Int,
                        ) {
                            if (width > 0 && height > 0) {
                                val now = width.toFloat() / height
                                post { onShape(now) }
                            }
                        }
                    },
                )
                setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FIT)
                setEnableHardwareScaler(false)
                // On top of the app's other pages, which are drawn in the
                // same window.
                setZOrderMediaOverlay(true)
                picture.sink.target = this
            }
        },
        modifier = modifier,
        onRelease = { renderer ->
            if (picture.sink.target === renderer) picture.sink.target = null
            renderer.release()
        },
    )
}
