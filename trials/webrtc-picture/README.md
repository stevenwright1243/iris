# Picture trial: the LG to the phone by WebRTC

A throwaway trial for step 4 of the planning doc: does the PC app's own sender, rather than Apollo and Artemis, give a usable picture on the phone? The picture, sound, taps and typing.

- `main.js` (Electron's main process): finds the LG, serves `viewer.html` on the PC's Tailscale address (port 4871) to the phone only, passes WebRTC's set-up messages over a WebSocket, and turns the taps and typing that come over it (from the phone's address only) into input. One page at a time: a newer one replaces the older, which stops and says so.
- `input.js`: the input, cut down from Hermit Purple's (`win32.ts`, the click queue, `docs/input.md`), through the PC app's koffi. A click moves the real cursor to the spot on the LG (in real pixels, from Windows' own bounds for the LG), waits 30 ms, then presses and releases the left button with `SendInput`; text goes as Unicode key events; Enter and Backspace as the real keys. All of it waits its turn in one queue.
- `sender.html` (a hidden window): captures the LG at full size, cuts out the view without copying pixels (a `VideoFrame` with a `visibleRect`), and sends it with H.264's High profile first, so Chromium uses NVIDIA's encoder.
- `viewer.html` (the phone's Chrome): the picture (a tap on it, Hermit Purple's tap, clicks the LG there, sent as fractions of the view), buttons for the whole LG and its quarters, a text box that types into the program with focus on the PC (each change compared with what was sent, so the keyboard's corrections go as Backspaces and new text; Enter and Backspace buttons), and a readout once a second (a delay estimate and its parts, sizes, frame rate, bitrate, losses, the encoder and decoder, the network path).

Run it with the PC app's Electron, through the watchdog (a long-running job, see the user's rules), as a background PowerShell call with the tool's timeout at 7200000 ms. It prints nothing while nobody's watching, so `--stall` is as long as `--timeout`; the watchdog stops on "failed" or a line starting `Error:`, so the trial's own logs say "lost" and "went wrong" instead:

```
node "$HOME/.claude/tools/watchdog.mjs" --log "<scratchpad>\trial.log" --timeout 7000 --stall 7000 --match "webrtc-picture" -- "C:\AI\Iris\pc\node_modules\electron\dist\electron.exe" "C:\AI\Iris\trials\webrtc-picture"
```

The log's first lines give the LG's real-pixel bounds and the address to open. Each click logs where it landed, and each text or key sent logs its length (never the text). To stop it: stop the watchdog's task, then any `electron.exe` left whose command line has `webrtc-picture`.

then open `http://<the PC's Tailscale address>:4871/` in the phone's Chrome.

Tried on the PC itself (2026-12-03): NVIDIA's H.264 encoder (`MediaFoundationVideoEncodeAccelerator (NVIDIA H.264 Encoder MFT)`), a quarter at 2560x1080, about 8 ms to encode.

Tried by the user on the phone's Chrome over 5G (2026-12-03): "feels great". The readout: a delay estimate of 65 ms (encode 7.4, network 41, jitter buffer 8, decode 8.1), 2560x1080 at 37 fps (a mostly still screen), 0.4 Mbps, nothing lost or dropped, a direct path (`host udp`, round trip 82 ms). The phone's Chrome doesn't name its decoder. Not in the estimate: capture and the screens' own refresh.

Taps and typing, tried by the user from the phone over 5G (2026-12-03): "everything worked great". A tap on Discord's message box clicked it, and text typed in the page's box arrived there. The first try kept restarting: a second tab on the page, left open from the morning, and the new one kept pushing each other off; fixed by the replaced page staying off.

Sound, tried by the user from the phone over 5G (2026-12-03), on a YouTube video in Q1: "it worked perfectly". The first try played mono with rare cut-outs: stereo was asked for only in the PC's copy of the phone's answer, and the answer also sets up the phone's decoder, so the phone now amends its own answer. The readout after the fix: PC sends stereo, phone plays stereo, 510 kbps, sound buffer 87 ms, jitter 6 ms, nothing lost, 4 gaps since the page loaded; the picture at 2560x1080, 29 fps, 6 Mbps, a delay estimate of 94 ms (its buffer up to 34 ms with the video playing).
