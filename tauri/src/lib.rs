//! The app: one window on the server's web app. On a desktop a tray icon stays when the window closes.
//!
//! The page never calls this shell, so it stays the same web app in every browser. The shell acts on
//! navigation and links only, and tells the page its version.

#[cfg(desktop)]
mod alerts;
#[cfg(desktop)]
mod desktop;

use std::sync::Mutex;
use tauri::webview::NewWindowResponse;
#[cfg(mobile)]
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;

const ORIGIN: &str = env!("ORIGIN");

#[cfg(target_os = "android")]
struct WidgetPlugin(tauri::plugin::PluginHandle<tauri::Wry>);

/// Whether the window's first page has started loading, and the link waiting for it. Android starts that page only
/// once the window is on screen, after it has handed over the link the app was opened with, so that link waits.
#[cfg(mobile)]
static FIRST_PAGE: Mutex<(bool, Option<Url>)> = Mutex::new((false, None));

/// The page the desktop window was on when it closed, which it opens on again until the app restarts.
pub static CLOSED_ON: Mutex<Option<Url>> = Mutex::new(None);

/// In place of the page on screen, so Back goes from the link's note to the list and then leaves, as after a tap.
#[cfg(mobile)]
fn replace_page(window: &tauri::WebviewWindow, url: Url) {
    let url = serde_json::to_string(url.as_str()).unwrap();
    let _ = window.eval(format!("location.replace({url})"));
}

fn page(path: &str) -> Url {
    Url::parse(ORIGIN).unwrap().join(path).unwrap()
}

fn can_open_externally(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto")
}

#[cfg(any(target_os = "android", test))]
fn is_widget_pick(url: &Url) -> bool {
    url.scheme() == "intent" && url.host_str() == Some("widget")
}

fn open_note_url(link: &Url) -> Option<Url> {
    if link.scheme() != "nichenotes" || link.host_str() != Some("open") {
        return None;
    }
    // Windows hands `nichenotes://open/n/<id>` over as `nichenotes://open/n/<id>/`.
    let id = link.path().trim_end_matches('/').strip_prefix("/n/")?;
    let is_uuid = id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => b.is_ascii_hexdigit(),
        });
    let query = link.query().map(|q| format!("?{q}")).unwrap_or_default();
    is_uuid.then(|| page(&format!("/n/{id}{query}")))
}

