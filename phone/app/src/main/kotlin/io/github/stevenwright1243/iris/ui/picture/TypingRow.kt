package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.PictureKeyName

/**
 * The typing row: a box that types into the program with keyboard focus on
 * the PC, with Backspace and Enter beside it (which also puts the phone's
 * keyboard away). [text] is the box's text since
 * the last tap or Enter (the page starts it afresh then, so the keyboard's
 * corrections never reach back into old text); each change goes to
 * [onTyped] as what to send, and the new text to [onTextChange]. [trailing]
 * comes after Enter (the app button), the box narrowing to make room.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TypingRow(
    text: String,
    onTextChange: (String) -> Unit,
    onTyped: (TypingChange) -> Unit,
    onKey: (PictureKeyName) -> Unit,
    modifier: Modifier = Modifier,
    trailing: @Composable () -> Unit = {},
) {
    val enter = {
        onKey(PictureKeyName.Enter)
        onTextChange("")
    }
    // Putting the keyboard away (Back, or its own button) lets go of the box
    // too, so it doesn't sit there focused with no keyboard; a tap on it
    // brings the keyboard back. (`isImeVisible`: whether the keyboard shows,
    // from the window's insets; its API is still marked experimental.)
    val focusManager = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val keyboardUp = WindowInsets.isImeVisible
    var keyboardWasUp by remember { mutableStateOf(false) }
    LaunchedEffect(keyboardUp) {
        if (keyboardWasUp && !keyboardUp) focusManager.clearFocus()
        keyboardWasUp = keyboardUp
    }
    Row(
        modifier,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        OutlinedTextField(
            value = text,
            onValueChange = { now ->
                onTyped(typingChange(text, now))
                onTextChange(now)
            },
            modifier =
                Modifier.weight(1f).onPreviewKeyEvent { event ->
                    // With the box empty, a Backspace changes nothing in it,
                    // so it's sent from the key itself (when the keyboard
                    // sends one: most do for an empty box).
                    val emptyBackspace = event.key == Key.Backspace && text.isEmpty()
                    if (emptyBackspace && event.type == KeyEventType.KeyDown) onKey(PictureKeyName.Backspace)
                    emptyBackspace
                },
            placeholder = { Text(stringResource(R.string.picture_type_here)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
            // The keyboard's own Enter (shown as Send) presses Enter on the PC.
            keyboardActions = KeyboardActions(onSend = { enter() }),
        )
        // The buttons don't take focus from the box, so the keyboard stays up.
        FilledTonalIconButton(
            onClick = {
                onKey(PictureKeyName.Backspace)
                // The box loses its last character too, so it matches the PC.
                if (text.isNotEmpty()) onTextChange(text.substring(0, text.offsetByCodePoints(text.length, -1)))
            },
            modifier = Modifier.focusProperties { canFocus = false },
        ) {
            Icon(painterResource(R.drawable.ic_backspace), stringResource(R.string.picture_backspace))
        }
        // Enter here puts the keyboard away too (the user's ask, 2026-12-12),
        // letting go of the box; the keyboard's own Send leaves it up.
        FilledTonalIconButton(
            onClick = {
                enter()
                keyboard?.hide()
                focusManager.clearFocus()
            },
            modifier = Modifier.focusProperties { canFocus = false },
        ) {
            Icon(painterResource(R.drawable.ic_keyboard_return), stringResource(R.string.picture_enter))
        }
        trailing()
    }
}
