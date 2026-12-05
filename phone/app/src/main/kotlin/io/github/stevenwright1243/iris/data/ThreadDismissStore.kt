package io.github.stevenwright1243.iris.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringSetPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update

// The threads swiped away from T3 Code's row on the main screen, so they
// stay away when the app starts again. Kept on the phone: it's how this
// phone's list looks, not anything of T3 Code's. Each is kept by a key the
// projects screen makes (a thread's id and what it's doing, or a piece of
// news's id), so a thread that does something new comes back.
interface ThreadDismissStore {
    /** The keys of the threads swiped away. */
    val dismissed: Flow<Set<String>>

    suspend fun dismiss(key: String)

    /** Forgets every key but [keys]: those of threads that are gone have no use. */
    suspend fun keepOnly(keys: Set<String>)
}

class DataStoreThreadDismissStore(
    context: Context,
) : ThreadDismissStore {
    private val store = context.settings
    private val key = stringSetPreferencesKey("threadsDismissed")

    // `?:` gives the right-hand side when nothing's been saved yet.
    override val dismissed: Flow<Set<String>> = store.data.map { it[key] ?: emptySet() }

    // `edit` reads and writes in one step, so a swipe and a tidy-up at the
    // same moment can't undo each other.
    override suspend fun dismiss(key: String) {
        store.edit { it[this.key] = (it[this.key] ?: emptySet()) + key }
    }

    override suspend fun keepOnly(keys: Set<String>) {
        store.edit { saved ->
            val kept = (saved[key] ?: emptySet()) intersect keys
            if (kept != saved[key]) saved[key] = kept
        }
    }
}

/** Kept in memory only, gone with the app: for tests and previews. */
class MemoryThreadDismissStore : ThreadDismissStore {
    private val keys = MutableStateFlow(emptySet<String>())
    override val dismissed: Flow<Set<String>> = keys

    override suspend fun dismiss(key: String) = keys.update { it + key }

    override suspend fun keepOnly(keys: Set<String>) = this.keys.update { it intersect keys }
}
