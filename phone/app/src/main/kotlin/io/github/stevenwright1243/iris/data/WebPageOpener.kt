package io.github.stevenwright1243.iris.data

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.provider.Browser
import androidx.core.net.toUri

/** Whether [address] is a web page's: `http://` or `https://`, then something, with no spaces. */
fun isWebAddress(address: String): Boolean = Regex("""^https?://\S+$""", RegexOption.IGNORE_CASE).matches(address)

// Opens a project's web page in the phone's browser. An interface (`fun
// interface`: one function, so a lambda can stand in for it) so the projects
// screen's state holder can be tested without a phone.
fun interface WebPageOpener {
    /** Opens [address] in a new browser tab; false if no browser answers. */
    fun open(address: String): Boolean
}

// The real one: asks Android to view the address, which the phone's default
// browser answers. `EXTRA_CREATE_NEW_TAB` asks for a tab of its own, rather
// than the browser reusing the one this app opened last.
class AndroidWebPageOpener(
    private val context: Context,
) : WebPageOpener {
    override fun open(address: String): Boolean {
        val intent =
            Intent(Intent.ACTION_VIEW, address.toUri())
                .addCategory(Intent.CATEGORY_BROWSABLE)
                .putExtra(Browser.EXTRA_CREATE_NEW_TAB, true)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        // `try` gives a value: true once a browser is asked to open it, false
        // if none answers (`_`: the error isn't used).
        return try {
            context.startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }
}
