package expo.modules.driveaccess

import android.accounts.Account
import android.app.Activity
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Google Drive access through Google Play services. Only the `drive.file`
 * scope is ever requested: the app can reach the files and folders it made
 * itself, or that the user picks for it, and nothing else in their Drive. Google keeps the login; this
 * module only passes on short-lived access tokens and stores nothing.
 */
class DriveAccessModule : Module() {
  // The connect request whose Google dialog is on screen.
  private var pending: Promise? = null
  // Whether that request wants the picked folder instead of a token.
  private var picking = false

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("DriveAccess")

    /** Lets the user pick an account and allow access; resolves to a token. */
    AsyncFunction("connect") { promise: Promise ->
      val request = AuthorizationRequest.builder()
        .setRequestedScopes(SCOPES)
        .setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT)
        .build()
      open(request, promise, pick = false)
    }

    /**
     * Opens Google's Drive chooser for the connected account. Resolves to the
     * ids the user picked; Google gives the app access to only those.
     */
    AsyncFunction("pickFolder") { email: String, promise: Promise ->
      val request = AuthorizationRequest.builder()
        .setRequestedScopes(SCOPES)
        .setAccount(Account(email, GOOGLE_ACCOUNT_TYPE))
        .setOptOutIncludingGrantedScopes(true)
        .setPrompt(AuthorizationRequest.Prompt.CONSENT)
        .addResourceParameter(AuthorizationRequest.ResourceParameter.PICKER_OAUTH_TRIGGER, "true")
        .addResourceParameter(
          AuthorizationRequest.ResourceParameter.PICKER_ALLOW_FOLDER_SELECTION,
          "true"
        )
        .build()
      open(request, promise, pick = true)
    }

    /**
     * A token for the connected account without showing anything. Resolves to
     * null when the user has to connect again.
     */
    AsyncFunction("getToken") { email: String, promise: Promise ->
      val request = AuthorizationRequest.builder()
        .setRequestedScopes(SCOPES)
        .setAccount(Account(email, GOOGLE_ACCOUNT_TYPE))
        .build()
      Identity.getAuthorizationClient(context).authorize(request)
        .addOnSuccessListener { result ->
          promise.resolve((if (result.hasResolution()) null else result.accessToken) as Any?)
        }
        .addOnFailureListener { error -> reject(promise, error) }
    }

    /** Drops a token Google no longer accepts, so the next one is new. */
    AsyncFunction("clearToken") { token: String, promise: Promise ->
      Identity.getAuthorizationClient(context)
        .clearToken(ClearTokenRequest.builder().setToken(token).build())
        .addOnCompleteListener { promise.resolve(null as Any?) }
    }

    /** "wifi" (or a cable), "mobile" or "none". */
    Function("networkType") {
      val manager =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
      val network = manager?.getNetworkCapabilities(manager.activeNetwork)
      when {
        network == null || !network.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) ->
          "none"
        network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
          network.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "wifi"
        else -> "mobile"
      }
    }

    OnActivityResult { activity, payload ->
      if (payload.requestCode != REQUEST_CODE || pending == null) return@OnActivityResult
      if (payload.data == null) {
        settle { it.reject("ERR_DRIVE_CANCELLED", "Google sign-in was closed.", null) }
        return@OnActivityResult
      }
      try {
        finish(
          Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(payload.data)
        )
      } catch (error: Exception) {
        fail(error)
      }
    }

    OnDestroy {
      settle { it.reject("ERR_DRIVE_CANCELLED", "The app was closed.", null) }
    }
  }

  /** Shows Google's dialog for `request`; `promise` settles when it closes. */
  private fun open(request: AuthorizationRequest, promise: Promise, pick: Boolean) {
    val activity = appContext.currentActivity
    if (activity == null || pending != null) {
      promise.reject("ERR_DRIVE_BUSY", "Google sign-in is already open.", null)
      return
    }
    pending = promise
    picking = pick
    Identity.getAuthorizationClient(activity).authorize(request)
      .addOnSuccessListener { result ->
        val dialog = result.pendingIntent
        if (!result.hasResolution() || dialog == null) {
          finish(result)
          return@addOnSuccessListener
        }
        try {
          activity.startIntentSenderForResult(dialog.intentSender, REQUEST_CODE, null, 0, 0, 0)
        } catch (error: Exception) {
          fail(error)
        }
      }
      .addOnFailureListener { error -> fail(error) }
  }

  private fun settle(action: (Promise) -> Unit) {
    val promise = pending ?: return
    pending = null
    action(promise)
  }

  private fun finish(result: AuthorizationResult) = settle { promise ->
    val token = result.accessToken
    if (picking) {
      val ids = result.tokenResponseParams?.getString(PICKED_IDS).orEmpty()
      promise.resolve(ids.split(",").map { it.trim() }.filter { it.isNotEmpty() })
    } else if (token != null && result.grantedScopes.contains(DRIVE_FILE)) {
      promise.resolve(token)
    } else {
      promise.reject("ERR_DRIVE_DENIED", "Drive access was not allowed.", null)
    }
  }

  private fun fail(error: Exception) = settle { reject(it, error) }

  private fun reject(promise: Promise, error: Exception) {
    val status = (error as? ApiException)?.statusCode
    val message = error.message.orEmpty()
    val code = when {
      status == CommonStatusCodes.DEVELOPER_ERROR || SETUP_HINTS.any { it in message } ->
        "ERR_DRIVE_SETUP"
      status == CommonStatusCodes.CANCELED -> "ERR_DRIVE_CANCELLED"
      status == CommonStatusCodes.NETWORK_ERROR || status == CommonStatusCodes.TIMEOUT ->
        "ERR_DRIVE_OFFLINE"
      status in PASSING_PROBLEMS -> "ERR_DRIVE_RETRY"
      else -> "ERR_DRIVE"
    }
    promise.reject(code, "Google sign-in failed (${status ?: "?"}): $message", error)
  }

  private companion object {
    const val REQUEST_CODE = 48213
    const val GOOGLE_ACCOUNT_TYPE = "com.google"
    const val DRIVE_FILE = "https://www.googleapis.com/auth/drive.file"
    const val PICKED_IDS = "picked_file_ids"
    // Google's wording when no OAuth client matches this app and signing key.
    val SETUP_HINTS = listOf("28444", "UNREGISTERED_ON_API_CONSOLE")
    // Play services was busy, restarting or updating; Google says to try again.
    val PASSING_PROBLEMS = setOf(
      CommonStatusCodes.INTERNAL_ERROR,
      CommonStatusCodes.CONNECTION_SUSPENDED_DURING_CALL,
      CommonStatusCodes.RECONNECTION_TIMED_OUT,
      CommonStatusCodes.RECONNECTION_TIMED_OUT_DURING_UPDATE
    )
    val SCOPES = listOf(Scope(DRIVE_FILE))
  }
}
