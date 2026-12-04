package com.trucknav

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.media.AudioAttributes
import android.app.Activity
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import java.io.File
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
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
  @Volatile private var speechInitError: String? = null
  private val pendingSpeech = java.util.concurrent.ConcurrentLinkedQueue<Pair<String, Promise>>()
  private val activeSpeechPromises = java.util.concurrent.ConcurrentHashMap<String, Promise>()

  init {
    context.addActivityEventListener(this)
    speechEngine = TextToSpeech(context) { status ->
      val engine = speechEngine
      if (status != TextToSpeech.SUCCESS || engine == null) {
        speechReady = false
        speechInitError = "Motorul vocal Android nu a putut porni. Verifică Serviciul de vorbire Google și datele vocale românești."
        while (true) {
          val item = pendingSpeech.poll() ?: break
          item.second.reject("TTS_INIT", speechInitError)
        }
        return@TextToSpeech
      }
      try {
        var languageResult = engine.setLanguage(Locale("ro", "RO"))
        if (languageResult == TextToSpeech.LANG_MISSING_DATA ||
            languageResult == TextToSpeech.LANG_NOT_SUPPORTED) {
          languageResult = engine.setLanguage(Locale("ro"))
        }
        if (languageResult == TextToSpeech.LANG_MISSING_DATA ||
            languageResult == TextToSpeech.LANG_NOT_SUPPORTED) {
          speechReady = false
          speechInitError = "Vocea română nu este instalată. Instalează datele pentru limba română în setările Text-to-speech ale telefonului."
          while (true) {
            val item = pendingSpeech.poll() ?: break
            item.second.reject("TTS_LANGUAGE", speechInitError)
          }
          return@TextToSpeech
        }
        engine.setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        )
        engine.setSpeechRate(1.0f)
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(utteranceId: String?) {}
          override fun onDone(utteranceId: String?) {
            if (utteranceId != null) activeSpeechPromises.remove(utteranceId)?.resolve(true)
          }
          @Deprecated("Deprecated in Java")
          override fun onError(utteranceId: String?) {
            if (utteranceId != null) activeSpeechPromises.remove(utteranceId)?.reject("TTS_PLAYBACK", "Anunțul vocal nu a putut fi redat complet.")
          }
          override fun onError(utteranceId: String?, errorCode: Int) {
            if (utteranceId != null) activeSpeechPromises.remove(utteranceId)?.reject("TTS_PLAYBACK", "Redarea anunțului vocal a eșuat.")
          }
        })
        speechReady = true
        speechInitError = null
        while (true) {
          val item = pendingSpeech.poll() ?: break
          speakNow(engine, item.first, item.second)
        }
      } catch (e: Exception) {
        speechReady = false
        speechInitError = e.message ?: "Inițializarea vocii a eșuat."
        while (true) {
          val item = pendingSpeech.poll() ?: break
          item.second.reject("TTS_INIT", speechInitError, e)
        }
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

  private fun speakNow(engine: TextToSpeech, text: String, promise: Promise) {
    val utteranceId = "trucknav-${java.util.UUID.randomUUID()}"
    try {
      // QUEUE_ADD păstrează ordinea și nu întrerupe anunțul aflat în redare.
      activeSpeechPromises[utteranceId] = promise
      val result = engine.speak(text, TextToSpeech.QUEUE_ADD, null, utteranceId)
      if (result != TextToSpeech.SUCCESS) {
        activeSpeechPromises.remove(utteranceId)
        promise.reject("TTS_SPEAK", "Telefonul nu a putut pune anunțul vocal în coadă.")
      }
    } catch (e: Exception) {
      activeSpeechPromises.remove(utteranceId)
      promise.reject("TTS_ERROR", e)
    }
  }

  @ReactMethod
  fun speak(message: String, promise: Promise) {
    val text = message.trim()
    if (text.isEmpty()) { promise.resolve(false); return }
    val engine = speechEngine
    if (engine == null || !speechReady) {
      val error = speechInitError
      if (error != null) {
        promise.reject("TTS_NOT_READY", error)
      } else {
        pendingSpeech.add(Pair(text, promise))
      }
      return
    }
    speakNow(engine, text, promise)
  }

  @ReactMethod
  fun stopSpeech() {
    try { speechEngine?.stop() } catch (_: Exception) {}
    activeSpeechPromises.values.forEach { it.resolve(false) }
    activeSpeechPromises.clear()
  }

  override fun invalidate() {
    try { speechEngine?.stop(); speechEngine?.shutdown() } catch (_: Exception) {}
    speechEngine = null
    speechReady = false
    activeSpeechPromises.values.forEach { it.reject("TTS_DESTROYED", "Motorul vocal a fost oprit.") }
    activeSpeechPromises.clear()
    while (true) { val item = pendingSpeech.poll() ?: break; item.second.reject("TTS_DESTROYED", "Motorul vocal a fost oprit.") }
    super.invalidate()
  }

  override fun getName() = "DrivingTracking"

  @ReactMethod
  fun requestBatteryOptimizationExemption(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) { promise.resolve(true); return }
    try {
      val power = context.getSystemService(android.content.Context.POWER_SERVICE) as PowerManager
      if (power.isIgnoringBatteryOptimizations(context.packageName)) {
        promise.resolve(true)
        return
      }
      val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
        data = Uri.parse("package:" + context.packageName)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
      promise.resolve(false)
    } catch (e: Exception) {
      promise.reject("BATTERY_SETTINGS", "Nu am putut deschide setarea de baterie.", e)
    }
  }

  @ReactMethod
  fun openAppSettings(promise: Promise) {
    try {
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
        data = Uri.parse("package:" + context.packageName)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("APP_SETTINGS", "Nu am putut deschide setările TruckNav.", e)
    }
  }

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
  fun startBreakTimer(startedAt: Double, promise: Promise) {
    try {
      val intent = Intent(context, DrivingTrackingService::class.java).apply {
        action = "START_BREAK_TIMER"
        putExtra("startedAt", startedAt.toLong())
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("BREAK_TIMER_START", e) }
  }

  @ReactMethod
  fun cancelBreakTimer(promise: Promise) {
    try {
      val intent = Intent(context, DrivingTrackingService::class.java).apply { action = "CANCEL_BREAK_TIMER" }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("BREAK_TIMER_CANCEL", e) }
  }

  @ReactMethod
  fun alertDriver(message: String, promise: Promise) {
    val text = message.trim()
    if (text.isEmpty()) { promise.resolve(false); return }
    try {
      val intent = Intent(context, DrivingTrackingService::class.java).apply {
        action = "DRIVER_ALERT"
        putExtra("message", text)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("DRIVER_ALERT", e) }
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
