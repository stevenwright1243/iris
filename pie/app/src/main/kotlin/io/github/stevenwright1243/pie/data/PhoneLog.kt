package io.github.stevenwright1243.pie.data

import android.util.Log

/**
 * Where any part of the app says what it saw: `PhoneLog.say("dictation", "...")`.
 * (Iris sends these to the PC; Pie has no PC, so they go to Android's log,
 * which `adb logcat -s` can filter by the `Pie/<tag>` name.)
 */
object PhoneLog {
    fun say(
        tag: String,
        text: String,
    ) {
        Log.i("Pie/$tag", text)
    }
}
