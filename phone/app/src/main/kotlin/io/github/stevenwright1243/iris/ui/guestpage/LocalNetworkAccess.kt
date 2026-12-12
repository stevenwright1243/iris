package io.github.stevenwright1243.iris.ui.guestpage

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import androidx.lifecycle.compose.LifecycleResumeEffect

// Android 17's local network permission (ACCESS_LOCAL_NETWORK, in the
// "Nearby devices" group). From Android 17, an app that targets it (Iris
// does) can't reach devices on the phone's own Wi-Fi without it, and a
// WebView inside the app has the app's answer. Mobile novels' page sends its
// picture by WebRTC, which tries the PC's Wi-Fi address as well as its
// Tailscale one; refused the Wi-Fi one, it got no picture at all on Wi-Fi
// (on 5G it did, and in Chrome, which has the permission; 2026-12-12).
//
// Written out: `Manifest.permission.ACCESS_LOCAL_NETWORK` is new in Android
// 17, and Iris runs on older phones too.
private const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"

/** Where Iris's local network permission stands. */
enum class LocalNetwork {
    /** Allowed (or before Android 17, which doesn't ask). */
    Allowed,

    /** Android's question is showing. */
    Asking,

    /** The user said no. */
    Refused,
}

/** The permission as the guest page sees it, and [ask], to ask again. */
class LocalNetworkAccess(
    val state: LocalNetwork,
    val ask: () -> Unit,
)

/**
 * The real permission: asks for it straight away if Iris hasn't got it, and
 * notices when it's allowed later in Iris's settings.
 */
@Composable
fun rememberLocalNetworkAccess(): LocalNetworkAccess {
    val context = LocalContext.current
    val activity = LocalActivity.current
    var state by remember { mutableStateOf(if (isAllowed(context)) LocalNetwork.Allowed else LocalNetwork.Asking) }
    val request =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
            state = if (allowed) LocalNetwork.Allowed else LocalNetwork.Refused
        }
    LaunchedEffect(Unit) {
        if (state == LocalNetwork.Asking) request.launch(LOCAL_NETWORK)
    }
    // Back from Iris's settings (or anywhere), allowed there.
    LifecycleResumeEffect(Unit) {
        if (state == LocalNetwork.Refused && isAllowed(context)) state = LocalNetwork.Allowed
        onPauseOrDispose {}
    }
    return LocalNetworkAccess(state) {
        // Android asks again only while it'd show its "why" (after one no);
        // after that, only Iris's settings can allow it.
        if (activity != null && ActivityCompat.shouldShowRequestPermissionRationale(activity, LOCAL_NETWORK)) {
            state = LocalNetwork.Asking
            request.launch(LOCAL_NETWORK)
        } else {
            val settings =
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:${context.packageName}".toUri())
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(settings)
        }
    }
}

private fun isAllowed(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.CINNAMON_BUN ||
        ContextCompat.checkSelfPermission(context, LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED
