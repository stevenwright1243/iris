package io.github.stevenwright1243.iris.data

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.core.net.toUri

/** Artemis's package on the phone (the release build of its "nonRoot_game" flavour). */
const val ARTEMIS_PACKAGE = "com.limelight.noir"

// Opens Artemis straight into one of the host's apps. An interface (`fun
// interface`: one function, so a lambda can stand in for it) so the projects
// screen's state holder can be tested without a phone.
fun interface ArtemisLauncher {
    /** Opens Artemis on the host [hostUuid]'s app [appUuid]; false if Artemis isn't installed. */
    fun open(
        hostUuid: String,
        appUuid: String,
    ): Boolean
}

// The real one: fires Artemis's `art://launch` link, aimed at its package so no
// other app can answer it. Artemis resumes the session if that app is already
// streaming. Nothing is checked beforehand (that would need a package
// visibility entry): a missing Artemis shows as the system finding no app.
class AndroidArtemisLauncher(
    private val context: Context,
) : ArtemisLauncher {
    override fun open(
        hostUuid: String,
        appUuid: String,
    ): Boolean {
        val link =
            "art://launch"
                .toUri()
                .buildUpon()
                .appendQueryParameter("host_uuid", hostUuid)
                .appendQueryParameter("app_uuid", appUuid)
                .build()
        // `context` is the app's, not a screen's, so Artemis opens as a new
        // task of its own. `try` gives a value here: true once Artemis is
        // asked to open, false if no app answers (`_`: the error isn't used).
        val intent =
            Intent(Intent.ACTION_VIEW, link)
                .setPackage(ARTEMIS_PACKAGE)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }
}
