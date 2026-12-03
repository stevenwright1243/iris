package io.github.stevenwright1243.iris.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

// Whether the user wants a notification when a shortcut warns (Voice: the
// phone's AudioRelay disconnected a while), which means Iris keeps watching
// in the background while such a switch is on. Kept on the phone: it's
// about this phone's notifications. Off until the user turns it on.
interface WarningSettingStore {
    val enabled: Flow<Boolean>

    suspend fun save(enabled: Boolean)
}

class DataStoreWarningSettingStore(
    context: Context,
) : WarningSettingStore {
    private val store = context.settings
    private val key = booleanPreferencesKey("warnInNotification")

    override val enabled: Flow<Boolean> = store.data.map { it[key] ?: false }

    override suspend fun save(enabled: Boolean) {
        store.edit { it[key] = enabled }
    }
}
