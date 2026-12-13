package io.github.stevenwright1243.iris.ui.picture.apps.chrome

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.TrackKind
import io.github.stevenwright1243.iris.data.WebAddress
import io.github.stevenwright1243.iris.ui.picture.AppMenu
import io.github.stevenwright1243.iris.ui.picture.Folded
import io.github.stevenwright1243.iris.ui.picture.LanguageMenu
import io.github.stevenwright1243.iris.ui.picture.LogoButton
import io.github.stevenwright1243.iris.ui.picture.MenuTitle
import io.github.stevenwright1243.iris.ui.picture.apps.crunchyroll.CrunchyrollMenuState
import io.github.stevenwright1243.iris.ui.picture.apps.crunchyroll.collectLanguages
import io.github.stevenwright1243.iris.ui.picture.languageWords
import java.net.URI

// Chrome's menu on the app button, from Hermit Purple's settings panel: the
// web addresses (opened in Chrome on the PC), folded away, with Chrome's
// graphics acceleration switch and Crunchyroll's subtitles and dub.

private val ROW_SHAPE = RoundedCornerShape(12.dp)

/**
 * Chrome's menu on the app button, showing what [chrome] holds: its graphics
 * acceleration; Crunchyroll's subtitles and dub (from [crunchyroll], while
 * [showCrunchyroll]: Chrome is showing it); and the web addresses, folded
 * away, each opened in Chrome as a new tab ([onOpened] is told, so the menu
 * can close).
 */
@Composable
fun ChromeMenu(
    chrome: ChromeMenuState,
    crunchyroll: CrunchyrollMenuState,
    showCrunchyroll: Boolean,
    onQbittorrent: () -> Unit,
    onClose: () -> Unit,
    onOpened: () -> Unit,
    modifier: Modifier = Modifier,
) = Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    val addresses by chrome.webAddresses.collectAsStateWithLifecycle()
    val gpu by chrome.gpu.collectAsStateWithLifecycle()
    // Null while Chrome isn't showing Crunchyroll.
    val languages = if (showCrunchyroll) crunchyroll.collectLanguages() else null
    LaunchedEffect(Unit) { chrome.askGpu() }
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
            OutlinedButton(onClick = { chrome.setGpu(!on) }) {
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
    Folded(stringResource(R.string.web_addresses), "(${addresses.orEmpty().size})") {
        WebAddresses(addresses.orEmpty(), chrome, onOpened)
    }
}

// The web addresses (Hermit Purple's): the saved ones, each its name over
// its short address, with ✕ to remove it; then a box to type a new one. The
// phone's own keyboard types here (Hermit Purple had to take focus on the PC
// for this).
@Composable
private fun WebAddresses(
    addresses: List<WebAddress>,
    actions: ChromeMenuState,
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

/** An address as the list shows it: its site and path, e.g. github.com/me (Hermit Purple's). */
fun shortAddress(address: String): String =
    runCatching {
        val uri = URI(address)
        val site = (uri.host ?: return@runCatching address).removePrefix("www.")
        val port = if (uri.port != -1) ":${uri.port}" else ""
        site + port + (uri.path ?: "").removeSuffix("/")
    }.getOrDefault(address)
