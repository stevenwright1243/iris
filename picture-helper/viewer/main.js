// A stand-in for the phone app: starts the picture helper (`serve`), answers
// its offer with Chromium's WebRTC (as the phone does, stereo included), and
// logs what arrives each second, then a summary. A test tool, not part of
// the app. Run from the repo root (it uses the PC app's Electron):
//
//   pc\node_modules\electron\dist\electron.exe picture-helper\viewer\main.js > <log>
//
// VIEW_SECONDS (default 25) is how long it watches; HELPER_EXE names another
// helper than picture-helper\target\release\iris-picture.exe. MIC_TONE=1
// sends a tone as the phone's mic would, from 3 s in (page.html), into the
// helper's virtual mic: record "Microphone (Steam Streaming Microphone)"
// meanwhile to hear it. Play something
// on the PC for the sound's readings. It sends nothing back to the PC but
// what WebRTC needs, so it can run beside the phone's own viewing.
const { app, BrowserWindow, ipcMain } = require('electron');
const { spawn } = require('child_process');
const readline = require('readline');
const path = require('path');

const exe = process.env.HELPER_EXE || path.join(__dirname, '../target/release/iris-picture.exe');
const seconds = Number(process.env.VIEW_SECONDS || 25);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false },
  });
  await win.loadFile(path.join(__dirname, 'page.html'));
  const helper = spawn(exe, ['serve']);
  readline.createInterface({ input: helper.stdout }).on('line', (line) => {
    if (!line.includes('senderStats')) console.log(`helper says: ${line.slice(0, 120)}`);
    win.webContents.send('fromHelper', line);
  });
  readline.createInterface({ input: helper.stderr }).on('line', (line) => console.log(`helper: ${line}`));
  helper.on('exit', (code) => console.log(`helper exited ${code}`));
  ipcMain.on('toHelper', (_e, line) => helper.stdin.write(`${line}\n`));
  ipcMain.on('log', (_e, s) => console.log(s));
  // The summary first (while the helper still sends), then the helper ends
  // when its stdin closes.
  ipcMain.on('summarised', () => {
    helper.stdin.end();
    setTimeout(() => {
      helper.kill();
      app.quit();
    }, 1000);
  });
  setTimeout(() => win.webContents.send('summarise'), seconds * 1000);
});
