package io.github.extransload.tablepeek

import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.os.Bundle
import android.provider.Settings
import android.view.OrientationEventListener
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.content.FileProvider
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.io.IOException

class MainActivity : TauriActivity() {
  // Which way the page was turned by its button, until the phone is held that
  // way itself and may turn on its own again.
  private var turnedSideways: Boolean? = null
  private val tilt by lazy {
    object : OrientationEventListener(this) {
      override fun onOrientationChanged(degrees: Int) {
        if (degrees == ORIENTATION_UNKNOWN) {
          return
        }
        val fromUpright = minOf(degrees, 360 - degrees)
        val held = if (turnedSideways == true) fromUpright in 60..120 else fromUpright <= 30
        if (held) {
          turnedSideways = null
          disable()
          requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    keepAboveKeyboard(findViewById(android.R.id.content))
    fitBars(resources.configuration)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    fitBars(newConfig)
  }

  override fun onResume() {
    super.onResume()
    watchTilt()
  }

  override fun onPause() {
    tilt.disable()
    super.onPause()
  }

  // A phone on its side has little height: the rows take the status bar's.
  private fun fitBars(config: Configuration) {
    val bars = WindowInsetsControllerCompat(window, window.decorView)
    bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    if (config.orientation == Configuration.ORIENTATION_LANDSCAPE && config.smallestScreenWidthDp < 600) {
      bars.hide(WindowInsetsCompat.Type.statusBars())
    } else {
      bars.show(WindowInsetsCompat.Type.statusBars())
    }
  }

  // With rotation locked, a page turned sideways stays so until its button
  // turns it back; otherwise the phone turns it again once held that way.
  private fun watchTilt() {
    val follows = Settings.System.getInt(contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0) == 1
    val sideways = turnedSideways
    if (sideways != null && (follows || !sideways)) {
      tilt.enable()
    } else {
      tilt.disable()
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(PageBridge(), "TablePeekAndroid")
    closeOnBack(webView)
  }

  // An edge-to-edge window isn't resized for the keyboard: the page gets what
  // is left above it, and no longer sees the insets the keyboard covers.
  private fun keepAboveKeyboard(content: View) {
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      view.setPadding(0, 0, 0, keyboard)
      if (keyboard == 0) {
        return@setOnApplyWindowInsetsListener insets
      }
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
      WindowInsetsCompat.Builder(insets)
        .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
        .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.of(bars.left, bars.top, bars.right, 0))
        .build()
    }
  }

  // Back closes what the page has open (phone.ts, tablepeekBack) before it
  // goes back a page or leaves the app, as the callback under this one does.
  private fun closeOnBack(webView: WebView) {
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        webView.evaluateJavascript("window.tablepeekBack ? window.tablepeekBack() : false") { closed ->
          if (closed != "true") {
            isEnabled = false
            onBackPressedDispatcher.onBackPressed()
            isEnabled = true
          }
        }
      }
    })
  }

  // What the page can ask of the app (phone.ts, TablePeekAndroid).
  private inner class PageBridge {
    @JavascriptInterface
    fun rotate(sideways: Boolean) {
      runOnUiThread {
        turnedSideways = sideways
        requestedOrientation =
          if (sideways) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        watchTilt()
      }
    }

    // Hands an exported file to another app. Exports land in the app's own
    // folder, which no other app can open; the settings kept beside them are
    // never handed out.
    @JavascriptInterface
    fun share(path: String): Boolean {
      try {
        val root = File(applicationInfo.dataDir).canonicalFile
        val file = File(path).canonicalFile
        if (!file.isFile || !file.startsWith(root) || file.startsWith(File(root, ".tablepeek"))) {
          return false
        }
        val folder = File(cacheDir, "share")
        folder.deleteRecursively()
        val copy = file.copyTo(File(folder, file.name))
        val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.fileprovider", copy)
        val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase())
        val send = Intent(Intent.ACTION_SEND)
          .setType(type ?: "application/octet-stream")
          .putExtra(Intent.EXTRA_STREAM, uri)
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        runOnUiThread { startActivity(Intent.createChooser(send, null)) }
        return true
      } catch (_: IOException) {
        return false
      }
    }
  }
}
