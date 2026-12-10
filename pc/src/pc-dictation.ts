// Dictating on the PC itself: while the user holds Ctrl+Win (push-to-talk.ts),
// a small bar at the foot of the screen (dictation-page.ts) records Windows'
// default mic; once they let go, the speech engine writes it down and it's
// pasted into whatever has keyboard focus. The last one can be pasted again
// with Alt+Shift+Z. Main process only; what's dictated is kept nowhere but
// in memory.
import {
  BrowserWindow,
  clipboard,
  ClipboardItem,
  globalShortcut,
  ipcMain,
  screen,
} from 'electron';
import path from 'node:path';
import {
  DICTATION_CHANNELS,
  type BarLook,
  type FromDictationPage,
  type ToDictationPage,
} from './dictation-bridge';
import type { Dictated, HowToWrite } from './dictation-text';
import type { DiscordHush } from './discord-hush';
import { pressesForShortcut, pressesOfCode } from './keys';
import { createPushToTalk } from './push-to-talk';
import { dictate, SAMPLE_RATE, type SpeechEngine } from './speech-engine';
import type { WindowsPort } from './windows-port';

// How often the keys are looked at.
const LOOK_MS = 40;

// Discord is hushed once the keys have been held this long, so another
// shortcut that begins with them (Ctrl+Win+Left) doesn't mute the user.
const HUSH_AFTER_MS = 200;

// How long words on the bar stay.
const SAYS_MS = 2500;

// The page must hand the speech over this soon after it's told to stop.
const ENDED_LIMIT_MS = 2000;

// How long the program in focus has to read the clipboard before what was
// there before is put back; sooner, a slow one pastes that instead.
const PUT_BACK_MS = 800;

// Less speech than this is a slip of the finger: 0.3 s, two bytes a sample.
const LEAST_BYTES = 0.3 * SAMPLE_RATE * 2;

// What of the clipboard is put back: text, plain and styled, and pictures.
const KEPT_TYPES = ['text/plain', 'text/html', 'text/rtf', 'image/png'];

const BAR = { width: 480, height: 90 };

const PASTE_LAST = 'Alt+Shift+Z';

// Windows' virtual-key codes.
const CTRL = 0x11;
const ESC = 0x1b;
const ENTER = 0x0d;
const LEFT_WIN = 0x5b;
const RIGHT_WIN = 0x5c;
const MODIFIERS = [0x10, CTRL, 0x12, LEFT_WIN, RIGHT_WIN];
// No key has this code. Pressed while Win is down, it makes Windows see a
// shortcut, so letting Win go doesn't open the Start menu (AutoHotkey's
// trick).
const NO_KEY = 0xe8;
// The keys that count as another key: all but the mouse's buttons (1 to 6),
// Ctrl (three codes), Win, Esc, the media and volume keys, and that one.
const OTHER_KEYS = Array.from({ length: 0xfe - 8 }, (_, n) => n + 8).filter(
  (code) =>
    ![CTRL, 0xa2, 0xa3, LEFT_WIN, RIGHT_WIN, ESC, NO_KEY].includes(code) &&
    !(code >= 0xa6 && code <= 0xb7),
);

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Dictating on the PC, as main.ts holds it. */
export interface PcDictation {
  /** Turns it on or off; off, the keys aren't looked at. */
  turn(on: boolean): void;
  close(): void;
}

interface PcDictationOptions {
  speech: SpeechEngine;
  windows: WindowsPort;
  /** How the user wants dictations written now. */
  howToWrite: () => HowToWrite;
  /** Hushes Discord while the user speaks. */
  hush: DiscordHush;
}

