package app.nichenotes

import android.Manifest
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.google.firebase.messaging.FirebaseMessaging
import java.io.File
import java.net.URL
import org.json.JSONObject

class MainActivity : TauriActivity() {
  companion object {
    // The text of the line a widget tap was on, and which match it is when repeated, which the note opens at.
    const val LINE = "line"
    const val AT = "at"
    const val NEW_NOTE = "/?new"
  }

  // Back goes back through the app's pages, then leaves it.
  override val handleBackNavigation = true

  private var webView: WebView? = null

  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    webView.addJavascriptInterface(object {
      @JavascriptInterface
      fun print() = runOnUiThread {
        val job = webView.title ?: getString(R.string.app_name)
        getSystemService(PrintManager::class.java).print(job, webView.createPrintDocumentAdapter(job), null)
      }
    }, "nicheNotesPrint")
    // The webview drops every download. A photo arrives as a data: link, which holds the whole file, and goes into the
    // phone's gallery.
    webView.setDownloadListener { url, _, _, type, _ ->
      if (url.startsWith("data:image/")) savePhoto(Base64.decode(url.substringAfter(','), Base64.DEFAULT), type)
    }
  }

  private fun savePhoto(photo: ByteArray, type: String) {
    val entry = ContentValues().apply {
      put(MediaStore.Images.Media.DISPLAY_NAME, "Niche Notes ${System.currentTimeMillis()}")
      put(MediaStore.Images.Media.MIME_TYPE, type)
    }
    val uri = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, entry) ?: return
    contentResolver.openOutputStream(uri)!!.use { it.write(photo) }
    Toast.makeText(this, R.string.photo_saved, Toast.LENGTH_SHORT).show()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    withLine(intent)
    raiseKeyboard(intent.data)
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Android draws the app under its bars and the keyboard, so the page sits between them instead.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      val covered = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
      view.updatePadding(covered.left, covered.top, covered.right, covered.bottom)
      WindowInsetsCompat.CONSUMED
    }
    // Android stops asking once the person has said no twice.
    val alerts = Manifest.permission.POST_NOTIFICATIONS
    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(alerts) != PackageManager.PERMISSION_GRANTED) {
      requestPermissions(arrayOf(alerts), 0)
    }
    update()
    // A long press on the app's icon offers a new note. Set from here, since a shortcut in the manifest restarts the
    // app on every tap.
    getSystemService(ShortcutManager::class.java).dynamicShortcuts = listOf(
      ShortcutInfo.Builder(this, "new")
        .setShortLabel(getString(R.string.new_note))
        .setIcon(Icon.createWithResource(this, R.drawable.shortcut_new_note))
        .setIntent(NoteWidget.inApp(this, NEW_NOTE))
        .build()
    )
  }

  // Each start fetches a newer release, and Android installs it while the phone sits idle, so an update never
  // interrupts anyone.
  private fun update() {
    val apk = File(cacheDir, "update.apk")
    @Suppress("DEPRECATION")
    val ready = packageManager.getPackageArchiveInfo(apk.path, 0)?.longVersionCode ?: 0L
    val have = BuildConfig.VERSION_CODE.toLong()
    if (ready <= have) apk.delete() else UpdateJob.schedule(this)
    BuildConfig.RELEASES?.let { releases -> Thread { download(releases, apk, maxOf(ready, have)) }.start() }
  }

  // Offline or a bad reply leaves it to the next start.
  private fun download(releases: String, apk: File, have: Long) = runCatching {
    val release = JSONObject(URL(releases).readText())
    // Tags read android-<versionCode>.
    if (release.getString("tag_name").filter(Char::isDigit).toLong() <= have) return@runCatching
    val part = File(apk.path + ".part")
    val asset = release.getJSONArray("assets").getJSONObject(0).getString("browser_download_url")
    URL(asset).openStream().use { input -> part.outputStream().use { input.copyTo(it) } }
    part.renameTo(apk)
    UpdateJob.schedule(this)
  }

  // After Android ends the app's process, a link to its task arrives here before the page is back, and the page
  // reads the activity's link once it is.
  override fun onNewIntent(intent: Intent) {
    setIntent(withLine(intent))
    super.onNewIntent(intent)
    raiseKeyboard(intent.data)
  }

  // A note a widget or New note opens wants the keyboard, which the page can't raise without a touch. The app can,
  // once the page shows the note and has put the cursor in it. A running app takes a moment to swap the old page for
  // the note.
  private fun raiseKeyboard(link: Uri?, wait: Long = 400, tries: Int = 50) {
    val asks = link?.queryParameterNames ?: return
    if ("n" !in asks && "new" !in asks) return
    window.decorView.postDelayed({
      val view = webView
      view?.requestFocus()
      if (view?.url?.contains("/n/") == true && view.onCheckIsTextEditor()) {
        val keyboard = getSystemService(InputMethodManager::class.java)
        // Android tied the keyboard to the page as it was when the app came forward, before the cursor was in the
        // note, and a keyboard without the note's text corrects nothing and shows no cursor.
        keyboard.restartInput(view)
        keyboard.showSoftInput(view, 0)
        lowerKeyboardOnLeaving(view)
      } else if (tries > 0) {
        raiseKeyboard(link, 100, tries - 1)
      }
    }, wait)
  }

  // The page lowers only a keyboard it raised itself, so the one raised here comes down once nothing on the page
  // takes text, as when Back in the note's header goes to the list.
  private fun lowerKeyboardOnLeaving(view: WebView) {
    view.postDelayed({
      val up = ViewCompat.getRootWindowInsets(view)?.isVisible(WindowInsetsCompat.Type.ime()) == true
      if (up && !view.onCheckIsTextEditor()) {
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(view.windowToken, 0)
      } else if (up) {
        lowerKeyboardOnLeaving(view)
      }
    }, 250)
  }

  // Leaving the app refreshes every widget, so it shows what was just written. It also tells the server where to
  // send alerts, since by then the page has signed in, and the time zone may have changed.
  override fun onStop() {
    super.onStop()
    // The webview writes its cookies to disk only every 30 seconds, so a sign-in just before the app is swiped away
    // would be lost.
    CookieManager.getInstance().flush()
    FirebaseMessaging.getInstance().token.addOnSuccessListener { Alerts.register(applicationContext, it) }
    NoteWidget.refreshAll(this)
  }

  private fun withLine(intent: Intent) = intent.apply {
    val line = getStringExtra(LINE) ?: return@apply
    val uri = data?.buildUpon()?.appendQueryParameter("line", line)
    val at = getIntExtra(AT, 0)
    if (at > 0) uri?.appendQueryParameter("at", at.toString())
    data = uri?.build()
  }
}
