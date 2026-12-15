package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.ViewConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp

// How long a hold takes (the user's choice, 2026-12-10), and how much of it
// passes before it shows, so a tap doesn't flash.
private const val HOLD_MS = 1000
private const val SHOWS_AFTER_MS = 300

/**
 * A media button with a second use: a tap does [onClick] ([label]); held
 * down for a second it does [onHold] ([holdLabel]) instead, with a buzz,
 * the button filling from the left meanwhile. Let go before then, it's a tap.
 * Filled, as [IconKey] is, while [lit].
 */
@Composable
fun HoldKey(
    icon: ImageVector,
    label: String,
    holdLabel: String,
    modifier: Modifier = Modifier,
    lit: Boolean = false,
    onHold: () -> Unit,
    onClick: () -> Unit,
) {
    Holdable(KEY_SHAPE, lit, holdLabel, onHold, onClick, modifier.height(KEY_HEIGHT)) { front ->
        Icon(icon, label, tint = front)
    }
}

/**
 * A square button of the zoom pad with a second use, as [HoldKey]: a tap
 * does [onClick] ([label]), a second's hold [onHold] ([holdLabel]). Lit
 * while [lit], with a dot under its icon so it doesn't show by colour alone,
 * and [litWords] for screen readers.
 */
@Composable
fun RowScope.PadHoldButton(
    icon: ImageVector,
    label: String,
    holdLabel: String,
    lit: Boolean,
    litWords: String,
    onHold: () -> Unit,
    onClick: () -> Unit,
) {
    Holdable(
        PAD_SHAPE,
        lit,
        holdLabel,
        onHold,
        onClick,
        Modifier.weight(1f).aspectRatio(1f).semantics { if (lit) stateDescription = litWords },
    ) { front ->
        Icon(icon, label, Modifier.size(28.dp), tint = front)
        if (lit) {
            Box(
                Modifier
                    .align(Alignment.BottomCenter)
                    .offset(y = (-6).dp)
                    .size(6.dp)
                    .background(front, CircleShape),
            )
        }
    }
}

// What HoldKey and PadHoldButton share: the button in [shape], a tap and a
// second's hold, and the hold filling it from the left. [content] is drawn
// in its middle, given the colour to draw in.
@Composable
private fun Holdable(
    shape: Shape,
    lit: Boolean,
    holdLabel: String,
    onHold: () -> Unit,
    onClick: () -> Unit,
    modifier: Modifier,
    content: @Composable BoxScope.(front: Color) -> Unit,
) {
    val presses = remember { MutableInteractionSource() }
    val pressed by presses.collectIsPressedAsState()
    // How much of the button is filled: gradually while it's held, and back
    // to nothing at once.
    val filled by animateFloatAsState(
        if (pressed) 1f else 0f,
        if (pressed) tween(HOLD_MS - SHOWS_AFTER_MS, SHOWS_AFTER_MS, LinearEasing) else snap(),
        label = "held",
    )
    // Android's long press, made a second for this button. (`by usual`:
    // everything else about touches stays as the phone has it.)
    val usual = LocalViewConfiguration.current
    val slow =
        remember(usual) {
            object : ViewConfiguration by usual {
                override val longPressTimeoutMillis get() = HOLD_MS.toLong()
            }
        }
    val colors = MaterialTheme.colorScheme
    // Lit, a filled button's colours (IconKey's), the hold filling in a paler shade.
    val back = if (lit) colors.primary else colors.secondaryContainer
    val front = if (lit) colors.onPrimary else colors.onSecondaryContainer
    val fill = if (lit) colors.onPrimary.copy(alpha = 0.3f) else colors.primary.copy(alpha = 0.6f)
    CompositionLocalProvider(LocalViewConfiguration provides slow) {
        Box(
            modifier
                .clip(shape)
                .background(back)
                .drawBehind { drawRect(fill, size = Size(size.width * filled, size.height)) }
                .combinedClickable(
                    interactionSource = presses,
                    indication = ripple(),
                    role = Role.Button,
                    onLongClickLabel = holdLabel,
                    onLongClick = onHold,
                    onClick = onClick,
                ),
            contentAlignment = Alignment.Center,
        ) {
            content(front)
        }
    }
}
