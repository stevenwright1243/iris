// Whether a thread's last message ends by asking the user something (part of
// the thread watch): an agent may ask in plain words and end its turn, which
// T3 Code calls finished, like any other end.

// The most of a question that's kept: what fits a notification.
const MOST_LETTERS = 200;

/**
 * The question `text` (a message, in Markdown) ends with: the last sentence
 * of its last paragraph that ends in a question mark, or undefined if none
 * does. Judged by the question mark alone, so a request without one ("say
 * 'fix it' and I'll do it") isn't seen.
 */
export const questionAtEnd = (text: string): string | undefined => {
  // Code isn't prose: a `?` in it asks nothing.
  const prose = text
    .replace(/```[\s\S]*?(```|$)/g, '')
    .replace(/`([^`\n]*)`/g, (_, code: string) => code.replaceAll('?', ''));
  const paragraph =
    prose
      .trim()
      .split(/\n\s*\n/)
      .at(-1) ?? '';
  // A link shows as its words, without its address; bold and italics as
  // plain text.
  const plain = paragraph
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*+/g, '');
  // Sentences, line by line: each runs to a `.`, `!` or `?` (with any
  // closing quote or bracket) that a space or the line's end follows.
  const question = plain
    .split('\n')
    .flatMap((line) => line.match(/\S.*?(?:[.!?]["'”’)]*(?=\s|$)|$)/g) ?? [])
    .findLast((sentence) => /\?["'”’)]*$/.test(sentence.trim()));
  // A list's bullet or number, or a quote's mark, isn't part of it.
  const asked = question
    ?.trim()
    .replace(/^(?:[-+>]|\d+[.)])\s+/, '')
    .slice(0, MOST_LETTERS);
  return asked || undefined;
};
