package io.github.stevenwright1243.iris.ui.picture

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.AppLogos
import io.github.stevenwright1243.iris.data.ExplorerFolderActions
import io.github.stevenwright1243.iris.data.ModifierName
import io.github.stevenwright1243.iris.data.PictureExplorerFolders
import io.github.stevenwright1243.iris.data.PictureFocusedApp
import io.github.stevenwright1243.iris.data.PictureModifiers

// The app button (the user's ask, 2026-12-04): the keys bar's button that
// follows the app in focus on the PC, showing its icon, and opens that app's
// menu in the controls' place: Chrome's web addresses, File Explorer's
// folders, VLC's panel. An app with no menu shows its icon greyed out.

/** The apps with a menu on the app button. */
enum class AppMenu { Chrome, Explorer, Vlc, Discord, Qbittorrent }

/** The menu for the program named [name] (its file's name, no `.exe`), if it has one. */
fun appMenuFor(name: String?): AppMenu? =
    when (name?.lowercase()) {
        "chrome" -> AppMenu.Chrome
        "explorer" -> AppMenu.Explorer
        "vlc" -> AppMenu.Vlc
        "discord" -> AppMenu.Discord
        "qbittorrent" -> AppMenu.Qbittorrent
        else -> null
    }

/**
 * The apps with menus' logos (their programs' own icons, from the PC), for
 * their menus' buttons; provided by the Picture page.
 */
val LocalAppLogos = compositionLocalOf { AppLogos() }

/** [menu]'s app's logo, as the PC sent it (base64), if it did. */
fun AppLogos.of(menu: AppMenu): String? =
    when (menu) {
        AppMenu.Chrome -> chrome
        AppMenu.Explorer -> explorer
        AppMenu.Vlc -> vlc
        AppMenu.Discord -> discord
        AppMenu.Qbittorrent -> qbittorrent
    }

/** A PNG in base64, decoded once; null if there's none or it's broken. */
@Composable
fun rememberIcon(base64: String?): ImageBitmap? =
    remember(base64) {
        base64?.let { text ->
            runCatching {
                val bytes = Base64.decode(text, Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
            }.getOrNull()
        }
    }

/** [menu]'s app's logo, [size] square; nothing until the PC has sent it. */
@Composable
fun AppLogo(
    menu: AppMenu,
    size: Dp = 24.dp,
) {
    rememberIcon(LocalAppLogos.current.of(menu))?.let { Image(it, contentDescription = null, Modifier.size(size)) }
}

/** A menu's title: its app's logo, then [words]. */
@Composable
fun MenuTitle(
    menu: AppMenu,
    words: String,
    modifier: Modifier = Modifier,
) = Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    AppLogo(menu, 32.dp)
    Text(words, style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

/**
 * A button that is [menu]'s app's logo ([label] for screen readers; the
 * app's [name] shown instead until the PC has sent the logo), for swapping
 * between apps.
 */
@Composable
fun LogoButton(
    menu: AppMenu,
    name: String,
    label: String,
    onClick: () -> Unit,
) {
    val logo = rememberIcon(LocalAppLogos.current.of(menu))
    OutlinedButton(
        onClick = onClick,
        contentPadding = PaddingValues(horizontal = 12.dp),
        modifier = Modifier.semantics { contentDescription = label },
    ) {
        if (logo != null) {
            Image(logo, contentDescription = null, modifier = Modifier.size(28.dp))
        } else {
            Text(name, maxLines = 1)
        }
    }
}

// Greyed out: the icon's colours drained, and faded as a disabled button's
// content is.
private val GREY = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f) })

/**
 * The app button: [app]'s icon, opening its menu ([onOpen]) if it has one;
 * greyed out, doing nothing, if not. Just the icon, with no button behind
 * it (the user's ask, 2026-12-08), right of the typing row's Enter.
 */
@Composable
fun AppKey(
    app: PictureFocusedApp,
    onOpen: (AppMenu) -> Unit,
    modifier: Modifier = Modifier,
) {
    val menu = appMenuFor(app.name)
    // The app's logo for one with a menu (the user's ask, 2026-12-04: Chrome's,
    // Discord's, File Explorer's folder, VLC's cone), else its own icon.
    val logo = rememberIcon(menu?.let { LocalAppLogos.current.of(it) })
    val own = rememberIcon(app.icon)
    val icon = logo ?: own
    val label =
        when {
            app.name == null -> stringResource(R.string.app_button_nothing)
            menu == null -> stringResource(R.string.app_button_none, app.name)
            else -> stringResource(R.string.app_button, app.name)
        }
    // A text button has no background; at least the typing row's buttons'
    // touch size, and an app's name (when it has no icon) kept short.
    TextButton(
        onClick = { menu?.let(onOpen) },
        enabled = menu != null,
        shape = KEY_SHAPE,
        contentPadding = PaddingValues(horizontal = 4.dp),
        modifier =
            modifier
                .heightIn(min = 48.dp)
                .widthIn(min = 48.dp, max = 96.dp)
                .semantics { contentDescription = label },
    ) {
        val faded = if (menu == null) Modifier.alpha(0.5f) else Modifier
        if (icon != null) {
            Image(
                icon,
                contentDescription = null,
                modifier = Modifier.size(32.dp).then(faded),
                colorFilter = if (menu == null) GREY else null,
            )
        } else {
            Text(
                app.name ?: stringResource(R.string.app_none_short),
                style = MaterialTheme.typography.labelLarge,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

private val ROW_SHAPE = RoundedCornerShape(12.dp)

// Shift and Ctrl on File Explorer's menu: narrow, so the title still fits.
private val MODIFIER_KEY = Modifier.width(52.dp)

/**
 * What File Explorer's menu does: what it asks of the PC (the session answers
 * those) and opening the phone's own folder browser.
 */
interface ExplorerMenuActions : ExplorerFolderActions {
    /** Opens the phone's folder browser, to pick a folder to add. */
    fun browseForFolder()
}

/**
 * File Explorer's menu ([menu] null until the PC app has said): the folder
 * shortcuts, each its name over its path with ✕ to remove it, then the
 * folders of the videos last watched; each opens in the File Explorer
 * window in focus ([onOpened] is told, so the menu can close). Then adding
 * a shortcut: the folder File Explorer shows, or one picked.
 */
@Composable
fun ExplorerMenu(
    menu: PictureExplorerFolders?,
    modifiers: PictureModifiers,
    actions: ExplorerMenuActions,
    onModifier: (ModifierName) -> Unit,
    onClose: () -> Unit,
    onOpened: () -> Unit,
    modifier: Modifier = Modifier,
) = Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    LaunchedEffect(Unit) { actions.askExplorerFolders() }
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
        actions.openExplorerFolder(folder)
        onOpened()
    }
    // The files selected in File Explorer (Shift- or Ctrl-clicked there),
    // played in VLC in the order File Explorer shows them.
    Button(
        onClick = {
            actions.playExplorerSelection()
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
                onClick = { actions.removeExplorerFolder(folder) },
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
        OutlinedButton(onClick = { actions.addExplorerFolder(null) }, modifier = Modifier.weight(1f)) {
            Text(stringResource(R.string.add_shown_folder), maxLines = 2)
        }
        Button(onClick = actions::browseForFolder, modifier = Modifier.weight(1f)) {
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
