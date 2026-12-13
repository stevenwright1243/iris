package io.github.stevenwright1243.iris.ui.picture.apps.protonvpn

import io.github.stevenwright1243.iris.data.PictureFromPc
import io.github.stevenwright1243.iris.data.PictureFromPhone
import io.github.stevenwright1243.iris.data.PictureProtonVpn
import io.github.stevenwright1243.iris.data.PictureProtonVpnDo
import io.github.stevenwright1243.iris.data.ProtonVpnDo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Proton VPN's state as the PC app last said it (null until it has), and
 * what its row asks of the PC. The row shows in the Quadrants' apps panel
 * and atop qBittorrent's menu. [send] is the picture session's way to the
 * PC app.
 */
class ProtonVpnMenuState(
    private val send: (PictureFromPhone) -> Unit,
) {
    private val mutableState = MutableStateFlow<PictureProtonVpn?>(null)
    val state: StateFlow<PictureProtonVpn?> = mutableState.asStateFlow()

    /** Starts or quits Proton VPN; [state] says how it stands once done. */
    fun act(what: ProtonVpnDo) {
        mutableState.value = null
        send(PictureProtonVpnDo(what))
    }

    /** Takes the PC app's message if it is Proton VPN's; the session routes only those here. */
    fun accept(message: PictureFromPc) {
        if (message is PictureProtonVpn) mutableState.value = message
    }
}
