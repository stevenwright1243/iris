// Renders an SVG icon to a 256-px PNG with a transparent background, in
// Electron's Chromium (the PC app's own Electron):
//   pc\node_modules\.bin\electron tools\shortcuts\icons\render-icon.cjs <in.svg> <out.png>
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');

const [input, output] = process.argv.slice(-2);
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: 256,
    height: 256,
    show: false,
    transparent: true,
    frame: false,
    webPreferences: { offscreen: true },
  });
  const svg = fs.readFileSync(input, 'utf8');
  const page = `<html><body style="margin:0;background:transparent">${svg}</body></html>`;
  await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const image = await window.webContents.capturePage({ x: 0, y: 0, width: 256, height: 256 });
  fs.writeFileSync(output, image.resize({ width: 256, height: 256 }).toPNG());
  app.quit();
});
