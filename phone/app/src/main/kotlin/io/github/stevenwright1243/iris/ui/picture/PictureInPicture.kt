package io.github.stevenwright1243.iris.ui.picture

import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Rational
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.annotation.DrawableRes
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
import androidx.core.content.ContextCompat
import androidx.core.util.Consumer
import kotlin.math.roundToInt

// Leaving the app (the home gesture, another app) while the picture shows
// in theater (or in the in-app floating player; the user's ask, 2026-12-03)
// floats it in a small window, like YouTube's, playing on
// with its sound. Android's picture-in-picture: the window takes no taps
// (one shows Android's own buttons, including one to come back full size,
// and Iris's own [FloatButton]s: the user's ask, 2026-12-12). Done as
// Android's Compose guide shows (developer.android.com/develop/ui/
// compose/system/picture-in-picture); the research note's 4.4 has the rest.
// A tap on one of Iris's buttons comes back as a broadcast to the app alone.

// The shapes Android allows a floating window: no wider than 2.39 to 1,
// no taller than 1 to 2.39. The LG at 5K2K is 2.37 to 1.
private const val WIDEST = 2.39f

// The broadcast a tap on one of Iris's buttons sends, and its extra naming which.
private const val TAPPED = "io.github.stevenwright1243.iris.FLOAT_BUTTON"
private const val WHICH = "which"

/**
 * One of Iris's own buttons in the floating window: its [id], its [icon],
 * its [title] (for screen readers), and what a tap on it does.
 */
class FloatButton(
    val id: String,
    @param:DrawableRes val icon: Int,
    val title: String,
    val onTap: () -> Unit,
)

// A [button] as Android's floating window takes it, the [at]th: its tap
// sends the app a broadcast naming it. (A pending intent per place, updated
// when the button there changes.)
@RequiresApi(Build.VERSION_CODES.O)
private fun remoteAction(
    context: Context,
    at: Int,
    button: FloatButton,
): RemoteAction {
    val intent = Intent(TAPPED).setPackage(context.packageName).putExtra(WHICH, button.id)
    val tap =
        PendingIntent.getBroadcast(
            context,
            at,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    val icon = Icon.createWithResource(context, button.icon).setTint(Color.WHITE)
    return RemoteAction(icon, button.title, button.title, tap)
}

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
// Android's animation from it), on Android 12 and later whether leaving the
// app floats it ([floats]), and Iris's [buttons] in it (as many as Android
// allows, the first ones).
@RequiresApi(Build.VERSION_CODES.O)
private fun floatingParams(
    activity: Activity,
    shape: Float,
    bounds: Rect?,
    floats: Boolean,
    buttons: List<FloatButton>,
): PictureInPictureParams {
    val wide = shape.coerceIn(1 / WIDEST, WIDEST)
    val builder =
        PictureInPictureParams
            .Builder()
            .setAspectRatio(Rational((wide * 1000).roundToInt(), 1000))
            .setActions(
                buttons.take(activity.maxNumPictureInPictureActions).mapIndexed {
                    at,
                    it,
                    ->
                    remoteAction(activity, at, it)
                },
            )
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
 * picture is showing); [shape] is its width over its height; [buttons] are
 * Iris's own in the floating window. Goes on the picture's box: the floating
 * window grows out of where it is on the page. When the page goes, leaving
 * the app no longer floats anything.
 */
@Composable
fun Modifier.floatsWhenLeft(
    enabled: Boolean,
    shape: Float,
    buttons: List<FloatButton> = emptyList(),
): Modifier {
    val activity = LocalActivity.current as? ComponentActivity
    if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return this
    val enabledNow by rememberUpdatedState(enabled)
    val shapeNow by rememberUpdatedState(shape)
    val buttonsNow by rememberUpdatedState(buttons)
    // What the window's buttons look like: Android's are set again only when it changes.
    val buttonsShown = buttons.joinToString { "${it.id}:${it.icon}:${it.title}" }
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
                    activity.enterPictureInPictureMode(
                        floatingParams(activity, shapeNow, bounds, floats = true, buttonsNow),
                    )
                }
            }
        activity.addOnUserLeaveHintListener(onLeave)
        // A tap on one of Iris's buttons in the window; only the floating
        // picture's own count (the page's and the in-app player's both listen).
        val taps =
            object : BroadcastReceiver() {
                override fun onReceive(
                    context: Context,
                    intent: Intent,
                ) {
                    if (floatOwner !== me) return
                    val which = intent.getStringExtra(WHICH)
                    buttonsNow.firstOrNull { it.id == which }?.onTap?.invoke()
                }
            }
        ContextCompat.registerReceiver(activity, taps, IntentFilter(TAPPED), ContextCompat.RECEIVER_NOT_EXPORTED)
        onDispose {
            activity.removeOnUserLeaveHintListener(onLeave)
            activity.unregisterReceiver(taps)
            // Off when it goes, unless another picture floats now.
            if (floatOwner === me) {
                floatOwner = null
                activity.setPictureInPictureParams(
                    floatingParams(activity, shapeNow, null, floats = false, emptyList()),
                )
            }
        }
    }
    // Kept up to date as the picture starts and stops, changes shape, or its
    // buttons change.
    DisposableEffect(enabled, shape, buttonsShown) {
        if (enabled) floatOwner = me
        if (floatOwner ===
            me
        ) {
            activity.setPictureInPictureParams(floatingParams(activity, shape, bounds, enabled, buttonsNow))
        }
        onDispose {}
    }
    // `this.`: added to the modifiers it was called on.
    return this.onGloballyPositioned { coordinates ->
        val now = coordinates.boundsInWindow()
        if (now != bounds) {
            bounds = now
            if (floatOwner === me) {
                activity.setPictureInPictureParams(floatingParams(activity, shapeNow, now, enabledNow, buttonsNow))
            }
        }
    }
}

// The picture whose settings the floating window follows now (above).
private var floatOwner: Any? = null
