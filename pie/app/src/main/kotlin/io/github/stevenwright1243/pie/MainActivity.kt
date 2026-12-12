package io.github.stevenwright1243.pie

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import io.github.stevenwright1243.pie.ui.PieScreen
import io.github.stevenwright1243.pie.ui.PieTheme

/** Pie's one screen: the speech model, and dictation's settings. */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            PieTheme {
                PieScreen()
            }
        }
    }
}
