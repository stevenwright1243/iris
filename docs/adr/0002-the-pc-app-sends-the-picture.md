# The PC app sends the picture itself

ADR 0001 left the live picture with the host (Apollo) and stock Artemis. For Hermit Purple's port into the phone app, the user wants the picture inside an Iris page, with Iris's own keyboard, sound, and a floating video (picture-in-picture) for theater, none of which a separate Artemis app can give. The PC app now captures the LG with Chromium inside Electron, cuts it to the view on the PC, and sends it to the phone by WebRTC over Tailscale (2026-12-03). In the picture trial ([trials/webrtc-picture/](../../trials/webrtc-picture/)) it reached the phone's Chrome on 5G at about 65 ms by its own estimate, with NVIDIA's encoder; the user: "feels great".

## Considered options

- **Vibepollo's WebRTC stream** (tried first, the same day): its browser stream worked through Tailscale, but it couldn't make the phone's tall virtual display with SudoVDA, for its stream or for Artemis, so it was rolled back to Apollo.
- **A fork of Artemis**, and **an app embedding Moonlight's streaming core**: rejected again by an LLM council (all five advisors), for ADR 0001's reasons: a large Java/C++ upstream to merge forever, the riskiest and largest piece of work.

## Consequences

- No virtual display and no host: the PC app captures the LG directly, once, and the zoom stays sharp because cropping happens before encoding.
- The PC app owns the encoder settings Chromium gets wrong by default (capture size and frame rate, H.264 profile, bitrate, hidden addresses, the playout delay); [research/own-picture-pipeline.md](../../research/own-picture-pipeline.md) has the list.
- Sound, taps, the keyboard and the mic all travel the same way, over the PC app's own connection.
- Apollo and Artemis stay until the phone app's page covers Hermit Purple; Apollo's unpatched CVE then goes with them.
