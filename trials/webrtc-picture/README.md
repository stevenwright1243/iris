# Picture trial: the LG to the phone by WebRTC

A throwaway trial for step 4 of the planning doc: does the PC app's own sender, rather than Apollo and Artemis, give a usable picture on the phone? Picture only: no sound, no taps.

- `main.js` (Electron's main process): finds the LG, serves `viewer.html` on the PC's Tailscale address (port 4871) to the phone only, and passes WebRTC's set-up messages over a WebSocket.
- `sender.html` (a hidden window): captures the LG at full size, cuts out the view without copying pixels (a `VideoFrame` with a `visibleRect`), and sends it with H.264's High profile first, so Chromium uses NVIDIA's encoder.
- `viewer.html` (the phone's Chrome): the picture, buttons for the whole LG and its quarters, and a readout once a second (a delay estimate and its parts, sizes, frame rate, bitrate, losses, the encoder and decoder, the network path).

Run it with the PC app's Electron (a long-running job: through the watchdog, see the user's rules):

```
C:\AI\Iris\pc\node_modules\electron\dist\electron.exe C:\AI\Iris\trials\webrtc-picture
```

then open `http://<the PC's Tailscale address>:4871/` in the phone's Chrome.

Tried on the PC itself (2026-12-03): NVIDIA's H.264 encoder (`MediaFoundationVideoEncodeAccelerator (NVIDIA H.264 Encoder MFT)`), a quarter at 2560x1080, about 8 ms to encode.

Tried by the user on the phone's Chrome over 5G (2026-12-03): "feels great". The readout: a delay estimate of 65 ms (encode 7.4, network 41, jitter buffer 8, decode 8.1), 2560x1080 at 37 fps (a mostly still screen), 0.4 Mbps, nothing lost or dropped, a direct path (`host udp`, round trip 82 ms). The phone's Chrome doesn't name its decoder. Not in the estimate: capture and the screens' own refresh.
