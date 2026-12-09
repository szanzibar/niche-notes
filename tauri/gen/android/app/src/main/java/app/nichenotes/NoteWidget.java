package app.nichenotes;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.text.SpannableString;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.View;
import android.webkit.CookieManager;
import android.widget.RemoteViews;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// Each widget shows the note picked for it, all the notes as the tree shows them, or the dated lines, read from the
// server with the token that came with the pick. A tap opens that note in the app, the list for the tree, or the
// picker until one is picked. Every widget is drawn and refreshed here, whichever kind it is.
public class NoteWidget extends AppWidgetProvider {
    static final String REFRESH = "app.nichenotes.REFRESH";
    private static final Pattern UUID = Pattern.compile(
            "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");

    static boolean isUuid(String id) {
        return id != null && UUID.matcher(id).matches();
    }

    // The layouts, box drawables and date colors of a person's look, which the server sends with the note's color.
    static class Look {
        final int widget, line, dueLine, section, unchecked, checked, muted, late;

        Look(int widget, int line, int dueLine, int section, int unchecked, int checked, int muted, int late) {
            this.widget = widget;
            this.line = line;
            this.dueLine = dueLine;
            this.section = section;
            this.unchecked = unchecked;
            this.checked = checked;
            this.muted = muted;
            this.late = late;
        }
    }

    static final Look CONFETTI = new Look(R.layout.widget, R.layout.widget_line, R.layout.widget_due_line,
            R.layout.widget_section, R.drawable.widget_unchecked, R.drawable.widget_checked, R.color.widget_muted,
            R.color.widget_ink);
    static final Look RETRO = new Look(R.layout.widget_retro, R.layout.widget_line, R.layout.widget_due_line_retro,
            R.layout.widget_section_retro, R.drawable.retro_unchecked, R.drawable.retro_checked, R.color.retro_muted,
            R.color.retro_late);
    static final Look ORGANIC = new Look(R.layout.widget_organic, R.layout.widget_line_organic,
            R.layout.widget_due_line_organic, R.layout.widget_section_organic, R.drawable.organic_unchecked,
            R.drawable.organic_checked, R.color.organic_muted, R.color.organic_late);

    static SharedPreferences picks(Context context) {
        return context.getSharedPreferences("widgets", Context.MODE_PRIVATE);
    }

