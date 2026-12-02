# The contract

What the PC app and the phone app exchange, shown by example. Each side has
its own hand-written types (`pc/src/contract.ts`; the phone app's
`data/Contract.kt`), and both sides' tests read these files, so a change one
side makes and the other doesn't follow fails a check.

Every message is a JSON object tagged with a `type` field.

## Protocol version

`1`. It's in every full state (`protocolVersion`); raise it when a change
means an older phone app or PC app can no longer understand the other.

## How the phone app reaches the PC app

Plain HTTP and a WebSocket on the PC's Tailscale address, port `4870` by
default (the PC app's `port` setting). Tailscale's WireGuard encrypts the
traffic. Every request and WebSocket upgrade is refused (HTTP 403, with
`refused.json`'s body) unless Tailscale says it comes from the allowed phone.

- `GET /state`: the full state (`full-state.json`).
- `/live` (WebSocket): sends the full state as soon as it opens, and again
  every time it changes. Whole states, not differences.
- `POST /commands`: a command as JSON (`start.json`, `stop.json`). Answered
  with the new full state (HTTP 200), which every open WebSocket has been
  sent by then, or with an error: 400 `badRequest`, 404 `unknownProject`,
  409 `alreadyRunning` (Start on a project running, starting or stopping),
  409 `notRunning` (Stop on a project that isn't running). Stop answers at
  once with the project stopping; it shows stopped once it's gone.

## The files

- `full-state.json`: the full state. Each project's `state` is `running`,
  `stopped`, `starting` (from Start until it's seen running), `failed` (with
  a `failure` saying why, in words for the user) or `stopping` (from Stop
  until it's gone). A phone app shows a state it doesn't know as unknown.
  `artemis` is what Open Artemis needs, read from the host's config folder
  (the PC app's `hostConfigFolder` setting): the host's id (`hostUuid`, the
  `uniqueid` in `sunshine_state.json`) and its Desktop entry's id
  (`desktopUuid`, from `apps.json`), which the `art://launch` link takes; or,
  when they can't be read, a `problem` saying why, in words for the user.
- `full-state-no-host.json`: a full state whose host config folder is
  missing, so `artemis` has only a `problem`.
- `full-state-every-state.json`: a full state with a project in each state.
- `start.json`, `stop.json`: the commands to start and stop a project, by
  its id.
- `bad-request.json`, `unknown-project.json`, `already-running.json`,
  `not-running.json`: the errors a command can be answered with.
- `refused.json`: the answer to any device other than the allowed phone.
