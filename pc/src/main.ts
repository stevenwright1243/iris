// The main process: a Node program that owns the windows and does everything
// a page can't (files, other processes, the network). Each window's page runs
// in its own renderer process and reaches main only through preload.ts.
// See: https://www.electronjs.org/docs/latest/tutorial/process-model
import { app, BrowserWindow, ipcMain, nativeImage, screen } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { dataFolder, prepareFolder } from './app-data';
import type { SettingsWindowEvents } from './bridge';
import { createDiscordHush } from './discord-hush';
import { helperPictureSender } from './helper-picture-sender';
import { discordPhoneMic, powerShellScript } from './phone-mic';
import { createIrisCore } from './iris-core';
import { createPcDictation } from './pc-dictation';
import { realSpeechEngine } from './real-speech-engine';
import { PICTURE_SWITCHES, realPictureSender } from './picture-sender';
import { realWindowsPort } from './real-windows-port';
import { LG_PUT_BACK_MS, startServer } from './server';
import { VIDEOS_FOLDER } from './apps/vlc/video-library';
import { watchVlcStalls } from './apps/vlc/vlc-stall';
import { watchVlcVideos } from './apps/vlc/vlc-watch';
import { settingsWindowCalls } from './settings-window-calls';
import { keepTaskbarAutoHiding } from './taskbar-watch';
import {
  closeTaskbarPopup,
  reapplyTaskbarAutoHide,
  taskbarAutoHides,
  taskbarSnapshot,
  taskbarWantsAutoHide,
} from './win32';
import { createTray, openFolder } from './tray';
// The window's icon (the packaged .exe has it too, from forge.config.mts;
// this one also shows in development). `?inline`: see tray.ts.
import windowIcon from '../assets/icon.png?inline';

// The Squirrel installer starts the app with special flags while installing
// and uninstalling (to make shortcuts); quit straight away when it does.
if (started) {
  app.quit();
}

// Chromium's settings for the picture, which only take effect if set before
// the app is ready.
for (const [name, value] of PICTURE_SWITCHES) {
  app.commandLine.appendSwitch(name, value);
}

// The settings window while it's open; closing it leaves Iris running in
// the tray.
let settingsWindow: BrowserWindow | undefined;

