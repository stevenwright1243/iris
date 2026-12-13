// The VLC panel's video library (main process), from Hermit Purple's
// video-library.ts (the user's ask there, 2026-11-20: a better way than
// VLC's Open dialog to pick a video): the titles in the user's videos
// folder (their torrents folder), the videos in each, what's up next after
// the last one watched, and which videos to play from one (it and the rest
// of its folder, queued). The folder holds programs and games too, so a
// title is only a folder with videos in it (or a video). Sample clips are
// left out. Only a video inside the folder is ever played.
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  LibraryTitle,
  LibraryVideo,
  UpNext,
  WatchedVideo,
} from '../../contract';
import {
  compareNames,
  isSample,
  isVideoFile,
  tidyName,
  withoutCommonStart,
} from './video-names';

/** The user's videos folder (their only one; a setting once another is wanted). */
export const VIDEOS_FOLDER = 'D:\\Torrents';

// How deep to look for videos in a title (seasons, extras).
const DEEPEST = 6;
// How long the titles are kept before the folder is read again (about 15 ms
// for 144 titles, measured in Hermit Purple).
const KEEP_TITLES_MS = 60_000;
// The most videos queued after the one played.
const MOST_QUEUED = 40;

const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// A folder's entries, or none if it can't be read.
const entriesOf = async (folder: string) => {
  try {
    return await fs.readdir(folder, { withFileTypes: true });
  } catch {
    return [];
  }
};

// The videos anywhere under a folder (to `DEEPEST`), samples left out.
const videosUnder = async (folder: string, depth = 0): Promise<string[]> => {
  const found = await Promise.all(
    (await entriesOf(folder))
      .filter((entry) => !isSample(entry.name))
      .map((entry) => {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) {
          return depth < DEEPEST ? videosUnder(full, depth + 1) : [];
        }
        return entry.isFile() && isVideoFile(entry.name) ? [full] : [];
      }),
  );
  return found.flat();
};

// The videos straight in a folder, in order.
const videosIn = async (folder: string) =>
  (await entriesOf(folder))
    .filter(
      (entry) =>
        entry.isFile() && isVideoFile(entry.name) && !isSample(entry.name),
    )
    .map((entry) => path.join(folder, entry.name))
    .sort((a, b) => compareNames(path.basename(a), path.basename(b)));

// When a file or folder was made (downloaded); its last change if Windows
// doesn't say.
const addedAt = async (file: string) => {
  try {
    const stats = await fs.stat(file);
    return new Date(stats.birthtimeMs || stats.mtimeMs).toISOString();
  } catch {
    return new Date(0).toISOString();
  }
};

/** The video library over a videos folder (the user's unless given). */
export const videoLibrary = (folder = VIDEOS_FOLDER) => {
  // Whether a path is inside the folder (not the folder itself).
  const inFolder = (file: string) =>
    path
      .resolve(file)
      .toLowerCase()
      .startsWith(path.resolve(folder).toLowerCase() + path.sep);

  let kept: { at: number; titles: LibraryTitle[] } | undefined;

  const titles = async () => {
    if (kept && Date.now() - kept.at < KEEP_TITLES_MS) {
      return kept.titles;
    }
    const found = await Promise.all(
      (await entriesOf(folder))
        .filter((entry) => !isSample(entry.name))
        .map(async (entry): Promise<LibraryTitle | undefined> => {
          const full = path.join(folder, entry.name);
          const videos = entry.isDirectory()
            ? (await videosUnder(full)).length
            : entry.isFile() && isVideoFile(entry.name)
              ? 1
              : 0;
          return videos === 0
            ? undefined
            : {
                path: full,
                name: tidyName(entry.name),
                videos,
                addedAt: await addedAt(full),
              };
        }),
    );
    kept = {
      at: Date.now(),
      titles: found.filter((title) => title !== undefined),
    };
    return kept.titles;
  };

  // The title a video in the folder belongs to: the entry it's under.
  const titleOf = (file: string) =>
    path.join(folder, path.relative(folder, file).split(path.sep)[0]!);

  // The video after the last one watched that's in the folder, in its own
  // folder; none when that was the last there.
  const upNextAfter = async (history: WatchedVideo[]) => {
    const last = history.find((video) => inFolder(video.file));
    if (!last) {
      return undefined;
    }
    const neighbours = await videosIn(path.dirname(last.file));
    const at = neighbours.findIndex((file) => samePath(file, last.file));
    const next = at === -1 ? undefined : neighbours[at + 1];
    return next === undefined
      ? undefined
      : ({
          file: next,
          name: tidyName(path.basename(next)),
          title: tidyName(path.basename(titleOf(next))),
        } satisfies UpNext);
  };

  return {
    folder,

    /** The titles and what's up next; `found` false without the folder. */
    library: async (history: WatchedVideo[]) => {
      try {
        if (!(await fs.stat(folder)).isDirectory()) {
          throw new Error('not a folder');
        }
      } catch {
        return { found: false, titles: [] as LibraryTitle[] };
      }
      const upNext = await upNextAfter(history);
      return {
        found: true,
        titles: await titles(),
        ...(upNext ? { upNext } : {}),
      };
    },

    /**
     * A title's videos, in order: by their subfolders (each a heading),
     * then by name, numbers by value; within a subfolder, the words every
     * name starts with go. Undefined for a path that isn't in the folder.
     */
    titleVideos: async (
      title: string,
      history: WatchedVideo[],
    ): Promise<LibraryVideo[] | undefined> => {
      if (!inFolder(title)) {
        return undefined;
      }
      const film = isVideoFile(title);
      const files = film ? [title] : await videosUnder(title);
      const base = film ? path.dirname(title) : title;
      const placed = files.map((file) => ({
        file,
        folder: path.relative(base, path.dirname(file)),
      }));
      placed.sort(
        (a, b) =>
          compareNames(a.folder, b.folder) ||
          compareNames(path.basename(a.file), path.basename(b.file)),
      );
      const videos: LibraryVideo[] = [];
      for (const subfolder of new Set(placed.map((each) => each.folder))) {
        const inGroup = placed.filter((each) => each.folder === subfolder);
        const names = withoutCommonStart(
          inGroup.map((each) => tidyName(path.basename(each.file))),
        );
        const group = subfolder
          .split(path.sep)
          .filter((part) => part !== '')
          .map(tidyName)
          .join(' › ');
        inGroup.forEach((each, i) => {
          videos.push({
            file: each.file,
            name: names[i]!,
            group,
            watched: history.some((video) => samePath(video.file, each.file)),
          });
        });
      }
      return videos;
    },

    /**
     * The videos to play for a tap: it, then up to 40 after it in its own
     * folder (so VLC's Next video goes on through the season). Undefined
     * for a file that isn't a video in the folder.
     */
    toPlay: async (file: string) => {
      if (!inFolder(file) || !isVideoFile(file)) {
        return undefined;
      }
      const neighbours = await videosIn(path.dirname(file));
      const at = neighbours.findIndex((each) => samePath(each, file));
      return at === -1 ? undefined : neighbours.slice(at, at + 1 + MOST_QUEUED);
    },
  };
};

export type VideoLibrary = ReturnType<typeof videoLibrary>;
