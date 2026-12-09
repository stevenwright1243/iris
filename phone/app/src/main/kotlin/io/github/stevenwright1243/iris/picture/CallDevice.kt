package io.github.stevenwright1243.iris.picture

import android.media.AudioDeviceInfo

/** A device a call can go to: its kind (`AudioDeviceInfo.TYPE_*`) and its name. */
data class CallDevice(
    val type: Int,
    val name: String,
)

// The call's device, the first kind of these the phone has: headphones
// before the loudspeaker (never the earpiece).
private val CALL_KINDS =
    listOf(
        AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_USB_HEADSET,
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER,
    )

/**
 * Bluetooth devices never picked, by the start of their name (the user's
 * ask, 2026-12-09: "DEA..."), whatever else is connected; with only one of
 * them, the loudspeaker.
 */
val NEVER_PICKED = listOf("DEA")

private val BLUETOOTH =
    setOf(AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLUETOOTH_SCO)

/** Which of [devices] the mic's call goes to (its index), or null if none will do. */
fun pickCallDevice(devices: List<CallDevice>): Int? {
    val allowed =
        devices.withIndex().filterNot { (_, device) ->
            device.type in BLUETOOTH && NEVER_PICKED.any { device.name.trimStart().startsWith(it, ignoreCase = true) }
        }
    return CALL_KINDS.firstNotNullOfOrNull { kind -> allowed.firstOrNull { it.value.type == kind }?.index }
}
