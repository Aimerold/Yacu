package expo.modules.fullscreencall

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

private const val INCOMING_CALL_CHANNEL_ID = "calls"
private const val INCOMING_CALL_NOTIFICATION_ID = 1
private const val USE_FULL_SCREEN_INTENT_PERMISSION =
  Manifest.permission.USE_FULL_SCREEN_INTENT

class FullScreenCallModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("FullScreenCall")

    /**
     * Affiche une notification plein écran pour un appel entrant.
     * Sur Android 10+ avec la permission USE_FULL_SCREEN_INTENT, cette notification
     * déclenche automatiquement l'Activity associée en plein écran.
     *
     * Le tap sur la notification ouvre l'application via un deep link
     * `yacu://call/{callId}?conversationId={conversationId}`, routé par Expo Router
     * vers l'écran d'appel.
     */
    Function("presentFullScreenIncomingCall") { data: IncomingCallData ->
      ensureIncomingCallChannel()

      val deepLinkUri = Uri.parse(
        "yacu://call/${data.callId}?conversationId=${data.conversationId}"
      )

      val launchIntent = Intent(Intent.ACTION_VIEW, deepLinkUri).apply {
        `package` = context.packageName
        addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
      }

      val pendingIntentFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      } else {
        PendingIntent.FLAG_UPDATE_CURRENT
      }

      val fullScreenIntent = PendingIntent.getActivity(
        context,
        0,
        launchIntent,
        pendingIntentFlags
      )

      val notificationBuilder = NotificationCompat.Builder(context, INCOMING_CALL_CHANNEL_ID)
        .setSmallIcon(context.applicationInfo.icon)
        .setContentTitle(data.title)
        .setContentText(data.body)
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setCategory(NotificationCompat.CATEGORY_CALL)
        .setOngoing(true)
        .setAutoCancel(false)
        .setFullScreenIntent(fullScreenIntent, true)

      val notificationManager =
        context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

      notificationManager.notify(
        INCOMING_CALL_NOTIFICATION_ID,
        notificationBuilder.build()
      )
    }

    /**
     * Supprime la notification plein écran d'appel entrant.
     * Utilisé quand l'utilisateur accepte, refuse ou que l'appel est terminé,
     * pour éviter une double sonnerie avec l'interface React Native.
     */
    Function("dismissFullScreenIncomingCall") {
      val notificationManager =
        context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      notificationManager.cancel(INCOMING_CALL_NOTIFICATION_ID)
    }

    /**
     * Indique si l'application peut utiliser les full-screen intents.
     * Sur Android 14+ la permission n'est plus accordée automatiquement à l'installation.
     */
    Function("canUseFullScreenIntent") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        true
      } else {
        ContextCompat.checkSelfPermission(
          context,
          USE_FULL_SCREEN_INTENT_PERMISSION
        ) == PackageManager.PERMISSION_GRANTED
      }
    }

    /**
     * Demande la permission USE_FULL_SCREEN_INTENT sur Android 14+.
     * Retourne true si la permission est déjà accordée, false si la boîte de dialogue
     * a été affichée (ou si la permission est définitivement refusée).
     */
    AsyncFunction("requestFullScreenIntentPermission") {
      val currentActivity = appContext.currentActivity
        ?: throw Exceptions.MissingActivity()

      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        return@AsyncFunction true
      }

      if (ContextCompat.checkSelfPermission(
          context,
          USE_FULL_SCREEN_INTENT_PERMISSION
        ) == PackageManager.PERMISSION_GRANTED
      ) {
        return@AsyncFunction true
      }

      ActivityCompat.requestPermissions(
        currentActivity,
        arrayOf(USE_FULL_SCREEN_INTENT_PERMISSION),
        USE_FULL_SCREEN_INTENT_REQUEST_CODE
      )

      false
    }

    /**
     * Ouvre les paramètres système de l'application. À utiliser quand
     * requestFullScreenIntentPermission retourne false (refus définitif).
     */
    Function("openAppSettings") {
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
        data = Uri.parse("package:${context.packageName}")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
    }
  }

  private fun ensureIncomingCallChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return

    val notificationManager =
      context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    if (notificationManager.getNotificationChannel(INCOMING_CALL_CHANNEL_ID) != null) return

    val ringtoneUri = getCustomRingtoneUri() ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)

    val audioAttributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()

    val channel = NotificationChannel(
      INCOMING_CALL_CHANNEL_ID,
      "Appels entrants",
      NotificationManager.IMPORTANCE_MAX
    ).apply {
      description = "Notifications plein écran pour les appels entrants Yacu"
      setSound(ringtoneUri, audioAttributes)
      vibrationPattern = longArrayOf(0, 1000, 500, 1000, 500, 1000)
      setBypassDnd(true)
      lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
      enableVibration(true)
      setShowBadge(true)
      lightColor = parseColor("#FF7900")
    }

    notificationManager.createNotificationChannel(channel)
  }

  private fun getCustomRingtoneUri(): Uri? {
    val resourceId = context.resources.getIdentifier("ringtone", "raw", context.packageName)
    return if (resourceId != 0) {
      Uri.parse("android.resource://${context.packageName}/$resourceId")
    } else {
      null
    }
  }

  private fun parseColor(hex: String): Int {
    return try {
      android.graphics.Color.parseColor(hex)
    } catch (_: IllegalArgumentException) {
      android.graphics.Color.parseColor("#FF7900")
    }
  }

  companion object {
    const val USE_FULL_SCREEN_INTENT_REQUEST_CODE = 7482
  }
}

/**
 * Données attendues par presentFullScreenIncomingCall.
 * Doit hériter de Record pour être désérialisée par expo-modules-core.
 */
data class IncomingCallData(
  @Field val title: String,
  @Field val body: String,
  @Field val callId: String,
  @Field val conversationId: String
) : Record

