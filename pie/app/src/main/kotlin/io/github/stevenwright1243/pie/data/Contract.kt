package io.github.stevenwright1243.pie.data

// What dictation hands round inside Pie. (In Iris these are messages between
// the phone and the PC, with serialization; here everything stays on the
// phone, so they're plain Kotlin.)

/** How dictations are written. */
enum class DictationStyle {
    /** Capitals and punctuation. */
    Formal,

    /** Capitals, less punctuation. */
    Casual,

    /** No capitals, and no punctuation but question marks. */
    VeryCasual,
}

// `sealed`: the answer is one of the types below and no other, so a `when`
// over it has to cover each (the compiler checks).
sealed interface DictationAnswer

/** What the user said, to put in the field (`""` for nothing), and whether to press Enter after it. */
data class DictationText(
    val text: String,
    val pressEnter: Boolean = false,
) : DictationAnswer

/** Why it couldn't be told, in words for the user. */
data class DictationFailed(
    val message: String,
) : DictationAnswer
