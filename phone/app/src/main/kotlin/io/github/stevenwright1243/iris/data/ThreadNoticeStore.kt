package io.github.stevenwright1243.iris.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringSetPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

// What the phone keeps about thread news notifications: whether they're
// silent (no sound or vibration), and which pieces of news the user has
// been told already, so each is told once even if Android stops the
// background watch and it starts again. Kept on the phone: it's about this
// phone's notifications. (Whether the thread watch is on is the PC app's
// setting.)
interface ThreadNoticeStore {
    /** Whether thread news comes silently; false until the user turns it on. */
    val silent: Flow<Boolean>

    suspend fun saveSilent(silent: Boolean)

    /** The ids of the thread news told so far. */
    val told: Flow<Set<String>>

    suspend fun saveTold(told: Set<String>)
}

class DataStoreThreadNoticeStore(
    context: Context,
) : ThreadNoticeStore {
    private val store = context.settings
    private val silentKey = booleanPreferencesKey("threadNewsSilent")
    private val toldKey = stringSetPreferencesKey("threadNewsTold")

    // `?:` gives the right-hand side when nothing's been saved yet.
    override val silent: Flow<Boolean> = store.data.map { it[silentKey] ?: false }

    override suspend fun saveSilent(silent: Boolean) {
        store.edit { it[silentKey] = silent }
    }

    override val told: Flow<Set<String>> = store.data.map { it[toldKey] ?: emptySet() }

    override suspend fun saveTold(told: Set<String>) {
        store.edit { it[toldKey] = told }
    }
}
