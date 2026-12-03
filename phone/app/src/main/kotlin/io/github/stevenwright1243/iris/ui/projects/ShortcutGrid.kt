package io.github.stevenwright1243.iris.ui.projects

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.ShortcutKind
import io.github.stevenwright1243.iris.data.ShortcutState

// The shortcut grid at the bottom of the projects screen: five tiles to a
// row (two rows hold ten; the user's choice, 2026-12-03), each a program's own icon on a tile that's lit while it's on or
// running and dim while it's off, with a badge (a check, a question mark,
// an exclamation mark) and a word under its name, so the state reads
// without telling colours apart.

/** How many tiles to a row. */
private const val PER_ROW = 5

// The badge's green for on, the same in light and dark: the Autopilot
// desktop icon's check.
private val OnGreen = Color(0xFF2E9E4F)

@Composable
internal fun ShortcutGrid(
    tiles: List<ShortcutTile>,
    onTap: (shortcutId: String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // `chunked`: the tiles in rows of five; a short last row keeps each
        // tile the same width, with empty room after it.
        for (row in tiles.chunked(PER_ROW)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                for (tile in row) {
                    ShortcutTileView(tile, onTap, Modifier.weight(1f))
                }
                repeat(PER_ROW - row.size) { Box(Modifier.weight(1f)) }
            }
        }
    }
}

// One tile: its icon on a rounded square with its badge, then its name and
// state word.
@Composable
private fun ShortcutTileView(
    tile: ShortcutTile,
    onTap: (shortcutId: String) -> Unit,
    modifier: Modifier,
) {
    val colours = MaterialTheme.colorScheme
    val lit = tile.state == ShortcutState.On
    Column(
        modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(enabled = tile.canTap, role = Role.Button) { onTap(tile.id) }
            .padding(vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(60.dp), contentAlignment = Alignment.Center) {
            val square = RoundedCornerShape(16.dp)
            val tileLook =
                Modifier
                    .size(56.dp)
                    .clip(square)
                    .background(if (lit) colours.primaryContainer else colours.surfaceContainerHigh)
            Box(
                if (lit) tileLook.border(2.dp, colours.primary, square) else tileLook,
                contentAlignment = Alignment.Center,
            ) {
                TileIcon(tile, Modifier.size(40.dp).alpha(if (lit) 1f else 0.45f))
            }
            if (tile.state == ShortcutState.Busy) {
                CircularProgressIndicator(Modifier.size(60.dp), strokeWidth = 3.dp)
            }
            Badge(tile, Modifier.align(Alignment.BottomEnd).offset(x = 2.dp, y = 2.dp))
        }
        Text(
            tile.name,
            style = MaterialTheme.typography.labelMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
            // The tile's own width (about 70 dp at five to a row on the S24+).
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
        )
        Text(
            stateWord(tile),
            style = MaterialTheme.typography.labelSmall,
            color =
                if ((tile.failed && tile.kind == ShortcutKind.Action) || tile.warning != null) {
                    colours.error
                } else {
                    colours.onSurfaceVariant
                },
            maxLines = 1,
        )
    }
}

// The program's icon once fetched; until then (or with none), the first
// letter of its name.
@Composable
private fun TileIcon(
    tile: ShortcutTile,
    modifier: Modifier,
) {
    // Decoded once per icon, not on every redraw (`remember` keyed by it).
    val image =
        remember(tile.icon) {
            tile.icon?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }
        }
    if (image != null) {
        Image(image, contentDescription = null, modifier = modifier)
    } else {
        Box(modifier, contentAlignment = Alignment.Center) {
            Text(
                tile.name.take(1).uppercase(),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
            )
        }
    }
}

// The badge in the tile's corner: a green check while on, a question mark
// when it can't be told, an exclamation mark when the last tap didn't
// work; none otherwise.
@Composable
private fun Badge(
    tile: ShortcutTile,
    modifier: Modifier,
) {
    val colours = MaterialTheme.colorScheme
    val (glyph, background) =
        when {
            tile.state == ShortcutState.Busy -> return
            tile.failed || tile.warning != null -> "!" to colours.error
            tile.state == ShortcutState.On -> "✓" to OnGreen
            tile.state == ShortcutState.Unknown -> "?" to colours.outline
            else -> return
        }
    Box(
        modifier
            .size(20.dp)
            .clip(CircleShape)
            .background(background)
            .border(2.dp, colours.surface, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text(glyph, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
    }
}

// The word under a tile's name: what its state means for its kind. A switch
// or app says its state even after a tap that didn't work (the badge says
// that); an action, which has no state, says it didn't work.
@Composable
private fun stateWord(tile: ShortcutTile): String =
    stringResource(
        when {
            tile.state == ShortcutState.Busy -> R.string.shortcut_busy
            tile.warning != null -> R.string.shortcut_needs_you
            tile.kind == ShortcutKind.Action && tile.failed -> R.string.shortcut_didnt_work
            tile.state == ShortcutState.Unknown -> R.string.shortcut_unknown
            tile.kind == ShortcutKind.Action -> R.string.shortcut_ready
            tile.kind == ShortcutKind.App && tile.state == ShortcutState.On -> R.string.shortcut_running
            tile.kind == ShortcutKind.App -> R.string.shortcut_closed
            tile.state == ShortcutState.On -> R.string.shortcut_on
            else -> R.string.shortcut_off
        },
    )

/** Asks before closing an app: closing can lose what isn't saved in it. */
@Composable
internal fun CloseAppDialog(
    tile: ShortcutTile,
    onAnswer: (close: Boolean) -> Unit,
) {
    AlertDialog(
        onDismissRequest = { onAnswer(false) },
        title = { Text(stringResource(R.string.close_app_title, tile.name)) },
        text = { Text(stringResource(R.string.close_app_text)) },
        confirmButton = { TextButton(onClick = { onAnswer(true) }) { Text(stringResource(R.string.close)) } },
        dismissButton = { TextButton(onClick = { onAnswer(false) }) { Text(stringResource(R.string.cancel)) } },
    )
}