    // Hands the page to the running app, if there is one, so it keeps its page and a note can raise the keyboard.
    // Clear top, since Android otherwise drops a link equal to the one that started the app. Chrome hands a link to
    // the open page only when that page sits under the link's directory, so a note's link is /?n=<id>, which covers
    // every page, and not /n/<id>.
    static Intent inApp(Context context, String path) {
        return new Intent(Intent.ACTION_VIEW, Uri.parse(context.getString(R.string.site) + path), context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    }

    static Intent refresh(Context context, int widget) {
        return new Intent(REFRESH, null, context, NoteWidget.class)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget);
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] widgets = Stream.of(NoteWidget.class, TreeWidget.class, DueWidget.class)
                .flatMapToInt(kind -> Arrays.stream(manager.getAppWidgetIds(new ComponentName(context, kind))))
                .toArray();
        context.sendBroadcast(new Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE, null, context, NoteWidget.class)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, widgets));
    }

    static SharedPreferences.Editor forget(SharedPreferences.Editor editor, int widget) {
        return editor.remove("note." + widget).remove("title." + widget).remove("token." + widget)
                .remove("rows." + widget).remove("color." + widget).remove("ink." + widget).remove("look." + widget)
                .remove("plant." + widget).remove("collapsed." + widget);
    }

    static boolean is(Context context, int widget, Class<? extends NoteWidget> kind) {
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(widget);
        return info != null && info.provider.getClassName().equals(kind.getName());
    }

    // A notes widget's picker hands over the tree at once.
    static String picker(Context context, int widget) {
        return "/widget/" + widget + (is(context, widget, TreeWidget.class) ? "?tree" : "");
    }

    static void show(Context context, int widget) {
        SharedPreferences picks = picks(context);
        String note = picks.getString("note." + widget, null);
        boolean due = is(context, widget, DueWidget.class);
        String named = picks.getString("look." + widget, "");
        Look look = named.equals("retro") ? RETRO : named.equals("organic") ? ORGANIC : CONFETTI;
        RemoteViews views = new RemoteViews(context.getPackageName(), look.widget);
        // Sizes in dp, scaled by the font size setting here, since a home screen's first draw can turn sp into text
        // a third bigger than its later draws.
        float font = context.getResources().getConfiguration().fontScale;
        views.setTextViewTextSize(R.id.title, TypedValue.COMPLEX_UNIT_DIP, 17 * font);
        int ink = picks.getInt("ink." + widget, context.getColor(R.color.on_accent));
        int color = picks.getInt("color." + widget, context.getColor(R.color.accent));
        // Retro's title sits on the window rather than on the color.
        if (look == RETRO) ink = context.getColor(R.color.retro_ink);
        if (look == CONFETTI) views.setInt(R.id.header, "setBackgroundColor", color);
        else views.setInt(R.id.color, "setColorFilter", color);
        if (look == ORGANIC) {
            // The plant's season, its parts in the note's color tinted underneath, or the sprout when there is none.
            String plant = "plant_" + picks.getString("plant." + widget, "").replace('-', '_');
            int base = context.getResources().getIdentifier(plant, "drawable", context.getPackageName());
            int tint = context.getResources().getIdentifier(plant + "_note", "drawable", context.getPackageName());
            views.setViewVisibility(R.id.sprout, due ? View.GONE : View.VISIBLE);
            views.setViewVisibility(R.id.sprout_note, due || tint == 0 ? View.GONE : View.VISIBLE);
            views.setImageViewResource(R.id.sprout, base == 0 ? R.drawable.organic_sprout : base);
            if (tint != 0) views.setImageViewResource(R.id.sprout_note, tint);
            views.setInt(R.id.sprout_note, "setColorFilter", color);
        }
        views.setTextColor(R.id.title, ink);
        views.setInt(R.id.refresh, "setColorFilter", ink);
        views.setTextViewText(R.id.title, due ? context.getString(R.string.due_widget)
                : note != null ? picks.getString("title." + widget, "")
                : context.getString(is(context, widget, TreeWidget.class) ? R.string.tree_widget_pick : R.string.widget_pick));
        views.setViewVisibility(R.id.refresh, note == null && !due ? View.GONE : View.VISIBLE);
        views.setOnClickPendingIntent(R.id.refresh, PendingIntent.getBroadcast(context, widget,
                refresh(context, widget), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));

        // Mutable, because a tap on a row fills its intent into this one, and a note in the tree names its own page.
        String page = due ? "/?due" : note == null ? picker(context, widget) : note.equals("tree") ? "/" : "/?n=" + note;
        PendingIntent open = PendingIntent.getActivity(context, widget, inApp(context, page),
                PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT | Intent.FILL_IN_DATA);
        views.setOnClickPendingIntent(android.R.id.background, open);
        views.setPendingIntentTemplate(R.id.lines, due ? DueWidget.taps(context, widget) : open);

        RemoteViews.RemoteCollectionItems.Builder items = new RemoteViews.RemoteCollectionItems.Builder();
        try {
            JSONArray rows = new JSONArray(picks.getString("rows." + widget, "[]"));
            if (due) {
                DueWidget.lines(context, widget, rows, items, font, look);
            } else {
                for (int i = 0; i < rows.length(); i++) {
                    JSONObject row = rows.getJSONObject(i);
                    RemoteViews item = new RemoteViews(context.getPackageName(), look.line);
                    SpannableString line = new SpannableString(row.getString("line"));
                    // Headings are bold, and the first two levels a little bigger, like in the note.
                    int level = row.optInt("heading");
                    if (level > 0) {
                        line.setSpan(new StyleSpan(Typeface.BOLD), 0, line.length(), 0);
                        line.setSpan(new RelativeSizeSpan(1.3f - 0.1f * level), 0, line.length(), 0);
                    }
                    item.setTextViewText(R.id.line, line);
                    item.setTextViewTextSize(R.id.line, TypedValue.COMPLEX_UNIT_DIP, 15 * font);
                    float indent = 18 * row.getInt("depth");
                    boolean box = row.has("checked");
                    item.setViewVisibility(R.id.box, box ? View.VISIBLE : View.GONE);
                    item.setImageViewResource(R.id.box,
                            row.optBoolean("checked") ? look.checked : look.unchecked);
                    item.setViewLayoutMargin(R.id.box, RemoteViews.MARGIN_START, indent, TypedValue.COMPLEX_UNIT_DIP);
                    item.setViewLayoutMargin(R.id.line, RemoteViews.MARGIN_START, box ? 0 : indent,
                            TypedValue.COMPLEX_UNIT_DIP);
                    // A tap on a line opens the note at that line, and a tap on a note in the tree opens that note.
                    // A divider has no text to open at.
                    Intent tap = row.has("note")
                            ? new Intent().setData(Uri.parse(context.getString(R.string.site) + "/?n=" + row.getString("note")))
                            : new Intent();
                    if (row.has("text")) tap.putExtra(MainActivity.LINE, row.getString("text")).putExtra(MainActivity.AT, row.optInt("at"));
                    item.setOnClickFillInIntent(R.id.row, tap);
                    items.addItem(i, item);
                }
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        views.setRemoteAdapter(R.id.lines, items.build());
        AppWidgetManager.getInstance(context).updateAppWidget(widget, views);
    }

    // Blocks on the network, so it runs off the main thread. Offline, the widget keeps its last lines.
    static void fetch(Context context, int widget) {
        SharedPreferences picks = picks(context);
        boolean due = is(context, widget, DueWidget.class);
        String token = picks.getString("token." + widget, null);
        if (!due && token == null) {
            // Picked before widgets had tokens, or by a picker page from before: offer the picker again.
            forget(picks.edit(), widget).apply();
        } else {
            try {
                String site = context.getString(R.string.site);
                String path = due ? "/api/widget/due?today=" + LocalDate.now() : "/api/widget";
                HttpURLConnection http = (HttpURLConnection) new URL(site + path).openConnection();
                // A Due widget reads as whoever is signed in to the app, so it has nothing to pick.
                String cookie = CookieManager.getInstance().getCookie(site);
                if (!due) http.setRequestProperty("Authorization", "Bearer " + token);
                else if (cookie != null) http.setRequestProperty("Cookie", cookie);
                http.setConnectTimeout(5000);
                http.setReadTimeout(5000);
                int status = http.getResponseCode();
                if (status == 200) {
                    String body;
                    try (BufferedReader reader = new BufferedReader(
                            new InputStreamReader(http.getInputStream(), StandardCharsets.UTF_8))) {
                        body = reader.lines().collect(Collectors.joining("\n"));
                    }
                    JSONObject read = new JSONObject(body);
                    picks.edit()
                            .putString("title." + widget, read.optString("title"))
                            .putString("collapsed." + widget, read.optString("collapsed", "[]"))
                            .putString("rows." + widget, read.getJSONArray("rows").toString())
                            .putInt("color." + widget, Color.parseColor(read.getString("color")))
                            .putInt("ink." + widget, Color.parseColor(read.getString("ink")))
                            .putString("look." + widget, read.optString("look"))
                            .putString("plant." + widget, read.optString("plant"))
                            .apply();
                } else if (status == 401 || status == 404) {
                    // Deleted or no longer shared, so the widget offers the picker again. Signed out, a Due widget empties.
                    forget(picks.edit(), widget).apply();
                }
            } catch (IOException | JSONException e) {
                // Offline or a bad reply: keep the last lines.
            }
        }
        show(context, widget);
    }

    // goAsync keeps the broadcast alive off the main thread, long enough for a short request per widget.
    private void fetchInBackground(Context context, int... widgets) {
        for (int widget : widgets) show(context, widget);
        PendingResult result = goAsync();
        new Thread(() -> {
            for (int widget : widgets) fetch(context, widget);
            result.finish();
        }).start();
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgets) {
        fetchInBackground(context, widgets);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (REFRESH.equals(intent.getAction())) {
            fetchInBackground(context, intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,
                    AppWidgetManager.INVALID_APPWIDGET_ID));
        }
    }

    @Override
    public void onDeleted(Context context, int[] widgets) {
        SharedPreferences.Editor editor = picks(context).edit();
        for (int widget : widgets) forget(editor, widget);
        editor.apply();
    }
}
