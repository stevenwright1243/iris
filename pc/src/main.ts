// The main process: a Node program that owns the windows and does everything
// a page can't (files, other processes, the network). Each window's page runs
// in its own renderer process and reaches main only through preload.ts.
// See: https://www.electronjs.org/docs/latest/tutorial/process-model
import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { dataFolder, prepareFolder } from './app-data';
import { readSettings } from './settings';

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

app.whenReady().then(() => {
  // The data folder: made, with its ABOUT.md, and the settings read once to
  // check they can be. A problem is logged, never fatal.
  const folder = dataFolder(app.getPath('documents'), process.env);
  try {
    prepareFolder(folder);
    readSettings(folder);
    console.log(`Iris's data folder: ${folder}`);
  } catch (error) {
    console.error(`The data folder ${folder} couldn't be prepared:`, error);
  }
  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
