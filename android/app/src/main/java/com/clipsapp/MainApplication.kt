package com.clipsapp

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.clipsapp.billing.GazetteerStoreBillingPackage
import com.clipsapp.dm.DmDeviceFilesPackage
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
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    ensureAlertNotificationChannel()
    loadReactNative(this)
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
