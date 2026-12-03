package io.github.stevenwright1243.iris.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

// The phone app's own settings, kept by Jetpack DataStore in the app's
// private storage (a file that survives app updates): the PC's Tailscale
// name, and (FoldStore.kt) whether the Add project screen's found list is
// folded.

// One DataStore per file for the whole app: `by preferencesDataStore` makes
// it once and hands back the same one every time. `internal`: the other
// stores in this module use the same file.
internal val Context.settings: DataStore<Preferences> by preferencesDataStore(name = "settings")

interface PcAddressStore {
    /** The PC's address (its Tailscale name, e.g. `hyte.tailnet.ts.net`), or null. */
    val address: Flow<String?>

    suspend fun save(address: String)
}

class DataStorePcAddressStore(
    context: Context,
) : PcAddressStore {
    private val store = context.settings
    private val key = stringPreferencesKey("pcAddress")

    override val address: Flow<String?> = store.data.map { it[key] }

    override suspend fun save(address: String) {
        store.edit { it[key] = address.trim() }
    }
}
