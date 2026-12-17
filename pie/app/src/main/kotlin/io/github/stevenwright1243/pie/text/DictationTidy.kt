package io.github.stevenwright1243.pie.text

import io.github.stevenwright1243.pie.data.DictationStyle
import io.github.stevenwright1243.pie.data.DictationText

// What the user dictated, made ready to go into a text field (pure logic): the
// speech engine's words with the "um"s and stutters taken out, the spoken
// commands ("new line", "press enter") carried out, and the user's own
// words written as they write them. Plain rules rather than a language
// model: the research (.scratch/dictation/spec.md in Iris's repo) found the
// small ones that run fast enough on the CPU drop or invent words.
//
// A port of the PC app's pc/src/dictation-text.ts; change both together. The
// patterns carry over almost as they are, with these differences (Java's
// regular expressions against JavaScript's):
// - `$` and `^` in JavaScript mean the end and start of the whole text; in
//   Java `$` also matches before a final line break, so `\z` and `\A` are
//   used for those (and for the `m` flag's "end of a line", a lookahead for
//   a line break or the end).
// - `(?iuU)` at the start of a pattern: `i` ignore case, `u` for letters
//   beyond English's (JavaScript's `u` flag), `U` so `\s` and `\b` know
//   Unicode too.
// - A replacement that is a function in JavaScript is a lambda here, whose
//   text goes in as it is; a plain replacement string means `$1` and the like.

/**
 * How the user wants dictations written: their own words, a line each as
 * their list holds them ([userWord] reads a line), and their style.
 */
data class HowToWrite(
    val words: List<String>,
    val style: DictationStyle,
)

/**
 * One of the user's words: how they [write] it, and what the speech engine
 * has been [heard] to write in its place ("mellow", for the name "Melo"),
 * if anything.
 */
data class UserWord(
    val write: String,
    val heard: List<String> = emptyList(),
)

/**
 * A line of the user's list as a word: the word alone ("Tailscale"), or
 * with what's heard in its place after an equals sign, commas between
 * ("Melo = mellow, mello"). Null for a line with no word.
 */
fun userWord(line: String): UserWord? {
    val write = line.substringBefore('=').trim()
    // (`substringAfter`: what follows the first equals sign, or "" with none.)
    val heard =
        line
            .substringAfter('=', "")
            .split(',')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
    return if (write.isEmpty()) null else UserWord(write, heard)
}

// The user's list ([own], a line each) as words. (`mapNotNull`: each line's
// word, the lines with none left out.)
private fun ownWords(own: List<String>) = own.mapNotNull(::userWord)

/**
 * Words the speech engine would otherwise spell its own way, known to every
 * Pie; the user's own list (the words in Pie's settings) is added.
 */
val BASE_WORDS: List<String> =
    listOf(
        "Iris",
        "Hermit Purple",
        "T3 Code",
        "Claude",
        "Claude Code",
        "Codex",
        "Tailscale",
        "Basalt",
        "ComfyUI",
        "SillyTavern",
        "OpenCode",
        "TypeScript",
        "Kotlin",
        "GitHub",
        "qBittorrent",
        "Crunchyroll",
        "AudioRelay",
        "Wispr Flow",
    )

/** The words to get right: Pie's own, then the user's ([own], a line each), whose spelling wins. */
fun wordsWith(own: List<String>): List<UserWord> {
    val theirs = ownWords(own)
    return BASE_WORDS
        .filter { word -> theirs.none { it.write.lowercase() == word.lowercase() } }
        .map { UserWord(it) } + theirs
}

// A pattern that is case-insensitive or not, and Unicode-minded either way.
private fun pattern(
    source: String,
    ignoreCase: Boolean = false,
) = Regex((if (ignoreCase) "(?iuU)" else "(?U)") + source)

// Stands in the text where something was taken out, until the sentence
// around it has been put right. Never in what the engine hears.
private const val GAP = "\u0000"

// The same in a pattern.
private const val GAP_IN_PATTERN = "\\u0000"

// The "um"s: um, uh, uhm, erm, er, as a word of its own ("uh-huh" isn't, nor
// is the ER), with the commas around it. `(?=...)` looks ahead without
// taking what it sees.
private val FILLER = pattern("""(,?)(\A|\s+)(?:[Uu]+[hm]+|[Ee]rm?)(,?)(?=[\s.?!]|\z)""")

// Little words nobody means to say twice running ("the the", "I, I think").
// Others can be meant: "very very", "had had", "no no".
private val STUTTER =
    pattern(
        """\b(the|a|an|i|to|of|and|in|it|is|we|you|my|your|for|on|with|if|so|but|he|she|they|this)(?:,?\s+\1)+\b""",
        ignoreCase = true,
    )

// A spoken command, said as a sentence or a piece of its own, so "a new line
// of code" stays: between the start or a punctuation mark, and another or
// the end.
private val NEW_LINE =
    pattern(
        """(\A|[.?!,;:])\s*new (line|paragraph)(?:[.?!,;:]+\s*|\s*\z)(\p{Ll}?)""",
        ignoreCase = true,
    )
private val PRESS_ENTER = pattern("""(\A|[.?!,;:])\s*press enter[.!]?\s*\z""", ignoreCase = true)

// Whether a mark (or none: "") ended a sentence.
private fun endsSentence(mark: String) = mark.isNotEmpty() && mark[0] in ".?!"

private val NOTHING_BUT_A_STOP = pattern("(\\A|[.?!])\\s*$GAP_IN_PATTERN+[.?!]")
private val STARTED_A_SENTENCE = pattern("(\\A|[.?!])\\s*$GAP_IN_PATTERN+\\s*(\\p{Ll}?)")

