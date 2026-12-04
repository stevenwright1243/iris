package io.github.stevenwright1243.iris.ui.picture

import android.app.PictureInPictureParams
import android.os.Build
import android.util.Rational
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.annotation.RequiresApi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.toAndroidRectF
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.util.Consumer
import kotlin.math.roundToInt

// Leaving the app (the home gesture, another app) while the picture shows
// in theater (or in the in-app floating player; the user's ask, 2026-12-03)
// floats it in a small window, like YouTube's, playing on
// with its sound. Android's picture-in-picture: the window takes no taps
// (one shows Android's own buttons, including one to come back full size).
// Done as Android's Compose guide shows (developer.android.com/develop/ui/
// compose/system/picture-in-picture); the research note's 4.4 has the rest.

// The shapes Android allows a floating window: no wider than 2.39 to 1,
// no taller than 1 to 2.39. The LG at 5K2K is 2.37 to 1.
private const val WIDEST = 2.39f

/** Whether the activity shows as a floating window now. */
@Composable
fun rememberIsInPictureInPicture(): Boolean {
    val activity = LocalActivity.current as? ComponentActivity ?: return false
    var floating by remember { mutableStateOf(activity.isInPictureInPictureMode) }
    DisposableEffect(activity) {
        val listener = Consumer<PictureInPictureModeChangedInfo> { floating = it.isInPictureInPictureMode }
        activity.addOnPictureInPictureModeChangedListener(listener)
        onDispose { activity.removeOnPictureInPictureModeChangedListener(listener) }
    }
    return floating
}

// How the window floats: the picture's [shape] (width over height, kept to
// what Android allows), where it is in the window now ([bounds], for
// Android's animation from it), and on Android 12 and later whether
// leaving the app floats it ([floats]).
@RequiresApi(Build.VERSION_CODES.O)
private fun floatingParams(
    shape: Float,
    bounds: Rect?,
    floats: Boolean,
): PictureInPictureParams {
    val wide = shape.coerceIn(1 / WIDEST, WIDEST)
    val builder = PictureInPictureParams.Builder().setAspectRatio(Rational((wide * 1000).roundToInt(), 1000))
    if (bounds != null) {
        val hint = android.graphics.Rect()
        bounds.toAndroidRectF().roundOut(hint)
        builder.setSourceRectHint(hint)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        builder.setAutoEnterEnabled(floats).setSeamlessResizeEnabled(true)
    }
    return builder.build()
}

/**
 * Lets the picture float when the user leaves the app, while [enabled] (a
 * picture is showing); [shape] is its width over its height. Goes on the
 * picture's box: the floating window grows out of where it is on the page.
 * When the page goes, leaving the app no longer floats anything.
 */
@Composable
fun Modifier.floatsWhenLeft(
    enabled: Boolean,
    shape: Float,
): Modifier {
    val activity = LocalActivity.current as? ComponentActivity
    if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return this
    val enabledNow by rememberUpdatedState(enabled)
    val shapeNow by rememberUpdatedState(shape)
    var bounds by remember { mutableStateOf<Rect?>(null) }
    // This picture, as the one whose settings the window floats by: the
    // page's and the in-app floating player's can both be there for a
    // moment (as one hands over to the other), and only the latest to float
    // speaks for the window.
    val me = remember { Any() }

    DisposableEffect(activity) {
        // Before Android 12, it's floated when the user leaves
        // (`onUserLeaveHint`); later ones float it by themselves.
        val onLeave =
            Runnable {
                if (floatOwner === me && enabledNow && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                    activity.enterPictureInPictureMode(floatingParams(shapeNow, bounds, floats = true))
                }
            }
        activity.addOnUserLeaveHintListener(onLeave)
        onDispose {
            activity.removeOnUserLeaveHintListener(onLeave)
            // Off when it goes, unless another picture floats now.
            if (floatOwner === me) {
                floatOwner = null
                activity.setPictureInPictureParams(floatingParams(shapeNow, null, floats = false))
            }
        }
    }
    // Kept up to date as the picture starts and stops or changes shape.
    DisposableEffect(enabled, shape) {
        if (enabled) floatOwner = me
        if (floatOwner === me) activity.setPictureInPictureParams(floatingParams(shape, bounds, enabled))
        onDispose {}
    }
    // `this.`: added to the modifiers it was called on.
    return this.onGloballyPositioned { coordinates ->
        val now = coordinates.boundsInWindow()
        if (now != bounds) {
            bounds = now
            if (floatOwner === me) activity.setPictureInPictureParams(floatingParams(shapeNow, now, enabledNow))
        }
    }
}

// The picture whose settings the floating window follows now (above).
private var floatOwner: Any? = null
