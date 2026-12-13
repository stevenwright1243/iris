package io.github.stevenwright1243.iris.ui.picture.apps.explorer

import io.github.stevenwright1243.iris.data.PictureAddExplorerFolder
import io.github.stevenwright1243.iris.data.PictureAskExplorerFolders
import io.github.stevenwright1243.iris.data.PictureExplorerFolders
import io.github.stevenwright1243.iris.data.PictureFromPc
import io.github.stevenwright1243.iris.data.PictureFromPhone
import io.github.stevenwright1243.iris.data.PictureOpenExplorerFolder
import io.github.stevenwright1243.iris.data.PicturePlayExplorerSelection
import io.github.stevenwright1243.iris.data.PictureRemoveExplorerFolder
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * File Explorer's menu state: the folder shortcuts and the folders of the
 * videos last watched, as the PC app last said (null until it has), and what
 * the menu asks of the PC. (The menu's folder browser is the phone's own, so
 * it is not here: the page's state holder opens it.) [send] is the picture
 * session's way to the PC app.
 */
class ExplorerMenuState(
    private val send: (PictureFromPhone) -> Unit,
) {
    private val mutableFolders = MutableStateFlow<PictureExplorerFolders?>(null)
    val folders: StateFlow<PictureExplorerFolders?> = mutableFolders.asStateFlow()

    fun ask() = send(PictureAskExplorerFolders)

    /** Adds [folder] (picked on the phone), or (null) the folder File Explorer in focus shows. */
    fun add(folder: String?) = send(PictureAddExplorerFolder(folder))

    fun remove(folder: String) = send(PictureRemoveExplorerFolder(folder))

    fun open(folder: String) = send(PictureOpenExplorerFolder(folder))

    /** Plays the files selected in File Explorer in VLC, the first now and the rest queued. */
    fun playSelection() = send(PicturePlayExplorerSelection)

    /** Takes the PC app's message if it is File Explorer's menu's; the session routes only those here. */
    fun accept(message: PictureFromPc) {
        if (message is PictureExplorerFolders) mutableFolders.value = message
    }
}
