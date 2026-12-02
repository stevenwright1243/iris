# Iris

A hub for managing the user's Windows PC from their Android phone, mostly while away from home: starting and stopping the user's projects, PC-level controls, and (taking over from Hermit Purple) seeing and driving the PC's screen.

## The two halves

**PC app**:
The half of Iris on the Windows PC: a tray icon, a settings window, and what the phone app talks to.
_Avoid_: server, desktop app, backend

**Phone app**:
The half of Iris on the Android phone, a native app.
_Avoid_: client, companion, remote, mobile app

**Host**:
The streaming program on the PC (Apollo, moving to Vibepollo) that sends the PC's picture to Artemis on the phone. Not part of Iris.
_Avoid_: server, streamer

## Projects

**Project**:
One of the user's own programs that Iris can start and stop: a folder and the command that starts it (e.g. mobile novels and its `npm start`).
_Avoid_: app (on its own), repo, job, task
