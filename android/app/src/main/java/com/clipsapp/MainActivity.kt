package com.clipsapp

import android.content.pm.ActivityInfo
import android.os.Build
import android.os.Bundle
import android.view.Display
import com.clipsapp.leave.UserLeaveHintStore
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    preferHighestRefreshRate()
  }

  override fun onResume() {
    super.onResume()
    preferHighestRefreshRate()
  }

  /**
   * Oppo CPH2247 defaults to 60Hz even though the panel supports 90Hz.
   * Pin the current resolution's fastest mode so feed flings and ExoPlayer
   * frames are not capped at 16.6ms.
   */
  private fun preferHighestRefreshRate() {
    val currentDisplay: Display = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      display ?: return
    } else {
      @Suppress("DEPRECATION")
      windowManager.defaultDisplay
    }
    val active = currentDisplay.mode
    val best = currentDisplay.supportedModes
      .filter { mode ->
        mode.physicalWidth == active.physicalWidth &&
          mode.physicalHeight == active.physicalHeight
      }
      .maxByOrNull { it.refreshRate }
      ?: return
    if (window.attributes.preferredDisplayModeId == best.modeId) return
    val attrs = window.attributes
    attrs.preferredDisplayModeId = best.modeId
    window.attributes = attrs
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "ClipsApp"

  /**
   * Home / Recents only. Pickers, the camera, and screen recording do not call this.
   */
  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    UserLeaveHintStore.pending = true
  }

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
