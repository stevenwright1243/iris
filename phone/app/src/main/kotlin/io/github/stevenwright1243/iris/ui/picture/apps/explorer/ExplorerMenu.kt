package io.github.stevenwright1243.iris.ui.picture.apps.explorer

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.ModifierName
import io.github.stevenwright1243.iris.data.PictureModifiers
import io.github.stevenwright1243.iris.ui.picture.AppMenu
import io.github.stevenwright1243.iris.ui.picture.MenuTitle
import io.github.stevenwright1243.iris.ui.picture.ModifierKey

// File Explorer's menu on the app button (the user's ask, 2026-12-04): its
// folder shortcuts, and the folders of the videos last watched.

private val ROW_SHAPE = RoundedCornerShape(12.dp)

// Shift and Ctrl on File Explorer's menu: narrow, so the title still fits.
private val MODIFIER_KEY = Modifier.width(52.dp)

/**
 * File Explorer's menu, showing what [explorer] holds (null until the PC app
 * has said): the folder shortcuts, each its name over its path with ✕ to
 * remove it, then the folders of the videos last watched; each opens in the
 * File Explorer window in focus ([onOpened] is told, so the menu can close).
 * Then adding a shortcut: the folder File Explorer shows, or one picked with
 * the phone's own folder browser ([onBrowse] opens it).
 */
@Composable
fun ExplorerMenu(
    explorer: ExplorerMenuState,
    modifiers: PictureModifiers,
    onModifier: (ModifierName) -> Unit,
    onBrowse: () -> Unit,
    onClose: () -> Unit,
    onOpened: () -> Unit,
    modifier: Modifier = Modifier,
) = Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    val menu by explorer.folders.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { explorer.ask() }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        MenuTitle(AppMenu.Explorer, stringResource(R.string.file_explorer), Modifier.weight(1f))
        // The keys bar's Shift and Ctrl (the user's ask, 2026-12-04), for
        // Shift- and Ctrl-clicking files on the picture without the menu
        // closing: one tap for the next click, a quick second tap to lock.
        ModifierKey(ModifierName.Shift, stringResource(R.string.key_shift), modifiers, onModifier, MODIFIER_KEY)
        ModifierKey(ModifierName.Ctrl, stringResource(R.string.key_ctrl), modifiers, onModifier, MODIFIER_KEY)
        OutlinedButton(onClick = onClose) { Text(stringResource(R.string.close)) }
    }
    val open = { folder: String ->
        explorer.open(folder)
        onOpened()
    }
    // The files selected in File Explorer (Shift- or Ctrl-clicked there),
    // played in VLC in the order File Explorer shows them.
    Button(
        onClick = {
            explorer.playSelection()
            onOpened()
        },
        shape = ROW_SHAPE,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text(stringResource(R.string.play_selection_in_vlc))
    }
    if (menu?.folders?.isEmpty() == true) {
        Text(stringResource(R.string.no_explorer_folders), style = MaterialTheme.typography.bodyMedium)
    }
    for (folder in menu?.folders.orEmpty()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            FolderButton(folder, Modifier.weight(1f)) { open(folder) }
            val removeLabel = stringResource(R.string.remove_explorer_folder, folderName(folder))
            IconButton(
                onClick = { explorer.remove(folder) },
                modifier = Modifier.semantics { contentDescription = removeLabel },
            ) {
                Text("✕")
            }
        }
    }
    val recent = menu?.recent.orEmpty()
    if (recent.isNotEmpty()) {
        Text(stringResource(R.string.recently_watched_folders), style = MaterialTheme.typography.titleMedium)
        for (folder in recent) FolderButton(folder, Modifier.fillMaxWidth()) { open(folder) }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = { explorer.add(null) }, modifier = Modifier.weight(1f)) {
            Text(stringResource(R.string.add_shown_folder), maxLines = 2)
        }
        Button(onClick = onBrowse, modifier = Modifier.weight(1f)) {
            Text(stringResource(R.string.add_picked_folder), maxLines = 2)
        }
    }
}

// A folder, its name over its path.
@Composable
private fun FolderButton(
    folder: String,
    modifier: Modifier,
    onClick: () -> Unit,
) {
    FilledTonalButton(onClick = onClick, shape = ROW_SHAPE, modifier = modifier) {
        Column(Modifier.fillMaxWidth()) {
            Text(
                folderName(folder),
                style = MaterialTheme.typography.titleSmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(folder, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A folder's own name: its path's last part (a drive's `D:`). */
fun folderName(folder: String): String = folder.split('\\').lastOrNull { it.isNotEmpty() } ?: folder
