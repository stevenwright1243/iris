package io.github.stevenwright1243.iris

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import io.github.stevenwright1243.iris.ui.projects.OpenThreads
import io.github.stevenwright1243.iris.ui.theme.IrisTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // A T3 Code notification's tap asks for its dropdown (OpenThreads.kt);
        // only a fresh start, not one Android makes again after a rotation.
        if (savedInstanceState == null) OpenThreads.take(intent)

        enableEdgeToEdge()
        setContent {
            IrisTheme {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.background,
                ) { MainNavigation() }
            }
        }
    }

    // Iris already open: the notification's tap brings this same screen back
    // (its intent's SINGLE_TOP), with the ask.
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        OpenThreads.take(intent)
    }
}
