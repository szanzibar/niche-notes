---
name: validate-android
description: >-
  Builds and tests Android changes for Niche Notes with tauri/android.sh --dev,
  which compiles inside Docker, so the host needs no Java or Android SDK. Use
  whenever files under tauri/gen/android/ change, and to try a change on
  Steven's phone over adb.
---

# Validate Android

1. Build Niche Notes Dev, which compiles the Kotlin, Java and Rust in the
   toolchain image. A warm build takes about 20 seconds.
   ```bash
   ./tauri/android.sh --dev
   ```
   It has to finish with `Finished 1 APK`, and `git status --short` should
   show only your own changes.

2. To try the change on the phone, run `./dev.sh` and check that `adb devices`
   lists the phone. With the phone attached, `android.sh --dev` installs the
   app and runs `adb reverse tcp:5173 tcp:5173`, so Niche Notes Dev loads the
   local Vite. It installs beside the real app and never touches what that app
   stored. Ask Steven before tapping or typing on his phone over adb.

3. `./tauri/android.sh` without `--dev` builds the real app. Run it only to
   check something that the Dev app doesn't have, such as the real app's
   links. CI builds the releases.
