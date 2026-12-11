<div align="center">

<img src="client/public/icons/icon-192.png" alt="Niche Notes icon" width="68" />

# Niche Notes

**The perfect app to fit my niche: todo lists, shopping lists, random unstructured lists, notes about anything.**  
*Offline first + real time collaboration. Simple & self hosted. Colorful, fun, data dense UX.*

[Why](#why-i-built-it) · [Notes](#real-notes-not-just-checklists) · [Due](#every-due-task-in-one-place) · [Themes](#three-themes-plus-dark-mode) · [Phone & Desktop](#everywhere-you-are) · [Self-Host](#self-hosting)

</div>

<br />

![Niche Notes showing personal todo list with dates, highlights, and nested notes](docs/screenshots/hero-confetti.png)

---

### Why I built it

- **Notes about anything + real to-dos.** Write full notes with headings, tables, quotes, code blocks, and collapsible sections — or drop checkboxes anywhere and type `tomorrow at 5pm` or `every Monday` to get due dates, reminders, and Google Calendar sync.
- **Offline first + real time collaboration.** Works on a plane or in the grocery store backrooms where radio signals exist only in your mind. When you're back online, edits merge and sync live — edit the same shopping list together, assign tasks with `@name`, or share a guest link with someone who has no account.
- **Easy organization.** No folders — any note can hold other notes. Pick a color for each one, pin favorites, and search everything instantly.
- **Colorful, fun, data dense UX.** Flat borders, bold note colors, compact density, zero clutter, and three themes you can switch between on a whim.
- **Simple & self hosted.** Built for my wife, me, and close friends & family. No subscription, no bloat.

---

### Real notes, not just checklists

Long-form notes feel right at home: markdown shortcuts, headings that fold, highlights, blockquotes, tables, code blocks, nested lists, 2 weeks of version history, and Markdown export whenever you want your data out.

![Long-form floppy disk field guide note showing highlight, blockquote, table, nested bullets, and code block](docs/screenshots/notes-floppy.png)

---

### Every due task, in one place

Write tasks wherever they make sense — personal todos, shared family lists, groceries. **Due** pulls them all together automatically. Shared lists fold checked items out of the way and remember things you buy often.

![Due view pulling tasks from Family todo, Personal todo, and Evening routine](docs/screenshots/due-and-groceries.png)

---

### Three themes, plus dark mode

Pick the vibe you like in Settings — it follows you to every device.

#### Organic
*Hand-drawn paper and a garden that grows every time you tick off a task.*

Each note with tasks gets a plant that lives in its own space, so it never touches your text. Ticking tasks grows it from a sprout through bloom to autumn seeds, then a new life starts with the next plant. Ticked boxes show the plant's season, and you can tap the plant to water it.

![Organic theme with a hollyhock climbing beside the Family todo list](docs/screenshots/theme-organic.png)

<div align="center">
  <table>
    <tr>
      <td align="center"><img src="docs/screenshots/organic-pea.png" alt="Sweet pea vine along a coral note header" width="250" /><br /><sub><b>Sweet pea</b></sub></td>
      <td align="center"><img src="docs/screenshots/organic-glory.png" alt="Morning glory vine along a blue note header" width="250" /><br /><sub><b>Morning glory</b></sub></td>
      <td align="center"><img src="docs/screenshots/organic-pumpkin.png" alt="Pumpkin vine with ripe pumpkins along a purple note header" width="250" /><br /><sub><b>Pumpkin</b></sub></td>
    </tr>
    <tr>
      <td colspan="3" align="center"><sub>Vines trail along the note's header, flowering in the note's own color.</sub></td>
    </tr>
    <tr>
      <td align="center"><img src="docs/screenshots/organic-redwood.png" alt="Redwood growing up the right edge of a blue note" width="250" /><br /><sub><b>Redwood</b></sub></td>
      <td align="center"><img src="docs/screenshots/organic-bamboo.png" alt="Bamboo growing up the right edge of a purple note" width="250" /><br /><sub><b>Bamboo</b></sub></td>
      <td align="center"><img src="docs/screenshots/organic-hollyhock.png" alt="Hollyhock in full bloom up the right edge of a coral note" width="250" /><br /><sub><b>Hollyhock</b></sub></td>
    </tr>
    <tr>
      <td colspan="3" align="center"><sub>Tall plants climb the note's right edge, beside the text instead of under it.</sub></td>
    </tr>
  </table>
</div>

#### Retro 95
*Classic 90s desktop nostalgia, pixel icons and all.*

![Retro 95 theme with floppy disk checklist and table](docs/screenshots/theme-retro.png)

#### Dark mode
*Fourteen note colors that stay crisp in light or dark.*

![Dark mode on an evening routine note](docs/screenshots/theme-dark.png)

---

### Everywhere you are

Made for phones first, with desktop apps for Mac, Windows, and Linux — plus Android home-screen widgets and offline browser support.

<div align="center">
  <table>
    <tr>
      <td align="center">
        <img src="docs/screenshots/mobile-tree.png" alt="Phone note tree" width="270" /><br />
        <sub><b>Your tree</b> — colors, pins, search &amp; due count</sub>
      </td>
      <td align="center">
        <img src="docs/screenshots/mobile-note.png" alt="Phone note editor" width="270" /><br />
        <sub><b>Fast editing</b> — tap toolbar, dates &amp; subtasks</sub>
      </td>
    </tr>
  </table>
</div>

---

### Want an account?

I run this for me, close friends & family — just message me and I'll send you an invite.

---

### Self-hosting

One Docker container, one SQLite file, and [Pocket ID](https://pocket-id.org/) for passkey login. See [docs/spec.md](docs/spec.md) for what it does and [docs/adr/](docs/adr/) for why.

#### 1. Run the server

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

#### 2. Build your own native apps (optional)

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

<details>
<summary><b>Back up &amp; restore, local development, and platform install notes</b></summary>

<br />

#### Back up and restore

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
nothing a device still holds is lost ([ADR 010](docs/adr/010-a-restore-starts-a-new-generation.md)).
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

#### Develop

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

#### Platform install notes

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

</details>
