// The phone's diagnostics (`POST /phone-log`): what the phone app saw,
// written to phone-log.txt in the data folder, one line each, so an agent
// working on the phone app can read what happened on the phone without the
// user recording the screen (the retro of 2026-12-09: four videos to find
// why the picture didn't move). Sent only while the phone's "Send
// diagnostics to the PC" is on.
import fs from 'node:fs';
import type { PhoneLog } from './contract';

type Line = PhoneLog['lines'][number];

// The most lines in one message, and the most characters in a tag or a
// text: the phone sends a second's worth at a time, a few at most.
const MAX_LINES = 200;
const MAX_TAG = 40;
const MAX_TEXT = 2000;

/** The size the log grows to before it's moved to phone-log.old.txt (one old copy kept). */
export const PHONE_LOG_MAX_BYTES = 1024 * 1024;

const isLine = (line: unknown): line is Line => {
  if (typeof line !== 'object' || line === null) {
    return false;
  }
  const { at, tag, text } = line as Record<string, unknown>;
  return (
    typeof at === 'string' &&
    at.length <= 40 &&
    typeof tag === 'string' &&
    tag.length <= MAX_TAG &&
    typeof text === 'string' &&
    text.length <= MAX_TEXT
  );
};

/** The lines of a phone log message, or undefined if it isn't one. */
export const phoneLogIn = (body: unknown): Line[] | undefined => {
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const { type, lines } = body as Record<string, unknown>;
  if (
    type !== 'phoneLog' ||
    !Array.isArray(lines) ||
    lines.length > MAX_LINES ||
    !lines.every(isLine)
  ) {
    return undefined;
  }
  return lines;
};

// One line in the file: when, the tag, the text, with any line break in
// the text made a space, so each entry stays one line.
const asText = ({ at, tag, text }: Line) =>
  `${at} ${tag} ${text.replace(/[\r\n]+/g, ' ')}\n`;

/**
 * Adds [lines] to [file], first moving it to `<name>.old.txt` once it's
 * [maxBytes] or more (replacing the old copy). Returns false if it couldn't
 * be written.
 */
export const appendPhoneLog = (
  file: string,
  lines: Line[],
  maxBytes = PHONE_LOG_MAX_BYTES,
): boolean => {
  try {
    if (fs.existsSync(file) && fs.statSync(file).size >= maxBytes) {
      fs.renameSync(file, file.replace(/\.txt$/, '') + '.old.txt');
    }
    fs.appendFileSync(file, lines.map(asText).join(''), 'utf8');
    return true;
  } catch (error) {
    console.error(`The phone's log couldn't be written to ${file}:`, error);
    return false;
  }
};
