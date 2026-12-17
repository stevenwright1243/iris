// What the user dictated, made ready to go into a text field (pure logic): the
// speech engine's words with the "um"s and stutters taken out, the spoken
// commands ("new line", "press enter") carried out, and the user's own
// words written as they write them. Plain rules rather than a language
// model: the research (.scratch/dictation/spec.md) found the small ones that
// run fast enough on the CPU drop or invent words.

import type { DictationStyle } from './contract';

/**
 * How the user wants dictations written: their own words, a line each as
 * their list holds them (`userWord` reads a line), and their style.
 */
export interface HowToWrite {
  words: readonly string[];
  style: DictationStyle;
}

/**
 * One of the user's words: how they `write` it, and what the speech engine
 * has been `heard` to write in its place ("mellow", for the name "Melo"),
 * if anything.
 */
export interface UserWord {
  write: string;
  heard: readonly string[];
}

/**
 * A line of the user's list as a word: the word alone ("Tailscale"), or
 * with what's heard in its place after an equals sign, commas between
 * ("Melo = mellow, mello"). Undefined for a line with no word.
 */
export const userWord = (line: string): UserWord | undefined => {
  // (`[write = '', ...rest]`: the first piece, and a list of the others.)
  const [write = '', ...rest] = line.split('=');
  const heard = rest
    .join('=')
    .split(',')
    .map((each) => each.trim())
    .filter((each) => each);
  return write.trim() ? { write: write.trim(), heard } : undefined;
};

// A word as a line of the list, which `userWord` reads back.
const lineOf = ({ write, heard }: UserWord) =>
  heard.length ? `${write} = ${heard.join(', ')}` : write;

// Whether two words are the same but for their capitals.
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The user's list with a word added, written as `write`, and `heard` (if
 * any) as something the engine writes in its place: beside what's already
 * heard for that word, and no longer heard for any other. Undefined if it
 * can't be a line of the list (no word; an equals sign, comma or line break
 * in either).
 */
export const withWordAdded = (
  lines: readonly string[],
  write: string,
  heard = '',
): string[] | undefined => {
  const word = write.trim();
  // (Heard as it's written is no more than the word itself.)
  const said = same(heard.trim(), word) ? '' : heard.trim();
  if (!word || /[=,\r\n]/.test(word + said)) {
    return undefined;
  }
  const words = lines
    .map(userWord)
    .filter((each) => each !== undefined)
    .map((each) => ({
      ...each,
      heard: each.heard.filter((one) => !same(one, said)),
    }));
  const before = words.find((each) => same(each.write, word));
  const added = {
    write: word,
    heard: [...(before?.heard ?? []), ...(said ? [said] : [])],
  };
  return (
    before
      ? words.map((each) => (each === before ? added : each))
      : [...words, added]
  ).map(lineOf);
};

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

// The user's list (`own`, a line each) as words.
const ownWords = (own: readonly string[]): UserWord[] =>
  own.map(userWord).filter((each) => each !== undefined);

/** The words to get right: Iris's own, then the user's (`own`, a line each), whose spelling wins. */
export const wordsWith = (own: readonly string[]): UserWord[] => {
  const theirs = ownWords(own);
  return [
    ...BASE_WORDS.filter(
      (word) => !theirs.some((each) => same(each.write, word)),
    ).map((write) => ({ write, heard: [] })),
    ...theirs,
  ];
};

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
// gave them ("tailscale" to "Tailscale"), however it split them ("silly
// tavern" to "SillyTavern"), and whatever it's been heard to write in their
// place ("mellow" to "Melo", wherever it's said: the engine can't tell a
// name from the word it sounds like); whole words only.
const withWords = (text: string, words: readonly UserWord[]) =>
  words
    // Each thing to look for, with the word to write there. (`flatMap`: a
    // list from each word, joined into one.)
    .flatMap(({ write, heard }) =>
      [write, ...heard].map((found) => ({ found, write })),
    )
    // Longest last, so "Claude Code" has the last say over "Claude".
    .toSorted((a, b) => a.found.length - b.found.length)
    .reduce(
      (sofar, { found, write }) =>
        sofar.replace(
          new RegExp(
            `(?<![\\p{L}\\p{N}])${literally(found)}(?![\\p{L}\\p{N}])`,
            'giu',
          ),
          // A function, as `$&` in a plain replacement would mean something.
          () => write,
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
  const right = style === 'veryCasual' ? ownWords(words) : wordsWith(words);
  return { text: withWords(styled(text, style), right).trim(), pressEnter };
};
