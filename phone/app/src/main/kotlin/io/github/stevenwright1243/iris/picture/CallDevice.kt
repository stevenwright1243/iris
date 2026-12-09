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

// Bluetooth, in each of its profiles: for calls, and for music.
private val BLUETOOTH =
    setOf(
        AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
        AudioDeviceInfo.TYPE_BLE_SPEAKER,
        AudioDeviceInfo.TYPE_BLE_BROADCAST,
        AudioDeviceInfo.TYPE_HEARING_AID,
    )

/** A Bluetooth device never picked for the call ([NEVER_PICKED]). */
fun neverPicked(device: CallDevice) =
    device.type in BLUETOOTH && NEVER_PICKED.any { device.name.trimStart().startsWith(it, ignoreCase = true) }

/** Which of [devices] the mic's call goes to (its index), or null if none will do. */
fun pickCallDevice(devices: List<CallDevice>): Int? {
    val allowed = devices.withIndex().filterNot { (_, device) -> neverPicked(device) }
    return CALL_KINDS.firstNotNullOfOrNull { kind -> allowed.firstOrNull { it.value.type == kind }?.index }
}

/**
 * Whether the mic's call mode is wanted, given where the call would go
 * ([picked], from [pickCallDevice]) and the phone's [outputs] now: not when
 * it would go to the loudspeaker while a "DEA..." device is connected.
 * Android moves the phone's music to the call's device, so the music left
 * DEA700 for the phone's speaker (phone app 0.68.3, the user's trial,
 * 2026-12-09); without call mode, it stays on DEA and the phone's own mic
 * is sent (Android's echo cancelling may do less then).
 */
fun callModeWanted(
    picked: CallDevice?,
    outputs: List<CallDevice>,
): Boolean = !(picked?.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER && outputs.any(::neverPicked))