/// Brings the window forward, on `url` when there is one. Closing the window ended its webview, so this
/// makes a new one when needed.
pub fn show_window(app: &AppHandle, url: Option<Url>) {
    // On the caller's thread, which on Android is the one that starts the first page, so the two can't cross.
    #[cfg(mobile)]
    if let (Some(url), (false, waiting)) = (&url, &mut *FIRST_PAGE.lock().unwrap()) {
        *waiting = Some(url.clone());
        return;
    }

    // Building the window inside the single-instance callback hangs on Windows, so this runs on its own
    // thread. A link launch calls it twice, so one at a time.
    static ONE: Mutex<()> = Mutex::new(());
    let app = app.clone();
    std::thread::spawn(move || {
        let _one = ONE.lock().unwrap();
        let app = &app;
        #[cfg(target_os = "macos")]
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);

        if let Some(window) = app.get_webview_window("main") {
            if let Some(url) = url {
                #[cfg(mobile)]
                replace_page(&window, url);
                #[cfg(desktop)]
                let _ = window.navigate(url);
            }
            #[cfg(desktop)]
            {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            return;
        }

        let home = page("/").origin();
        let (browser, new_window_browser) = (app.clone(), app.clone());
        let url = url.or_else(|| CLOSED_ON.lock().unwrap().take());
        let window =
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.unwrap_or(page("/"))))
                // Windows' webview has this interface with no push service behind it, and Settings offers alerts by it.
                .initialization_script("delete window.PushManager")
                // The app's build, numbered by commit count, which Settings shows so an update is easy to spot.
                .initialization_script(format!(
                    "window.nicheNotesApp = {{ version: {} }}",
                    app.package_info().version.major
                ))
                // Another site opens in the default browser, where a passkey works, and the widget picker hands off in-process on Android.
                .on_navigation(move |to| {
                    let ours = to.origin() == home || to.scheme() == "about";
                    #[cfg(target_os = "android")]
                    if is_widget_pick(to) {
                        let (app, url) = (browser.clone(), to.to_string());
                        std::thread::spawn(move || {
                            let _ = app.state::<WidgetPlugin>().0.run_mobile_plugin::<()>(
                                "pick",
                                serde_json::json!({ "url": url }),
                            );
                        });
                        return false;
                    }
                    if !ours && can_open_externally(to) {
                        // Off this thread, which on Android is the one the opener waits for.
                        let (browser, to) = (browser.clone(), to.to_string());
                        std::thread::spawn(move || browser.opener().open_url(to, None::<&str>));
                    }
                    ours
                })
                .on_new_window(move |to, _| {
                    if can_open_externally(&to) {
                        let _ = new_window_browser
                            .opener()
                            .open_url(to.as_str(), None::<&str>);
                    }
                    NewWindowResponse::Deny
                });
        #[cfg(desktop)]
        let window = desktop::window(app, window);
        // Android's webview ignores window.print, so the page's call opens Android's print dialog.
        #[cfg(target_os = "android")]
        let window = window.initialization_script("window.print = () => nicheNotesPrint.print()");
        #[cfg(mobile)]
        let window = window.on_page_load(|window, loaded| {
            if loaded.event() == PageLoadEvent::Started {
                if let (started @ false, waiting) = &mut *FIRST_PAGE.lock().unwrap() {
                    *started = true;
                    if let Some(url) = waiting.take() {
                        replace_page(&window, url);
                    }
                }
            }
        });
        #[cfg(not(any(target_os = "linux", target_os = "macos")))]
        let _ = window.build();
        // A Mac opens a new window behind the app in front, as after the shortcut, until the app comes forward.
        #[cfg(target_os = "macos")]
        if let Ok(window) = window.build() {
            let _ = window.set_focus();
        }
        // WebKitGTK checks spelling only once the app turns it on and names the languages.
        #[cfg(target_os = "linux")]
        if let Ok(window) = window.build() {
            let _ = window.with_webview(|webview| {
                use webkit2gtk::{glib, WebContextExt, WebViewExt};
                let context = webview.inner().context().unwrap();
                let languages = glib::language_names();
                context.set_spell_checking_languages(
                    &languages.iter().map(|l| l.as_str()).collect::<Vec<_>>(),
                );
                context.set_spell_checking_enabled(true);
            });
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // First, so a second launch hands over and ends before anything else starts.
    #[cfg(desktop)]
    let builder = desktop::plugins(builder);
    #[cfg(target_os = "android")]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("widget")
            .setup(|app, api| {
                let handle = api.register_android_plugin("app.nichenotes", "WidgetPlugin")?;
                app.manage(WidgetPlugin(handle));
                Ok(())
            })
            .build(),
    );
    let app = builder
        .plugin(tauri_plugin_deep_link::init())
        // Without its click script, which has the page call the shell and so swallows every new-tab link.
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .setup(|app| {
            // A Mac's webview has no window.print, and Tauri's stand-in for it needs this permission. The
            // server's origin is only known at build time.
            #[cfg(target_os = "macos")]
            app.add_capability(
                tauri::ipc::CapabilityBuilder::new("print")
                    .remote(format!("{ORIGIN}/*"))
                    .local(false)
                    .window("main")
                    .permission("core:webview:allow-print"),
            )?;
            // The package's launcher entry drops the link it opens, so each start claims `nichenotes://` links itself.
            #[cfg(target_os = "linux")]
            app.deep_link().register_all()?;
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for link in event.urls() {
                    // A page of ours, which a widget opens on Android.
                    if link.origin() == page("/").origin() {
                        show_window(&handle, Some(link));
                        continue;
                    }
                    // A note's link opened in the browser this app signed in through.
                    if let Some(target) = open_note_url(&link) {
                        show_window(&handle, Some(target));
                        continue;
                    }
                    // Windows hands `nichenotes://callback?…` over as `nichenotes://callback/?…`.
                    let path = link.path().trim_end_matches('/');
                    // Pocket ID's or Google's answer to a login the window started, handed on by the browser
                    // that got it.
                    let callback = format!("{}{path}", link.host_str().unwrap_or_default());
                    if ["callback", "google/callback"].contains(&callback.as_str()) {
                        let query = link.query().unwrap_or_default();
                        show_window(
                            &handle,
                            Some(page(&format!("/auth/{callback}?{query}&app=1"))),
                        );
                    }
                }
            });

            #[cfg(desktop)]
            desktop::setup(app)?;
            #[cfg(mobile)]
            show_window(app.handle(), None);
            Ok(())
        })
        .build(tauri::generate_context!())
        .unwrap();
    #[cfg(desktop)]
    app.run(desktop::on_event);
    #[cfg(mobile)]
    app.run(|_, _| {});
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opener_scheme_allowlist() {
        for ok in [
            "https://example.com/a",
            "http://example.com",
            "mailto:alice@example.com",
        ] {
            assert!(can_open_externally(&Url::parse(ok).unwrap()), "{ok}");
        }
        for bad in [
            "search-ms:query=foo",
            "ms-word:ofe|u|https://evil.test/x.docx",
            "smb://evil.test/share",
            "vscode://file/etc/passwd",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "intent://widget?id=1",
        ] {
            assert!(!can_open_externally(&Url::parse(bad).unwrap()), "{bad}");
        }
    }

    #[test]
    fn widget_pick_link() {
        assert!(is_widget_pick(
            &Url::parse("intent://widget?id=7&note=tree&token=abc#Intent;scheme=nichenotes;end")
                .unwrap()
        ));
        for bad in [
            "intent://other?id=7",
            "https://widget?id=7",
            "nichenotes://widget?id=7",
        ] {
            assert!(!is_widget_pick(&Url::parse(bad).unwrap()), "{bad}");
        }
    }

    #[test]
    fn open_note_deep_link() {
        let id = "550e8400-e29b-41d4-a716-446655440000";
        assert_eq!(
            open_note_url(&Url::parse(&format!("nichenotes://open/n/{id}")).unwrap()),
            Some(page(&format!("/n/{id}")))
        );
        assert_eq!(
            open_note_url(&Url::parse(&format!("nichenotes://open/n/{id}?line=Rent")).unwrap()),
            Some(page(&format!("/n/{id}?line=Rent")))
        );
        assert_eq!(
            open_note_url(&Url::parse(&format!("nichenotes://open/n/{id}/")).unwrap()),
            Some(page(&format!("/n/{id}")))
        );
        for bad in [
            r"nichenotes://open/n/\..\..\s\token",
            "nichenotes://open/n/../s/token",
            &format!("nichenotes://open/n/{id}/../../s/token"),
            &format!(r"nichenotes://open/n/{id}\..\x"),
            &format!("nichenotes://open/n/{id}/extra"),
            "nichenotes://open/n/not-a-uuid",
            "nichenotes://open/s/token",
            &format!("nichenotes://other/n/{id}"),
            &format!("https://open/n/{id}"),
        ] {
            assert_eq!(open_note_url(&Url::parse(bad).unwrap()), None, "{bad}");
        }
    }
}
