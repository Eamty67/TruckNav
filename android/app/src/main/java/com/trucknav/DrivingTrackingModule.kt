package com.trucknav

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.bridge.NativeModule

class DrivingTrackingModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "DrivingTracking"

  @ReactMethod
  fun start(promise: Promise) {
    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (!fine && !coarse) {
      promise.reject("GPS_PERMISSION", "Permisiunea GPS nu este acordată.")
      return
    }
    try {
      val intent = Intent(context, DrivingTrackingService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("TRACKING_START", e)
    }
  }

  @ReactMethod
  fun stop(promise: Promise) {
    try {
      context.stopService(Intent(context, DrivingTrackingService::class.java))
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("TRACKING_STOP", e) }
  }

  @ReactMethod
  fun getState(promise: Promise) {
    val prefs = context.getSharedPreferences("trucknav_auto_tracking", 0)
    val result = com.facebook.react.bridge.Arguments.createMap()
    result.putString("activity", prefs.getString("activity", "unknown"))
    result.putDouble("activityStarted", prefs.getLong("activity_started", 0L).toDouble())
    result.putDouble("lastLocationTime", prefs.getLong("last_location_time", 0L).toDouble())
    result.putDouble("speedKmh", prefs.getFloat("speed_kmh", 0f).toDouble())
    result.putString("history", prefs.getString("history", "[]"))
    result.putString("lastError", prefs.getString("last_error", ""))
    promise.resolve(result)
  }
}

class DrivingTrackingPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(DrivingTrackingModule(reactContext))
  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
