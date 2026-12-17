package io.github.stevenwright1243.iris.ui.projects

import android.content.Context
import android.content.Intent
import android.provider.Browser
import androidx.core.net.toUri

// T3 Code's Android app, and its own link to its new-thread screen ("Choose
// project"). Its web links open in it only under /threads/, so its start
// page, https://app.t3.codes/, opened Chrome instead (the user's report,
// 2026-12-12); `t3code://new` is the path T3 Code's app gives that screen
// (apps/mobile/src/Stack.tsx in T3 Code's source).
internal const val T3_APP = "com.t3tools.t3code"
private const val T3_APP_NEW = "t3code://new"

// T3 Code's start page, for a phone without its app.
private const val T3_START = "https://app.t3.codes/"

/**
 * What begins a new T3 Code thread, for the plus on T3's row and the
 * watching notification's New thread button: T3 Code's app on its
 * new-thread screen, or, without the app, its start page in the browser.
 * (Iris sees T3 Code's app because it looks for every app with a start
 * screen: the manifest's `<queries>`.)
 */
fun newT3ThreadIntent(context: Context): Intent {
    val app =
        Intent(Intent.ACTION_VIEW, T3_APP_NEW.toUri())
            .setPackage(T3_APP)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (app.resolveActivity(context.packageManager) != null) return app
    return Intent(Intent.ACTION_VIEW, T3_START.toUri())
        .addCategory(Intent.CATEGORY_BROWSABLE)
        .putExtra(Browser.EXTRA_CREATE_NEW_TAB, true)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}
