package com.trucknav

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.app.Activity
import android.net.Uri
import java.io.File
import android.speech.tts.TextToSpeech
import java.util.Locale
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.bridge.NativeModule

class DrivingTrackingModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context), ActivityEventListener {
  private var dddPromise: Promise? = null
  private val pickerRequestCode = 7103
  @Volatile private var speechEngine: TextToSpeech? = null
  @Volatile private var speechReady = false

  init {
    context.addActivityEventListener(this)
    speechEngine = TextToSpeech(context) { status ->
      speechReady = status == TextToSpeech.SUCCESS
      if (speechReady) {
        val engine = speechEngine
        val result = engine?.setLanguage(Locale("ro", "RO"))
        if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
          engine?.setLanguage(Locale("ro"))
        }
        engine?.setSpeechRate(0.96f)
      }
    }
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != pickerRequestCode) return
    val promise = dddPromise
    dddPromise = null
    if (promise == null) return
    if (resultCode != Activity.RESULT_OK || data?.data == null) {
      promise.reject("DDD_CANCELLED", "Importul fișierului a fost anulat.")
      return
    }
    try {
      val uri: Uri = data.data!!
      val name = context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
        val index = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
        if (cursor.moveToFirst() && index >= 0) cursor.getString(index) else "card_sofer.ddd"
      } ?: "card_sofer.ddd"
      if (!name.lowercase().endsWith(".ddd")) {
        promise.reject("DDD_FORMAT", "Alege un fișier cu extensia .DDD.")
        return
      }
      val folder = File(context.filesDir, "tachograph")
      if (!folder.exists()) folder.mkdirs()
      val target = File(folder, "card_${System.currentTimeMillis()}.ddd")
      val input = context.contentResolver.openInputStream(uri) ?: throw Exception("Fișierul nu poate fi citit.")
      input.use { source -> target.outputStream().use { output -> source.copyTo(output) } }
      val result = com.facebook.react.bridge.Arguments.createMap()
      result.putString("fileName", name)
      result.putDouble("sizeBytes", target.length().toDouble())
      result.putString("storedName", target.name)
      result.putString("status", "imported")
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("DDD_IMPORT", e)
    }
  }

  override fun onNewIntent(intent: Intent) {}

  @ReactMethod
  fun speak(message: String, promise: Promise) {
    val text = message.trim()
    if (text.isEmpty()) { promise.resolve(false); return }
    val engine = speechEngine
    if (engine == null || !speechReady) {
      promise.reject("TTS_NOT_READY", "Vocea română se inițializează. Încearcă din nou.")
      return
    }
    try {
      val result = engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "trucknav-${System.currentTimeMillis()}")
      if (result == TextToSpeech.SUCCESS) promise.resolve(true)
      else promise.reject("TTS_SPEAK", "Telefonul nu a putut reda instrucțiunea vocală.")
    } catch (e: Exception) {
      promise.reject("TTS_ERROR", e)
    }
  }

  @ReactMethod
  fun stopSpeech() {
    try { speechEngine?.stop() } catch (_: Exception) {}
  }

  override fun invalidate() {
    try { speechEngine?.stop(); speechEngine?.shutdown() } catch (_: Exception) {}
    speechEngine = null
    speechReady = false
    super.invalidate()
  }

  override fun getName() = "DrivingTracking"

  @ReactMethod
  fun start(promise: Promise) {
    val fine = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val coarse = context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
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
  fun setActivity(activity: String, promise: Promise) {
    if (activity !in listOf("driving", "break", "rest", "work", "stop")) { promise.reject("ACTIVITY_INVALID", "Activitate invalidă."); return }
    try {
      val intent = Intent(context, DrivingTrackingService::class.java).apply { action = "SET_ACTIVITY"; putExtra("activity", activity) }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("ACTIVITY_SET", e) }
  }

  @ReactMethod
  fun stop(promise: Promise) {
    try {
      context.stopService(Intent(context, DrivingTrackingService::class.java))
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("TRACKING_STOP", e) }
  }

  @ReactMethod
  fun importDdd(promise: Promise) {
    val activity = getCurrentActivity()
    if (activity == null) { promise.reject("NO_ACTIVITY", "Deschide aplicația și încearcă din nou."); return }
    if (dddPromise != null) { promise.reject("PICKER_BUSY", "Alege mai întâi fișierul deja deschis."); return }
    dddPromise = promise
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "*/*"
      putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/octet-stream", "application/vnd.tachograph", "application/x-ddd"))
    }
    try { activity.startActivityForResult(intent, pickerRequestCode) } catch (e: Exception) { dddPromise = null; promise.reject("DDD_PICKER", e) }
  }

  @ReactMethod
  fun setNavigationRoute(routeJson: String, targetLat: Double, targetLon: Double, truckJson: String, promise: Promise) {
    try {
      context.getSharedPreferences("trucknav_navigation", 0).edit()
        .putString("route_json", routeJson)
        .putString("target_lat", targetLat.toString())
        .putString("target_lon", targetLon.toString())
        .putString("truck_json", truckJson)
        .putBoolean("active", true)
        .putLong("last_reroute_at", 0L)
        .putLong("reroute_at", 0L)
        .putInt("off_route_count", 0)
        .apply()
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("NAV_ROUTE_SAVE", e) }
  }

  @ReactMethod
  fun getNavigationRoute(promise: Promise) {
    val prefs = context.getSharedPreferences("trucknav_navigation", 0)
    val result = com.facebook.react.bridge.Arguments.createMap()
    result.putString("routeJson", prefs.getString("route_json", "[]"))
    result.putString("summary", prefs.getString("summary", ""))
    result.putString("instructions", prefs.getString("instructions", "[]"))
    result.putBoolean("active", prefs.getBoolean("active", false))
    result.putDouble("targetLat", prefs.getString("target_lat", "0")?.toDoubleOrNull() ?: 0.0)
    result.putDouble("targetLon", prefs.getString("target_lon", "0")?.toDoubleOrNull() ?: 0.0)
    result.putLong("rerouteAt", prefs.getLong("reroute_at", 0L))
    promise.resolve(result)
  }

  @ReactMethod
  fun clearNavigationRoute(promise: Promise) {
    context.getSharedPreferences("trucknav_navigation", 0).edit().clear().apply()
    promise.resolve(true)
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
