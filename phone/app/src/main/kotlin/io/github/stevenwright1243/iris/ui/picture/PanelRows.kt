package io.github.stevenwright1243.iris.ui.picture

import android.text.format.DateUtils
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.PanelRowActions
import io.github.stevenwright1243.iris.data.PictureChromeGpu
import io.github.stevenwright1243.iris.data.PictureProtonVpn
import io.github.stevenwright1243.iris.data.ProtonVpnDo
import io.github.stevenwright1243.iris.data.TrackKind
import io.github.stevenwright1243.iris.data.WatchedVideo
import io.github.stevenwright1243.iris.data.WebAddress
import java.net.URI
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

// The Quadrants' apps panel's rows under the tiles, from Hermit Purple's
// settings panel: the web addresses (opened in Chrome on the PC), Proton
// VPN's row, and the watch history (played again in VLC), folded away.

private val ROW_SHAPE = RoundedCornerShape(12.dp)

/**
 * The rows under the tiles; [protonVpn] is null while it's being looked up
 * (or started or quit). (The web addresses moved to Chrome's menu on the
 * app button, and the watch history to VLC's, the user's choices,
 * 2026-12-04.)
 */
@Composable
fun PanelRows(
    protonVpn: PictureProtonVpn?,
    actions: PanelRowActions,
) {
    ProtonVpnRow(protonVpn, actions)
}

/**
 * Chrome's menu on the app button: its graphics acceleration; Crunchyroll's
 * subtitles and dub ([languages]; null while Chrome isn't showing it); and
 * the web addresses, folded away, each opened in Chrome as a new tab
 * ([onOpened] is told, so the menu can close).
 */
@Composable
fun ChromeMenu(
    addresses: List<WebAddress>,
    gpu: PictureChromeGpu?,
    languages: Languages?,
    actions: PanelRowActions,
    onQbittorrent: () -> Unit,
    onClose: () -> Unit,
    onOpened: () -> Unit,
    modifier: Modifier = Modifier,
) = Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    LaunchedEffect(Unit) { actions.askChromeGpu() }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        MenuTitle(AppMenu.Chrome, stringResource(R.string.chrome), Modifier.weight(1f))
        // qBittorrent in Chrome's place for now, with its own menu (the
        // user's ask, 2026-12-05).
        LogoButton(
            AppMenu.Qbittorrent,
            stringResource(R.string.qbittorrent),
            stringResource(R.string.swap_to_qbittorrent),
            onQbittorrent,
        )
        OutlinedButton(onClick = onClose) { Text(stringResource(R.string.close)) }
    }
    // Graphics acceleration (the user's ask, 2026-12-04): what it is, and a
    // button for the other, which restarts Chrome with its tabs.
    val on = gpu?.on
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.graphics_acceleration), style = MaterialTheme.typography.titleSmall)
            Text(
                stringResource(
                    when (on) {
                        true -> R.string.graphics_on
                        false -> R.string.graphics_off
                        null -> R.string.graphics_unknown
                    },
                ),
                style = MaterialTheme.typography.bodySmall,
            )
        }
        if (on != null) {
            OutlinedButton(onClick = { actions.setChromeGpu(!on) }) {
                Text(stringResource(if (on) R.string.graphics_turn_off else R.string.graphics_turn_on))
            }
        }
    }
    // Crunchyroll's subtitles and dub (the user's ask, 2026-12-10).
    Text(stringResource(R.string.crunchyroll), style = MaterialTheme.typography.titleMedium)
    if (languages == null) {
        Text(stringResource(R.string.crunchyroll_hint), style = MaterialTheme.typography.bodyMedium)
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (kind in listOf(TrackKind.Subtitles, TrackKind.Audio)) {
                LanguageMenu(languages, kind, Modifier.weight(1f)) { onClick ->
                    OutlinedButton(onClick, Modifier.fillMaxWidth()) { Text("${languageWords(kind)} ▾") }
                }
            }
        }
    }
    // Folded away (the user's ask, 2026-12-10).
    Folded(stringResource(R.string.web_addresses), "(${addresses.size})") {
        WebAddresses(addresses, actions, onOpened)
    }
}

