// A throwaway trial (step 4 of the planning doc): does the PC app's own
// sender give a usable picture on the phone? Electron's main process here
// does four small things:
//   1. finds the LG among the screens and hands its capture id to a hidden
//      sender window (sender.html), which captures, crops and sends it;
//   2. serves viewer.html to the phone on the PC's Tailscale address;
//   3. passes WebRTC's set-up messages between the two over a WebSocket;
//   4. turns the phone's taps and typing, sent on the same WebSocket, into
//      clicks on the LG and keys (input.js).
// Only the phone's own Tailscale address (and this PC's) may connect.
//
// Run it with the PC app's Electron:
//   C:\AI\Iris\pc\node_modules\electron\dist\electron.exe C:\AI\Iris\trials\webrtc-picture
// then open http://<the PC's Tailscale address>:4871/ in the phone's Chrome.
const { app, BrowserWindow, desktopCapturer, screen } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
// `ws` comes from the PC app's own packages; this trial has none of its own.
const { WebSocketServer } = require(
  path.join(__dirname, '../../pc/node_modules/ws'),
);
const { monitorAt, clickLg, typeText, pressKey } = require('./input');

const PORT = 4871;
const PHONE_NAME = 'stevens-s24';

// Chromium normally hides this PC's own addresses behind `.local` names,
// which the phone can't look up across the tailnet; show them as they are.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
// Ask the sender to mark frames "show at once" (the playout delay), which
// the phone's Chrome then follows. A libwebrtc field trial; see the
// research note (own-picture-pipeline.md, section 1.2).
app.commandLine.appendSwitch(
  'force-fieldtrials',
  'WebRTC-ForceSendPlayoutDelay/min_ms:0,max_ms:100/',
);

// The PC's Tailscale address and the phone's, from Tailscale itself.
const tailscale = () => {
  const status = JSON.parse(
    execFileSync('tailscale', ['status', '--json'], { encoding: 'utf8' }),
  );
  const v4 = (ips) => ips.find((ip) => ip.includes('.'));
  const phone = Object.values(status.Peer ?? {}).find(
    (peer) => peer.DNSName.split('.')[0] === PHONE_NAME,
  );
  if (!phone) {
    throw new Error(`no device named ${PHONE_NAME} on the tailnet`);
  }
  return { pc: v4(status.Self.TailscaleIPs), phone: v4(phone.TailscaleIPs) };
};

// The LG: the screen with the most real pixels (Windows scales the sizes
// Electron reports, so they're multiplied back).
const findLg = async () => {
  const displays = screen.getAllDisplays();
  const pixels = (d) => d.size.width * d.scaleFactor * d.size.height * d.scaleFactor;
  const lg = displays.reduce((best, d) => (pixels(d) > pixels(best) ? d : best));
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 0, height: 0 },
  });
  const source = sources.find((s) => s.display_id === String(lg.id));
  if (!source) {
    throw new Error('the LG is not offered for capture');
  }
  // Rounded down to even numbers: 3413 x 1.5 comes out at 5121, a pixel
  // more than the LG has, and video sizes must be even.
  const even = (n) => Math.floor(n / 2) * 2;
  // Where it is in real pixels, for clicks: Windows' own word, asked at
  // its middle (Electron's sizes are scaled, as above).
  const middle = screen.dipToScreenPoint({
    x: lg.bounds.x + lg.bounds.width / 2,
    y: lg.bounds.y + lg.bounds.height / 2,
  });
  const realPixels = monitorAt(middle);
  if (!realPixels) {
    throw new Error('Windows has no monitor at the LG’s middle');
  }
  return {
    sourceId: source.id,
    width: even(lg.size.width * lg.scaleFactor),
    height: even(lg.size.height * lg.scaleFactor),
    pixels: realPixels,
  };
};

// The views, as fractions of the LG (sender.html has the same table), to
// turn a tap on the picture into a point on the LG.
const VIEWS = {
  whole: { x: 0, y: 0, w: 1, h: 1 },
  q1: { x: 0, y: 0, w: 0.5, h: 0.5 },
  q2: { x: 0.5, y: 0, w: 0.5, h: 0.5 },
  q3: { x: 0, y: 0.5, w: 0.5, h: 0.5 },
  q4: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
};
const fraction = (n) => typeof n === 'number' && n >= 0 && n <= 1;

