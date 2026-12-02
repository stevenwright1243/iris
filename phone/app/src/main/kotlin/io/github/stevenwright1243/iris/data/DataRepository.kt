package io.github.stevenwright1243.iris.data

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow

// Where the main screen's lines come from. A placeholder until ticket 04
// replaces it with the PC link (the connection to the PC app).
interface DataRepository {
    val data: Flow<List<String>>
}

class DefaultDataRepository : DataRepository {
    override val data: Flow<List<String>> = flow { emit(listOf(PLACEHOLDER)) }

    companion object {
        const val PLACEHOLDER = "Your projects will be listed here."
    }
}
