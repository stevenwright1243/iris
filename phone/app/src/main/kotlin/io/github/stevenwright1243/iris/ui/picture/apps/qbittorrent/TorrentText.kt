package io.github.stevenwright1243.iris.ui.picture.apps.qbittorrent

import java.util.Locale

// A downloading torrent's line in qBittorrent's menu: how much is done and
// how fast, in qBittorrent's own units (KiB/s, MiB/s: 1024 to the next), so
// the numbers match what qBittorrent shows on the PC.

private val UNITS = listOf("B/s", "KiB/s", "MiB/s", "GiB/s")

/** A speed in bytes a second as qBittorrent writes it: `0 B/s`, `512.0 KiB/s`, `12.3 MiB/s`. */
fun speedText(bytesPerSecond: Long): String {
    var amount = bytesPerSecond.coerceAtLeast(0).toDouble()
    var unit = 0
    while (amount >= 1024 && unit < UNITS.lastIndex) {
        amount /= 1024
        unit++
    }
    return if (unit == 0) "${amount.toLong()} ${UNITS[0]}" else String.format(Locale.US, "%.1f %s", amount, UNITS[unit])
}

/** How much is done (0 to 1) as a percentage to one decimal, never rounded up to 100 before it is. */
fun percentText(progress: Double): String {
    val tenths = kotlin.math.floor(progress.coerceIn(0.0, 1.0) * 1000) / 10
    return String.format(Locale.US, "%.1f%%", tenths)
}
