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
import android.os.PowerManager
import java.net.HttpURLConnection
import java.net.URL
import android.content.pm.ServiceInfo
import org.json.JSONArray
import org.json.JSONObject

class DrivingTrackingService : Service(), LocationListener {
  private lateinit var locationManager: LocationManager
  private var activity = "unknown"
  private var activityStarted = System.currentTimeMillis()
  private var stoppedSince = 0L
  private var lastSpeed = 0.0
  private var cpuLock: PowerManager.WakeLock? = null
  private val prefs by lazy { getSharedPreferences("trucknav_auto_tracking", Context.MODE_PRIVATE) }

  override fun onCreate() {
    super.onCreate()
    createChannel()
    val power = getSystemService(Context.POWER_SERVICE) as PowerManager
    cpuLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TruckNav::NavigationGPS").apply { setReferenceCounted(false); acquire() }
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
    if (speed >= 8.0) {
      stoppedSince = 0L
      switchActivity("driving", now)
    } else if (speed < 3.0) {
      if (stoppedSince == 0L) stoppedSince = now
      if (now - stoppedSince >= 180000L) switchActivity("stop", now)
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
    maybeReroute(location)
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.notify(7102, buildNotification(if (activity == "driving") "Navigație GPS activă · %.0f km/h".format(speed) else "Monitorizare GPS activă"))
  }


  private fun distanceToRouteMeters(location: Location, route: JSONArray): Double {
    if (route.length() < 2) return Double.MAX_VALUE
    val metersPerLat = 111320.0
    val metersPerLon = 111320.0 * Math.cos(Math.toRadians(location.latitude)).coerceAtLeast(0.01)
    var minimum = Double.MAX_VALUE
    for (i in 0 until route.length() - 1) {
      val a = route.optJSONObject(i) ?: continue
      val b = route.optJSONObject(i + 1) ?: continue
      val ax = (a.optDouble("longitude") - location.longitude) * metersPerLon
      val ay = (a.optDouble("latitude") - location.latitude) * metersPerLat
      val bx = (b.optDouble("longitude") - location.longitude) * metersPerLon
      val by = (b.optDouble("latitude") - location.latitude) * metersPerLat
      val dx = bx - ax
      val dy = by - ay
      val len = dx * dx + dy * dy
      val t = if (len == 0.0) 0.0 else (-(ax * dx + ay * dy) / len).coerceIn(0.0, 1.0)
      minimum = minOf(minimum, Math.sqrt((ax + t * dx) * (ax + t * dx) + (ay + t * dy) * (ay + t * dy)))
    }
    return minimum
  }

  private fun maybeReroute(location: Location) {
    val nav = getSharedPreferences("trucknav_navigation", Context.MODE_PRIVATE)
    if (!nav.getBoolean("active", false) || (location.hasAccuracy() && location.accuracy > 45f)) return
    val route = try { JSONArray(nav.getString("route_json", "[]") ?: "[]") } catch (_: Exception) { return }
    val distance = distanceToRouteMeters(location, route)
    if (distance <= 55.0) {
      nav.edit().putInt("off_route_count", 0).apply()
      return
    }
    val count = nav.getInt("off_route_count", 0) + 1
    nav.edit().putInt("off_route_count", count).apply()
    val now = System.currentTimeMillis()
    if (count < 2 || now - nav.getLong("last_reroute_at", 0L) < 20000L) return
    nav.edit().putLong("last_reroute_at", now).putInt("off_route_count", 0).apply()
    Thread {
      try {
        val targetLat = nav.getString("target_lat", null)?.toDoubleOrNull() ?: return@Thread
        val targetLon = nav.getString("target_lon", null)?.toDoubleOrNull() ?: return@Thread
        val truck = JSONObject(nav.getString("truck_json", "{}") ?: "{}")
        val costing = JSONObject()
          .put("height", truck.optString("height", "4.00").replace(',', '.').toDoubleOrNull() ?: 4.0)
          .put("width", truck.optString("width", "2.55").replace(',', '.').toDoubleOrNull() ?: 2.55)
          .put("length", truck.optString("length", "16.50").replace(',', '.').toDoubleOrNull() ?: 16.5)
          .put("weight", truck.optString("weight", "40").replace(',', '.').toDoubleOrNull() ?: 40.0)
          .put("axle_count", truck.optString("axles", "5").toDoubleOrNull()?.toInt() ?: 5)
          .put("use_highways", 0.8).put("use_tolls", 0.5).put("hgv_no_access_penalty", 43200)
        val locations = JSONArray()
          .put(JSONObject().put("lat", location.latitude).put("lon", location.longitude))
          .put(JSONObject().put("lat", targetLat).put("lon", targetLon))
        val body = JSONObject()
          .put("locations", locations)
          .put("costing", "truck")
          .put("costing_options", JSONObject().put("truck", costing))
          .put("directions_options", JSONObject().put("language", "ro-RO"))
          .put("units", "kilometers")
          .put("shape_format", "polyline6")
        val connection = (URL("https://valhalla1.openstreetmap.de/route").openConnection() as HttpURLConnection).apply {
          requestMethod = "POST"
          connectTimeout = 15000
          readTimeout = 20000
          doOutput = true
          setRequestProperty("Content-Type", "application/json")
          setRequestProperty("Accept", "application/json")
        }
        try {
          connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
          val stream = if (connection.responseCode in 200..299) connection.inputStream else connection.errorStream
          val responseText = stream.bufferedReader().use { it.readText() }
          if (connection.responseCode !in 200..299) throw Exception("Valhalla HTTP ${connection.responseCode}")
          val response = JSONObject(responseText)
          val trip = response.optJSONObject("trip") ?: throw Exception("Valhalla nu a returnat ruta")
          val legs = trip.optJSONArray("legs") ?: throw Exception("Lipsesc segmentele rutei")
          val points = JSONArray()
          val instructions = JSONArray()
          for (i in 0 until legs.length()) {
            val leg = legs.optJSONObject(i) ?: continue
            val shape = leg.optString("shape", "")
            if (shape.isNotEmpty()) decodePolyline6(shape).forEach { p ->
              points.put(JSONObject().put("latitude", p.first).put("longitude", p.second))
            }
            val maneuvers = leg.optJSONArray("maneuvers") ?: JSONArray()
            for (j in 0 until maneuvers.length()) {
              val instruction = maneuvers.optJSONObject(j)?.optString("instruction", "") ?: ""
              if (instruction.isNotBlank()) instructions.put(instruction)
            }
          }
          if (points.length() < 2) throw Exception("Geometria rutei este goală")
          val summary = trip.optJSONObject("summary") ?: JSONObject()
          nav.edit()
            .putString("route_json", points.toString())
            .putString("summary", "%.1f km · %d min".format(summary.optDouble("length", 0.0), (summary.optDouble("time", 0.0) / 60.0).toInt()))
            .putString("instructions", instructions.toString())
            .putLong("reroute_at", System.currentTimeMillis())
            .apply()
          val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
          manager.notify(7102, buildNotification("Traseu recalculat automat · GPS activ"))
        } finally {
          connection.disconnect()
        }
      } catch (e: Exception) {
        prefs.edit().putString("last_error", "Recalculare rută: ${e.message}").apply()
      }
    }.start()
  }

  private fun decodePolyline6(encoded: String): List<Pair<Double, Double>> {
    val result = mutableListOf<Pair<Double, Double>>()
    var index = 0
    var lat = 0
    var lon = 0
    fun readValue(): Int {
      var value = 0
      var shift = 0
      var byte: Int
      do {
        if (index >= encoded.length) throw Exception("Polyline incomplet")
        byte = encoded[index++].code - 63
        value = value or ((byte and 0x1f) shl shift)
        shift += 5
      } while (byte >= 0x20)
      return if ((value and 1) != 0) (value shr 1).inv() else value shr 1
    }
    while (index < encoded.length) {
      lat += readValue()
      lon += readValue()
      result.add(Pair(lat / 1000000.0, lon / 1000000.0))
    }
    return result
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
    if (intent?.action == "SET_ACTIVITY") {
      val next = intent.getStringExtra("activity")
      if (next in listOf("driving", "break", "rest", "work", "stop")) switchActivity(next!!, System.currentTimeMillis())
    }
    return START_STICKY
  }

  override fun onDestroy() {
    try { locationManager.removeUpdates(this) } catch (_: Exception) {}
    try { if (cpuLock?.isHeld == true) cpuLock?.release() } catch (_: Exception) {}
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