// Input from the phone's page: a tap (fractions of the view it shows),
// text typed, or Enter or Backspace. Answers whether it was input, so the
// message isn't passed on to the sender.
const handleInput = (message, lg) => {
  if (message.type === 'tap') {
    const view = VIEWS[message.view];
    if (view && fraction(message.x) && fraction(message.y)) {
      clickLg(lg.pixels, view.x + message.x * view.w, view.y + message.y * view.h);
    }
    return true;
  }
  if (message.type === 'text') {
    if (typeof message.text === 'string' && message.text.length <= 1000) typeText(message.text);
    return true;
  }
  if (message.type === 'key') {
    if (Number.isInteger(message.times) && message.times > 0) pressKey(message.key, message.times);
    return true;
  }
  return false;
};

app.whenReady().then(async () => {
  const { pc, phone } = tailscale();
  const allowed = new Set([pc, phone, `::ffff:${pc}`, `::ffff:${phone}`]);
  const lg = await findLg();
  const p = lg.pixels;
  console.log(
    `LG: ${lg.width}x${lg.height}, at ${p.x},${p.y} (${p.width}x${p.height} real pixels); phone allowed: ${PHONE_NAME}`,
  );

  const server = http.createServer((request, response) => {
    if (!allowed.has(request.socket.remoteAddress)) {
      response.writeHead(403).end();
      return;
    }
    if (request.url === '/' || request.url === '/index.html') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      // Read afresh each time, so a change to the page needs only a
      // reload on the phone (sender.html still needs a restart).
      response.end(fs.readFileSync(path.join(__dirname, 'viewer.html')));
      return;
    }
    response.writeHead(404).end();
  });

  // The set-up messages: whatever one side sends goes to the other.
  // `role` (sender or viewer) is in the address the page connects to.
  const sockets = new Map();
  const wss = new WebSocketServer({ server });
  wss.on('connection', (socket, request) => {
    if (!allowed.has(request.socket.remoteAddress)) {
      socket.close(1008);
      return;
    }
    const role = new URL(request.url, 'http://x').searchParams.get('role');
    const other = role === 'sender' ? 'viewer' : 'sender';
    // One of each: an older one is told it's been replaced (code 4000), so
    // a second tab on the phone doesn't rejoin and push this one off.
    sockets.get(role)?.close(4000, 'replaced');
    sockets.set(role, socket);
    console.log(`${role} connected`);
    // Input (taps and typing) is taken only from the phone's own address.
    const fromPhone = [phone, `::ffff:${phone}`].includes(request.socket.remoteAddress);
    socket.on('message', (data) => {
      if (role === 'viewer' && fromPhone) {
        let message;
        try {
          message = JSON.parse(String(data));
        } catch {
          return;
        }
        if (handleInput(message, lg)) return;
      }
      sockets.get(other)?.send(String(data));
    });
    socket.on('close', () => {
      if (sockets.get(role) === socket) sockets.delete(role);
      console.log(`${role} left`);
    });
    // A viewer arriving asks the sender for a fresh offer.
    if (role === 'viewer') sockets.get('sender')?.send('{"type":"viewerJoined"}');
  });
  server.listen(PORT, pc, () => {
    console.log(`open http://${pc}:${PORT}/ in the phone's Chrome`);
  });

  // The sender: a hidden window, so its page can capture and use WebRTC.
  const sender = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  sender.webContents.on('console-message', (event) =>
    console.log(`sender: ${event.message}`),
  );
  const query = new URLSearchParams({
    source: lg.sourceId,
    width: String(lg.width),
    height: String(lg.height),
    signal: `ws://${pc}:${PORT}/?role=sender`,
  });
  await sender.loadFile(path.join(__dirname, 'sender.html'), {
    search: query.toString(),
  });
});

app.on('window-all-closed', () => app.quit());
