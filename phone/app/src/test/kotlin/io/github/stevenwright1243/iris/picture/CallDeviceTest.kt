package io.github.stevenwright1243.iris.picture

import android.media.AudioDeviceInfo.TYPE_BLE_HEADSET
import android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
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

    // The user's: DEA700, maybe several of them, and DEA600 or DEA800.
    @Test
    fun `never any DEA, however many, alone or with headphones`() {
        val dea700 = CallDevice(TYPE_BLUETOOTH_SCO, "DEA700")
        val anotherDea700 = CallDevice(TYPE_BLUETOOTH_SCO, "DEA700")
        val dea600 = CallDevice(TYPE_BLE_HEADSET, "DEA600")
        val dea800 = CallDevice(TYPE_BLUETOOTH_SCO, " DEA800 (2)")
        for (one in listOf(dea700, dea600, dea800)) {
            assertEquals(speaker, pick(earpiece, one, speaker))
            assertEquals(buds, pick(one, earpiece, speaker, buds))
        }
        assertEquals(speaker, pick(dea700, anotherDea700, dea600, dea800, speaker, earpiece))
        assertEquals(buds, pick(dea700, anotherDea700, dea600, dea800, speaker, buds))
        // Only names starting with DEA: one with it later on is fine.
        val notDea = CallDevice(TYPE_BLUETOOTH_SCO, "My DEA700 dock")
        assertEquals(notDea, pick(speaker, notDea))
    }

    // With only DEA connected, the music stays on it: no call mode, which
    // would move the music to the call's device (the phone's speaker).
    @Test
    fun `no call mode while DEA plays and would be passed over for the speaker`() {
        val deaMusic = CallDevice(TYPE_BLUETOOTH_A2DP, "DEA700")
        val budsMusic = CallDevice(TYPE_BLUETOOTH_A2DP, "Galaxy Buds3 Pro")
        assertEquals(false, callModeWanted(speaker, listOf(earpiece, speaker, deaMusic, dea)))
        assertEquals(true, callModeWanted(buds, listOf(speaker, deaMusic, dea, budsMusic, buds)))
        assertEquals(true, callModeWanted(speaker, listOf(earpiece, speaker)))
        assertEquals(true, callModeWanted(buds, listOf(speaker, budsMusic, buds)))
    }

    @Test
    fun `none when nothing will do`() {
        assertEquals(null, pick(earpiece, dea))
    }
}
