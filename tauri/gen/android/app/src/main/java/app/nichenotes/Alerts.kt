package app.nichenotes

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.CookieManager
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.TimeZone
import org.json.JSONObject

// The server's alerts come through Firebase, since the app's webview has no Web Push. Each shows on its own, and a
// tap opens the note at its line. A note changed elsewhere comes through here too, for the widgets.
class Alerts : FirebaseMessagingService() {
  override fun onNewToken(token: String) = register(this, token)

  override fun onMessageReceived(message: RemoteMessage) {
    val alert = message.data
    if (alert.containsKey("widgets")) return NoteWidget.refreshAll(this)
    if (alert.containsKey("dismiss")) return dismiss(this, alert["note"], alert["text"])
    val manager = getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL, getString(R.string.alerts), NotificationManager.IMPORTANCE_HIGH)
    )
    // A widget line's link, so a tap on a closed app also puts the cursor on the line and raises the keyboard. The
    // line rides in the link, since two alerts for one note would otherwise share the first one's.
    val note = Uri.Builder().appendQueryParameter("n", alert["note"])
    alert["text"]?.let { note.appendQueryParameter("line", it) }
    val open = NoteWidget.inApp(this, "/?${note.build().encodedQuery}")
    val notification = Notification.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.ic_notification)
      .setContentTitle(alert["title"])
      .setContentText(alert["body"])
      .setAutoCancel(true)
      .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE))
      .addExtras(Bundle().apply {
        alert["note"]?.let { putString("note", it) }
        alert["text"]?.let { putString("text", it) }
      })
    // A dated line's alert, not a shared note's.
    if (alert["due"] != null) {
      val extras = Bundle().apply { alert.forEach { (key, value) -> putString(key, value) } }
      for ((action, title) in listOf(DONE to R.string.done, SNOOZE to R.string.snooze)) {
        val change = Intent(action, note.build(), this, AlertAction::class.java).putExtras(extras)
        val pending =
          PendingIntent.getBroadcast(this, 0, change, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        notification.addAction(Notification.Action.Builder(null, getString(title), pending).build())
      }
    }
    manager.notify(alert["tag"], 0, notification.build())
  }

  companion object {
    private const val CHANNEL = "alerts"
    const val DONE = "app.nichenotes.DONE"
    const val SNOOZE = "app.nichenotes.SNOOZE"

    // Cancels every standing alert for this task, including earlier days of a repeating one or its assignment.
    fun dismiss(context: Context, note: String?, text: String?) {
      if (note == null || text == null) return
      val manager = context.getSystemService(NotificationManager::class.java)
      for (shown in manager.activeNotifications) {
        val extras = shown.notification.extras
        val same =
          if (extras.containsKey("note")) {
            extras.getString("note") == note && extras.getString("text") == text
          } else {
            val tag = shown.tag ?: ""
            tag == "assigned $note $text" || (tag.startsWith("$note ") && tag.endsWith(" $text"))
          }
        if (same) manager.cancel(shown.tag, shown.id)
      }
    }

    fun register(context: Context, token: String) {
      val body = JSONObject()
        .put("subscription", JSONObject().put("fcm", token))
        .put("time_zone", TimeZone.getDefault().id)
      Thread { send(context, "PUT", "/api/push_subscriptions", body) }.start()
    }

    // As whoever is signed in to the page, by its cookie. Zero when the server couldn't be reached.
    fun send(context: Context, method: String, path: String, body: JSONObject): Int {
      val site = context.getString(R.string.site)
      val cookie = CookieManager.getInstance().getCookie(site) ?: return 0
      return runCatching {
        val http = URL(site + path).openConnection() as HttpURLConnection
        http.requestMethod = method
        http.doOutput = true
        http.setRequestProperty("Cookie", cookie)
        http.setRequestProperty("Content-Type", "application/json")
        http.outputStream.use { it.write(body.toString().toByteArray()) }
        http.responseCode.also { http.disconnect() }
      }.getOrDefault(0)
    }
  }
}

// Done ticks the alert's line, or moves a repeating one to the next date the server sent, and Snooze moves it to an
// hour from now. The server makes the change, since the app may be closed, and the alert goes away and the widgets
// redraw once it has, or once it answers 404 because the line was already ticked or edited. Otherwise the alert stays,
// and its tap opens the note.
class AlertAction : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val alert = intent.extras!!
    val change = JSONObject().put("due", alert.getString("due")).put("text", alert.getString("text"))
    val to =
      if (intent.action == Alerts.SNOOZE) {
        LocalDateTime.now().plusHours(1).format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm"))
      } else {
        alert.getString("next")
      }
    if (to != null) change.put("move_to", to).put("done", intent.action != Alerts.SNOOZE) else change.put("checked", true)
    val finished = goAsync()
    Thread {
      val status = Alerts.send(context, "PATCH", "/api/docs/${alert.getString("note")}/line", change)
      if (status in 200..299 || status == 404) {
        context.getSystemService(NotificationManager::class.java).cancel(alert.getString("tag"), 0)
        Alerts.dismiss(context, alert.getString("note"), alert.getString("text"))
        NoteWidget.refreshAll(context)
      }
      finished.finish()
    }.start()
  }
}
