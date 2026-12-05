# Our own picture: PC screen and sound to the phone app by WebRTC (or not)

Researched 2026-12-03 by an Opus research searcher. Sources: Chromium source at tag `156.0.8078.48` and libwebrtc `main` (googlesource), Electron docs, release notes and pull requests, W3C and blink-dev pages, official Android docs, the libraries' repos, releases and Maven Central metadata (through `gh` and plain fetches), project source code (Vibepollo, moonlight-android, moonlight-web-stream, Selkies), and Reddit through the `reddit-research` tool (r/MoonlightStreaming, r/Tailscale, r/WebRTC, r/electronjs, r/androiddev, r/selfhosted, r/cloudygamer, plus r/FlutterDev and r/twilio, which an all-Reddit search for "webrtc remote desktop latency android" surfaced with first-hand measurements). r/electronjs and r/androiddev gave almost nothing on these questions. Evidence, not verdicts: the parent session decides.

A few words used throughout:

- **Glass-to-glass delay:** the time from a change on the PC's screen to that change showing on the phone's screen.
- **Jitter buffer:** a small queue on the receiving side that holds frames back so they play evenly. It trades delay for smoothness.
- **Encoder / decoder:** the part that compresses video (on the PC) and the part that decompresses it (on the phone). "Hardware" ones run on the graphics chip.
- **libwebrtc:** Google's C++ WebRTC engine. Chrome, Electron, Android WebView and all the Android WebRTC libraries below are built on it.
- **ICE candidate:** an address (IP and port) one side offers the other for the media to flow to.

## Summary

