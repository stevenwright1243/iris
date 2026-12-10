package io.github.stevenwright1243.iris.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

/**
 * Where the dictation button floats: at the screen's left edge or its right,
 * and how far above the keyboard. To start, at the right, above a chat's
 * message box and its Send.
 */
data class BubblePlace(
    val left: Boolean = false,
    val aboveDp: Int = 76,
)

// Dictation's own settings, kept on the phone: whether the button shows (off
// until the user turns it on, as it needs the mic), and where; and whether
// the mic leaves out what the phone's playing.
interface DictationSettingStore {
    val on: Flow<Boolean>

    val place: Flow<BubblePlace>

    val ignorePlaying: Flow<Boolean>

    suspend fun save(on: Boolean)

    suspend fun saveIgnorePlaying(ignore: Boolean)

    suspend fun savePlace(place: BubblePlace)
}

class DataStoreDictationSettingStore(
    context: Context,
) : DictationSettingStore {
    private val store = context.settings
    private val onKey = booleanPreferencesKey("dictation")
    private val leftKey = booleanPreferencesKey("dictationLeft")
    private val aboveKey = intPreferencesKey("dictationAboveDp")
    private val ignorePlayingKey = booleanPreferencesKey("dictationIgnorePlaying")

    // `distinctUntilChanged`: the file holds other settings too, and a
    // change to one of those isn't news here.
    override val on: Flow<Boolean> = store.data.map { it[onKey] ?: false }.distinctUntilChanged()

    override val place: Flow<BubblePlace> =
        store.data
            .map {
                val usual = BubblePlace()
                BubblePlace(it[leftKey] ?: usual.left, it[aboveKey] ?: usual.aboveDp)
            }.distinctUntilChanged()

    override val ignorePlaying: Flow<Boolean> =
        store.data.map { it[ignorePlayingKey] ?: true }.distinctUntilChanged()

    override suspend fun save(on: Boolean) {
        store.edit { it[onKey] = on }
    }

    override suspend fun saveIgnorePlaying(ignore: Boolean) {
        store.edit { it[ignorePlayingKey] = ignore }
    }

    override suspend fun savePlace(place: BubblePlace) {
        store.edit {
            it[leftKey] = place.left
            it[aboveKey] = place.aboveDp
        }
    }
}
