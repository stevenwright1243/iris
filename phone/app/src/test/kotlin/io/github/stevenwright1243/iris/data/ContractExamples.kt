package io.github.stevenwright1243.iris.data

import java.io.File

// The contract's example files (the repo's `contract/` folder), which the PC
// app's tests read too. app/build.gradle.kts says where they are.
object ContractExamples {
    fun text(name: String): String = File(System.getProperty("iris.contract"), name).readText()

    fun message(name: String): PcMessage = decodePcMessage(text(name))
}
