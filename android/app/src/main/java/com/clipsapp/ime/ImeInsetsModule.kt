package com.clipsapp.ime

import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class ImeInsetsModule(
    reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "ImeInsets"

    @ReactMethod
    fun getHeight(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.resolve(0.0)
            return
        }
        activity.runOnUiThread {
            try {
                val decor = activity.window?.decorView
                val insets = decor?.let { ViewCompat.getRootWindowInsets(it) }
                if (decor == null || insets == null) {
                    promise.resolve(0.0)
                    return@runOnUiThread
                }
                val density = activity.resources.displayMetrics.density.coerceAtLeast(1f)
                val imeBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
                val navBottom = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
                val heightPx = (imeBottom - navBottom).coerceAtLeast(0)
                promise.resolve(heightPx / density.toDouble())
            } catch (error: Exception) {
                promise.reject("ime_insets", error)
            }
        }
    }
}