private fun withoutFillers(text: String) =
    text
        // A comma only before the "um" stays: "We left, um and then".
        .let { filled ->
            FILLER.replace(filled) { found ->
                val before = found.groupValues[1]
                val after = found.groupValues[3]
                if (before.isNotEmpty() && after.isEmpty()) ",$GAP" else GAP
            }
        }
        // "Um." was the whole sentence.
        .let { NOTHING_BUT_A_STOP.replace(it, "$1") }
        // It began one: the next word begins it now. (`\p{Ll}`: a small letter.)
        .let { gapped ->
            STARTED_A_SENTENCE.replace(gapped) { found ->
                val end = found.groupValues[1]
                val letter = found.groupValues[2]
                "$end${if (end.isNotEmpty()) " " else ""}${letter.uppercase()}"
            }
        }.replace(GAP, "")

// `$` and the like in a user's word, made to mean themselves in a pattern;
// and where it has a capital inside ("SillyTavern"), a space or hyphen may
// have been heard. (`(?<=\p{Ll})(?=\p{Lu})`: between a small letter and a
// capital.)
private val PATTERN_MARKS = Regex("[.*+?^\$()|{}\\[\\]\\\\]")
private val SPACES = Regex("\\s+")
private val BETWEEN_SMALL_AND_CAPITAL = Regex("(?<=\\p{Ll})(?=\\p{Lu})")

private fun literally(word: String) =
    word
        .let { PATTERN_MARKS.replace(it) { found -> "\\" + found.value } }
        .let { SPACES.replace(it) { "\\s+" } }
        .let { BETWEEN_SMALL_AND_CAPITAL.replace(it) { "[\\s-]?" } }

// The words written as the user writes them, whatever capitals the engine
// gave them ("tailscale" to "Tailscale"), however it split them ("silly
// tavern" to "SillyTavern"), and whatever it's been heard to write in their
// place ("mellow" to "Melo", wherever it's said: the engine can't tell a
// name from the word it sounds like); whole words only.
private fun withWords(
    text: String,
    words: List<UserWord>,
) = words
    // Each thing to look for, with the word to write there. (`flatMap`: a
    // list from each word, joined into one; `to` makes a pair.)
    .flatMap { word -> (listOf(word.write) + word.heard).map { found -> found to word.write } }
    // Longest last, so "Claude Code" has the last say over "Claude".
    // (`sortedBy` keeps the order of those that are as long.)
    .sortedBy { (found, _) -> found.length }
    .fold(text) { sofar, (found, write) ->
        pattern("(?<![\\p{L}\\p{N}])${literally(found)}(?![\\p{L}\\p{N}])", ignoreCase = true)
            // A lambda, as `$&` in a plain replacement would mean something.
            .replace(sofar) { write }
    }

// A mark that ends a word rather than sitting inside one: the comma of
// "Hey, are", not of "1,000", nor the stop of "3.5" or "github.com".
private const val AFTER_WORD = """(?=\s|\z)"""
private val PAUSES = pattern("""[,;]$AFTER_WORD""")
private val MARKS = pattern("""[.,;:!]+$AFTER_WORD""")

// The full stop that ends a line (JavaScript's `m` flag: here, a line break
// or the end follows), but not an ellipsis's, nor that of "p.m.".
private val LAST_STOP =
    pattern("""(?<!\.)(?<!\b\p{L}\.\p{L})\.(?=[ \t]*(?:\z|[\n\r  ]))""")

// "p.m.", which without its last stop would be "p.m".
private val INITIALS = pattern("""\b(\p{L})\.(\p{L})\.$AFTER_WORD""")

// Text in the user's style (Wispr Flow's three): formal as the engine
// wrote it; casual without its commas and last full stop; very casual with
// no capitals, and no marks but question marks.
private fun styled(
    text: String,
    style: DictationStyle,
) = when (style) {
    DictationStyle.Formal -> {
        text
    }

    DictationStyle.Casual -> {
        LAST_STOP.replace(PAUSES.replace(text, ""), "")
    }

    DictationStyle.VeryCasual -> {
        MARKS.replace(INITIALS.replace(text, "$1$2"), "").lowercase()
    }
}

private val SPACES_AND_TABS = Regex("[ \\t]+")
private val SPACE_BEFORE_MARK = Regex(" +([,.?!])")
private val COMMAS_BEFORE_STOP = Regex(",+([.?!])")

/** What the engine [heard], made ready to go in, written as [how] says. */
fun tidyDictation(
    heard: String,
    how: HowToWrite,
): DictationText {
    val spoken = STUTTER.replace(withoutFillers(heard.trim()), "$1").trim()
    val pressEnter = PRESS_ENTER.containsMatchIn(spoken)
    val text =
        // The mark before a command stays if it ended a sentence.
        PRESS_ENTER
            .replace(spoken) { found -> found.groupValues[1].takeIf(::endsSentence) ?: "" }
            .let { withoutEnter ->
                NEW_LINE.replace(withoutEnter) { found ->
                    val mark = found.groupValues[1]
                    val what = found.groupValues[2]
                    val letter = found.groupValues[3]
                    "${if (endsSentence(mark)) mark else ""}${
                        if (what.lowercase() == "line") "\n" else "\n\n"
                    }${letter.uppercase()}"
                }
            }.let { SPACES_AND_TABS.replace(it, " ") }
            // No space before a mark, nor a comma (an "um"'s) before a full stop.
            .let { SPACE_BEFORE_MARK.replace(it, "$1") }
            .let { COMMAS_BEFORE_STOP.replace(it, "$1") }
    // Very casual, only the words the user asked for themselves keep their
    // capitals.
    val right = if (how.style == DictationStyle.VeryCasual) ownWords(how.words) else wordsWith(how.words)
    return DictationText(withWords(styled(text, how.style), right).trim(), pressEnter)
}
