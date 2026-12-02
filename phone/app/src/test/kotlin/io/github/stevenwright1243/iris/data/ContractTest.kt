package io.github.stevenwright1243.iris.data

import org.junit.Assert.assertEquals
import org.junit.Test

// Seam 4: the phone app reads every example the PC app's tests check its
// answers against.
class ContractTest {
    @Test
    fun `reads the full state`() {
        assertEquals(
            FullState(
                protocolVersion = PROTOCOL_VERSION,
                projects =
                    listOf(
                        Project("p-mobile-novels", "mobile novels", "C:\\AI\\mobile-novels", "npm start", 0),
                        Project("p-hermit-purple", "Hermit Purple", "C:\\AI\\hermit-purple", "npm run dev", 1),
                    ),
            ),
            ContractExamples.message("full-state.json"),
        )
    }

    @Test
    fun `reads the refusal`() {
        val refused = ContractExamples.message("refused.json") as PcError
        assertEquals("refused", refused.code)
        assertEquals(true, refused.message.startsWith("This device isn't allowed"))
    }

    @Test
    fun `skips fields it doesn't know, from a newer PC app`() {
        val example = ContractExamples.text("full-state.json")
        val newer = example.replace("\"order\": 1", "\"order\": 1, \"colour\": \"purple\"")
        assertEquals(ContractExamples.message("full-state.json"), decodePcMessage(newer))
    }
}
