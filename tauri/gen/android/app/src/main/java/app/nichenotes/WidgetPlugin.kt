package app.nichenotes

import android.app.Activity
import android.app.ActivityManager
import android.net.Uri
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin

// Receives the picker's intent://widget link directly from Rust so the token never leaves the app in an implicit intent.
@TauriPlugin
class WidgetPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun pick(invoke: Invoke) {
    val pick = Uri.parse(invoke.getArgs().getString("url") ?: "")
    val widget = pick.getQueryParameter("id")?.toIntOrNull()
    val note = pick.getQueryParameter("note")
    val valid =
      widget != null &&
        note != null &&
        ((note == "tree" && NoteWidget.`is`(activity, widget, TreeWidget::class.java)) ||
          (NoteWidget.isUuid(note) && NoteWidget.`is`(activity, widget, NoteWidget::class.java)))
    if (valid) {
      NoteWidget.picks(activity).edit()
        .putString("note.$widget", note)
        .putString("title.$widget", pick.getQueryParameter("title"))
        .putString("token.$widget", pick.getQueryParameter("token"))
        .remove("rows.$widget")
        .apply()
      NoteWidget.show(activity, widget!!)
      activity.sendBroadcast(NoteWidget.refresh(activity, widget))
      invoke.resolve()
      // Close the picker the way back does. Smart Launcher drops a widget it is still adding if we start the home screen instead.
      for (task in activity.getSystemService(ActivityManager::class.java).appTasks) {
        task.finishAndRemoveTask()
      }
      return
    }
    invoke.resolve()
  }
}
