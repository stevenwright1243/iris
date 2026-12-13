package io.github.stevenwright1243.iris.ui.picture.apps.chrome

import io.github.stevenwright1243.iris.data.PictureAskChromeGpu
import io.github.stevenwright1243.iris.data.PictureChromeGpu
import io.github.stevenwright1243.iris.data.PictureFromPc
import io.github.stevenwright1243.iris.data.PictureFromPhone
import io.github.stevenwright1243.iris.data.PictureOpenWebAddress
import io.github.stevenwright1243.iris.data.PictureRemoveWebAddress
import io.github.stevenwright1243.iris.data.PictureSetChromeGpu
import io.github.stevenwright1243.iris.data.PictureWebAddresses
import io.github.stevenwright1243.iris.data.WebAddress
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Chrome's menu state, as the PC app last said it (null until it has): the
 * saved web addresses and the graphics acceleration switch; and what the menu
 * asks of the PC. [send] is the picture session's way to the PC app;
 * [onAddressOpened] is called after an address is sent to open.
 */
class ChromeMenuState(
    private val send: (PictureFromPhone) -> Unit,
    private val onAddressOpened: () -> Unit,
) {
    private val mutableWebAddresses = MutableStateFlow<List<WebAddress>?>(null)
    val webAddresses: StateFlow<List<WebAddress>?> = mutableWebAddresses.asStateFlow()
    private val mutableGpu = MutableStateFlow<PictureChromeGpu?>(null)
    val gpu: StateFlow<PictureChromeGpu?> = mutableGpu.asStateFlow()

    /**
     * Opens [address] in Chrome on the PC (saved first as [name] if [save]);
     * if Chrome is a quadrant's app, that quadrant is brought forward and
     * shown, as Hermit Purple did (the session does that, in [onAddressOpened]).
     */
    fun openWebAddress(
        address: String,
        save: Boolean,
        name: String,
    ) {
        send(PictureOpenWebAddress(address, save, name))
        onAddressOpened()
    }

    fun removeWebAddress(id: String) = send(PictureRemoveWebAddress(id))

    fun askGpu() = send(PictureAskChromeGpu)

    fun setGpu(on: Boolean) = send(PictureSetChromeGpu(on))

    /** Takes the PC app's message if it is Chrome's menu's; the session routes only those here. */
    fun accept(message: PictureFromPc) {
        when (message) {
            is PictureWebAddresses -> {
                mutableWebAddresses.value = message.addresses
            }

            is PictureChromeGpu -> {
                mutableGpu.value = message
            }

            else -> {}
        }
    }
}
