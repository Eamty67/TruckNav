package com.trucknav

import android.speech.tts.TextToSpeech
import java.util.Locale
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.uimanager.ViewManager

class TrafficVoiceModule(context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), TextToSpeech.OnInitListener {

  private var engine: TextToSpeech? = null
  private var ready = false
  private var pendingText: String? = null

  init {
    engine = TextToSpeech(context, this)
  }

  override fun getName(): String = "TrafficVoice"

  override fun onInit(status: Int) {
    if (status == TextToSpeech.SUCCESS) {
      val result = engine?.setLanguage(Locale("ro", "RO"))
      ready = result != TextToSpeech.LANG_MISSING_DATA &&
        result != TextToSpeech.LANG_NOT_SUPPORTED
      engine?.setSpeechRate(0.94f)
      if (ready) {
        pendingText?.let { speakNow(it) }
        pendingText = null
      }
    }
  }

  @ReactMethod
  fun speak(message: String) {
    if (message.isBlank()) return
    if (!ready) {
      pendingText = message
      return
    }
    speakNow(message)
  }

  private fun speakNow(message: String) {
    engine?.speak(message, TextToSpeech.QUEUE_FLUSH, null, "trucknav-${System.currentTimeMillis()}")
  }

  @ReactMethod
  fun stop() {
    pendingText = null
    engine?.stop()
  }

  override fun invalidate() {
    engine?.stop()
    engine?.shutdown()
    engine = null
    ready = false
    super.invalidate()
  }
}

class TrafficVoicePackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(TrafficVoiceModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
