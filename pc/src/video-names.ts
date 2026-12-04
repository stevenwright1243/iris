// The video library's names and order (pure, from Hermit Purple's
// video-names.ts, checked there by eye against the user's whole torrents
// folder): which files are videos, names tidied for the phone, and the
// order a person would put them in.

const VIDEO = /\.(mkv|mp4|m4v|avi|webm|mov|wmv|flv|mpe?g|m2ts|ogv)$/i;

/** Whether a file is a video, by its name (not `.ts`, which there is code). */
export const isVideoFile = (name: string) => VIDEO.test(name);

/** Whether a file or folder is a sample clip (left out of the library). */
export const isSample = (name: string) => /\bsamples?\b/i.test(name);

// The first quality or encoding word, and everything after it.
const RELEASE_TAIL =
  /[\s(]+(?:\d{3,4}p|4k|blu-?ray|bdrip|brrip|bdremux|remux|web-?dl|web-?rip|hdtv|dvdrip|hdrip|x26[45]|[hx]\.?26[45]|hevc|avc|10-?bit|8-?bit|hdr10?|dual[\s-]?audio|multi[\s-]?(?:audio|subs?)|remastered|repack|extended[\s-]cut|uncut)\b.*$/i;

/**
 * A video's or folder's name tidied for the phone: no file extension, dots
 * and underscores as spaces (when the name has no spaces), no [bracketed]
 * tags, and nothing from the first quality or encoding word on. The name
 * as it is if nothing would be left.
 */
export const tidyName = (name: string) => {
  let text = name.replace(VIDEO, '');
  if (!text.includes(' ')) {
    text = text.replace(/[._]/g, ' ');
  }
  text = text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(RELEASE_TAIL, '')
    .replace(/\s*\([^)]*$/, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–]+|[\s\-–]+$/g, '');
  return text || name;
};

/**
 * Names without the words they all start with (a show's name, repeated on
 * each episode): "Gurren Lagann S01E01" and "Gurren Lagann S01E02" become
 * "S01E01" and "S01E02". Whole words only; the names as they are if there's
 * only one, or if any would be left empty.
 */
export const withoutCommonStart = (names: string[]) => {
  if (names.length < 2) {
    return names;
  }
  let common = names[0]!;
  for (const name of names) {
    while (!name.startsWith(common)) {
      common = common.slice(0, -1);
    }
  }
  const cut = Math.max(common.lastIndexOf(' '), common.lastIndexOf('-'));
  if (cut < 2) {
    return names;
  }
  const shortened = names.map((name) =>
    name.slice(cut + 1).replace(/^[\s\-–]+/, ''),
  );
  return shortened.every((name) => name !== '') ? shortened : names;
};

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/** Compares two names the way a person would order them ("2" before "10"). */
export const compareNames = (a: string, b: string) => collator.compare(a, b);
