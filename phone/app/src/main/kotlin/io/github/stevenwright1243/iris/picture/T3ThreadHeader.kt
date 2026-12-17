package io.github.stevenwright1243.iris.picture

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.graphics.Rect
import android.os.Build
import android.os.PowerManager
import android.view.accessibility.AccessibilityNodeInfo
import io.github.stevenwright1243.iris.ui.projects.T3_APP

// Called on the main thread just before posting a completion. A window can
// disappear during a read. Any uncertainty leaves notifications enabled.
internal fun AccessibilityService.viewedT3Thread(): String? =
    try {
        if (getSystemService(PowerManager::class.java)?.isInteractive != true ||
            getSystemService(KeyguardManager::class.java)?.isKeyguardLocked != false
        ) {
            null
        } else {
            // Switching threads needn't change windows, so discard cached nodes.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) clearCache()
            rootInActiveWindow
                ?.takeIf { it.packageName?.toString() == T3_APP && it.window?.isFocused == true }
                ?.threadHeaderTitle(resources.displayMetrics.density)
        }
    } catch (_: RuntimeException) {
        null
    }

// T3 Mobile 0.1.16: ThreadHeader.tsx puts the Files or Agents button
// beside the title. AndroidScreenHeader.android.tsx puts the subtitle
// below it. A title in the thread list or in a message must never count.
private val threadButtons = setOf("Open files", "Close files", "Agents")

internal fun AccessibilityNodeInfo.threadHeaderTitle(density: Float): String? {
    val bounds = Rect()
    getBoundsInScreen(bounds)
    // Allow for the status bar above T3's 56 dp toolbar. Only inspect
    // that strip, skipping lists, the conversation and text fields.
    val top = bounds.top
    val bottom = top + (88 * density).toInt()
    val pending = ArrayDeque<AccessibilityNodeInfo>()
    pending.add(this)
    val labels = mutableListOf<Pair<Rect, String>>()
    val buttons = mutableListOf<Rect>()
    var remaining = 100
    while (pending.isNotEmpty()) {
        val node = pending.removeFirst()
        node.getBoundsInScreen(bounds)
        if (bounds.top >= bottom || bounds.bottom <= top || node.isScrollable || node.isEditable) continue
        if (node.isVisibleToUser && !bounds.isEmpty && bounds.centerY() in top..bottom) {
            val description = node.contentDescription?.toString()
            if (description in threadButtons) {
                buttons.add(Rect(bounds))
            } else if (!node.isClickable && !node.isLongClickable) {
                val label = node.text?.toString() ?: description
                if (!label.isNullOrBlank()) labels.add(Rect(bounds) to label)
            }
        }
        if (node.isClickable || node.isLongClickable) continue
        for (index in 0 until node.childCount) {
            if (--remaining < 0) return null
            node.getChild(index)?.let(pending::add)
        }
    }
    val button = buttons.minByOrNull { it.left } ?: return null
    return labels
        .filter { (box, _) -> box.right <= button.left && box.centerY() in button.top until button.bottom }
        .minByOrNull { (box, _) -> box.top }
        ?.second
}
