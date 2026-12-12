package io.github.stevenwright1243.pie.speech

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

// Hugging Face answers with a redirect to its CDN; a few are expected.
private const val MOST_REDIRECTS = 5
private const val TIMEOUT_MS = 30_000

/** Fetches a file over HTTPS with Android's own `HttpURLConnection`, resuming a `.part` file. */
class HttpModelDownloader : ModelDownloader {
    override suspend fun fetch(
        url: String,
        part: File,
        onProgress: (Long) -> Unit,
    ) = withContext(Dispatchers.IO) {
        var have = if (part.isFile) part.length() else 0L
        val connection = open(url, have)
        try {
            when (connection.responseCode) {
                HttpURLConnection.HTTP_PARTIAL -> {
                    // The server carries on from where we are.
                }

                HttpURLConnection.HTTP_OK -> {
                    // It sent the whole file (or we had none): start again.
                    have = 0L
                }

                // "Range not satisfiable": what's there is all of it, to be checked.
                416 -> {
                    onProgress(have)
                    return@withContext
                }

                else -> {
                    throw IOException("The download server said ${connection.responseCode}.")
                }
            }
            // `FileOutputStream(part, append)`: true adds to what's there.
            FileOutputStream(part, have > 0).use { out ->
                connection.inputStream.use { input ->
                    val piece = ByteArray(64 * 1024)
                    while (true) {
                        // Throws once the download is cancelled.
                        ensureActive()
                        val read = input.read(piece)
                        if (read < 0) break
                        out.write(piece, 0, read)
                        have += read
                        onProgress(have)
                    }
                }
            }
        } finally {
            connection.disconnect()
        }
    }

    // Opens [url], asking for the file from byte [from] on, and following
    // redirects by hand so each keeps the Range header.
    private fun open(
        url: String,
        from: Long,
    ): HttpURLConnection {
        var next = url
        repeat(MOST_REDIRECTS + 1) {
            val connection = URL(next).openConnection() as HttpURLConnection
            connection.instanceFollowRedirects = false
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            if (from > 0) connection.setRequestProperty("Range", "bytes=$from-")
            val code = connection.responseCode
            if (code !in listOf(301, 302, 303, 307, 308)) return connection
            val to = connection.getHeaderField("Location") ?: throw IOException("A redirect with nowhere to go.")
            connection.disconnect()
            // A redirect may be relative.
            next = URL(URL(next), to).toString()
        }
        throw IOException("Too many redirects.")
    }
}
