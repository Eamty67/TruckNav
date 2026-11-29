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
import android.content.pm.ServiceInfo
import org.json.JSONArray
import org.json.JSONObject

class DrivingTrackingService : Service(), LocationListener {
  private lateinit var locationManager: LocationManager
  private var activity = "unknown"
  private var activityStarted = System.currentTimeMillis()
  private var stoppedSince = 0L
  private var lastSpeed = 0.0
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
  }

  private fun createChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel("trucknav_driving", "TruckNav · timpi șofer", NotificationManager.IMPORTANCE_LOW)
      channel.description = "Detectare automată a deplasării și opririlor camionului"
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(channel)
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
    val recordingMode = prefs.getString("recording_mode", "automatic") ?: "automatic"
    if (recordingMode == "automatic") {
      if (speed >= 8.0) {
        stoppedSince = 0L
        switchActivity("driving", now)
      } else if (speed < 3.0) {
        if (stoppedSince == 0L) stoppedSince = now
        if (now - stoppedSince >= 180000L) switchActivity("stop", now)
      } else {
        stoppedSince = 0L
      }
    }
    prefs.edit()
      .putString("activity", activity)
      .putLong("activity_started", activityStarted)
      .putLong("last_location_time", now)
      .putFloat("speed_kmh", speed.toFloat())
      .putString("last_error", "")
      .apply()
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.notify(7102, buildNotification(
      if (recordingMode == "manual") "Mod manual · %.0f km/h".format(speed)
      else if (activity == "driving") "Condus · %.0f km/h".format(speed)
      else "Oprire detectată · clasifică activitatea"
    ))
  }

  private fun switchActivity(next: String, now: Long) {
    if (activity == next) return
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
    if (intent?.action == "SET_RECORDING_MODE") {
      val mode = intent.getStringExtra("recording_mode")
      if (mode == "automatic" || mode == "manual") {
        prefs.edit().putString("recording_mode", mode).apply()
        stoppedSince = 0L
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(7102, buildNotification(if (mode == "automatic") "Detectare automată GPS activă" else "Mod manual · activitate aleasă de șofer"))
      }
    }
    if (intent?.action == "SET_ACTIVITY") {
      val next = intent.getStringExtra("activity")
      if (next in listOf("driving", "break", "rest", "daily_rest", "weekly_rest", "work", "stop")) switchActivity(next!!, System.currentTimeMillis())
    }
    return START_STICKY
  }

  override fun onDestroy() {
    try { locationManager.removeUpdates(this) } catch (_: Exception) {}
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
