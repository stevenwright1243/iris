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

## The files

- `full-state.json`: the full state. Each project's `state` is `running` or
  `stopped` (later tickets add `starting`, `stopping` and `failed`); a phone
  app shows a state it doesn't know as unknown.
- `refused.json`: the answer to any device other than the allowed phone.
