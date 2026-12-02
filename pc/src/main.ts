// The main process: a Node program that owns the windows and does everything
// a page can't (files, other processes, the network). Each window's page runs
// in its own renderer process and reaches main only through preload.ts.
// See: https://www.electronjs.org/docs/latest/tutorial/process-model
import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { dataFolder, prepareFolder } from './app-data';
import { createIrisCore, type IrisCore } from './iris-core';
import { realWindowsPort } from './real-windows-port';
import { startServer } from './server';
import type { WindowsPort } from './windows-port';

// The Squirrel installer starts the app with special flags while installing
// and uninstalling (to make shortcuts); quit straight away when it does.
if (started) {
  app.quit();
}

// The settings window. For now only a placeholder page; ticket 11 fills it
// and hides the app to the tray.
const createWindow = () => {
  const window = new BrowserWindow({
    width: 480,
    height: 360,
    title: 'Iris',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  // In development the page comes from Vite's dev server (it reloads on
  // changes); in a packaged build, from the files built beside main.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    window.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    window.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }
};

// How long to wait before asking again for the PC's Tailscale address, or
// trying again to listen on it.
const RETRY_MS = 5000;

// Listens on the PC's Tailscale address (never on every address), trying
// again every few seconds until Tailscale is up and the port is free.
// Ticket 11 shows this in the tray.
const serve = async (core: IrisCore, windows: WindowsPort) => {
  for (;;) {
    const host = await windows.tailscaleAddress();
    const { port } = core.settings();
    if (host) {
      try {
        await startServer({ core, windows, host, port });
        console.log(`Iris is listening on ${host}:${port}`);
        return;
      } catch (error) {
        console.error(`Iris couldn't listen on ${host}:${port}:`, error);
      }
    } else {
      console.log('Waiting for Tailscale...');
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
};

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
  const windows = realWindowsPort();
  app.on('will-quit', () => windows.close());
  void serve(createIrisCore(folder, windows), windows);
  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
