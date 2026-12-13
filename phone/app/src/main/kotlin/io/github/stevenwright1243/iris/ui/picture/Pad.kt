package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

// The app menus' button: shared by Discord's menu and VLC's panel (each had
// its own copy), so the two look the same.

private val SHAPE = RoundedCornerShape(10.dp)

/**
 * One of a menu's buttons, sharing the row by its [weight] (equally, by
 * default), filled while [lit], with an app's [logo] before its words if
 * given. [compact] is VLC's panel's: less padding round the words, which may
 * take two lines (its rows hold four buttons).
 */
@Composable
fun RowScope.Pad(
    words: String,
    lit: Boolean = false,
    enabled: Boolean = true,
    logo: AppMenu? = null,
    weight: Float = 1f,
    compact: Boolean = false,
    onClick: () -> Unit,
) {
    val colors = if (lit) ButtonDefaults.buttonColors() else ButtonDefaults.filledTonalButtonColors()
    Button(
        onClick = onClick,
        enabled = enabled,
        colors = colors,
        shape = SHAPE,
        contentPadding = if (compact) PaddingValues(4.dp) else ButtonDefaults.ContentPadding,
        modifier = Modifier.weight(weight).height(48.dp),
    ) {
        if (logo != null) {
            AppLogo(logo)
            Spacer(Modifier.width(8.dp))
        }
        Text(words, textAlign = TextAlign.Center, maxLines = if (compact) 2 else 1)
    }
}
