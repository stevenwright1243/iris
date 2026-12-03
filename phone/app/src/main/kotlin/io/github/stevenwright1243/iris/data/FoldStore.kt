package io.github.stevenwright1243.iris.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

// Whether the Add project screen's list of found folders is folded away, so
// it opens as the user last left it. Kept on the phone: it's how this
// screen looks, not a setting of the PC app's.
interface FoldStore {
    /** Whether the found list is folded (false until it's first folded). */
    val folded: Flow<Boolean>

    suspend fun save(folded: Boolean)
}

class DataStoreFoldStore(
    context: Context,
) : FoldStore {
    private val store = context.settings
    private val key = booleanPreferencesKey("foundListFolded")

    // `?: false`: false when nothing's been saved yet.
    override val folded: Flow<Boolean> = store.data.map { it[key] ?: false }

    override suspend fun save(folded: Boolean) {
        store.edit { it[key] = folded }
    }
}