// Opens the settings window, or brings it to the front if it's open.
const openSettings = () => {
  if (settingsWindow) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  const window = new BrowserWindow({
    width: 640,
    height: 760,
    title: 'Iris',
    icon: nativeImage.createFromDataURL(windowIcon),
    autoHideMenuBar: true,
    webPreferences: {
      // Forge's Vite plugin builds it as `.cjs`, beside main.
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  window.on('closed', () => (settingsWindow = undefined));
  settingsWindow = window;
  // In development the page comes from Vite's dev server (it reloads on
  // changes); in a packaged build, from the files built beside main.
  // (`void`: the page loads on its own; nothing waits for it.)
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    void window.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    void window.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }
};

// What event `K`'s callback is handed: the first parameter (`[0]`) of the
// callback, which is itself the event's first parameter.
type EventPayload<K extends keyof SettingsWindowEvents> = Parameters<
  Parameters<SettingsWindowEvents[K]>[0]
>[0];

// Sends the settings window an event, if it's open. `K extends ...`: the
// payload's type follows from the event's name.
const sendEvent = <K extends keyof SettingsWindowEvents>(
  name: K,
  payload: EventPayload<K>,
) => settingsWindow?.webContents.send(name, payload);

app.whenReady().then(() => {
  // The data folder: made, with its ABOUT.md. A problem is logged; Iris
  // then runs on its default settings.
  const folder = dataFolder(app.getPath('documents'), process.env);
  try {
    prepareFolder(folder);
    console.log(`Iris's data folder: ${folder}`);
  } catch (error) {
    console.error(`The data folder ${folder} couldn't be prepared:`, error);
  }
  // One Windows port for the whole app: its PowerShell (for the process
  // list) is ended when the app quits.
  const windows = realWindowsPort({
    discordApiFile: path.join(folder, 'discord-api.json'),
  });
  // Hermit Purple's picks are copied once from its own data folder (only
  // read), wherever Iris's is: a trial's scratch folder too.
  const core = createIrisCore(folder, windows, {
    hermitPurpleFolder: path.join(
      app.getPath('documents'),
      'Apps',
      'Hermit Purple',
    ),
    // File Explorer's menu starts with these (the user's ask, 2026-12-04).
    startingFolders: [app.getPath('desktop'), VIDEOS_FOLDER, 'C:\\AI'],
    // The user's AI stack, in its own repo (.scratch/ai-stack/).
    stackFile: 'C:\\AI\\ai-stack\\stack.json',
  });
  // Listens on the PC's Tailscale address once there is one.
  // The picture helper sends the picture when it's been built
  // (`cargo build --release` in picture-helper/, beside pc/); otherwise
  // Chromium does. IRIS_PICTURE_HELPER names another helper, or `off`
  // keeps Chromium.
  const helper =
    process.env.IRIS_PICTURE_HELPER ??
    path.join(
      app.getAppPath(),
      '../picture-helper/target/release/iris-picture.exe',
    );
  const useHelper = helper !== 'off' && fs.existsSync(helper);
  console.log(
    useHelper
      ? `The picture: sent by the helper, ${helper}`
      : 'The picture: sent by Chromium',
  );
  // Dictation: the phone's (through the server) and the PC's own share the
  // speech engine.
  const speech = realSpeechEngine();
  const hush = createDiscordHush(windows);
  const server = startServer({
    speech,
    hush,
    core,
    windows,
    picture: useHelper
      ? helperPictureSender((monitor) =>
          spawn(helper, ['serve'], {
            windowsHide: true,
            // The monitor to send (the HP, while it's the active
            // monitor); the LG without it.
            env: monitor
              ? { ...process.env, IRIS_PICTURE_MONITOR: monitor }
              : process.env,
          }),
        )
      : realPictureSender(windows.lgBounds),
    lgWhileViewing: { putBackMs: LG_PUT_BACK_MS },
    // The zoom pad's mic button switches Discord to Steam's virtual mic,
    // where the helper plays the phone's mic; the Voice tools' script (in
    // tools/, beside pc/) readies that mic.
    phoneMic: discordPhoneMic({
      run: powerShellScript(
        path.join(app.getAppPath(), '../tools/voice/voice-mic.ps1'),
      ),
      discord: windows,
      file: path.join(folder, 'discord-devices.json'),
      windowsFile: path.join(folder, 'voice-devices.json'),
    }),
    // The phone's diagnostics, for an agent working on the phone app.
    phoneLogFile: path.join(folder, 'phone-log.txt'),
  });

  // The settings window's calls, each on the IPC channel of its own name
  // (`Object.entries`: each name with its call). Whatever the page sends is
  // checked by the call itself; `as` lets the page's arguments, typed
  // `unknown`, through to calls that take something narrower.
  const calls = settingsWindowCalls(core, windows, server);
  for (const [name, call] of Object.entries(calls)) {
    ipcMain.handle(name, (_event, ...args: unknown[]) =>
      (call as (...given: unknown[]) => unknown)(...args),
    );
  }
  core.onChange((state) => sendEvent('onState', state));
  core.onPhoneChange((phone) => sendEvent('onPhone', phone));
  core.onUnusableChange((entries) => sendEvent('onUnusable', entries));

  // The PC's own: not in a run on another data folder (an agent's, a
  // trial's), where the keys would be the user's everyday Iris's too.
  const dictation = createPcDictation({
    speech,
    windows,
    howToWrite: core.howToWrite,
    hush,
  });
  const mayDictate = process.env.IRIS_DATA_DIR === undefined;
  dictation.turn(mayDictate && core.settings().pcDictation);

  const tray = createTray({
    dictation: {
      on: core.settings().pcDictation,
      turn: (on) => {
        const answer = core.setPcDictation(on);
        if (!answer.ok) {
          console.error(`Dictation's switch: ${answer.error.message}`);
        }
        dictation.turn(mayDictate && on);
      },
    },
    openSettings,
    openDataFolder: () => void openFolder(folder),
    quit: () => app.quit(),
  });
  tray.showStatus(server.status());
  server.onStatus((status) => {
    tray.showStatus(status);
    sendEvent('onStatus', status);
  });

  // The watch history: each video VLC plays, recorded as it starts.
  const stopWatchingVlc = watchVlcVideos(windows, (video) => {
    const answer = core.recordWatched(video);
    if (!answer.ok) {
      console.error(`A watched video wasn't saved: ${answer.error.message}`);
    }
  });
  // VLC's stalls: a video whose clock stands still while playing is
  // reopened at that second (vlc-stall.ts).
  const stopWatchingVlcStalls = watchVlcStalls(windows, (line) =>
    console.log(line),
  );

  // The LG's taskbar kept auto-hiding through screen changes.
  const stopWatchingTaskbar = keepTaskbarAutoHiding(
    {
      wantsAutoHide: taskbarWantsAutoHide,
      autoHides: taskbarAutoHides,
      reapplyAutoHide: reapplyTaskbarAutoHide,
      snapshot: taskbarSnapshot,
      closePopup: closeTaskbarPopup,
    },
    (listener) => {
      screen.on('display-added', listener);
      screen.on('display-removed', listener);
      screen.on('display-metrics-changed', listener);
      return () => {
        screen.off('display-added', listener);
        screen.off('display-removed', listener);
        screen.off('display-metrics-changed', listener);
      };
    },
  );

  app.on('will-quit', () => {
    // Not waited for: Electron doesn't wait here, and the process ending
    // closes whatever's left.
    stopWatchingVlc();
    stopWatchingVlcStalls();
    stopWatchingTaskbar();
    dictation.close();
    hush.close();
    speech.close();
    void server.close();
    core.close();
    windows.close();
  });
  // Iris starts in the tray, with no window (the user's ask, 2026-12-05):
  // the tray icon opens the settings window. Only while no phone is let in
  // yet (a first run) does the window open by itself, since there's
  // something to set up there.
  if (!core.settings().allowedPhone) {
    openSettings();
  }
});

// Closing the settings window (its X) leaves Iris running in the tray (a
// listener here stops Electron's default of quitting); only the tray menu's
// "Quit Iris" ends it.
app.on('window-all-closed', () => {});
