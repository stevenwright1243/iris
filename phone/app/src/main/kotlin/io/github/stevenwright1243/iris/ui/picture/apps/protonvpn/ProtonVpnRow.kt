package io.github.stevenwright1243.iris.ui.picture.apps.protonvpn

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.ProtonVpnDo

/** Proton VPN: whether it's running, with Start and Quit (in the panel, and atop qBittorrent's menu). */
@Composable
fun ProtonVpnRow(protonVpn: ProtonVpnMenuState) {
    val collected by protonVpn.state.collectAsStateWithLifecycle()
    // A plain local copy, so Kotlin can tell the null checks below hold.
    val state = collected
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
            onClick = { protonVpn.act(ProtonVpnDo.Start) },
            enabled = ready && state?.running == false,
        ) {
            Text(stringResource(R.string.start))
        }
        FilledTonalButton(
            onClick = { protonVpn.act(ProtonVpnDo.Quit) },
            enabled = ready && state?.running == true,
        ) {
            Text(stringResource(R.string.quit))
        }
    }
}
