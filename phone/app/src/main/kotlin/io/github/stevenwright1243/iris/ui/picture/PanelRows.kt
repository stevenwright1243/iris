package io.github.stevenwright1243.iris.ui.picture

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.stevenwright1243.iris.ui.picture.apps.protonvpn.ProtonVpnMenuState
import io.github.stevenwright1243.iris.ui.picture.apps.protonvpn.ProtonVpnRow

// The Quadrants' apps panel's rows under the tiles, from Hermit Purple's
// settings panel: Proton VPN's row. (The web addresses are in Chrome's menu
// on the app button, and the watch history in VLC's: each app's package
// under apps/.)

/**
 * The rows under the tiles; [protonVpn] says how Proton VPN stands (null
 * while it's being looked up, or started or quit). (The web addresses moved
 * to Chrome's menu on the app button, and the watch history to VLC's, the
 * user's choices, 2026-12-04.)
 */
@Composable
fun PanelRows(protonVpn: ProtonVpnMenuState) {
    ProtonVpnRow(protonVpn)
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
