#!/bin/sh
# Sets up and boots an Android 17 emulator with Gboard and Chrome, the way the family's phones type, for testing the
# editor. Safe to rerun: it installs only what is missing, and the first run asks you to accept Google's SDK licenses.
# It ends with the emulator up and Vite's port reversed, so its Chrome opens http://localhost:5173 while ./dev.sh runs.
# Niche Notes Dev installs on it with ANDROID_SERIAL=emulator-5556 tauri/android.sh --dev.
set -eu
SDK=${ANDROID_HOME:-$HOME/Android/Sdk}
IMAGE='system-images;android-37.0;google_apis_playstore;x86_64'
AVD=niche
# Port 5554 is the first one every other emulator takes.
PORT=5556
LOG=${TMPDIR:-/tmp}/niche-notes-emulator.log
export ANDROID_HOME="$SDK" ANDROID_SERIAL="emulator-$PORT"
tools=$SDK/cmdline-tools/latest/bin

[ -w /dev/kvm ] || { echo "Can't use /dev/kvm: run 'sudo usermod -aG kvm $USER' and log in again." >&2; exit 1; }
command -v adb >/dev/null || sudo pacman -S --needed android-tools
command -v java >/dev/null || sudo pacman -S --needed jre-openjdk-headless
command -v unzip >/dev/null || sudo pacman -S --needed unzip

if [ ! -x "$tools/sdkmanager" ]; then
  zip=$(curl -fsS https://dl.google.com/android/repository/repository2-3.xml |
    grep -oE 'commandlinetools-linux-[0-9]+_latest\.zip' | sort -uV | tail -1)
  tmp=$(mktemp -d)
  curl -fsSL "https://dl.google.com/android/repository/$zip" -o "$tmp/tools.zip"
  unzip -q "$tmp/tools.zip" -d "$tmp"
  mkdir -p "$SDK/cmdline-tools"
  mv "$tmp/cmdline-tools" "$SDK/cmdline-tools/latest"
  rm -rf "$tmp"
fi

# The emulator won't start from an SDK without platform-tools, though adb comes from the system.
if [ ! -x "$SDK/emulator/emulator" ] || [ ! -d "$SDK/platform-tools" ] || [ ! -d "$SDK/$(echo "$IMAGE" | tr ';' /)" ]; then
  "$tools/sdkmanager" --sdk_root="$SDK" emulator platform-tools "$IMAGE"
fi

"$SDK/emulator/emulator" -list-avds | grep -x "$AVD" >/dev/null ||
  echo no | "$tools/avdmanager" create avd -n "$AVD" -k "$IMAGE" -d pixel_9a >/dev/null
# The computer's keyboard types into the emulator, and Gboard still comes up beside it, as on a phone.
sed -i 's/^hw.keyboard=no$/hw.keyboard=yes/' "$HOME/.android/avd/$AVD.avd/config.ini"

# Chrome's Vulkan on the host GPU crashes the guest's KVM ("kvm run failed Bad address") on its first draw, so it draws
# in software.
adb get-state >/dev/null 2>&1 || setsid -f "$SDK/emulator/emulator" -avd "$AVD" -port "$PORT" -gpu swiftshader_indirect -feature -Vulkan >"$LOG" 2>&1
timeout 300 sh -c 'until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" = 1 ]; do sleep 2; done' ||
  { echo "The emulator didn't boot. See $LOG" >&2; exit 1; }
adb shell settings put secure show_ime_with_hard_keyboard 1
adb reverse tcp:5173 tcp:5173 >/dev/null
echo "emulator-$PORT is up. Its Chrome reaches Vite at http://localhost:5173."
