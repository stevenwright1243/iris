package io.github.stevenwright1243.iris.ui.picture

// The typing box types into whatever has focus on the PC. The phone's
// keyboard changes the box's text as a whole (a correction can swap a word
// it already typed), so each change is compared with what was sent: what's
// gone goes as Backspaces, what's new as text. As in the picture trial,
// which the user tried: "everything worked great".

/** What to send for one change to the typing box: [backspaces] presses, then [text]. */
data class TypingChange(
    val backspaces: Int,
    val text: String,
)

/**
 * The change from [before] to [now], by characters (whole code points, so
 * an emoji is one Backspace, as Windows' text boxes take it).
 */
fun typingChange(
    before: String,
    now: String,
): TypingChange {
    val old = before.codePoints().toArray()
    val new = now.codePoints().toArray()
    var same = 0
    while (same < old.size && same < new.size && old[same] == new[same]) same++
    val added = StringBuilder()
    for (i in same until new.size) added.appendCodePoint(new[i])
    return TypingChange(old.size - same, added.toString())
}
