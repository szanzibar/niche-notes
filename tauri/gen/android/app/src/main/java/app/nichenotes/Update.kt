package app.nichenotes

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import java.io.File

// Installing ends the app's process, so it waits for the phone to sit idle.
class UpdateJob : JobService() {
  companion object {
    fun schedule(context: Context) {
      val job = JobInfo.Builder(0, ComponentName(context, UpdateJob::class.java)).setRequiresDeviceIdle(true).build()
      context.getSystemService(JobScheduler::class.java).schedule(job)
    }
  }

  override fun onStartJob(params: JobParameters): Boolean {
    Thread {
      val apk = File(cacheDir, "update.apk")
      if (apk.exists()) {
        val installer = packageManager.packageInstaller
        val request = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
          setAppPackageName(packageName)
          setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
          setSize(apk.length())
        }
        val session = installer.openSession(installer.createSession(request))
        session.openWrite("update", 0, apk.length()).use { out ->
          apk.inputStream().use { it.copyTo(out) }
          session.fsync(out)
        }
        // The installer fills in the result's extras.
        val result = PendingIntent.getBroadcast(this, 0, Intent(this, UpdateResult::class.java), PendingIntent.FLAG_MUTABLE)
        session.commit(result.intentSender)
      }
      jobFinished(params, false)
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters) = false
}

// A release that fails to install is tried again after the app next starts.
class UpdateResult : BroadcastReceiver() {
  companion object {
    private const val UPDATES = "updates"
  }

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, 0) != PackageInstaller.STATUS_PENDING_USER_ACTION) return
    @Suppress("DEPRECATION")
    val install = if (Build.VERSION.SDK_INT >= 33) {
      intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
    } else {
      intent.getParcelableExtra(Intent.EXTRA_INTENT)
    } ?: return
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
      NotificationChannel(UPDATES, context.getString(R.string.updates), NotificationManager.IMPORTANCE_LOW)
    )
    manager.notify(
      UPDATES,
      0,
      Notification.Builder(context, UPDATES)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(context.getString(R.string.update_ready))
        .setContentText(context.getString(R.string.update_install))
        .setAutoCancel(true)
        .setContentIntent(PendingIntent.getActivity(context, 0, install, PendingIntent.FLAG_IMMUTABLE))
        .build(),
    )
  }
}
