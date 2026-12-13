package io.github.stevenwright1243.iris.dictation

import android.content.Context
import android.media.AudioManager
import android.view.KeyEvent
import io.github.stevenwright1243.iris.data.PhoneLog

/**
 * Pauses what the phone is playing while the user dictates, and plays it
 * again after (the user's ask, 2026-12-12). By the media keys, as a
 * headset's button does: Android 17 ignores audio focus and volume changes
 * from an app with no screen of its own showing, as Iris's dictation (in its
 * accessibility service) has none, but not the keys. Main thread only.
 */
class MediaPause(
    context: Context,
) {
    private val audio = context.getSystemService(AudioManager::class.java)

    /** Whether it has paused something, to play again. (`@Volatile`: the mic reads it on another thread.) */
    @Volatile
    var paused = false
        private set

    /** Pauses whatever is playing; nothing if nothing is. */
    fun pause() {
        if (paused || !audio.isMusicActive) return
        press(KeyEvent.KEYCODE_MEDIA_PAUSE)
        paused = true
        PhoneLog.say("dictation", "paused what was playing")
    }

    /** Plays again what [pause] paused. */
    fun resume() {
        if (!paused) return
        paused = false
        press(KeyEvent.KEYCODE_MEDIA_PLAY)
        PhoneLog.say("dictation", "playing again")
    }

    private fun press(key: Int) {
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, key))
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, key))
    }
}
