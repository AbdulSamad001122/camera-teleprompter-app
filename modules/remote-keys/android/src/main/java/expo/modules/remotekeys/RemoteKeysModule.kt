package expo.modules.remotekeys

import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import android.view.Window
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Bluetooth camera-shutter remotes (and the phone's own volume buttons) send
 * ordinary key presses, mostly Volume Up. While enabled, this module catches
 * those keys before Android turns them into a volume change and reports each
 * key-down / key-up to JavaScript as an `onRemoteKey` event, where presses and
 * holds are told apart.
 *
 * It hooks the activity window's key dispatch (Window.Callback) instead of
 * editing MainActivity, so it needs no config plugin. Keys only reach it while
 * the main window has focus; with a sheet or dialog open they behave normally.
 */
class RemoteKeysModule : Module() {
  @Volatile
  private var enabled = false

  // True while JavaScript has an `onRemoteKey` listener. Keys are only
  // consumed when someone will receive them, so the volume buttons can never
  // be swallowed silently.
  @Volatile
  private var observing = false

  override fun definition() = ModuleDefinition {
    Name("RemoteKeys")

    Events(EVENT_NAME)

    OnStartObserving(EVENT_NAME) {
      observing = true
    }

    OnStopObserving(EVENT_NAME) {
      observing = false
    }

    OnCreate {
      appContext.currentActivity?.let { install(it) }
    }

    OnActivityEntersForeground {
      appContext.currentActivity?.let { install(it) }
    }

    OnDestroy {
      enabled = false
      observing = false
    }

    /** Start or stop catching remote keys; while off, keys work as usual. */
    Function("setEnabled") { value: Boolean ->
      enabled = value
      if (value) {
        appContext.currentActivity?.let { install(it) }
      }
    }
  }

  /** Wraps the activity window's callback once (re-done after recreation). */
  private fun install(activity: Activity) {
    activity.runOnUiThread {
      val window = activity.window ?: return@runOnUiThread
      val current = window.callback ?: return@runOnUiThread
      if (current is RemoteKeysWindowCallback) {
        current.module = this
        return@runOnUiThread
      }
      window.callback = RemoteKeysWindowCallback(current, this)
    }
  }

  /** True when the key was a remote key and has been reported (consumed). */
  internal fun handleKeyEvent(event: KeyEvent): Boolean {
    if (!enabled || !observing || event.keyCode !in REMOTE_KEY_CODES) return false
    val action = when (event.action) {
      KeyEvent.ACTION_DOWN -> "down"
      KeyEvent.ACTION_UP -> "up"
      // Other actions (e.g. ACTION_MULTIPLE) are swallowed so the volume
      // never changes while the remote is in use.
      else -> return true
    }
    val body = Bundle().apply {
      putString("action", action)
      putInt("keyCode", event.keyCode)
      putInt("repeatCount", event.repeatCount)
      // When the key really moved, so timing is right even if JS is busy.
      putDouble("eventTime", event.eventTime.toDouble())
      putBoolean("canceled", event.isCanceled)
    }
    sendEvent(EVENT_NAME, body)
    return true
  }

  companion object {
    const val EVENT_NAME = "onRemoteKey"

    /** Keys shutter remotes send: volume (most common), enter, camera, media. */
    val REMOTE_KEY_CODES = setOf(
      KeyEvent.KEYCODE_VOLUME_UP,
      KeyEvent.KEYCODE_VOLUME_DOWN,
      KeyEvent.KEYCODE_ENTER,
      KeyEvent.KEYCODE_NUMPAD_ENTER,
      KeyEvent.KEYCODE_CAMERA,
      KeyEvent.KEYCODE_HEADSETHOOK,
      KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
      KeyEvent.KEYCODE_MEDIA_PLAY,
      KeyEvent.KEYCODE_MEDIA_PAUSE,
    )
  }
}

/**
 * Forwards everything to the activity's own callback, except remote keys
 * while the module is enabled.
 */
internal class RemoteKeysWindowCallback(
  private val wrapped: Window.Callback,
  @Volatile var module: RemoteKeysModule,
) : Window.Callback by wrapped {
  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (module.handleKeyEvent(event)) return true
    return wrapped.dispatchKeyEvent(event)
  }
}
