# Self-hosting

One Docker container, one SQLite file, and [Pocket ID](https://pocket-id.org/) for passkey login. See [docs/spec.md](spec.md) for what it does and [docs/adr/](adr/) for why.

## 1. Run the server

1. Copy `docker-compose.yml` and `.env.example` → `.env`, and fill in:
   - `PHX_HOST` — your domain (e.g. `notes.example.com`)
   - `SECRET_KEY_BASE` — `openssl rand -base64 64 | tr -d '\n'`
   - `POCKET_ID_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` — from an OIDC client in Pocket ID with redirect URI `https://<PHX_HOST>/auth/callback`
2. Create the data folder (owned by uid `1000`) and start it:
   ```bash
   mkdir data
   docker compose up -d
   ```
3. Put a TLS reverse proxy (Caddy, Nginx, Traefik, etc.) in front of `127.0.0.1:4000` with WebSocket support.

**Optional extras:**
- **Google Calendar sync:** create a Google OAuth client with redirect URI `https://<PHX_HOST>/auth/google/callback` and add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to `.env`.
- **Web app (no build needed):** Chrome and Edge install your site straight from the browser as a PWA — passkeys, offline mode, and Web Push alerts all work out of the box.

## 2. Build your own native apps (optional)

> **Note:** The pre-built releases on this repository are hardcoded to my server's domain, so to use the native desktop or Android apps with your own instance, build them from your own fork.

The easiest way is to **fork this repo** and let GitHub Actions build them for you:

- **Desktop (macOS, Windows, Linux):**
  1. Generate a Tauri updater keypair (`cargo tauri signer generate -w updater.key`).
  2. Put the public key in `tauri/tauri.conf.json` (`plugins.updater.pubkey`) and change `plugins.updater.endpoints` in `tauri/tauri.release.conf.json` to point to your fork.
  3. In your fork's **Settings → Secrets and variables → Actions**, add:
     - Variable `PHX_HOST` (your domain)
     - Secret `TAURI_SIGNING_PRIVATE_KEY` (the contents of `updater.key`)
  4. Run the **Desktop app** workflow in the Actions tab — it publishes installers (`niche-notes-mac.dmg`, `niche-notes-windows-setup.exe`, `.deb`, and an Arch pacman repo) under your fork's `desktop` release with auto-updates enabled. *(Or build locally for your current machine with `tauri/build.sh` and `tauri/updater.key`.)*

- **Android (with home-screen widgets & Firebase alerts):**
  1. Pick a unique app ID (e.g. `com.yourname.nichenotes`) and create a signing keystore (`keytool -genkey ...`).
  2. Add `ANDROID_APP_ID` and the keystore's SHA-256 fingerprint (`ANDROID_CERT_SHA256`) to your server's `.env` so deep links verify cleanly.
  3. For push alerts: create a Firebase project for your `ANDROID_APP_ID`, download `google-services.json`, and put its service account JSON (base64 on one line) into `FIREBASE_SERVICE_ACCOUNT` in your server's `.env`.
  4. In your fork's **Settings → Secrets and variables → Actions**, add:
     - Variables: `PHX_HOST`, `ANDROID_APP_ID`
     - Secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PROPERTIES`, `GOOGLE_SERVICES_JSON`
  5. Run the **Android APK** workflow in the Actions tab to publish a self-updating APK release. *(Or build locally inside Docker with `tauri/android.sh`.)*

## Back up and restore

Back up three things: `.env`, `docker-compose.yml`, and a snapshot of `data/niche_notes.db` taken while the app
runs, with SQLite's own backup, such as `sqlite3 data/niche_notes.db ".backup copy.db"`. A plain copy of the
live file may not restore. `SECRET_KEY_BASE` in `.env` signs every session, so with the same `.env` and address
nobody signs in again. Logins also need your Pocket ID, which has its own data to back up.

To restore, give the app an empty `data/` with the snapshot in it:

```bash
docker compose down
mv data data.old                                      # skip on a new server
mkdir data && cp nichenotes.db data/niche_notes.db    # owned by uid 1000, like the container
docker compose up -d
```

Never copy a snapshot over a database that is there, because SQLite would apply the old one's leftover `-wal`
file to it.

The app sees that it didn't close this database itself and tells every device to send its notes again, so
nothing a device still holds is lost ([ADR 010](adr/010-a-restore-starts-a-new-generation.md)).
`docker compose logs app` says so, with each person's note count and the notes edited last. Shares and links made
after the backup are on no device, so they have to be made again. A copy made while the app was stopped doesn't
look like a backup to the app, so mark it before the start:
`sqlite3 data/niche_notes.db "update generation set open = 1"`.

To look at a backup while the app keeps running:

```bash
mkdir restore-test && cp nichenotes.db restore-test/niche_notes.db
docker compose -p restore-test -f docker-compose.yml -f docker-compose.restore-test.yml up -d
docker compose -p restore-test logs app               # what the backup holds
```

The copy has no way out of its network, so it sends no alerts, writes to no calendar and signs nobody in. A note
that has a link still opens: tunnel to port 4000 of the address that
`docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' restore-test-app-1` prints, and
open `/s/<link>` on `localhost` there. Delete the copy with the same `docker compose` flags and `down`, then
`rm -r restore-test`.

## Develop

```bash
mise install
./dev.sh                 # Phoenix :4100 + Vite :5173 + the desktop app
cd server && mix test
cd client && npm run build   # writes into server/priv/static
```

Dev sign-in needs no Pocket ID: `/auth/login` signs you in, `/auth/login?as=wife` signs in a second user.

The desktop app that `./dev.sh` builds and starts is `Niche Notes Dev`, with its own identifier, so it runs beside
the installed app. In WSL it is the Windows app, built with `cargo-xwin`, which needs
`sudo apt install clang lld llvm` once. On Linux it needs WebKitGTK 4.1, and a hunspell dictionary such as
`hunspell-en_us` for spell check.

`./private-files.sh save` zips what git leaves out, such as `.env`, the signing keys and the dev database, and
`restore` puts it in place in another clone.

## Platform install notes

- **macOS & Windows:** builds carry no paid certificate, so macOS asks for *Open Anyway* in System Settings once, and Windows shows SmartScreen once (and needs Smart App Control off).
- **Arch Linux:** the desktop release doubles as a pacman repo. Import and trust its signing key from a clone (or pipe `https://raw.githubusercontent.com/<your-user>/niche-notes/main/tauri/arch/nichenotes.asc` to `sudo pacman-key --add -`):
  ```bash
  sudo pacman-key --add tauri/arch/nichenotes.asc
  sudo pacman-key --lsign-key 0419891C2935BDEB40C60380E0AC1E8DC1DADBC0
  ```
  Then add your fork's release URL last in `/etc/pacman.conf` and run `sudo pacman -Sy niche-notes`:
  ```ini
  [nichenotes]
  SigLevel = Required DatabaseRequired
  Server = https://github.com/<your-user>/niche-notes/releases/download/desktop
  ```
  Switch an existing machine to `Required DatabaseRequired` only after the first signed release is out. Spell check uses the system's hunspell dictionaries (e.g. `hunspell-en_us`, `hunspell-de`).
- **Android:** the first self-update asks permission to install unknown apps.