// The web addresses (Hermit Purple's): the saved ones, each its name over
// its short address, with ✕ to remove it; then a box to type a new one. The
// phone's own keyboard types here (Hermit Purple had to take focus on the PC
// for this).
@Composable
private fun WebAddresses(
    addresses: List<WebAddress>,
    actions: PanelRowActions,
    onOpened: () -> Unit,
) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    var address by rememberSaveable { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("") }
    if (addresses.isEmpty()) {
        Text(stringResource(R.string.no_web_addresses), style = MaterialTheme.typography.bodyMedium)
    }
    for (saved in addresses) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            FilledTonalButton(
                onClick = {
                    actions.openWebAddress(saved.url, save = false, name = "")
                    onOpened()
                },
                shape = ROW_SHAPE,
                modifier = Modifier.weight(1f),
            ) {
                Column(Modifier.fillMaxWidth()) {
                    Text(
                        saved.name,
                        style = MaterialTheme.typography.titleSmall,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        shortAddress(saved.url),
                        style = MaterialTheme.typography.bodySmall,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            val removeLabel = stringResource(R.string.remove_web_address, saved.name)
            IconButton(
                onClick = { actions.removeWebAddress(saved.id) },
                modifier = Modifier.semantics { contentDescription = removeLabel },
            ) {
                Text("✕")
            }
        }
    }
    Text(stringResource(R.string.new_web_address), style = MaterialTheme.typography.titleSmall)
    OutlinedTextField(
        value = address,
        onValueChange = { address = it },
        label = { Text(stringResource(R.string.panel_web_address)) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
        modifier = Modifier.fillMaxWidth(),
    )
    val open = { save: Boolean ->
        actions.openWebAddress(address, save, name)
        address = ""
        name = ""
        onOpened()
    }
    OutlinedTextField(
        value = name,
        onValueChange = { name = it },
        label = { Text(stringResource(R.string.web_address_name)) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { if (address.isNotBlank()) open(true) }),
        modifier = Modifier.fillMaxWidth(),
    )
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = { open(false) }, enabled = address.isNotBlank(), modifier = Modifier.weight(1f)) {
            Text(stringResource(R.string.open_once))
        }
        Button(onClick = { open(true) }, enabled = address.isNotBlank(), modifier = Modifier.weight(1f)) {
            Text(stringResource(R.string.save_and_open))
        }
    }
}

/** Proton VPN: whether it's running, with Start and Quit (in the panel, and atop qBittorrent's menu). */
@Composable
fun ProtonVpnRow(
    state: PictureProtonVpn?,
    actions: PanelRowActions,
) {
    val words =
        stringResource(
            when {
                state == null -> R.string.proton_checking
                !state.installed -> R.string.proton_not_installed
                state.running -> R.string.proton_running
                else -> R.string.proton_not_running
            },
        )
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Column(Modifier.weight(1f)) {
            Text(
                stringResource(R.string.proton_vpn),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
            )
            Text(words, style = MaterialTheme.typography.bodyMedium)
        }
        val ready = state?.installed == true
        FilledTonalButton(
            onClick = { actions.protonVpn(ProtonVpnDo.Start) },
            enabled = ready && state?.running == false,
        ) {
            Text(stringResource(R.string.start))
        }
        FilledTonalButton(
            onClick = { actions.protonVpn(ProtonVpnDo.Quit) },
            enabled = ready && state?.running == true,
        ) {
            Text(stringResource(R.string.quit))
        }
    }
}

/**
 * The watch history (in VLC's menu), folded away under its heading (how
 * many while folded); a tap on a video plays it again in VLC ([onPlay],
 * with its file). [videos] is null until the PC app has said.
 */
@Composable
fun WatchHistory(
    videos: List<WatchedVideo>?,
    onPlay: (file: String) -> Unit,
) {
    val count = videos?.size ?: 0
    Folded(stringResource(R.string.watch_history), "($count)") {
        WatchedVideos(videos, count, onPlay)
    }
}

/**
 * A section folded away under its heading (▸, ▾ while open), with [after]
 * beside the heading (how many it holds); a tap on the heading opens or
 * folds it. Folded each time the page opens.
 */
@Composable
fun Folded(
    heading: String,
    after: String = "",
    content: @Composable () -> Unit,
) {
    var unfolded by rememberSaveable(heading) { mutableStateOf(false) }
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button) { unfolded = !unfolded }
            .padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            if (unfolded) "▾" else "▸",
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.padding(end = 12.dp),
        )
        Text(heading, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        if (after.isNotEmpty()) Text(" $after", style = MaterialTheme.typography.bodyMedium)
    }
    if (unfolded) content()
}

// The watch history's videos, newest first.
@Composable
private fun WatchedVideos(
    videos: List<WatchedVideo>?,
    count: Int,
    onPlay: (file: String) -> Unit,
) {
    if (count == 0) {
        Text(stringResource(R.string.watch_history_empty), style = MaterialTheme.typography.bodyMedium)
    }
    for (video in videos.orEmpty()) {
        FilledTonalButton(onClick = {
            onPlay(video.file)
        }, shape = ROW_SHAPE, modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth()) {
                Text(
                    video.name,
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                whenWatched(video.watchedAt)?.let { Text(it.toString(), style = MaterialTheme.typography.bodySmall) }
            }
        }
    }
}

// "3 days ago" for an ISO time as the PC app writes it (JavaScript's
// toISOString, always in UTC); null if it doesn't read.
private fun whenWatched(iso: String): CharSequence? {
    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    format.timeZone = TimeZone.getTimeZone("UTC")
    val time = runCatching { format.parse(iso)?.time }.getOrNull() ?: return null
    return DateUtils.getRelativeTimeSpanString(time, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS)
}

/** An address as the list shows it: its site and path, e.g. github.com/me (Hermit Purple's). */
fun shortAddress(address: String): String =
    runCatching {
        val uri = URI(address)
        val site = (uri.host ?: return@runCatching address).removePrefix("www.")
        val port = if (uri.port != -1) ":${uri.port}" else ""
        site + port + (uri.path ?: "").removeSuffix("/")
    }.getOrDefault(address)