1. **Electron 45.6.0 is Chromium 156** (`156.0.8078.114`, released 2026-12-02; Electron 45.0 shipped 2026-10-21 with `156.0.8078.48`). The Chromium source checked here is the `156.0.8078.48` tag; feature defaults rarely change within a milestone, but that is not verified for `.114`.
2. **Chromium's screen capture defaults would quietly spoil the plan.** With no constraints, a screen track is capped at **2880x1800 and 30 fps** (`kDefaultScreenCastWidth/Height`, `kDefaultScreenCastFrameRate = kDefaultFrameRate`). The app must ask for `frameRate: 60` and the size it wants. Capture uses Windows Graphics Capture on Windows 11 24H2 and later (this PC is build 26300) with "0 Hz" mode: a still screen sends no new frames. By default the frames go through system memory and a CPU colour conversion; the GPU-texture and zero-copy paths exist but are off by default.
3. **There is no built-in way to capture only a region of a monitor.** Region Capture (`CropTarget`/`cropTo`) works only on tab capture. A region has to be cut out after capture (a `VideoFrame` with a `visibleRect`, a canvas, or WebCodecs), and nobody publishes delay figures for those. Alternatively, a virtual display the phone's size avoids cropping (Vibepollo already makes one per client).
4. **Chromium uses the NVIDIA encoder through Media Foundation, with catches.** H.264 hardware encoding is on (`kMediaFoundationVideoEncodeAccelerator`). But Chromium **skips NVIDIA for "constrained baseline" H.264** (the usual WebRTC default, profile `42e01f`; crbug 1088650) and falls through to another encoder. Frames must have **even width and height**. HEVC sending is on by default (Chrome 136+) with **no software fallback**. **AV1 hardware encoding is off by default on Windows** (`kWebRtcAV1HWEncode`). Check with `getStats()`'s `encoderImplementation`, which reads `MediaFoundationVideoEncodeAccelerator (<encoder name>)` for the hardware path.
5. **libwebrtc caps video at 2.5 Mbps unless told otherwise** (`GetMaxDefaultVideoBitrateKbps`: 2500 kbps above 960x540). Vibepollo's own browser stream hit exactly this on an NVIDIA PC (issue #761, 2026-11-20). Set `maxBitrate` on the sender's encodings.
6. **Lowest-delay rendering on the receiver needs the sender's help.** libwebrtc renders frames "as soon as possible" only when the frame carries a playout delay of min 0 and max ≤ 500 ms (the playout-delay RTP header extension). `jitterBufferTarget` (Chrome 123+) only sets a minimum, so it adds delay rather than removing it. No JavaScript API sets it on the sending side; libwebrtc's sender can force it with a field trial (`WebRTC-ForceSendPlayoutDelay`), untested from Electron. One project's min 0 / max 0 on every packet stalled video in Chrome (PR, 2026-09-17). Audio/video lip sync also raises video delay; it applies only to tracks in the same `MediaStream`.
7. **System sound in Electron is `audio: 'loopback'` (Windows only) from `setDisplayMediaRequestHandler`.** Since Electron 43/44/45 (PR merged 2026-07-29), `restrictOwnAudio: true` switches to `loopbackWithoutChrome`, which leaves out the Electron app's own sound. Chromium turns echo cancellation and the other voice processing **off by default for screen/system audio**. On the wire, libwebrtc's Opus is **mono unless the SDP says `stereo=1`**, at 32 kbps per channel by default.
8. **On the phone, nobody enables Android's low-latency decoding mode by default except Moonlight.** Upstream libwebrtc's Android decoder sets no low-latency key. Chromium's equivalent (`kMediaCodecLowDelayMode`) is off by default, so WebView doesn't either. Moonlight sets both `FEATURE_LowLatency` and Qualcomm's `vendor.qti-ext-dec-low-latency.enable`. One 2021 report measured ~92 ms decode on a Snapdragon without such tuning.
9. **Maintained native WebRTC builds for Android:** `io.github.webrtc-sdk:android` (LiveKit's, MIT) at `150.7871.09`, 2026-11-26, released every few weeks. GetStream's `io.getstream:stream-webrtc-android` (Apache-2.0) last released `1.3.10` on 2025-09-11; GetStream's own video SDK has moved to `io.getstream:stream-video-webrtc-android` (`146.7.0`, 2026-09). GetStream's Compose `VideoRenderer` draws through a `TextureView`; Android recommends `SurfaceView` for video from API 24.
10. **A ready-made WebRTC host for Windows already exists in Iris's host family.** Vibepollo (the Apollo successor named in `host-and-artemis.md`) has a native WebRTC streamer. It sends **NVENC frames already encoded** (H.264, HEVC, AV1) through libwebrtc, plus Opus at 512 kbps stereo, and has an HTTP signalling API (`/api/webrtc/sessions/...`) and per-client virtual displays. LuminalShine and an OpenstreamCo Sunshine fork have WebRTC too. Selkies (Linux only), Neko (Linux containers) and RustDesk (own protocol, Flutter client) do not fit. Nobody publishes Artemis/Moonlight as a library; one AGPL project copied Artemis's 29 core Java files plus native code into a library module but says it was "never compiled".
11. **Tailscale: use the 100.x IPv4 addresses, and watch for DERP.** Tailscale's tunnel has an MTU of 1280. IPv6 fragments are silently dropped by its packet filter, while IPv4 fragments pass (issue #20083, 2026-06-10). libwebrtc keeps its packets small, so this mostly matters for other stacks. Over DERP relays, users report a ceiling of about 5-10 Mbps and lag on mobile data; Moonlight's wiki says streaming over a relay will not work. Chrome and WebView hide their own host addresses behind `.local` mDNS names by default, which cannot resolve across a tailnet.
12. **No measured glass-to-glass figures for Chromium screen sharing to Android were found.** The closest: a tab-sharing service's developer reports a **median receiver jitter-buffer delay of ~155 ms** across users' reports, 22% above 200 ms even with no loss (2026-08-03). One developer found Android's **Wi-Fi power saving** pushed libwebrtc's jitter buffer to 85-150 ms, and a `WIFI_MODE_FULL_LOW_LATENCY` lock cut it to 10-20 ms (2026-12-01). Moonlight/Sunshine users see "host processing" ~2 ms and decode ~2 ms on the client's overlay. The trial will have to measure.

---

## 1. Lag

### 1.1 What delay people report

- **WebRTC, generally.** A 2026-05-06 Open Robotics analysis (cameras, not screens): _"Typical, total latency for remote streaming is 150-180 ms"_, with capture ~100 ms the biggest part, encode and decode about 10 ms each, the jitter buffer about 10 ms (https://discourse.openrobotics.org/t/where-does-latency-in-webrtc-video-streaming-come-from-an-analysis/54566). Camera capture is far slower than screen capture, so this is an upper bound for the parts that matter here.
- **WebRTC screen sharing from Chromium to Android: no glass-to-glass number was found.** The closest first-hand figures:
  - The developer of TabConnect (a browser tab/screen-sharing service), from users' submitted reports: _"Median jitter-buffer delay was about 155 ms … Median decode time was about 2 ms … About 22% showed at least 200 ms … Every report above 200 ms showed zero packet loss and media RTT of 1 ms or less."_ Also: _"playoutDelayHint is only a hint. Setting zero does not force a zero-length buffer"_, and _"I believe sub-120 ms capture-to-render is possible in browser WebRTC"_ (https://www.reddit.com/r/WebRTC/comments/1vbhi31/, comment 2026-08-03).
  - The question in that thread: a browser camera app measured ~274 ms glass-to-glass, ~244 ms of it receiver playout, and setting the jitter buffer to 0, 10 or 50 ms _"did not meaningfully reduce"_ it (r/twilio cross-post, 2026-07-31). Camera, not screen.
  - A robot-video developer (flutter_webrtc, i.e. native libwebrtc on Android): macOS Chrome held a ~11 ms jitter buffer (66-69 ms p50 "driver-to-display"), but a Samsung A33 on Android 15 sat at 85-150 ms on the same 2-5 ms LAN, until the app took a Wi-Fi low-latency lock (see 4.2) (https://www.reddit.com/r/FlutterDev/comments/1ya67q6/, 2026-12-01). One developer's numbers, 640x480 at 30 fps.
- **Moonlight/Sunshine (what Iris uses today).** These are the clients' own overlay numbers, not glass-to-glass:
  - One r/Tailscale user on a direct connection: _"Host processing latency: 2.3 ms … Average decoding time: 2.1 ms"_, network 60 ms (https://www.reddit.com/r/Tailscale/comments/1s1r8mc/, 2026-03-23).
  - The author of Butterpollo (an AMD-only Moonlight host) measured _"the picture to you in 42 ms where other Sunshine Hosts needs 96 ms"_ with a game loading an RX 7900 XT (https://www.reddit.com/r/MoonlightStreaming/comments/1wz55kl/, 2026-10-06). One author's measurements, AMD only.
  - Third-party "Moonlight vs Steam Link" pages quote 14-28 ms on a LAN, but they are SEO-style pages without methods. Not relied on here.
- **Vibepollo's WebRTC client** (see 5.1) keeps the video jitter target between 5 and 100 ms and the audio target at 20 ms, and it has code to reset the stream when "capture-to-display" age stays high (`src_assets/common/assets/web-legacy/utils/webrtc/latency.ts`, `client.ts`, fetched 2026-12-03). That is a design choice, not a measurement, but it shows what an experienced streaming project aims for.

### 1.2 Receiver settings: jitter buffer, playout delay, lip sync

- **`jitterBufferTarget`** (renamed from `playoutDelayHint`): Chrome shipped it in 123 (intent posted 2024-02-12): it _"allows applications to specify a target duration of time in milliseconds of media"_ for the jitter buffer to hold (https://groups.google.com/a/chromium.org/g/blink-dev/c/bReU8otUmdk). In libwebrtc it feeds the "base minimum playout delay", one of several minimums of which the largest wins (`VideoReceiveStream2::UpdatePlayoutDelays`, `video/video_receive_stream2.cc`). So it can **add** delay; it can't push below what the jitter estimate needs.
  - The native Android `RtpReceiver` Java class has **no** method for it (checked in `webrtc-sdk/webrtc` `m150_release`); only C++ has `SetJitterBufferMinimumDelay`.
- **The playout-delay RTP header extension** is how a sender tells the receiver its delay limits. The WebRTC docs give the use case: _"interactive streaming (gaming, remote access) … would like to disable all smoothing at receiver (min delay = max delay = 0)"_ (https://webrtc.googlesource.com/src/+/main/docs/native-code/rtp-hdrext/playout-delay/README.md).
  - In libwebrtc, **min = 0 and max ≤ 500 ms switches on "low-latency rendering"**: `UseLowLatencyRendering()` returns `min_playout_delay.IsZero() && max_playout_delay <= 500 ms`, and then the render time is _"Render as soon as possible"_ (`modules/video_coding/timing/timing.cc`, main). Chrome's renderer then uses its `LowLatencyVideoRendererAlgorithm` (`third_party/blink/renderer/modules/mediastream/web_media_player_ms_compositor.cc`, 156).
  - **No JavaScript API sets it on the sender** (none was found in the specs or Chromium; not proven absent). libwebrtc's sender has a field trial `WebRTC-ForceSendPlayoutDelay` with `min_ms` and `max_ms` (`modules/rtp_rtcp/source/rtp_sender_video.cc`). Chromium accepts WebRTC field trials through the `--force-fieldtrials` switch, which Electron can append. **Untested lead**; nobody was found doing this from Electron.
  - **Pitfall, max = 0:** a PR to a moonlight-web-stream fork found that stamping _"`min_delay=0, max_delay=0`"_ on every packet made Chrome drop frames before decoding: _"`max_delay=0` means 'no jitter buffer': frames arrive past their render deadline and get dropped pre-decode, the decoder starves, and Chrome fires PLIs forever"_ (https://github.com/spacedouut/moonlight-web-stream-simplified/pull/8, 2026-09-17). The PR was written by an AI bot in a 0-star fork; one report. A max above 0 (and ≤ 500 ms) is what triggers the low-latency renderer above.
- **Lip sync (audio/video sync) can raise video delay.** libwebrtc syncs a video stream with the audio stream in the **same sync group**, which is the `MediaStream` id (`Call::ConfigureSync`, `call/call.cc`). The sync delay is one of the minimums in `UpdatePlayoutDelays`. Putting audio and video in **different MediaStreams** on the sender turns sync off. Vibepollo comments that a backlog _"can also force the video playout delay to grow for A/V sync"_ (`src/webrtc_stream.cpp`).

### 1.3 Sender settings

- **Bitrate cap.** libwebrtc's default maximum for one video layer is 600 / 1700 / 2000 / **2500 kbps** by size, with screenshare at least 1200 (`GetMaxDefaultVideoBitrateKbps`, `video/config/encoder_stream_factory.cc`, main). Vibepollo issue #761: _"regardless of what the bitrate is set to … the stream seems to be capped at 2.5 Mbps"_ on an RTX 3070 (https://github.com/Nonary/Vibepollo/issues/761, 2026-11-20). Fix: `sender.setParameters()` with `encodings[0].maxBitrate`, or SDP `b=AS` / `x-google-max-bitrate`.
- **`contentHint` and `degradationPreference`.** The W3C draft (2025-09-19) maps `"motion"` → `maintain-framerate`, `"detail"` and `"text"` → `maintain-resolution`; an explicit `degradationPreference` overrides it (https://www.w3.org/TR/mst-content-hint/). For a remote desktop that also plays video, the choice decides whether congestion lowers sharpness or frame rate. No measurement of the delay effect was found.
- **Chrome frame dropping.** `kWebRTCHardwareVideoEncoderFrameDrop` is on by default (`media/base/media_switches.cc`, 156): the hardware encoder may drop frames to hold the bitrate.
- **Software fallback at small sizes.** Chrome may switch to a software encoder under 360p (270p for AV1) when `kForceSoftwareForRtcLowResolutions` is on (`rtc_video_encoder.cc`). The phone-sized picture is well above that.

### 1.4 Screen capture in Chromium on Windows

- **Defaults:** `kDefaultScreenCastWidth = 2880`, `kDefaultScreenCastHeight = 1800`, `kMaxScreenCastFrameRate = 120.0`, `kDefaultScreenCastFrameRate = MediaStreamVideoSource::kDefaultFrameRate` (30) (`third_party/blink/renderer/modules/mediastream/media_stream_constraints_util_video_content.cc`, 156). Without constraints a 5120x2160 monitor would come out at most 2880 wide, at 30 fps.
- **Which capturer:** on Windows 11 24H2 (build 26100) and later Chromium uses Windows Graphics Capture (WGC) for whole screens: _"Starting from WIN11 24H2 (build 26100), the Capture API returns empty frame when the captured content is unchanged, helping to maintain performance for 0Hz capture scenarios"_ (`IsWgcEnabledForScreenCapture`, `content/browser/media/capture/desktop_capture_device.cc`, 156). This PC reports Windows 11 build 26300.
  - **0 Hz:** when nothing changed, Chromium sends no new frame (_"don't send the same frame again"_). The encoder then sees a low frame rate on a still screen. That is normal, but measuring "fps" on a still desktop will look low.
- **Copies:** `kWebRtcAllowWgcUsingTexture` (frames as GPU textures) and `kZeroCopyDesktopCapture` are both **off by default** (`media/webrtc/webrtc_features.cc`, `media_switches.cc`). By default each 5120x2160 frame is mapped to system memory and converted to I420 on the CPU (`OnCaptureResultLegacy`). The cost at 60 fps on this PC is unknown.
  - Evil Martians found Electron's `desktopCapturer` cost about 30% CPU at 30 fps on a gaming PC for their app Lowkey and moved to OBS (https://evilmartians.com/chronicles/desktop-frontier-video-app-optimization-for-lowkey; date not checked; Chromium has changed since).
- **Cursor:** Chromium asks WGC/DXGI to draw the cursor into the frame (`set_prefer_cursor_embedded(true)`); where the GPU can't, a `DesktopAndCursorComposer` draws it in. Electron's `desktopCapturer` docs say nothing about the cursor.
- **Electron windows in the background:** `backgroundThrottling` _"Whether to throttle animations and timers when the page becomes background … Defaults to true"_ (https://www.electronjs.org/docs/latest/api/structures/web-preferences). A capture page in a hidden window that crops frames in JavaScript would be throttled unless this is turned off.

### 1.5 Compared with Sunshine/Moonlight

- Sunshine captures and encodes on the GPU (NVENC) and sends RTP over UDP with Reed-Solomon FEC (forward error correction: extra packets that let the receiver rebuild lost ones), `fec_percentage = 20` by default (Sunshine `docs/configuration.md`). It does not lower the bitrate by itself.
- Moonlight's Android client tunes the decoder for low delay (see 4.2). Chromium and libwebrtc don't by default.
- WebRTC adds congestion control (it lowers the bitrate when the network can't carry it) and NACK/retransmission instead of fixed FEC. On mobile data that can help or hurt; no comparison was found.

**Could not find:** any glass-to-glass measurement of WebRTC from Chromium/Electron on Windows to Android, on LAN or VPN or mobile data; any measurement of the delay saved by `WebRTC-ForceSendPlayoutDelay` or by splitting audio and video streams; the CPU cost of Chromium's WGC capture at 5120x2160x60.

---

## 2. Encoding in Electron on Windows

### 2.1 Which Chromium

- Electron 45.0.0: _"Chromium 156.0.8078.48"_, released 2026-10-21 (https://www.electronjs.org/blog/electron-45-0). Its notes say nothing about WebRTC or hardware encoding.
- Electron 45.6.0 (Iris's `^45.6.0`): Chromium `156.0.8078.114`, 2026-12-02; 45.6.1 (2026-12-03): `156.0.8078.129` (https://releases.electronjs.org/releases.json).
- Electron builds Chromium with `proprietary_codecs = true` and `ffmpeg_branding = "Chrome"` (`build/args/all.gn`, branch `45-x-y`), so H.264 and HEVC code is compiled in (`enable_platform_hevc` follows `proprietary_codecs` on Windows, `media/media_options.gni`).

### 2.2 H.264

- **Hardware path:** `kMediaFoundationVideoEncodeAccelerator` is enabled by default (`media_switches.cc`, 156). NVIDIA's encoder is reached as a Media Foundation transform (MFT). Chromium sets `CODECAPI_AVLowLatencyMode` when the caller asks for low delay (`media_foundation_video_encode_accelerator_win.cc`).
- **NVIDIA is skipped for constrained baseline H.264:**
  ```
  // Skip NVIDIA GPU due to https://crbug.com/1088650 for constrained
  // baseline profile H.264 encoding, and go to the next instance according
  // to merit value.
  if (codec_ == VideoCodec::kH264 && is_constrained_h264 &&
      vendor == DriverVendor::kNvidia) {
  ```
  (`media/gpu/windows/media_foundation_video_encode_accelerator_win.cc`, 156). WebRTC's most common H.264 entry is constrained baseline (`profile-level-id=42e01f`). If that is negotiated, the NVIDIA encoder is not used; Chromium moves to the next MFT (for example an integrated GPU's, if any) or to the OpenH264 software encoder (`kOpenH264SoftwareEncoder`, on by default). Preferring baseline `42001f`, main `4d001f` or high `64001f` with `setCodecPreferences` should avoid the skip; **untested**. **Confirmed by the phone app (2026-12-03):** the receiver must offer the same profile. Electron 45's only High entry is plain High (`640032`; its full H.264 list is `42001f`, `42e01f`, `4d001f`, `640032`, each in both packetization modes, then AV1 and VP9). Profiles must match, levels needn't: a phone offering only Constrained High (`640c1f`, libwebrtc Android's High entry) fell to Baseline, so the PC encoded in software (OpenH264 at 13 fps, or libaom AV1 in another call). Once the phone also offered `64001f`, the PC used `NVIDIA H.264 Encoder MFT`.
- **Even sizes only:** _"hardware H.264 encoder only supports even sized frames"_ → software fallback (`rtc_video_encoder.cc`); the MF encoder also reports `requested_resolution_alignment = 2`. The cropped region must have even width and height.
- **Older limits** seen in Chromium's remoting code (2017-era): baseline only, I420 input, a 3840x2176 H.264 size limit. Not re-checked for 156; the phone-sized picture is under all of them.
- **Steve Seguin's Electron Capture** (VDO.Ninja's author) ships a custom Electron for Windows that _"Prefers Chromium's Windows Media Foundation hardware encoder"_ and enables `PlatformHEVCEncoderSupport`; it also adds a QP cap and a `--playoutDelay` switch (README, repo pushed 2026-12-01, GPL-3.0, https://github.com/steveseguin/electroncapture). This shows the stock path is MF, and that some tuning needs patched Electron.
- **VDO.Ninja's guide** (last dated update December 2024): hardware encoding _"generally only works with H264 video"_, and software VP8 _"often is more stable, especially for screen shares"_ (https://docs.vdo.ninja/guides/hardware-accelerated-video-encoding).

### 2.3 HEVC (H.265)

- Chrome 136 shipped WebRTC H.265 for desktop, Android and WebView (intent 2025-03-03): _"H265 encoding is only available if the user's device and operating system provide the necessary capabilities"_, and _"we will not provide a software implementation to fall back to"_ (https://groups.google.com/a/chromium.org/g/blink-dev/c/3h8lL8a377c).
- In 156: `kWebRtcAllowH265Send` and `kWebRtcAllowH265Receive` **enabled**; `kPlatformHEVCEncoderSupport` **enabled** on Windows; L1T2/L1T3 (temporal layers) off (`webrtc_features.cc`, `media_switches.cc`). In `rtc_video_encoder.cc`: _"For H.265, this will fail the initialization as there is no fallback."_
- **Android:** WebView/Chrome receive H.265 with a hardware decoder (same intent). Upstream libwebrtc's Android `MediaCodecVideoDecoderFactory` lists _"VP8, VP9, H264 (high profile), H264 (baseline profile), AV1 and H265"_ (webrtc-sdk `m150_release`). Whether a given prebuilt AAR negotiates H.265 depends on its build: LiveKit's build script turns `rtc_use_h265=false` in its "stripped" Android variant only (`webrtc-sdk/webrtc-build` `scripts/build.py`); the default variant was not checked.
- A libwebrtc contributor said in March 2025 there was _"no plan to add HW HEVC codecs in libWebRTC"_, citing legal review (discuss-webrtc thread, seen only through a search summary).

### 2.4 AV1

- `kWebRtcAV1HWEncode` is **disabled by default on Windows** (enabled elsewhere) (`media/webrtc/webrtc_features.cc`, 156). So Electron sends AV1 with the libaom software encoder unless started with `--enable-features=WebRtcAV1HWEncode`. The RTX 5090 has AV1 encoders; whether Chromium's MF path uses them with the flag is untested.
- An NVIDIA forum thread reports forced keyframes in an AV1 stream made Chrome on Windows drop from hardware to software decoding (https://forums.developer.nvidia.com/t/av1-encoder-disables-hardware-decoding-in-chrome-on-forcekeyframe-pli/345732; a Jetson encoder, so adjacent only).
- Phone side: the Snapdragon 8 Gen 3 brief lists _"hardware-accelerated H.265, VP9, AV1 decoder"_, and an Android Authority screenshot shows a Qualcomm hardware AV1 decoder on a Galaxy S24 Ultra (https://androidauthority.com/android-update-av1-videos-3420418).

### 2.5 Confirming which encoder is used

- `getStats()` `outbound-rtp.encoderImplementation`: Chromium reports `"MediaFoundationVideoEncodeAccelerator (<hardware encoder name>)"` for the MF path (`implementation_name` in the MF encoder), `"ExternalEncoder"` as a placeholder before init, and libwebrtc's software names otherwise (`rtc_video_encoder.cc`). `powerEfficientEncoder` says hardware or not.
- Browsers only expose these to pages with capture permission. Selkies notes the decoder name is given _"only to a page holding a camera or microphone permission"_ in some browsers (`docs/faq.md`). In Electron, `chrome://webrtc-internals` in a window shows them regardless.
- Electron Capture's README: in `chrome://webrtc-internals`, _"divide `qpSum` by `framesEncoded`"_ to see the real quantizer (quality).

### 2.6 Sending only a region

- **Region Capture (`CropTarget`, `cropTo`) is for tab capture only:** _"cropTo() is exposed on any tab-capture video track"_; it fails if _"The current track is not a self-capture video track"_ (https://developer.chrome.com/docs/web-platform/region-capture, 2025-10-28). It can't crop a monitor.
- **`applyConstraints` width/height** scales the whole screen (and `resizeMode: 'crop-and-scale'` only trims to an aspect ratio around the centre). No offset crop.
- **Insertable streams / "breakout box":** `MediaStreamTrackProcessor` gives `VideoFrame`s; `new VideoFrame(frame, { visibleRect })` makes a cropped view; `VideoTrackGenerator`/`MediaStreamTrackGenerator` turns frames back into a track for `RTCPeerConnection`. Its queue drops the oldest frame when full (W3C mediacapture-transform). Chromium has a fix noting encoders must honour `visible_rect` or the picture distorts. **No delay or GPU-copy measurements found.**
- **Canvas `captureStream`:** draws on the page's timing (rAF/timers), so background throttling applies; no measurements found.
- **WebCodecs path (no WebRTC):** `VideoEncoder` with `latencyMode: "realtime"` (MDN: the encoder _"should optimize for low latency"_ and may drop frames).
- **Avoid cropping:** capture a window instead of a screen, or have a host make a virtual display the phone's size (Vibepollo does per client, see 5.1).

**Could not find:** the exact `encoderImplementation` string on an RTX card in Chrome 156; whether NVIDIA's MFT handles 60 fps at 2340x1080 in Chromium without issue (very likely, not seen); any measured cost of `visibleRect` cropping or canvas cropping; the crbug 1088650 text (issues.chromium.org needs scripting).

---

## 3. The PC's sound

### 3.1 How Electron captures it

- `session.setDisplayMediaRequestHandler`: the callback's `audio` _"can be `loopback` or `loopbackWithMute`"_; _"Specifying a loopback device will capture system audio, and is currently only supported on Windows."_ (https://www.electronjs.org/docs/latest/api/session, fetched 2026-12-03). `loopbackWithMute` mutes the PC's speakers while capturing (from the name; the docs don't spell it out).
- **Leaving out the app's own sound:** Electron PR #52455 (merged 2026-07-29, backported to 43, 44 and 45): _"`ElectronBrowserContext::DisplayMediaDeviceChosen` ignored `restrictOwnAudio` and always returned `loopback`"_; now `restrictOwnAudio` or `suppressLocalAudioPlayback` selects `loopbackWithoutChrome` (https://github.com/electron/electron/pull/52455). The Electron 45 release notes list the same fix. This matters later: if the PC app plays the phone's microphone, plain `loopback` would send it back to the phone (echo).
- Electron 45 breaking change: screen capture now asks `setPermissionRequestHandler` for `display-capture`, not `media` (https://www.electronjs.org/blog/electron-45-0).
- The legacy `getUserMedia({ chromeMediaSource: 'desktop' })` path still works for screen and window ids from `desktopCapturer.getSources()` (same notes). Its audio comes from the same desktop loopback device.

### 3.2 Processing, sample rate, stereo

- **Echo cancellation etc. are off by default for this kind of capture:** _"Audio-processing properties are disabled by default for content capture, or if the |echo_cancellation| constraint is false"_ (`media_stream_constraints_util_audio.cc`, 156). Setting `echoCancellation: false, noiseSuppression: false, autoGainControl: false` explicitly does no harm.
- **Opus on the wire is mono by default.** libwebrtc: `GetChannelCount` returns 2 only if the format's `stereo` parameter is `"1"`; default bitrate is 32 kbps per channel at full band (`audio_encoder_opus.cc`, main). The receiver's SDP answer must carry `stereo=1` (and usually `sprop-stereo=1`, `maxaveragebitrate=...`). Vibepollo rewrites the SDP to _"maxaveragebitrate: High bitrate for quality (512kbps for stereo)"_ with `stereo=1;sprop-stereo=1` (`src/webrtc_stream.cpp`). **Confirmed by the picture trial (2026-12-03):** the phone must amend its own answer before `setLocalDescription`, since that answer also sets up its decoder; amending only the sender's copy (before `setRemoteDescription`) made the PC send stereo and the phone still play mono.
- Sample rate: Opus in WebRTC runs at 48 kHz (`kRtpTimestampRateHz = 48000`). Windows loopback is resampled by Chromium as needed; no problems reported were found for Electron 45.

### 3.3 Sync and delay

- Audio and video are synced only if they share a `MediaStream` (1.2). Unsynced, each plays as early as it can; for remote desktop that is usually the lower-delay choice, at the risk of lip-sync drift in VLC.
- Audio jitter buffer: Vibepollo's client sets the audio `jitterBufferTarget`/`playoutDelayHint` to 20 ms (`DEFAULT_AUDIO_JITTER_TARGET_MS = 20`).

**Could not find:** reports of Electron 45 loopback audio problems on Windows (sample rate, stereo downmix, drift); any statement in Electron's docs about what `loopbackWithMute` does exactly; measured audio delay of this path.

---

## 4. The phone side

### 4.1 (a) Android System WebView playing the stream

- **Autoplay with sound:** `WebSettings.setMediaPlaybackRequiresUserGesture(false)`. (Tesla's in-car Chromium, a different embedder, blocked audio autoplay until a touch; https://www.reddit.com/r/cloudygamer/comments/1wc12so/, 2026-09-09.)
- **H.265 and hardware decode:** shipped for WebView in Chrome 136 (2.3).
- **Low-delay decode is off:** `kMediaCodecLowDelayMode` _"Allow selection of low latency decoders in low delay mode"_ is **disabled by default** (`media_switches.cc`, 156). An app can't turn Chromium features on in the system WebView.
- **mDNS host candidates:** `kWebRtcHideLocalIpsWithMdns` is enabled by default (`third_party/blink/common/features.cc`, 156): WebView's own address becomes a `.local` name, which the PC can't resolve over Tailscale. The connection can still form through "peer-reflexive" candidates when the PC's address is plain, but this is a known source of ICE failures (see section 6). Chrome is generally documented to expose real addresses to pages holding camera/mic permission (not re-checked in source here).
- **PiP and the background:**
  - When the activity enters PiP it is only **paused**, still visible; WebView keeps playing unless the app calls `WebView.onPause()` (which _"suspends media"_) (web-to-app issue #1335, 2026-10-20: _"`WebView.onPause()` suspends media, and Chromium pauses again when the window becomes `GONE`"_, https://github.com/shiaho777/web-to-app/issues/1335).
  - A WebView keeps no picture when the activity is stopped (not visible): the same issue's plan says _"The picture stops with the window"_. Audio-only background playback needs extra work there.
  - Chromium bug 40946745 (2023-11-29): _"A WebView that streams live video requests audio focus while in the background"_ (status not readable without scripting).
  - **No first-hand report found** of a WebView WebRTC stream in an activity PiP window.
- **Delay:** no measurements found for WebView WebRTC versus native.

### 4.2 (b) A native WebRTC library in Kotlin

**Libraries (checked 2026-12-03):**

| Artifact                                                            | Licence     | Latest                         | Date                             | Notes                                                                                                                                                                      |
| ------------------------------------------------------------------- | ----------- | ------------------------------ | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `io.github.webrtc-sdk:android` (LiveKit, repo `webrtc-sdk/android`) | MIT         | `150.7871.09` (libwebrtc M150) | 2026-11-26                       | Releases every few weeks (`150.7871.08` 11-19, `.04` 10-23, `144.7559.15` 09-05). Built by `webrtc-sdk/webrtc-build`.                                                      |
| `io.getstream:stream-webrtc-android` (+ `-ui`, `-compose`, `-ktx`)  | Apache-2.0  | `1.3.10`                       | 2025-09-11                       | Repo still gets CI commits (2026-12-01) but no release in 15 months. 1.3.9 fixed _"hw decoder rendering delay"_ after resize.                                              |
| `io.getstream:stream-video-webrtc-android`                          | (GetStream) | `146.7.0`                      | 2026-09-11 (Maven `lastUpdated`) | What GetStream's own video SDK uses now; its `libs.versions.toml` already names `156.0.7`, not on Maven Central yet. GetStream's `webrtc` fork has a `webrtc/m156` branch. |
| `org.webrtc:google-webrtc`                                          | BSD         | —                              | —                                | Google stopped publishing prebuilt AARs (per the brief and Fora Soft, 2026-10).                                                                                            |

- **Compose:** GetStream's `VideoRenderer` composable wraps `VideoTextureViewRenderer` in `AndroidView` (sample app source). Android: _"In API 24 and higher, it's recommended to implement `SurfaceView` instead of `TextureView`"_; with TextureView _"every visible pixel is composited twice"_ (https://source.android.com/docs/core/graphics/arch-tv). Compose has `AndroidExternalSurface` (SurfaceView) and `AndroidEmbeddedExternalSurface` (TextureView); Media3's `PlayerSurface` defaults to SurfaceView (https://developer.android.com/media/media3/ui/surface). libwebrtc's own `SurfaceViewRenderer` can be wrapped in `AndroidView`.
- **Low-delay decoding:** upstream `AndroidVideoDecoder.java` sets only `KEY_COLOR_FORMAT` on the `MediaFormat`; no `KEY_LOW_LATENCY` or vendor keys (webrtc `main` and webrtc-sdk `m150_release`). Moonlight's Android client, by contrast, checks `FEATURE_LowLatency` and tries vendor keys including `"vendor.qti-ext-dec-low-latency.enable"` for `c2.qti` decoders (`MediaCodecHelper.java`, moonlight-android). A native app can plug in its own `VideoDecoderFactory` to add these; nobody was found publishing one. **Confirmed by the phone app (2026-12-03):** Iris's own factory (`phone/.../org/webrtc/IrisVideoDecoderFactory.kt`, in libwebrtc's package because `AndroidVideoDecoder` and the codec wrappers are package-private; DroidDeck and XStreaming do the same) prefers a decoder reporting `FEATURE_LowLatency` and adds the keys at `configure`. On the user's S24+ (Snapdragon, so `c2.qti`; S24+ phones in Europe and the UK are Exynos) it picked a separate `c2.qti.avc.decoder.low_latency`. Over 5G with a video playing, the jitter buffer went from 28 ms (plain `c2.qti.avc.decoder`) to 3 ms, for 10.1 against 6.5 ms of decoding: a 61 ms estimate against 92. libwebrtc offers H.264 High only for decoders named `OMX.qcom.`/`OMX.Exynos.`, which today's `c2.*` decoders aren't, so the factory offers it itself (see 2.2 for which High). Stereo playback also needs `JavaAudioDeviceModule.builder().setUseStereoOutput(true)` (mono by default), and `setAudioAttributes` with `USAGE_MEDIA` to play as media.
  - Why it matters: a 2021 Qualcomm forum post: decoding the same H.264 stream _"on a Snapdragon device takes ~92ms while the competitor decodes it in less than 5ms"_ (https://developer.qualcomm.com/comment/18025). One old report; Android's docs say low-latency mode makes the decoder _"return decoded frames as soon as possible"_ (https://source.android.com/docs/core/media/low-latency-media).
- **Wi-Fi power saving inflates the jitter buffer on Android.** The flutter_webrtc developer above: _"Android's Wi-Fi power-saving mode was quietly batching incoming UDP packets before handing them up to libwebrtc, so libwebrtc's adaptive jitter buffer saw bursty arrivals and expanded to 85–150 ms."_ Taking `WifiManager.WIFI_MODE_FULL_LOW_LATENCY` (a `WifiLock`, API 29+) while streaming _"immediately brought the Android jitter buffer down to 10–20 ms at 29–30 fps"_. He also tried _"ForcePlayoutDelay(0, 0)"_, which _"lowered delay slightly but caused frame drops"_. A commenter notes the low-latency lock _"only applies while the app is in the foreground with the screen on"_ (https://www.reddit.com/r/FlutterDev/comments/1ya67q6/, 2026-12-01; code at https://github.com/robot-stream/robot_stream, BSD-3-Clause). One developer, one Samsung A33; whether it holds in PiP (the app is visible but not focused) is untested. It applies to Wi-Fi only, not mobile data, and to a WebView-based player too if the app takes the lock.
- **Hardware decode on Snapdragon 8 Gen 3:** H.264, H.265, AV1 all in hardware (2.4). libwebrtc picks only hardware-accelerated decoders in `HardwareVideoDecoderFactory`.
- **Sender settings from Kotlin:** `RtpParameters.Encoding` has `maxBitrateBps`, `maxFramerate`, `scaleResolutionDownBy`; `DegradationPreference` exists (for the later microphone/uplink direction).
- **PiP:** a native `SurfaceView` keeps drawing while the activity is paused; Android's PiP guide says to keep playing in `onPause` and stop in `onStop` (4.4).

### 4.3 (c) No WebRTC: own transport

- **Who does it:**
  - **Selkies** _"streams over plain WebSockets by default, with WebRTC available as an opt-in transport"_, with a WebCodecs browser client, NVENC on the server, congestion control on by default (https://github.com/selkies-project/selkies, `docs/design.md`, pushed 2026-12-03; Linux hosts only). Its FAQ on WebSockets: the stats warn of _"frames held back because they stood queued on the link"_; that is TCP queueing.
  - **moonlight-web-stream** offers WebSocket transport as a fallback when WebRTC can't connect; without HTTPS it falls back _"to an older video playback API, which may introduce noticeable latency"_ (README, https://github.com/MrCreativ3001/moonlight-web-stream, release 2026-11-21). A fork adds WebTransport (QUIC).
  - **Blackstar** (closed, r/cloudygamer 2026-07-24): _"custom encrypted UDP transport (not WebRTC), hardware encode/decode on every platform, and intra-refresh encoding"_; the author: _"The big issue is packet loss that can really kill it on anything that streams"_ (https://www.reddit.com/r/cloudygamer/comments/1v5knco/).
  - Sunshine/Moonlight itself is the reference "own transport": RTP over UDP with FEC, fixed bitrate.
- **WebTransport vs WebRTC:** a 2025 paper with Unity remote rendering found WebTransport and HTTP/3 _"capable of achieving low-latency levels comparable to WebRTC"_ (Fraunhofer, via search summary). Chrome's docs call datagrams _"encrypted and congestion-controlled"_ UDP-like messages (https://developer.chrome.com/docs/capabilities/web-apis/webtransport). Electron's main process (Node) has no built-in WebTransport server, and Android needs a QUIC library; not researched further.
- **Delay over WebSocket on mobile data:** no measurement found. TCP retransmits lost packets in order, so one loss stalls everything behind it (head-of-line blocking); Selkies counts on its congestion control to keep the queue short.

### 4.4 Picture-in-picture, from the Android docs

From https://developer.android.com/develop/ui/views/picture-in-picture (fetched 2026-12-03; there is a Compose version at /develop/ui/compose/system/picture-in-picture):

- Manifest: `android:supportsPictureInPicture="true"` and `configChanges="screenSize|smallestScreenSize|screenLayout|orientation"` so the activity is not recreated.
- **Auto-enter (Android 12+):** `PictureInPictureParams.Builder().setAspectRatio(...).setSourceRectHint(...).setAutoEnterEnabled(true)`, set early with `setPictureInPictureParams`; _"Call `setAutoEnterEnabled(false)`, but only as it's necessary"_ (e.g. when not streaming).
- **`sourceRectHint`:** the video view's bounds; `androidx.activity`'s `trackPipAnimationHintView` does it for you.
- **`setSeamlessResizeEnabled`:** for video leave it on; turn it off only for non-video content.
- **Keep playing:** _"When your activity switches to PiP, the system places the activity in the paused state and calls the activity's `onPause()` method. Video playback shouldn't be paused…"_ and _"you should pause and resume video playback when the system calls your activity's `onStop()` and `onStart()`"_.
- **UI:** hide controls on `onPictureInPictureUiStateChanged` (`isTransitioningToPip`, Android 15) and restore on `onPictureInPictureModeChanged`.
- **Actions:** `setActions(List<RemoteAction>)`, up to `getMaxNumPictureInPictureActions()`; an active media session adds play/pause buttons. _"by default it doesn't get input focus"_ in PiP.
- **Audio focus:** request it when playback starts; _"If you receive notification of audio focus loss when in PiP mode, pause or stop video playback."_
- `launchMode="singleTask"` for a single playback activity.
- **Foreground service:** the `mediaPlayback` type's listed alternative is _"If you're showing picture-in-picture video, use Picture-in-Picture mode"_ (https://developer.android.com/develop/background-work/services/fgs/service-types). For the later microphone direction: the `microphone` type needs `RECORD_AUDIO`, which is _"subject to while-in-use restrictions… you cannot create a `microphone` foreground service while your app is in the background"_.

**Could not find:** a first-hand report of WebRTC video in an Android activity's PiP window (WebView or native) on Android 14-16; any measured delay difference between WebView and native libwebrtc on Android; any published `VideoDecoderFactory` that adds Qualcomm's low-latency key to libwebrtc.

**Searched again before building it (2026-12-03, an Opus searcher; evidence, not a test):**

- **libwebrtc's renderer survives losing its surface:** in `webrtc-sdk/webrtc` `m150_release`, `SurfaceEglRenderer.surfaceDestroyed()` only releases the EGL surface and `surfaceCreated()` makes a new one, no `init()` again (https://github.com/webrtc-sdk/webrtc/blob/m150_release/sdk/android/api/org/webrtc/SurfaceEglRenderer.java; a reading of the code). Jitsi Meet ships Android PiP on react-native-webrtc's `WebRTCView`, which wraps `SurfaceViewRenderer`. GetStream, Signal and LiveKit's Compose view default to TextureView renderers, for reasons not tied to PiP.
- **The trap is the page being built anew:** a React Native LiveKit app's PiP layout "unmounted the whole meeting, which disconnected LiveKit" (https://github.com/tolafrancis/rekindle-livekit-/pull/106, 2026-10-21; one project). Hence Iris keeps the same composition in PiP and only leaves the rest out.
- **Android 16:** GetStream turned `setAutoEnterEnabled` off for Android 16 and up and calls `enterPictureInPictureMode` from `onActivityPaused` instead (https://github.com/GetStream/stream-video-android/pull/1555, 2025-10-27, no reason given). Iris uses auto-enter as Google's guide says; GetStream's way is the fallback if it misbehaves on the S24+.
- **Auto-enter stays on unless turned off:** after one use, Home entered PiP from other pages (https://github.com/midasvo/ephyra/issues/447, 2026-11-10). Iris turns it off when the picture page goes.
- **Sound in PiP is allowed:** Android 17's background audio hardening exempts an app "showing an activity which is visible to the user, including using Picture in Picture (PiP) mode" (https://developer.android.com/about/versions/17/changes/bg-audio); out of sight, processes are frozen 10 s after becoming cached (Android 14+). Iris ends the call when the page stops (screen off, window closed) and starts afresh when seen.
- **The low-latency Wi-Fi lock** is active only "when the acquiring app is running in the foreground"; `WifiLockManager` counts `IMPORTANCE_FOREGROUND`, which an app with a visible activity (PiP included) has (a reading of AOSP's source; nobody has measured it).
- **Taps:** none reach the app in PiP; one tap shows Android's controls (full screen, close, settings), a double tap resizes. No API makes one tap expand it directly.
- **Samsung:** one r/oneui report of a resize glitch on vertical video in PiP (S25, One UI 8; landscape fine); nothing found on SurfaceView or battery features hitting a visible PiP app.
- **New, not used:** `androidx.core:core-pip` (Jetpack's PiP library, 1.0.0-alpha04, 2026-08), which both of Google's guides now point to.

---

## 5. Ready-made pieces

### 5.1 Hosts with WebRTC on Windows (Sunshine family)

- **Vibepollo** (Nonary/Vibepollo, GPL-3.0; see `host-and-artemis.md` for its releases): has its own WebRTC streamer in C++ (`src/webrtc_stream.cpp`, 6,659 lines; libwebrtc built for MSVC, `third-party/libwebrtc`). Read on 2026-12-03:
  - **Passthrough of NVENC output:** _"Enable passthrough mode to use pre-encoded H.264/HEVC frames"_; AV1 and HEVC parameters are passed too. So there is no second encode.
  - Audio Opus at 512 kbps stereo (`apply_opus_audio_params`), 5.1/7.1 possible.
  - Input over a data channel (mouse, keyboard, gamepad, touch) into Sunshine's input code.
  - **Signalling over HTTP:** `POST /api/webrtc/sessions`, `.../offer`, `.../ice`, `GET .../ice/stream` (server-sent events), `.../answer`, `DELETE` (`services/webrtcApi.ts`). Sits behind the web UI's login; Vibepollo has Basic auth and scoped API tokens (per `host-and-artemis.md`).
  - Per-client virtual display sized to the client, so no cropping (`host-and-artemis.md` 1.3).
  - Mentioned in release notes since at least `v1.16.0-beta.5` (2026-05-31). Known issues: the 2.5 Mbps cap (#761, closed 2026-11-20), WAN connection trouble (#334, #335), SSE buffering behind proxies (#311).
  - Reddit: a 2026-04-06 user: _"works over lan but when I try to access it over wan … it will not connect"_ (https://www.reddit.com/r/MoonlightStreaming/comments/1se6ovo/). No latency reports for its WebRTC found.
  - **What it would not give:** a native Android client (it ships a browser client); control over the crop beyond the virtual display. A native Iris client would have to speak its HTTP signalling and accept its codecs.
- **LuminalShine** (NortheBridge/luminalshine, GPL-3.0, 26.11.1 on 2026-11-05, Windows 11 only): _"a full WebRTC streaming stack alongside the classic Moonlight protocol"_, browser client on `/webrtc` (README).
- **OpenstreamCo/Sunshine-Web-RTC** (GPL-3.0, 3 stars, pre-release 2026-11-30): streams to a Tizen TV WebRTC client.
- **moonlight-web-stream** (MrCreativ3001, GPL-3.0, 791 stars, 3.0.3-prerelease.3 on 2026-11-21): a separate server that talks Moonlight to Sunshine and WebRTC (or WebSocket) to a browser. Adds a hop.

### 5.2 Others

- **Selkies** (MPL-2.0, active 2026-12-03): Linux only; _"Mac and Windows server support is planned"_ (`docs/design.md`).
- **Neko** (m1k1o/neko, Apache-2.0, v3.2.0 2026-10-15): a virtual browser in Docker on Linux. Not a Windows desktop streamer.
- **RustDesk** (AGPL-3.0, 1.5.3 on 2026-11-09): its own protocol; recent issues show a WebRTC transport via a rendezvous server. Its Android client is Flutter, not an embeddable Kotlin view.
- **Parsec:** closed source; not checked.

### 5.3 Moonlight/Artemis as a library

- Nobody publishes Moonlight Android or Artemis as a library. `moonlight-common-android` (_"now embedded in Moonlight Android"_) and `moonlight-common-c` (the C core, GPL-3.0, active 2026-11-25) are the reusable parts.
- **StormVR** (oluke0f-art/StormVR, AGPL-3.0, pushed 2026-11-27) copied Artemis's core into a library module `moonlightcore`: _"29 arquivos Java do Artemis"_ (`NvConnection`, `NvHTTP`, `PairingManager`, `MediaCodecDecoderRenderer`, `AndroidAudioRenderer`, `MoonBridge`) plus the native code. The decoder writes to any `Surface`. But: _"Escrito/copiado, NUNCA compilado"_ (written/copied, never compiled).
- Artemis (ClassicOldSong/moonlight-android) is GPL-3.0; code copied from it brings GPL-3.0 with it.

**Could not find:** any native (non-browser) client for Vibepollo's or LuminalShine's WebRTC; any measured delay of either; Sunshine upstream WebRTC work (the GitHub search API refused the LizardByte/Sunshine query).

---

## 6. Tailscale

- **MTU 1280 and fragments:** Tailscale issue #20083 (2026-06-10, closed): _"Any IPv6 packet carrying a Fragment extension header is dropped by tailscaled's inbound packet filter"_; _"IPv4 fragments are handled correctly"_. Repro: `ping -s 1400` to the peer's IPv6 tailnet address gets 100% loss (https://github.com/tailscale/tailscale/issues/20083). A webrtc-rs bug hit this (fixed MTU 1228, no probing; reported in a 2026 debugging write-up seen through search summaries). libwebrtc is generally said to keep RTP packets around 1200 bytes (not re-checked in source here); using the **100.x IPv4** addresses avoids the IPv6 case either way.
- **Only host candidates:** with no STUN/TURN, each side offers only its interface addresses. Chrome/WebView replace their own with mDNS `.local` names by default (`kWebRtcHideLocalIpsWithMdns`), and multicast DNS does not cross a tailnet. Electron can disable the feature by switch; a native Android libwebrtc offers plain addresses. A Janus forum thread reports WebRTC failing over a Tailscale interface while LAN worked (no resolution seen; https://janus.discourse.group/t/failing-to-establish-webrtc-stream-over-tailscale-interface/1026).
- **Direct vs DERP:**
  - Moonlight's wiki: _"Tailscale's relay servers are shared with other users and are rate-limited to prevent abuse"_; if only a relay works, _"you will not be able to stream with Moonlight between these devices"_; and _"some mobile networks may block or interfere with the WireGuard UDP packets"_ (https://github.com/moonlight-stream/moonlight-docs/wiki/Setup-Guide).
  - A 2025-08-18 blog: stuck at about 5 Mbps on DERP (relays _"usually cap out around 5–10 Mbps"_), 60 Mbps at 1080p60 after a UDP 41641 port forward made the path direct (https://cfreeman.cloud/breaking-the-5-mbps-barrier-streaming-moonlight-over-tailscale-with-full-bandwidth/).
  - r/Tailscale, Artemis + Apollo on 4G/5G: works on home Wi-Fi but _"when I try to connect using mobile data, I get a lot of lag and instability … not making a direct connection and is instead using a relay (DERP)"_; the reply points to Tailscale **Peer Relays** (https://www.reddit.com/r/Tailscale/comments/1s3rdnd/, 2026-03-25).
  - The opposite case: a user whose relay path was 14 ms but the direct IPv6 path ~125 ms, and Moonlight used the slow direct one (https://www.reddit.com/r/Tailscale/comments/1mifwh6/, 2025-08-05).
  - Peer Relays went GA (Hacker News thread; one user's ping went from 16 to 10 ms and bandwidth tripled; anecdotal, https://news.ycombinator.com/item?id=47063005).
- **WebRTC's congestion control on DERP:** DERP carries the WireGuard packets over TCP/HTTPS, so WebRTC's UDP sees TCP's queueing and retransmits underneath. No measurement found of WebRTC over DERP.

**Could not find:** first-hand reports of WebRTC (rather than Moonlight) between a PC and a phone over Tailscale on mobile data; whether Android WebView's or libwebrtc's network monitor gathers the Tailscale VPN interface on Android without extra settings (libwebrtc has adapter-type preferences that can rank VPN networks lower).

---

## Where sources disagree

- **Playout delay 0/0.** The WebRTC docs present min = max = 0 as the setting for remote access; a moonlight-web fork found 0/0 on every packet stalled Chrome, and the flutter_webrtc developer found it _"caused frame drops"_. libwebrtc's code switches to low-latency rendering for min 0 with any max up to 500 ms, so 0/0 is not required for it.
- **`jitterBufferTarget`.** Some advice says lower it to cut delay; libwebrtc treats it as a minimum, the TabConnect developer says zero _"does not force a zero-length buffer"_, and the r/twilio poster saw no change from 0, 10 or 50 ms.
- **Hardware H.264 for screen sharing.** VDO.Ninja's guide says software VP8 is often steadier for screen shares and NVENC _"often provides no benefits"_; Electron Capture prefers the MF hardware encoder; Chromium skips NVIDIA for constrained baseline. No side measured delay.
- **Tailscale relay vs direct.** Most reports say DERP is slow (5-10 Mbps, lag); one user's DERP path was faster (14 ms) than his direct IPv6 path (125 ms).

## Open questions (for the parent session)

1. **Vibepollo's WebRTC as the PC half.** It already does NVENC passthrough, Opus stereo, input, HTTP signalling and per-client virtual displays. Is it acceptable to depend on Vibepollo (GPL host, ~99% AI-written, near-daily pre-releases) for the picture, with Iris's phone app as a native client to its `/api/webrtc/...` routes? Or does Iris want its own Electron sender? The trial could try Vibepollo's browser client in the phone's Chrome first to see its delay.
2. **H.264 profile:** the trial should prefer a non-constrained-baseline H.264 profile (or HEVC) and confirm `encoderImplementation` shows the NVIDIA MFT. If NVIDIA is skipped, which encoder takes over on this PC (is there an integrated GPU)?
3. **Crop or virtual display?** Cropping a 5120x2160 capture costs a full-size CPU copy per frame by default; a phone-sized virtual display or window capture avoids it. Which fits Iris's use (the LG ultrawide region the user wants to see)?
4. **Playout delay:** worth a trial run with `--force-fieldtrials=WebRTC-ForceSendPlayoutDelay/min_ms:0,max_ms:100/` (or similar) on Electron and audio/video in separate MediaStreams, measured against the defaults.
5. **WebView vs native on the phone:** WebView can't use Android's low-latency decode mode and hides its address behind mDNS; a native libwebrtc can be given a custom decoder factory with Qualcomm's low-latency key. Measure both in the trial? Either way, take a `WIFI_MODE_FULL_LOW_LATENCY` lock while streaming on Wi-Fi and read `jitterBufferDelay`/`jitterBufferEmittedCount` deltas from `getStats()` before and after.
6. **Mobile data:** does the phone get a direct Tailscale path on the user's carrier? If not, a Peer Relay on the PC's network may be needed before any of this is judged.
7. **Licence:** copying Artemis/Moonlight code (GPL-3.0) or StormVR's module (AGPL-3.0) into the phone app would put the app under that licence.
