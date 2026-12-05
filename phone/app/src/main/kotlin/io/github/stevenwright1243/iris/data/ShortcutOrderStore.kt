package io.github.stevenwright1243.iris.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map

// The order the user has put the shortcut grid's tiles in (held and dragged
// on the main screen), so it stays when the app starts again. Kept on the
// phone: it's how this phone's grid looks, not anything of the PC's. Tiles
// not in it (a shortcut added on the PC since) come after, in the PC's order.
interface ShortcutOrderStore {
    /** The shortcuts' ids, in the order the user put them; empty until moved. */
    val order: Flow<List<String>>

    suspend fun save(ids: List<String>)
}

class DataStoreShortcutOrderStore(
    context: Context,
) : ShortcutOrderStore {
    private val store = context.settings
    private val key = stringPreferencesKey("shortcutOrder")

    // One line per id (an id is a short word, never a line break).
    override val order: Flow<List<String>> =
        store.data.map { saved -> saved[key]?.split('\n')?.filter { it.isNotEmpty() } ?: emptyList() }

    override suspend fun save(ids: List<String>) {
        store.edit { it[key] = ids.joinToString("\n") }
    }
}

/** Kept in memory only, gone with the app: for tests and previews. */
class MemoryShortcutOrderStore : ShortcutOrderStore {
    private val ids = MutableStateFlow(emptyList<String>())
    override val order: Flow<List<String>> = ids

    override suspend fun save(ids: List<String>) {
        this.ids.value = ids
    }
}

/**
 * This list in the order [ids] gives, by each item's [id]: those named
 * first, in that order, then the rest as they were (`sortedBy` keeps the
 * order of items that tie).
 */
fun <T> List<T>.inOrder(
    ids: List<String>,
    id: (T) -> String,
): List<T> {
    val rank = ids.withIndex().associate { (index, each) -> each to index }
    return sortedBy { rank[id(it)] ?: Int.MAX_VALUE }
}
