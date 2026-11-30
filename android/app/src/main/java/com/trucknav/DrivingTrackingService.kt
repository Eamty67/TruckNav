package com.trucknav

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.os.Looper
import android.os.Handler
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.media.ToneGenerator
import android.speech.tts.TextToSpeech
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

class DrivingTrackingService : Service(), LocationListener {
  private lateinit var locationManager: LocationManager
  private var activity = "unknown"
  private var activityStarted = System.currentTimeMillis()
  private var stoppedSince = 0L
  private var lastSpeed = 0.0
  private val breakHandler = Handler(Looper.getMainLooper())
  private var break15Runnable: Runnable? = null
  private var break45Runnable: Runnable? = null
  private var toneGenerator: ToneGenerator? = null
  private var breakTts: TextToSpeech? = null
  private val prefs by lazy { getSharedPreferences("trucknav_auto_tracking", Context.MODE_PRIVATE) }

  override fun onCreate() {
    super.onCreate()
    createChannel()
    val notification = buildNotification("Monitorizare GPS activă")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(7102, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
    } else {
      startForeground(7102, notification)
    }
    activity = prefs.getString("activity", "unknown") ?: "unknown"
    activityStarted = prefs.getLong("activity_started", System.currentTimeMillis())
    locationManager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
    beginUpdates()
    restoreBreakTimer()
  }

