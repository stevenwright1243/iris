package io.github.stevenwright1243.iris.data

import java.io.File

// The contract's example files (the repo's `contract/` folder), which the PC
// app's tests read too. app/build.gradle.kts says where they are.
object ContractExamples {
    private val folder get() = File(System.getProperty("iris.contract"))

    fun text(name: String): String = File(folder, name).readText()

    /** Every example's file name. */
    fun names(): List<String> =
        folder
            .listFiles { file -> file.extension == "json" }
            .orEmpty()
            .map { it.name }
            .sorted()

    fun message(name: String): PcMessage = decodePcMessage(text(name))
}
