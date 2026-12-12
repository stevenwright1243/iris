package io.github.stevenwright1243.pie.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

// Pie's own settings file (`pie-settings`), made once per app by this
// property: `by preferencesDataStore` is a delegate, so every `context.settings`
// gets the same one.
internal val Context.settings: DataStore<Preferences> by preferencesDataStore(name = "pie-settings")

/**
 * Where the dictation button floats: at the screen's left edge or its right,
 * and how far above the keyboard. To start, at the right, above a chat's
 * message box and its Send.
 */
data class BubblePlace(
    val left: Boolean = false,
    val aboveDp: Int = 76,
)

/** Which speech model does the listening: the small one is quicker, the full one better in noise. */
enum class SpeechModel {
    Nano,

    // Nano's 8-bit file: bigger, but on Arm processors maybe faster
    // (transcribe.cpp's own measurements); the speed test tells.
    NanoQ8,
    Full,
}

// Dictation's own settings, kept on the phone: whether the button shows (off
// until the user turns it on, as it needs the mic), and where; whether the
// mic leaves out what the phone's playing; and, which in Iris live on the
// PC, the user's words to get right, the style, and the speech model.
interface DictationSettingStore {
    val on: Flow<Boolean>

    val place: Flow<BubblePlace>

    val ignorePlaying: Flow<Boolean>

    /** The user's own words, as they write them, one each. */
    val words: Flow<List<String>>

    val style: Flow<DictationStyle>

    val model: Flow<SpeechModel>

    suspend fun save(on: Boolean)

    suspend fun saveIgnorePlaying(ignore: Boolean)

    suspend fun savePlace(place: BubblePlace)

    suspend fun saveWords(words: List<String>)

    suspend fun saveStyle(style: DictationStyle)

    suspend fun saveModel(model: SpeechModel)
}

/** The words as typed (one a line) to a list: trimmed, blank lines and repeats left out. */
fun wordsFromLines(lines: String): List<String> =
    lines
        .lines()
        .map { it.trim() }
        .filter { it.isNotEmpty() }
        .distinct()

class DataStoreDictationSettingStore(
    context: Context,
) : DictationSettingStore {
    private val store = context.settings
    private val onKey = booleanPreferencesKey("dictation")
    private val leftKey = booleanPreferencesKey("dictationLeft")
    private val aboveKey = intPreferencesKey("dictationAboveDp")
    private val ignorePlayingKey = booleanPreferencesKey("dictationIgnorePlaying")
    private val wordsKey = stringPreferencesKey("dictationWords")
    private val styleKey = stringPreferencesKey("dictationStyle")
    private val modelKey = stringPreferencesKey("speechModel")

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

    // Saved as one text, a word a line.
    override val words: Flow<List<String>> =
        store.data.map { wordsFromLines(it[wordsKey] ?: "") }.distinctUntilChanged()

    // A name saved by another version that isn't known here falls back to
    // the usual one (`firstOrNull`: null when nothing matches).
    override val style: Flow<DictationStyle> =
        store.data
            .map { saved ->
                DictationStyle.entries.firstOrNull { it.name == saved[styleKey] } ?: DictationStyle.Formal
            }.distinctUntilChanged()

    override val model: Flow<SpeechModel> =
        store.data
            .map { saved ->
                SpeechModel.entries.firstOrNull { it.name == saved[modelKey] } ?: SpeechModel.Nano
            }.distinctUntilChanged()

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

    override suspend fun saveWords(words: List<String>) {
        store.edit { it[wordsKey] = words.joinToString("\n") }
    }

    override suspend fun saveStyle(style: DictationStyle) {
        store.edit { it[styleKey] = style.name }
    }

    override suspend fun saveModel(model: SpeechModel) {
        store.edit { it[modelKey] = model.name }
    }
}
