package io.github.stevenwright1243.iris.picture

import android.media.AudioDeviceInfo.TYPE_BLE_HEADSET
import android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO
import android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
import android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
import android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET
import org.junit.Assert.assertEquals
import org.junit.Test

// Where the mic's call goes: headphones before the loudspeaker, never the
// earpiece, and never a Bluetooth device whose name starts with "DEA".
class CallDeviceTest {
    private val earpiece = CallDevice(TYPE_BUILTIN_EARPIECE, "SM-S921U")
    private val speaker = CallDevice(TYPE_BUILTIN_SPEAKER, "SM-S921U")
    private val buds = CallDevice(TYPE_BLUETOOTH_SCO, "Galaxy Buds3 Pro")
    private val dea = CallDevice(TYPE_BLUETOOTH_SCO, "DEA-1234")

    private fun pick(vararg devices: CallDevice) = pickCallDevice(devices.toList())?.let { devices[it] }

    @Test
    fun `headphones before the loudspeaker, never the earpiece`() {
        assertEquals(buds, pick(earpiece, speaker, buds))
        assertEquals(speaker, pick(earpiece, speaker))
        assertEquals(
            CallDevice(TYPE_WIRED_HEADSET, "Headset"),
            pick(speaker, CallDevice(TYPE_WIRED_HEADSET, "Headset")),
        )
        assertEquals(CallDevice(TYPE_BLE_HEADSET, "Buds"), pick(buds, CallDevice(TYPE_BLE_HEADSET, "Buds")))
    }

    @Test
    fun `never a Bluetooth device starting with DEA`() {
        assertEquals(speaker, pick(earpiece, speaker, dea))
        assertEquals(buds, pick(earpiece, dea, speaker, buds))
        assertEquals(speaker, pick(speaker, CallDevice(TYPE_BLE_HEADSET, "dea speaker")))
    }

    @Test
    fun `none when nothing will do`() {
        assertEquals(null, pick(earpiece, dea))
    }
}
