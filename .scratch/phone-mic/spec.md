# The phone's mic, sent by Iris: one button

Agreed with the user 2026-12-09. Replaces AudioRelay for Voice (the planning doc's "the mic last"). AudioRelay's phone app has no documented way for another app to connect or disconnect it (no intents, tile or Tasker hooks found), so the mic button couldn't drive it; the user chose to have Iris send the mic itself.

## What it gives

The mic button on Hermit Purple's zoom pad does the whole thing in one tap:

- **On:** the phone goes into call mode (echo cancelling; the PC's sound stays on the loudspeaker, not the earpiece, in mono, the volume keys setting call volume), its mic is sent to the PC over the picture's own WebRTC connection, and the PC makes it Windows' default mic (and the Pebble its speakers, as Voice does now). The button lights once the PC says the mic is arriving.
- **Off:** the mic stops, the phone goes back to media mode (stereo, media volume), and the PC gives the Arctis back. The same happens by itself when Hermit Purple's picture ends.

It works only while Hermit Purple's picture is on (the user accepted this, 2026-12-09); picture-in-picture and theater keep it going.

## How

- **The virtual mic is Steam's**, already installed: what's played into `Speakers (Steam Streaming Microphone)` comes out of `Microphone (Steam Streaming Microphone)`. Vibepollo, a game-streaming host, does the same for its clients' mics ([its INSTALL.md](https://github.com/xenstalker02/Vibepollo/blob/master/INSTALL.md): "Steam must be running", Discord's input on "Default", a prebuffer of 2 packets of 20 ms). Runner-up: VB-CABLE (donationware, signed, a driver install).
- **The picture helper receives it:** a third stream in its offer, audio from the phone (`iris-mic`), set up from the start so turning the mic on or off needs no new offer (the phone sets or clears its sender's track). str0m hands over Opus frames; `opus-pure` decodes them (an empty packet conceals a lost one); a small buffer of about 40 ms evens out their arrival; WASAPI plays them into Steam's device.
- **The PC app switches Windows' devices**, with `tools/voice/CoreAudio.cs` as the AudioRelay watcher does, and puts them back when the mic stops or the viewer goes.
- **The phone:** `RECORD_AUDIO` (asked the first time the button is tapped), a foreground service of type `microphone` started while the page is on screen (Android refuses one started from the background, and picture-in-picture doesn't count), call mode with the loudspeaker as the communication device, and WebRTC's audio source (`VOICE_COMMUNICATION`, with echo cancelling).

## Risks to try first

- Whether Steam's device needs Steam running (it is now), and its format.
- Echo: the phone plays the PC's sound (Discord's voices too) as media; whether the phone's echo cancelling removes it while the PC's sound plays as media, or needs the playback as a call too.

## Decisions

- Built straight onto master in small commits, as the user's other features.
- AudioRelay's Voice switch stays until the new button has been tried on the phone, then retires (ticket 05).

## Tickets

In [issues/](issues/): 01 Steam's device as a cable, 02 the helper plays the phone's mic, 03 the PC app's side, 04 the phone's button, 05 AudioRelay retired.
