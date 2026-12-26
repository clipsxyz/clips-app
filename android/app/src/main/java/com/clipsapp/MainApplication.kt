package com.clipsapp

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ComponentCallbacks2
import android.os.Build
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.clipsapp.billing.GazetteerStoreBillingPackage
import com.clipsapp.dm.DmDeviceFilesPackage
import com.clipsapp.ime.ImeInsetsPackage
import com.clipsapp.leave.UserLeaveHintPackage
import com.reactnativecompressor.CompressorPackage

class MainApplication : Application(), ReactApplication {

  companion object {
    const val ALERTS_CHANNEL_ID = "gazetteer_alerts"
  }

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Autolinking usually adds this. Register it only when that list missed it,
          // so a clean build still includes the native compressor without a duplicate module.
          if (none { it is CompressorPackage }) {
            add(CompressorPackage())
          }
          if (none { it is GazetteerStoreBillingPackage }) {
            add(GazetteerStoreBillingPackage())
          }
          if (none { it is DmDeviceFilesPackage }) {
            add(DmDeviceFilesPackage())
          }
          if (none { it is GalleryRollPickerPackage }) {
            add(GalleryRollPickerPackage())
          }
          if (none { it is UserLeaveHintPackage }) {
            add(UserLeaveHintPackage())
          }
          if (none { it is ImeInsetsPackage }) {
            add(ImeInsetsPackage())
          }
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    ensureAlertNotificationChannel()
    loadReactNative(this)
  }

  override fun onTrimMemory(level: Int) {
    super.onTrimMemory(level)
    emitMemoryWarningIfNeeded(level)
  }

  override fun onLowMemory() {
    super.onLowMemory()
    emitMemoryWarningIfNeeded(ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL)
  }

  /**
   * React Native already GCs on severe trim, but it does not emit `memoryWarning` to JS
   * on Android. Feed byte-prefetch listens for that event and bails under memory pressure.
   */
  private fun emitMemoryWarningIfNeeded(level: Int) {
    if (level == ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) return
    if (level < ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) return
    val context = reactHost.currentReactContext ?: return
    if (!context.hasActiveReactInstance()) return
    context
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("memoryWarning", null)
  }

  /**
   * Oppo/ColorOS was routing FCM into `fcm_fallback_notification_channel` with
   * banners off / muted. Use an explicit HIGH channel so place alerts surface.
   */
  private fun ensureAlertNotificationChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return
    val existing = manager.getNotificationChannel(ALERTS_CHANNEL_ID)
    if (existing != null && existing.importance >= NotificationManager.IMPORTANCE_HIGH) {
      return
    }
    val channel = NotificationChannel(
      ALERTS_CHANNEL_ID,
      "Gazetteer alerts",
      NotificationManager.IMPORTANCE_HIGH,
    ).apply {
      description = "Place watches, likes, comments, and other Gazetteer alerts"
      enableVibration(true)
      setShowBadge(true)
    }
    manager.createNotificationChannel(channel)
  }
}
