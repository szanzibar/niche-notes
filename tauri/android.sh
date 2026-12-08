#!/bin/sh
# Builds the Android app inside the toolchain image, so nothing Android gets installed on the machine, with the
# commit count as its version. With ANDROID_APP_ID from .env it is the real app, which updates itself from this
# repository's releases. Pass --debug for a debug build.
# --dev builds Niche Notes Dev instead, which runs beside the real app on Vite's page. On a phone that adb sees, it
# installs and reaches Vite over adb reverse.
# Alerts need Firebase's google-services.json for the app, from the Firebase console, in gen/android/app, and a
# release is signed with gen/android/keystore.properties when it is there. Both stay out of git.
# Output: gen/android/app/build/outputs/apk
set -eu
cd "$(dirname "$0")"
: "${GITHUB_REPOSITORY:=$(git remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')}"
count=$(git rev-list --count HEAD)
config="{\"version\":\"$count.0.0\",\"bundle\":{\"android\":{\"versionCode\":$count,\"minSdkVersion\":31}}}"
manifest=gen/android/app/src/main/AndroidManifest.xml
if [ "${1:-}" = --dev ]; then
  shift
  dev=1
  # Vite's links in place of the real app's, since a widget or an alert opens a note only through a link the app
  # claims, and it must never take the real app's. Tauri writes them into the manifest, so the committed one goes
  # back afterwards.
  unset PHX_HOST ANDROID_APP_ID
  set -- --debug --config '{"identifier":"app.nichenotes","plugins":{"deep-link":{"mobile":[{"scheme":["http"],"host":"localhost"}]}}}' "$@"
  keep=$(mktemp)
  cp "$manifest" "$keep"
  trap 'cp "$keep" "$manifest"; rm -f "$keep"' EXIT
else
  dev=
  : "${PHX_HOST:=$(grep '^PHX_HOST=' ../.env | cut -d= -f2-)}"
  : "${PHX_HOST:?set PHX_HOST in .env}"
  : "${ANDROID_APP_ID:=$(grep '^ANDROID_APP_ID=' ../.env 2>/dev/null | cut -d= -f2-)}"
  export PHX_HOST ANDROID_APP_ID
  # Logins and a browser's note links come back as nichenotes:// links, and widgets open the server's pages.
  links='[{"scheme":["nichenotes"],"host":"callback"},{"scheme":["nichenotes"],"host":"google"},{"scheme":["nichenotes"],"host":"open"},'"{\"scheme\":[\"https\"],\"host\":\"$PHX_HOST\"}]"
  set -- --config tauri.release.conf.json --config "{\"plugins\":{\"deep-link\":{\"mobile\":$links}}}" "$@"
fi
export GITHUB_REPOSITORY
docker build -q --platform linux/amd64 -t nichenotes-tauri-android -f android.Dockerfile . >/dev/null
# Docker on Linux builds as root, so gen goes back to whoever ran this, even when the build fails.
docker run --rm --platform linux/amd64 -v "$PWD:/project" -w /project \
  -e PHX_HOST -e ANDROID_APP_ID -e GITHUB_REPOSITORY -e OWNER="$(id -u):$(id -g)" \
  -v nichenotes-cargo-registry:/root/.cargo/registry -v nichenotes-gradle:/root/.gradle -v nichenotes-android-keys:/root/.android \
  -v nichenotes-tauri-android-target:/target -e CARGO_TARGET_DIR=/target \
  nichenotes-tauri-android sh -c 'cargo tauri android build "$@"; status=$?; chown -R "$OWNER" gen; exit $status' build \
  --ci --apk --target aarch64 --config "$config" "$@"
if [ -n "$dev" ] && adb get-state >/dev/null 2>&1; then
  adb install -r gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
  adb reverse tcp:5173 tcp:5173
fi