  private fun createChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel("trucknav_driving", "TruckNav · timpi șofer", NotificationManager.IMPORTANCE_LOW)
      channel.description = "Detectare automată a deplasării și opririlor camionului"
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(channel)
    }
  }

  private fun announceBreak(message: String, isFinal: Boolean) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val channel = NotificationChannel("trucknav_break_alerts", "TruckNav · alerte pauză", NotificationManager.IMPORTANCE_HIGH)
        channel.description = "Avertizări sonore pentru pauzele șoferului"
        (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(channel)
      }
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
        Notification.Builder(this, "trucknav_break_alerts") else Notification.Builder(this)
      val notification = builder.setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
        .setContentTitle("TruckNav · pauză")
        .setContentText(message)
        .setAutoCancel(true)
        .setDefaults(Notification.DEFAULT_SOUND or Notification.DEFAULT_VIBRATE)
        .build()
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(if (isFinal) 7150 else 7145, notification)
    } catch (_: Exception) {}
    try {
      if (toneGenerator == null) toneGenerator = ToneGenerator(AudioManager.STREAM_ALARM, 100)
      toneGenerator?.startTone(ToneGenerator.TONE_PROP_BEEP, 1200)
    } catch (_: Exception) {}
    try {
      breakTts?.stop()
      breakTts?.shutdown()
      breakTts = TextToSpeech(this) { status ->
        if (status == TextToSpeech.SUCCESS) {
          try {
            breakTts?.setLanguage(Locale("ro", "RO"))
            breakTts?.setSpeechRate(0.95f)
            breakTts?.speak(message, TextToSpeech.QUEUE_FLUSH, null, "trucknav-break-" + System.currentTimeMillis())
          } catch (_: Exception) {}
        }
      }
    } catch (_: Exception) {}
  }

  private fun cancelBreakTimer() {
    break15Runnable?.let { breakHandler.removeCallbacks(it) }
    break45Runnable?.let { breakHandler.removeCallbacks(it) }
    break15Runnable = null
    break45Runnable = null
    prefs.edit().remove("break_started_at").putBoolean("break_15_announced", false).putBoolean("break_45_announced", false).apply()
  }

  private fun startBreakTimer(startedAt: Long) {
    break15Runnable?.let { breakHandler.removeCallbacks(it) }
    break45Runnable?.let { breakHandler.removeCallbacks(it) }
    prefs.edit().putLong("break_started_at", startedAt)
      .putBoolean("break_15_announced", false).putBoolean("break_45_announced", false).apply()
    scheduleBreakTimer(startedAt, false, false)
  }

  private fun restoreBreakTimer() {
    val started = prefs.getLong("break_started_at", 0L)
    if (started > 0L) scheduleBreakTimer(started,
      prefs.getBoolean("break_15_announced", false),
      prefs.getBoolean("break_45_announced", false))
  }

  private fun scheduleBreakTimer(started: Long, announced15: Boolean, announced45: Boolean) {
    val now = System.currentTimeMillis()
    if (!announced15) {
      break15Runnable = Runnable {
        if (activity == "break") {
          prefs.edit().putBoolean("break_15_announced", true).apply()
          announceBreak("Au trecut 15 minute din pauză.", false)
        }
      }
      breakHandler.postDelayed(break15Runnable!!, (started + 15L * 60000L - now).coerceAtLeast(0L))
    }
    if (!announced45) {
      break45Runnable = Runnable {
        if (activity == "break") {
          prefs.edit().putBoolean("break_45_announced", true).apply()
          announceBreak("Pauza de 45 de minute s-a încheiat. Poți continua activitatea numai dacă ceilalți timpi legali permit.", true)
        }
      }
      breakHandler.postDelayed(break45Runnable!!, (started + 45L * 60000L - now).coerceAtLeast(0L))
    }
  }

  private fun buildNotification(message: String): Notification {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, "trucknav_driving") else Notification.Builder(this)
    return builder
      .setContentTitle("TruckNav · monitorizare condus")
      .setContentText(message)
      .setSmallIcon(android.R.drawable.ic_menu_mylocation)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .build()
  }

  private fun beginUpdates() {
    if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED &&
        checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
      stopSelf()
      return
    }
    try {
      locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 5000L, 5f, this, Looper.getMainLooper())
      locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 10000L, 10f, this, Looper.getMainLooper())
    } catch (e: Exception) {
      prefs.edit().putString("last_error", e.message ?: "GPS indisponibil").apply()
    }
  }

  override fun onLocationChanged(location: Location) {
    val speed = if (location.hasSpeed()) location.speed * 3.6 else 0.0
    lastSpeed = speed
    val now = System.currentTimeMillis()
    if (speed >= 8.0) {
      stoppedSince = 0L
      switchActivity("driving", now)
    } else if (speed < 3.0) {
      if (stoppedSince == 0L) stoppedSince = now
      if (now - stoppedSince >= 180000L && activity !in listOf("break", "rest", "work")) switchActivity("stop", now)
    } else {
      stoppedSince = 0L
    }
    prefs.edit()
      .putString("activity", activity)
      .putLong("activity_started", activityStarted)
      .putLong("last_location_time", now)
      .putFloat("speed_kmh", speed.toFloat())
      .putString("last_error", "")
      .apply()
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.notify(7102, buildNotification(if (activity == "driving") "Condus · %.0f km/h".format(speed) else "Oprire detectată · clasifică activitatea"))
  }

  private fun switchActivity(next: String, now: Long) {
    if (activity == next) return
    if (activity == "break" && next != "break") cancelBreakTimer()
    val history = try { JSONArray(prefs.getString("history", "[]") ?: "[]") } catch (_: Exception) { JSONArray() }
    if (activity != "unknown" && now > activityStarted) {
      history.put(JSONObject().put("type", activity).put("start", activityStarted).put("end", now).put("source", "gps"))
    }
    while (history.length() > 1500) history.remove(0)
    activity = next
    activityStarted = now
    prefs.edit().putString("history", history.toString()).putString("activity", activity).putLong("activity_started", activityStarted).apply()
  }

  override fun onProviderEnabled(provider: String) {}
  override fun onProviderDisabled(provider: String) {}
  @Deprecated("Deprecated in Android")
  override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == "STOP") {
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return START_NOT_STICKY
    }
    if (intent?.action == "START_BREAK_TIMER") {
      startBreakTimer(intent.getLongExtra("startedAt", System.currentTimeMillis()))
    }
    if (intent?.action == "CANCEL_BREAK_TIMER") {
      cancelBreakTimer()
    }
    if (intent?.action == "DRIVER_ALERT") {
      val message = intent.getStringExtra("message")?.trim()
      if (!message.isNullOrEmpty()) announceBreak(message, false)
    }
    if (intent?.action == "SET_ACTIVITY") {
      val next = intent.getStringExtra("activity")
      if (next in listOf("driving", "break", "rest", "work", "stop")) switchActivity(next!!, System.currentTimeMillis())
    }
    return START_STICKY
  }

  override fun onDestroy() {
    break15Runnable?.let { breakHandler.removeCallbacks(it) }
    break45Runnable?.let { breakHandler.removeCallbacks(it) }
    try { toneGenerator?.release() } catch (_: Exception) {}
    toneGenerator = null
    try { breakTts?.stop(); breakTts?.shutdown() } catch (_: Exception) {}
    breakTts = null
    try { locationManager.removeUpdates(this) } catch (_: Exception) {}
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
