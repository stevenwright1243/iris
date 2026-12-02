package io.github.stevenwright1243.iris.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.channelFlow

// What the PC link decides about its connection to the PC app, apart from
// how the bytes travel (PcTransport.kt): which state to show when, when to
// try again, whether the versions match, and since when the PC has been out
// of reach. Tested with a scripted transport and the coroutine test's
// virtual clock.

/** The first wait before trying again; it doubles each time, up to [MAX_RETRY_MS]. */
const val FIRST_RETRY_MS = 1_000L

/** The longest wait between tries. */
const val MAX_RETRY_MS = 15_000L

/** Why the PC app couldn't be heard from, when the transport doesn't say. */
const val CLOSED_BY_PC = "The PC app closed the connection."

/** An answer of the wrong kind (a PC app that doesn't follow the contract). */
const val UNEXPECTED = "The PC app's answer wasn't what was asked for."

/**
 * How long a connection must last before the waits start again from the
 * shortest, so a PC app that keeps dropping the connection as soon as it
 * opens still gets the longer waits.
 */
const val STEADY_MS = 30_000L

/**
 * The connection to the PC app at [host], as states: connecting at first;
 * then connected with each full state (read whole with `GET /state`, then
 * each one `/live` sends); refused, version mismatch, or unreachable since
 * the first failure, until a try works. It tries again after each failure
 * or drop, waiting [FIRST_RETRY_MS] and doubling up to [MAX_RETRY_MS], and
 * waits the shortest again after a connection that lasted [STEADY_MS].
 * Every try re-reads the full state, so nothing that changed meanwhile is
 * missed. Runs while collected. [now] is the time in milliseconds (the
 * test's clock in tests).
 */
fun pcConnection(
    host: String,
    transport: PcTransport,
    now: () -> Long = System::currentTimeMillis,
): Flow<PcLinkState> =
    // `channelFlow`: the transport may hand over messages on another
    // coroutine, and a channel flow (unlike a plain `flow`) may be sent to
    // from there.
    channelFlow {
        send(PcLinkState.Connecting)
        // When the first failure in a row was noticed (a dead connection is
        // noticed when a ping goes unanswered); null while it's reachable.
        var failingSince: Long? = null
        var retryMs = FIRST_RETRY_MS

        // Unreachable, since the first failure in a row.
        fun unreachable(reason: String): PcLinkState {
            // `?:` keeps the first failure's time; `also` notes a new one.
            val since = failingSince ?: now().also { failingSince = it }
            return PcLinkState.Unreachable(reason, since)
        }

        while (true) {
            val ended: PcLinkState =
                try {
                    when (val first = readAnswer(transport.getState(host))) {
                        is PcLinkState.Connected -> {
                            send(first)
                            failingSince = null
                            val connectedAt = now()
                            try {
                                transport.followLive(host) { text ->
                                    when (val latest = readLive(text)) {
                                        is PcLinkState.Connected -> send(latest)

                                        // A PC app updated meanwhile: stop here.
                                        is PcLinkState.VersionMismatch -> throw Ended(latest)

                                        // Anything this version can't read is skipped.
                                        else -> Unit
                                    }
                                }
                            } finally {
                                // `finally`: however it ended.
                                if (now() - connectedAt >= STEADY_MS) retryMs = FIRST_RETRY_MS
                            }
                            unreachable(CLOSED_BY_PC)
                        }

                        // Refused or version mismatch: the PC app answered.
                        else -> {
                            failingSince = null
                            first
                        }
                    }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (ended: Ended) {
                    failingSince = null
                    ended.state
                } catch (failure: Exception) {
                    // The PC out of reach, or (`NotAnswered`) an answer that
                    // can't be used.
                    unreachable(failure.message ?: failure.javaClass.simpleName)
                }
            send(ended)
            delay(retryMs)
            retryMs = (retryMs * 2).coerceAtMost(MAX_RETRY_MS)
        }
    }

// Ends following `/live` with the state to show.
private class Ended(
    val state: PcLinkState,
) : Exception()

// An answer to `GET /state` that can't be used: an error from the PC app
// other than a refusal, or something that isn't a message at all. Counts as
// out of reach, with [message] as the reason.
private class NotAnswered(
    message: String,
) : Exception(message)

// What `GET /state`'s answer means: connected, refused or version mismatch;
// anything else throws `NotAnswered`. (`runCatching { ... }.getOrNull()`:
// the decoded message, or null if it can't be decoded.)
private fun readAnswer(text: String): PcLinkState =
    readLive(text) ?: when (val message = runCatching { decodePcMessage(text) }.getOrNull()) {
        is PcError -> {
            if (message.code == "refused") PcLinkState.Refused(message.message) else throw NotAnswered(message.message)
        }

        else -> {
            throw NotAnswered(UNEXPECTED)
        }
    }

// A message on `/live`: a full state this version can show, a version
// mismatch, or null for anything else. The version is checked first, so a
// full state too different to read still says so.
private fun readLive(text: String): PcLinkState? {
    val version = protocolVersionOf(text)
    if (version != null && version != PROTOCOL_VERSION) return PcLinkState.VersionMismatch(version)
    val message = runCatching { decodePcMessage(text) }.getOrNull()
    return if (message is FullState) PcLinkState.Connected(message) else null
}
