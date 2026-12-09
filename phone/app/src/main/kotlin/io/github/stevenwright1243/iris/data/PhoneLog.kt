package io.github.stevenwright1243.iris.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

// The phone's diagnostics: what the app sees, sent to the PC app
// (`POST /phone-log`), which writes it to phone-log.txt in its data folder,
// so an agent working on the phone app can read what happened here without
// the user recording the screen (the retro of 2026-12-09). Only while the
// user's "Send diagnostics to the PC" (Settings) is on.

/**
 * Where any part of the app says what it saw: `PhoneLog.say("cover", "...")`.
 * Costs nothing while diagnostics are off; while on, lines wait here until
 * the sender ([sendPhoneLog]) takes them, a second's worth at a time.
 */
object PhoneLog {
    // At most this many lines wait; past it, new ones are dropped.
    private const val MOST_WAITING = 500

    // At most this many go in one message (the PC app's own limit is 200).
    internal const val MOST_SENT = 200

    @Volatile
    internal var on = false

    private val waiting = ArrayList<PhoneLogLine>()

    private val clock =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }

    fun say(
        tag: String,
        text: String,
    ) {
        if (!on) return
        // Inside the lock: SimpleDateFormat can't be used by two threads at once.
        synchronized(waiting) {
            if (waiting.size < MOST_WAITING) waiting += PhoneLogLine(clock.format(Date()), tag, text)
        }
    }

    /** The lines waiting, up to [MOST_SENT], taken out. */
    internal fun take(): List<PhoneLogLine> =
        synchronized(waiting) {
            val taken = waiting.take(MOST_SENT)
            repeat(taken.size) { waiting.removeAt(0) }
            taken
        }

    internal fun clear() = synchronized(waiting) { waiting.clear() }
}

/** How the phone log reaches the PC app. */
interface PhoneLogTransport {
    /** `POST /phone-log` with [body]. Throws if the PC can't be reached. */
    suspend fun postPhoneLog(
        host: String,
        body: String,
    )
}

/** Whether the user sends diagnostics to the PC (Settings). Off until turned on. */
interface DiagnosticsSettingStore {
    val enabled: Flow<Boolean>

    suspend fun save(enabled: Boolean)
}

class DataStoreDiagnosticsSettingStore(
    context: Context,
) : DiagnosticsSettingStore {
    private val store = context.settings
    private val key = booleanPreferencesKey("sendDiagnostics")

    override val enabled: Flow<Boolean> = store.data.map { it[key] ?: false }

    override suspend fun save(enabled: Boolean) {
        store.edit { it[key] = enabled }
    }
}

/**
 * Sends [PhoneLog]'s lines to the PC every [everyMs] while diagnostics are
 * on and a PC address is saved; runs until cancelled. Lines the PC doesn't
 * take (out of reach) are dropped: they're only diagnostics.
 */
suspend fun sendPhoneLog(
    enabled: Flow<Boolean>,
    address: Flow<String?>,
    transport: PhoneLogTransport,
    everyMs: Long = 1000,
) {
    combine(enabled, address) { on, saved -> if (on && !saved.isNullOrBlank()) withPort(saved) else null }
        .collectLatest { host ->
            PhoneLog.on = host != null
            PhoneLog.clear()
            if (host == null) return@collectLatest
            PhoneLog.say("log", "diagnostics on")
            while (true) {
                delay(everyMs)
                val lines = PhoneLog.take()
                if (lines.isNotEmpty()) runCatching { transport.postPhoneLog(host, encodePhoneLog(lines)) }
            }
        }
}
