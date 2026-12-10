package io.github.stevenwright1243.iris.dictation

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.InputMethod
import android.content.ClipData
import android.content.ClipboardManager
import android.os.Build
import android.view.KeyEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.inputmethod.EditorInfo
import androidx.annotation.RequiresApi
import io.github.stevenwright1243.iris.data.DictationText
import io.github.stevenwright1243.iris.data.PhoneLog
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

// How long an app has to show the text it was given, before it's looked for.
private const val LAND_MS = 300L

// And before Enter follows it.
private const val ENTER_MS = 150L

/**
 * Puts a dictation into the text field in use, in whatever app. Since
 * Android 13 an accessibility service can type into it as a keyboard does,
 * at the cursor, while the user's own keyboard stays; where Android gives
 * no way in, it's pasted.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
class FieldTyper(
    private val service: AccessibilityService,
) {
    /** Puts [dictated] in; false if the field wouldn't have it, when it's on the clipboard instead. */
    suspend fun put(dictated: DictationText): Boolean {
        val connection = service.inputMethod?.currentInputConnection
        val landed =
            try {
                when {
                    dictated.text.isEmpty() -> true
                    connection != null -> type(connection, dictated.text)
                    else -> paste(dictated.text)
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                // An app's field can go, or misbehave, at any moment: that
                // mustn't take Iris down with it.
                PhoneLog.say("dictation", "not put in: $failure")
                false
            }
        PhoneLog.say("dictation", "put in: connection ${connection != null}, landed $landed")
        if (!landed) {
            copy(dictated.text)
        } else if (dictated.pressEnter && connection != null) {
            delay(ENTER_MS)
            enter(connection)
        }
        return landed
    }

    private suspend fun type(
        connection: InputMethod.AccessibilityInputConnection,
        text: String,
    ): Boolean {
        val spaced = spacedAfter(beforeCursor(connection, 1), text)
        connection.commitText(spaced, 1, null)
        // Android doesn't say whether the app took it, so it's looked for.
        delay(LAND_MS)
        val now = beforeCursor(connection, spaced.length)
        PhoneLog.say("dictation", "typed ${spaced.length}, field says ${now?.length}")
        // An app that won't say what's in the field is taken at its word.
        return now == null || endsWithText(now, spaced)
    }

    // The last [length] characters before the cursor, or null if the app
    // won't say. Off the main thread, as it waits on the app.
    private suspend fun beforeCursor(
        connection: InputMethod.AccessibilityInputConnection,
        length: Int,
    ): CharSequence? =
        withContext(Dispatchers.IO) {
            connection.getSurroundingText(length, 0, 0)?.let {
                // (An app can give a cursor that's not in its text.)
                it.text.subSequence(0, it.selectionStart.coerceIn(0, it.text.length))
            }
        }

    private fun paste(text: String): Boolean {
        val field = service.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: return false
        if (!field.isEditable || field.isPassword) return false
        copy(text)
        return field.performAction(AccessibilityNodeInfo.ACTION_PASTE)
    }

    private fun copy(text: String) =
        service
            .getSystemService(ClipboardManager::class.java)
            .setPrimaryClip(ClipData.newPlainText("Dictation", text))

    // What the keyboard's Enter would do: the field's own action (Send,
    // Search), or a new line where it has none.
    private fun enter(connection: InputMethod.AccessibilityInputConnection) {
        val options = service.inputMethod?.currentInputEditorInfo?.imeOptions ?: 0
        val action = options and EditorInfo.IME_MASK_ACTION
        val hasAction =
            options and EditorInfo.IME_FLAG_NO_ENTER_ACTION == 0 &&
                action != EditorInfo.IME_ACTION_NONE &&
                action != EditorInfo.IME_ACTION_UNSPECIFIED
        if (hasAction) {
            connection.performEditorAction(action)
        } else {
            connection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER))
            connection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ENTER))
        }
    }
}
