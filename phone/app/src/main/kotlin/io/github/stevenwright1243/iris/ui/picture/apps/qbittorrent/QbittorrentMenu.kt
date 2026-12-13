package io.github.stevenwright1243.iris.ui.picture.apps.qbittorrent

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.DownloadingTorrent
import io.github.stevenwright1243.iris.data.QbittorrentAction
import io.github.stevenwright1243.iris.data.QbittorrentState
import io.github.stevenwright1243.iris.ui.picture.AppMenu
import io.github.stevenwright1243.iris.ui.picture.LogoButton
import io.github.stevenwright1243.iris.ui.picture.MenuTitle
import io.github.stevenwright1243.iris.ui.picture.apps.protonvpn.ProtonVpnMenuState
import io.github.stevenwright1243.iris.ui.picture.apps.protonvpn.ProtonVpnRow
import kotlinx.coroutines.delay

// qBittorrent's menu (the user's ask, 2026-12-05), opened from Chrome's
// menu's qBittorrent button (qBittorrent then fills Chrome's quadrant for
// now) or the app button while qBittorrent has focus: Proton VPN's row
// first, then the torrents' Stop, Pause and Resume, and the latest
// download's folder. Chrome's logo brings Chrome back; Close closes the
// menu, leaving qBittorrent showing, and Quit quits it for real.

private val SHAPE = RoundedCornerShape(10.dp)

// How often the open menu asks again, for the downloads' progress.
private const val REFRESH_MS = 2000L

// A torrent downloading: its name on one line, its progress bar, then how
// much is done and its speed.
@Composable
private fun DownloadRow(torrent: DownloadingTorrent) =
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            torrent.name,
            style = MaterialTheme.typography.bodyMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        LinearProgressIndicator(
            progress = { torrent.progress.toFloat().coerceIn(0f, 1f) },
            modifier = Modifier.fillMaxWidth(),
        )
        Text(
            stringResource(R.string.torrent_progress, percentText(torrent.progress), speedText(torrent.speed)),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }

/**
 * qBittorrent's menu, showing what [qbittorrent] holds (null until the PC
 * app has said), with Proton VPN's row ([protonVpn]) on top. [onChrome]
 * switches to Chrome's menu, [onClose] closes this one (after Quit too).
 */
@Composable
fun QbittorrentMenu(
    qbittorrent: QbittorrentMenuState,
    protonVpn: ProtonVpnMenuState,
    onChrome: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) = Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
    val collected by qbittorrent.state.collectAsStateWithLifecycle()
    // A plain local copy, so Kotlin can tell the null checks below hold.
    val state = collected
    // Asked once in full, then qBittorrent's alone every 2 seconds while the
    // menu is open, so the downloads' progress and speed keep up (the user's
    // ask, 2026-12-05).
    LaunchedEffect(Unit) {
        qbittorrent.ask()
        while (true) {
            delay(REFRESH_MS)
            qbittorrent.ask(torrentsOnly = true)
        }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        MenuTitle(AppMenu.Qbittorrent, stringResource(R.string.qbittorrent), Modifier.weight(1f))
        LogoButton(AppMenu.Chrome, stringResource(R.string.chrome), stringResource(R.string.swap_to_chrome)) {
            qbittorrent.act(QbittorrentAction.BackToChrome)
            onChrome()
        }
        // Close puts only the menu away, qBittorrent staying in Chrome's
        // quadrant; Quit quits qBittorrent itself, then the menu (the user's
        // ask, 2026-12-12; Close quit it before).
        OutlinedButton(onClick = onClose) { Text(stringResource(R.string.close)) }
        OutlinedButton(onClick = {
            qbittorrent.act(QbittorrentAction.Quit)
            onClose()
        }) { Text(stringResource(R.string.quit)) }
    }
    ProtonVpnRow(protonVpn)
    Text(
        when (state?.state) {
            null -> stringResource(R.string.qbittorrent_checking)
            QbittorrentState.NotInstalled -> stringResource(R.string.qbittorrent_not_installed)
            QbittorrentState.NotRunning -> stringResource(R.string.qbittorrent_not_running)
            QbittorrentState.NoWebUi -> stringResource(R.string.qbittorrent_no_web_ui)
            QbittorrentState.Running -> stringResource(R.string.qbittorrent_running, state.active, state.resumable)
        },
        style = MaterialTheme.typography.bodyMedium,
    )
    // Each torrent downloading now: its name, a bar, and how much is done
    // and how fast.
    state?.downloading?.forEach { torrent -> DownloadRow(torrent) }
    val running = state?.state == QbittorrentState.Running
    val anyActive = running && (state?.active ?: 0) > 0
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilledTonalButton(
            onClick = { qbittorrent.act(QbittorrentAction.Stop) },
            enabled = anyActive,
            shape = SHAPE,
            modifier = Modifier.weight(1f).height(48.dp),
        ) { Text(stringResource(R.string.torrents_stop)) }
        FilledTonalButton(
            onClick = { qbittorrent.act(QbittorrentAction.Pause) },
            enabled = anyActive,
            shape = SHAPE,
            modifier = Modifier.weight(1f).height(48.dp),
        ) { Text(stringResource(R.string.torrents_pause)) }
    }
    Button(
        onClick = { qbittorrent.act(QbittorrentAction.Resume) },
        enabled = running && (state?.resumable ?: 0) > 0,
        shape = SHAPE,
        modifier = Modifier.fillMaxWidth().height(48.dp),
    ) { Text(stringResource(R.string.torrents_resume)) }
    // The folder of the torrent that finished last, in File Explorer's
    // quadrant on the PC; the menu closes, the picture going to that
    // quadrant, as its quadrant button does.
    val latest = state?.latest
    FilledTonalButton(
        onClick = {
            qbittorrent.act(QbittorrentAction.OpenLatest)
            onClose()
        },
        enabled = running && latest != null,
        shape = SHAPE,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.fillMaxWidth()) {
            Text(stringResource(R.string.torrents_open_latest), style = MaterialTheme.typography.titleSmall)
            Text(
                latest ?: stringResource(R.string.torrents_none_finished),
                style = MaterialTheme.typography.bodySmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
