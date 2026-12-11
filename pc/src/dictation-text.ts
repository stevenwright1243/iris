// What the user dictated, made ready to go into a text field (pure logic): the
// speech engine's words with the "um"s and stutters taken out, the spoken
// commands ("new line", "press enter") carried out, and the user's own
// words written as they write them. Plain rules rather than a language
// model: the research (.scratch/dictation/spec.md) found the small ones that
// run fast enough on the CPU drop or invent words.

import type { DictationStyle } from './contract';

/** How the user wants dictations written: their own words, as they write them, and their style. */
export interface HowToWrite {
  words: readonly string[];
  style: DictationStyle;
}

/** A dictation, ready to go in: its text, and whether Enter follows it. */
export interface Dictated {
  text: string;
  pressEnter: boolean;
}

/**
 * Words the speech engine would otherwise spell its own way, known to every
 * Iris; the user's own list (`dictationWords` in the settings) is added.
 */
export const BASE_WORDS: readonly string[] = [
  'Iris',
  'Hermit Purple',
  'T3 Code',
  'Claude',
  'Claude Code',
  'Codex',
  'Tailscale',
  'Basalt',
  'ComfyUI',
  'SillyTavern',
  'OpenCode',
  'TypeScript',
  'Kotlin',
  'GitHub',
  'qBittorrent',
  'Crunchyroll',
  'AudioRelay',
  'Wispr Flow',
];

/** The words to get right: Iris's own, then the user's that aren't among them. */
export const wordsWith = (own: readonly string[]): string[] => [
  ...BASE_WORDS.filter(
    (word) => !own.some((each) => each.toLowerCase() === word.toLowerCase()),
  ),
  ...own,
];

// Stands in the text where something was taken out, until the sentence
// around it has been put right. Never in what the engine hears.
const GAP = '\u0000';

// The "um"s: um, uh, uhm, erm, er, as a word of its own ("uh-huh" isn't, nor
// is the ER), with the commas around it. `(?=...)` looks ahead without
// taking what it sees.
const FILLER = /(,?)(^|\s+)(?:[Uu]+[hm]+|[Ee]rm?)(,?)(?=[\s.?!]|$)/g;

// Little words nobody means to say twice running ("the the", "I, I think").
// Others can be meant: "very very", "had had", "no no".
const STUTTER =
  /\b(the|a|an|i|to|of|and|in|it|is|we|you|my|your|for|on|with|if|so|but|he|she|they|this)(?:,?\s+\1)+\b/gi;

// A spoken command, said as a sentence or a piece of its own, so "a new line
// of code" stays: between the start or a punctuation mark, and another or
// the end.
const NEW_LINE =
  /(^|[.?!,;:])\s*new (line|paragraph)(?:[.?!,;:]+\s*|\s*$)(\p{Ll}?)/giu;
const PRESS_ENTER = /(^|[.?!,;:])\s*press enter[.!]?\s*$/i;

const withoutFillers = (text: string) =>
  text
    // A comma only before the "um" stays: "We left, um and then".
    .replace(FILLER, (_all, before: string, _space, after: string) =>
      before && !after ? `,${GAP}` : GAP,
    )
    // "Um." was the whole sentence.
    .replace(new RegExp(`(^|[.?!])\\s*${GAP}+[.?!]`, 'g'), '$1')
    // It began one: the next word begins it now. (`\p{Ll}`: a small letter.)
    .replace(
      new RegExp(`(^|[.?!])\\s*${GAP}+\\s*(\\p{Ll}?)`, 'gu'),
      (_all, end: string, letter: string) =>
        `${end}${end ? ' ' : ''}${letter.toUpperCase()}`,
    )
    .replaceAll(GAP, '');

// `$` and the like in a user's word, made to mean themselves in a pattern;
// and where it has a capital inside ("SillyTavern"), a space or hyphen may
// have been heard. (`(?<=\p{Ll})(?=\p{Lu})`: between a small letter and a
// capital.)
const literally = (word: string) =>
  word
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+')
    .replace(/(?<=\p{Ll})(?=\p{Lu})/gu, '[\\s-]?');

// The words written as the user writes them, whatever capitals the engine
// gave them ("tailscale" to "Tailscale") and however it split them ("silly
// tavern" to "SillyTavern"); whole words only.
const withWords = (text: string, words: readonly string[]) =>
  words
    // Longest last, so "Claude Code" has the last say over "Claude".
    .toSorted((a, b) => a.length - b.length)
    .reduce(
      (sofar, word) =>
        sofar.replace(
          new RegExp(
            `(?<![\\p{L}\\p{N}])${literally(word)}(?![\\p{L}\\p{N}])`,
            'giu',
          ),
          // A function, as `$&` in a plain replacement would mean something.
          () => word,
        ),
      text,
    );

// A mark that ends a word rather than sitting inside one: the comma of
// "Hey, are", not of "1,000", nor the stop of "3.5" or "github.com".
const AFTER_WORD = String.raw`(?=\s|$)`;
const PAUSES = new RegExp(`[,;]${AFTER_WORD}`, 'g');
const MARKS = new RegExp(`[.,;:!]+${AFTER_WORD}`, 'g');
// The full stop that ends a line (`m`: each line's `$`), but not an
// ellipsis's, nor that of "p.m.".
const LAST_STOP = /(?<!\.)(?<!\b\p{L}\.\p{L})\.(?=[ \t]*$)/gmu;
// "p.m.", which without its last stop would be "p.m".
const INITIALS = new RegExp(`\\b(\\p{L})\\.(\\p{L})\\.${AFTER_WORD}`, 'gu');

// Text in the user's style (Wispr Flow's three): formal as the engine
// wrote it; casual without its commas and last full stop; very casual with
// no capitals, and no marks but question marks.
const styled = (text: string, style: DictationStyle) => {
  switch (style) {
    case 'formal':
      return text;
    case 'casual':
      return text.replace(PAUSES, '').replace(LAST_STOP, '');
    case 'veryCasual':
      return text.replace(INITIALS, '$1$2').replace(MARKS, '').toLowerCase();
  }
};

/** What the engine `heard`, made ready to go in, written as `how` says. */
export const tidyDictation = (
  heard: string,
  { words, style }: HowToWrite,
): Dictated => {
  const spoken = withoutFillers(heard.trim()).replace(STUTTER, '$1').trim();
  const pressEnter = PRESS_ENTER.test(spoken);
  const text = spoken
    // The mark before a command stays if it ended a sentence.
    .replace(PRESS_ENTER, (_all, mark: string) =>
      /[.?!]/.test(mark) ? mark : '',
    )
    .replace(
      NEW_LINE,
      (_all, mark: string, what: string, letter: string) =>
        `${/[.?!]/.test(mark) ? mark : ''}${
          what.toLowerCase() === 'line' ? '\n' : '\n\n'
        }${letter.toUpperCase()}`,
    )
    .replace(/[ \t]+/g, ' ')
    // No space before a mark, nor a comma (an "um"'s) before a full stop.
    .replace(/ +([,.?!])/g, '$1')
    .replace(/,+([.?!])/g, '$1');
  // Very casual, only the words the user asked for themselves keep their
  // capitals.
  const right = style === 'veryCasual' ? words : wordsWith(words);
  return { text: withWords(styled(text, style), right).trim(), pressEnter };
};
