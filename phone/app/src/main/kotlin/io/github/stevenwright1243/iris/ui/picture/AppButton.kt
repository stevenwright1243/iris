package io.github.stevenwright1243.iris.ui.picture

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import io.github.stevenwright1243.iris.data.PictureFocusedApp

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

// File Explorer's menu is in apps/explorer, VLC's in apps/vlc, and so on:
// each app's menu and the state it keeps are in a package of its own.
