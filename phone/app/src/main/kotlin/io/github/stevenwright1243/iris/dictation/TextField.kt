package io.github.stevenwright1243.iris.dictation

import android.text.InputType

// What dictation makes of the text field in use (pure logic): whether to
// offer to speak into it, and how the text joins what's there.

/**
 * Whether a field of this kind (Android's `EditorInfo.inputType`) is no
 * place to dictate: a password, or a number, phone number or date. A field
 * that doesn't say (0) is fine: terminals and games don't.
 */
fun notForDictation(inputType: Int): Boolean {
    val variation = inputType and InputType.TYPE_MASK_VARIATION
    return when (inputType and InputType.TYPE_MASK_CLASS) {
        InputType.TYPE_CLASS_TEXT -> {
            variation == InputType.TYPE_TEXT_VARIATION_PASSWORD ||
                variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD ||
                variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
        }

        InputType.TYPE_CLASS_NUMBER, InputType.TYPE_CLASS_PHONE, InputType.TYPE_CLASS_DATETIME -> {
            true
        }

        else -> {
            false
        }
    }
}

/**
 * [text] as it goes in after [before] (the last of what's before the cursor;
 * blank or null when nothing is): with a space first, unless there's one, a
 * new line or an opening bracket or quote there.
 */
fun spacedAfter(
    before: CharSequence?,
    text: String,
): String {
    val last = before?.lastOrNull() ?: return text
    val joins = last.isWhitespace() || last in "([{\"“‘/@#" || text.startsWith("\n")
    return if (joins) text else " $text"
}

/**
 * Whether [field] (what's before the cursor now) ends with [text], spaces
 * and new lines aside (a one-line field drops those).
 */
fun endsWithText(
    field: CharSequence,
    text: String,
): Boolean = field.filterNot { it.isWhitespace() }.endsWith(text.filterNot { it.isWhitespace() })
