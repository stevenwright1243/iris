// VLC's answers read (pure, from Hermit Purple's vlc-tracks.ts): the track
// lists, the volume and the open file. VLC's rc interface (vlc.ts) answers
// `atrack` and `strack` with the same names as its Audio Track and Sub
// Track menus, each with its id, and a `*` on the one playing (read in VLC
// 3.0.x's oldrc.c):
//
//   +----[ Audio Track ]
//   | -1 - Disable
//   | 2 - Japanese Opus 2.0 @ 192 kb/s - [Japanese] *
//   +----[ end of Audio Track ]
//
// The header's words are in VLC's own language, so only the shapes are
// relied on here.
import type { VlcTrack } from '../../contract';

/**
 * VLC's volume in percent, from the last "audio volume" line of a reply
 * (VLC counts 256 as 100%), or undefined when there's none.
 */
export const volumeIn = (lines: string[]) => {
  const level = lines
    .map((line) => /\( audio volume: (-?\d+) \)$/.exec(line)?.[1])
    .filter((found) => found !== undefined)
    .at(-1);
  return level === undefined
    ? undefined
    : Math.round((Number(level) / 256) * 100);
};

const TRACK_LINE = /^\| (-?\d+) - (.*?)( \*)?$/;
const LIST_START = /^\+----\[ (?!end of )/;
const LIST_END = /^\+----\[ end of /;

/** The track lists in a reply from VLC, in the order they came. */
export const trackLists = (lines: string[]): VlcTrack[][] => {
  const lists: VlcTrack[][] = [];
  let list: VlcTrack[] | undefined;
  for (const line of lines) {
    if (LIST_END.test(line)) {
      if (list) {
        lists.push(list);
      }
      list = undefined;
    } else if (LIST_START.test(line)) {
      list = [];
    } else {
      const match = TRACK_LINE.exec(line);
      if (list && match) {
        list.push({
          id: Number(match[1]),
          name: match[2]!,
          playing: match[3] !== undefined,
        });
      }
    }
  }
  return lists;
};

/** The open file's address, from the last "new input" in a reply to `status`, or undefined. */
export const openFileAddress = (lines: string[]) =>
  lines
    .map((line) => /\( new input: (.*) \)$/.exec(line)?.[1])
    .filter((found) => found !== undefined)
    .at(-1);

/**
 * A reply to `is_playing`, `get_time` and `status`: whether VLC is playing
 * (the first bare number, 1 or 0), how far in (the second, in seconds), and
 * the open file's address. Lines VLC sends unasked ("status change: …")
 * aren't bare numbers, so they don't get in the way.
 */
export const playbackIn = (lines: string[]) => {
  const numbers = lines
    .map((line) => line.trim())
    .filter((line) => /^\d+$/.test(line))
    .map(Number);
  return {
    playing: numbers[0] === 1,
    seconds: numbers[1],
    address: openFileAddress(lines),
  };
};

/** The open file's name, from its address, or undefined. */
export const openFileName = (lines: string[]) => {
  const address = openFileAddress(lines);
  if (address === undefined) {
    return undefined;
  }
  const last = address.split(/[/\\]/).at(-1) ?? address;
  try {
    return decodeURIComponent(last);
  } catch {
    // Not percent-encoded after all.
    return last;
  }
};
