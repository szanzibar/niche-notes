package app.nichenotes;

import android.app.Activity;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Bundle;

// Handles taps on a Due widget's rows without opening the app when ticking or folding.
public class WidgetTapActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Intent intent = getIntent();
        String note = intent.getStringExtra("note");
        if (intent.hasExtra("due") && !online()) {
            // Offline the widget can't tick, but the app can, so the box opens the note at its line.
            if (NoteWidget.isUuid(note)) {
                startActivity(NoteWidget.inApp(this, "/?n=" + note)
                        .putExtra(MainActivity.LINE, intent.getStringExtra("text"))
                        .putExtra(MainActivity.AT, intent.getIntExtra(MainActivity.AT, 0)));
            }
        } else if (intent.hasExtra("due") || intent.hasExtra("section")) {
            sendBroadcast(new Intent(DueWidget.TAP, null, this, DueWidget.class).putExtras(intent));
        } else if (NoteWidget.isUuid(note)) {
            startActivity(NoteWidget.inApp(this, "/?n=" + note).putExtras(intent));
        }
        finish();
    }

    private boolean online() {
        ConnectivityManager network = getSystemService(ConnectivityManager.class);
        NetworkCapabilities capabilities = network.getNetworkCapabilities(network.getActiveNetwork());
        return capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }
}