/** Makes it, off. Call once, after the app is ready. */
export const createPcDictation = ({
  speech,
  windows,
  howToWrite,
  hush,
}: PcDictationOptions): PcDictation => {
  // --- The bar ---------------------------------------------------------------

  // Never takes focus (the text goes where the focus is) nor the mouse. Made
  // once and hidden between dictations, so recording starts at once.
  let bar: BrowserWindow | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  const toPage = (message: ToDictationPage) =>
    bar?.webContents.send(DICTATION_CHANNELS.toPage, message);

  const makeBar = () => {
    const made = new BrowserWindow({
      ...BAR,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // A tool window: not among the programs' windows Iris moves about.
      type: 'toolbar',
      webPreferences: {
        // Forge's Vite plugin builds it as `.cjs`, beside main.
        preload: path.join(__dirname, 'dictation-preload.cjs'),
        // A hidden window is otherwise slowed down, the mic and all.
        backgroundThrottling: false,
      },
    });
    made.setIgnoreMouseEvents(true);
    made.setAlwaysOnTop(true, 'screen-saver');
    made.webContents.on('console-message', (event) =>
      console.log(`Dictation bar: ${event.message}`),
    );
    // Crashed: the next dictation makes another.
    made.webContents.on('render-process-gone', () => {
      made.destroy();
      if (bar === made) {
        bar = undefined;
        recording?.unhush();
        recording = undefined;
      }
    });
    if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
      const url = new URL(
        'dictation-bar.html',
        MAIN_WINDOW_VITE_DEV_SERVER_URL,
      );
      void made.loadURL(url.href);
    } else {
      void made.loadFile(
        path.join(
          __dirname,
          `../renderer/${MAIN_WINDOW_VITE_NAME}/dictation-bar.html`,
        ),
      );
    }
    return made;
  };

  const show = (shown: BarLook) => {
    clearTimeout(hideTimer);
    toPage({ type: 'show', ...shown });
    if (shown.look === 'none') {
      bar?.hide();
      return;
    }
    if (bar && !bar.isVisible()) {
      // At the foot of the screen the mouse is on.
      const { workArea } = screen.getDisplayNearestPoint(
        screen.getCursorScreenPoint(),
      );
      bar.setBounds({
        ...BAR,
        x: Math.round(workArea.x + (workArea.width - BAR.width) / 2),
        y: workArea.y + workArea.height - BAR.height,
      });
      bar.showInactive();
    }
    if (shown.look === 'says') {
      hideTimer = setTimeout(() => show({ look: 'none' }), SAYS_MS);
    }
  };

  // --- Putting the text in -------------------------------------------------------

  let last: Dictated | undefined;

  // Once no Ctrl, Win, Alt or Shift is down (the user's fingers leave the
  // keys one after the other), so Ctrl+V isn't Ctrl+Win+V. At most a second.
  const keysLetGo = async () => {
    for (let waited = 0; waited < 1000; waited += 20) {
      if (!MODIFIERS.some(windows.isKeyDown)) {
        return;
      }
      await wait(20);
    }
  };

  // A way to put back what's on the clipboard now; undefined when it
  // couldn't all be put back (copied files, say).
  const clipboardKept = async () => {
    try {
      const items = await clipboard.read();
      const types = items.flatMap((item) => item.types);
      if (types.length === 0) {
        return async () => clipboard.clear();
      }
      if (
        types.includes('text/uri-list') ||
        !types.some((type) => KEPT_TYPES.includes(type))
      ) {
        return undefined;
      }
      // Read now: once the clipboard changes, they're gone.
      const kept = await Promise.all(
        items.map(async (item) => {
          const each: Record<string, Blob> = {};
          for (const type of item.types) {
            if (KEPT_TYPES.includes(type)) {
              // `as`: only a bookmark's isn't a `Blob`.
              each[type] = (await item.getType(type)) as Blob;
            }
          }
          return each;
        }),
      );
      return () =>
        clipboard.write(
          kept
            .filter((each) => Object.keys(each).length > 0)
            .map((each) => new ClipboardItem(each)),
        );
    } catch (error) {
      console.error("The clipboard couldn't be read:", error);
      return undefined;
    }
  };

  // Puts a dictation into whatever has keyboard focus: pasted, which every
  // program takes as one piece; or typed, if pasting would lose what's on
  // the clipboard.
  const putIn = async ({ text, pressEnter }: Dictated) => {
    await keysLetGo();
    if (text) {
      // A space after, so the next one doesn't run into it.
      const whole = pressEnter ? text : `${text} `;
      const putBack = await clipboardKept();
      if (putBack) {
        await clipboard.writeText(whole);
        windows.sendKeys(pressesForShortcut('paste'));
        setTimeout(async () => {
          try {
            // Unless something else has been copied meanwhile.
            if ((await clipboard.readText()) === whole) {
              await putBack();
            }
          } catch (error) {
            console.error("The clipboard wasn't put back:", error);
          }
        }, PUT_BACK_MS);
      } else {
        windows.typeText(whole);
      }
    }
    if (pressEnter) {
      // Once the program has the text.
      await wait(text ? 150 : 0);
      windows.sendKeys(pressesOfCode(ENTER));
    }
  };

  // --- Recording -----------------------------------------------------------------

  // The dictation being recorded, if one is.
  interface Recording {
    id: number;
    heard: Uint8Array[];
    /** Called once the page has handed everything over. */
    ended: () => void;
    /** Ends Discord's hush, if it began. */
    unhush: () => void;
  }
  let nextId = 1;
  let recording: Recording | undefined;
  // The one the user has finished, whose last moment is still to come.
  let ending: Recording | undefined;

  ipcMain.on(
    DICTATION_CHANNELS.fromPage,
    (event, message: FromDictationPage) => {
      const from = [recording, ending].find((each) => each?.id === message.id);
      if (event.sender !== bar?.webContents || !from) {
        return;
      }
      if (message.type === 'speech') {
        from.heard.push(message.pcm);
      } else if (message.type === 'ended') {
        from.ended();
      } else {
        console.error(`The mic didn't open: ${message.reason}`);
        from.unhush();
        if (recording === from) {
          recording = undefined;
        }
        show({ look: 'says', text: "Windows didn't open the mic." });
      }
    },
  );

  const finish = async () => {
    const finishing = recording;
    if (!finishing) {
      return;
    }
    recording = undefined;
    ending = finishing;
    show({ look: 'working' });
    await Promise.race([
      new Promise<void>((resolve) => {
        finishing.ended = resolve;
        toPage({ type: 'stop', id: finishing.id });
      }),
      wait(ENDED_LIMIT_MS),
    ]);
    finishing.unhush();
    // Another dictation may have begun meanwhile: the bar is that one's.
    const showIfFree = (shown: BarLook) => {
      if (!recording) {
        show(shown);
      }
    };
    const pcm = Buffer.concat(finishing.heard);
    if (pcm.length < LEAST_BYTES) {
      showIfFree({ look: 'says', text: 'The mic heard nothing.' });
      return;
    }
    try {
      const dictated = await dictate(speech, pcm, howToWrite());
      if (!dictated.text && !dictated.pressEnter) {
        showIfFree({ look: 'says', text: 'No words heard.' });
        return;
      }
      last = dictated;
      showIfFree({ look: 'none' });
      await putIn(dictated);
    } catch (error) {
      const problem = error instanceof Error ? error.message : String(error);
      console.error(`Dictation failed: ${problem}`);
      showIfFree({ look: 'says', text: problem });
    }
  };

  const talk = createPushToTalk({
    start: () => {
      windows.sendKeys(pressesOfCode(NO_KEY));
      speech.warm();
      bar ??= makeBar();
      const begun: Recording = {
        id: nextId++,
        heard: [],
        ended: () => {},
        unhush: () => {},
      };
      recording = begun;
      setTimeout(() => {
        if (recording === begun) {
          begun.unhush = hush.begin();
        }
      }, HUSH_AFTER_MS);
      toPage({ type: 'start', id: recording.id });
      show({ look: 'listening', handsFree: false });
    },
    handsFree: () => show({ look: 'listening', handsFree: true }),
    finish: () => void finish(),
    cancel: () => {
      if (recording) {
        toPage({ type: 'drop', id: recording.id });
        recording.unhush();
        recording = undefined;
      }
      show({ look: 'none' });
    },
  });

  let looking: ReturnType<typeof setInterval> | undefined;
  const look = () => {
    const { isKeyDown } = windows;
    const down =
      isKeyDown(CTRL) && (isKeyDown(LEFT_WIN) || isKeyDown(RIGHT_WIN));
    talk.look(
      {
        talk: down,
        esc: talk.talking() && isKeyDown(ESC),
        // Two hundred keys: looked at only when it matters.
        other: (down || talk.talking()) && OTHER_KEYS.some(isKeyDown),
      },
      Date.now(),
    );
  };

  const turn = (on: boolean) => {
    if (on && !looking) {
      bar ??= makeBar();
      looking = setInterval(look, LOOK_MS);
      const taken = globalShortcut.register(PASTE_LAST, () => {
        if (last) {
          void putIn(last);
        }
      });
      if (!taken) {
        console.error(`Another program has ${PASTE_LAST}.`);
      }
    } else if (!on && looking) {
      clearInterval(looking);
      looking = undefined;
      globalShortcut.unregister(PASTE_LAST);
      recording?.unhush();
      recording = undefined;
      clearTimeout(hideTimer);
      bar?.destroy();
      bar = undefined;
    }
  };

  return { turn, close: () => turn(false) };
};
