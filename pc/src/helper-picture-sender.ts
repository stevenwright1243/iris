// The picture sender used when the picture helper is built: the picture
// helper (picture-helper/, a Rust program) captures and encodes the LG on
// the graphics card and sends it by WebRTC itself, the way Apollo does,
// where Chromium's capture managed about 32 frames a second beside a game.
// This starts the helper for each viewer, ends it when the viewer leaves,
// and passes their messages between them: the helper's are JSON lines on
// its stdout (its offer, then its senderStats each second, or `failed`),
// the viewer's go to its stdin the same way, and what it says on stderr
// goes to the log. The phone app is the same for either sender.
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { PictureOffer, SenderStats } from './contract';
import { pictureFailed } from './contract';
import type { PictureSender } from './picture';

/**
 * Starts the helper (`iris-picture serve`) sending `monitor` (a device
 * name, for its `IRIS_PICTURE_MONITOR`), or the LG without one; tests stand
 * in a fake.
 */
export type StartHelper = (monitor?: string) => ChildProcessWithoutNullStreams;

/** What the helper says on stdout. */
export type FromHelper = PictureOffer | SenderStats | HelperFailed;

/** The helper couldn't send the picture: why, in words for the user. */
export interface HelperFailed {
  type: 'failed';
  reason: string;
}

/**
 * The message in a line of the helper's stdout, or undefined if it isn't
 * one. Only the message's own fields are kept.
 */
export const helperMessageIn = (line: string): FromHelper | undefined => {
  let body: unknown;
  try {
    body = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const b = body as Record<string, unknown>;
  if (b.type === 'offer' && typeof b.sdp === 'string') {
    return { type: 'offer', sdp: b.sdp };
  }
  if (b.type === 'failed' && typeof b.reason === 'string') {
    return { type: 'failed', reason: b.reason };
  }
  const numbers = ['width', 'height', 'fps', 'mbps', 'encodeMs'] as const;
  if (
    b.type === 'senderStats' &&
    typeof b.encoder === 'string' &&
    typeof b.limitedBy === 'string' &&
    (b.sound === 'stereo' || b.sound === 'mono' || b.sound === 'none') &&
    numbers.every((name) => typeof b[name] === 'number')
  ) {
    return {
      type: 'senderStats',
      encoder: b.encoder,
      // `as number`: checked just above.
      width: b.width as number,
      height: b.height as number,
      fps: b.fps as number,
      mbps: b.mbps as number,
      encodeMs: b.encodeMs as number,
      limitedBy: b.limitedBy,
      sound: b.sound,
      ...(typeof b.mic === 'boolean' ? { mic: b.mic } : {}),
    };
  }
  return undefined;
};

/** The picture sender that runs the helper, started by `startHelper`. */
export const helperPictureSender = (
  startHelper: StartHelper,
): PictureSender => {
  // The helper for the viewer now, while there is one.
  let helper: ChildProcessWithoutNullStreams | undefined;

  const end = () => {
    const ending = helper;
    helper = undefined;
    // Closing its stdin is its sign to stop; it's ended anyway.
    ending?.stdin.end();
    ending?.kill();
  };

  return {
    start: (toViewer, monitor) => {
      end();
      const started = startHelper(monitor);
      helper = started;
      // Only the current helper is heard: one replaced may still say
      // something on its way out.
      const current = () => helper === started;
      let failed = false;
      const fail = (reason: string) => {
        failed = true;
        console.error(`The picture went wrong: ${reason}`);
        toViewer(pictureFailed(reason));
      };
      createInterface({ input: started.stdout }).on('line', (line) => {
        if (!current()) return;
        const message = helperMessageIn(line);
        if (!message) {
          console.log(`Picture helper (not understood): ${line}`);
        } else if (message.type === 'failed') {
          fail(message.reason);
        } else {
          toViewer(message);
        }
      });
      createInterface({ input: started.stderr }).on('line', (line) =>
        console.log(`Picture helper: ${line}`),
      );
      // A write after it has stopped fails; its exit says why.
      started.stdin.on('error', () => {});
      started.on('error', (error) => {
        if (!current()) return;
        helper = undefined;
        fail(`its helper wouldn't start (${error.message}).`);
      });
      started.on('exit', (code) => {
        if (!current()) return;
        helper = undefined;
        if (!failed) {
          fail(`its helper stopped (exit code ${String(code)}).`);
        }
      });
    },
    fromViewer: (message) => {
      helper?.stdin.write(`${JSON.stringify(message)}\n`);
    },
    stop: () => {
      if (helper) {
        console.log('The picture stopped: its viewer left.');
      }
      end();
    },
  };
};
