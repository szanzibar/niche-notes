---
name: validate-android
description: >-
  Compile-validates Android Kotlin and Java changes for Niche Notes inside the
  nichenotes-tauri-android Docker image without installing Java or the Android
  SDK on the host. Use whenever files under tauri/gen/android/ are modified.
---

# Validate Android in Docker

The host machine does not install Java or the Android SDK. Use the repository's
Docker toolchain image (`nichenotes-tauri-android`) and its cached volumes to
compile-check Android Kotlin and Java changes quickly without rebuilding Rust.

## Steps

1. Confirm the `nichenotes-tauri-android` image exists (if missing, build it
   from `tauri/android.Dockerfile`):
   ```bash
   docker image ls nichenotes-tauri-android
   # If absent:
   docker build --platform linux/amd64 -t nichenotes-tauri-android -f tauri/android.Dockerfile tauri
   ```

2. Run Gradle's Kotlin and Java compile tasks inside the container, mounting
   the Cargo registry volume (required for `:tauri-android`), the Gradle cache
   volume, and the Android keys volume, with `.env` loaded for `ANDROID_APP_ID`
   and `PHX_HOST`:
   ```bash
   docker run --rm --platform linux/amd64 \
     --env-file "$PWD/.env" \
     -v "$PWD/tauri:/project" \
     -w /project/gen/android \
     -v nichenotes-cargo-registry:/root/.cargo/registry \
     -v nichenotes-gradle:/root/.gradle \
     -v nichenotes-android-keys:/root/.android \
     nichenotes-tauri-android \
     ./gradlew compileArm64DebugKotlin compileArm64DebugJavaWithJavac
   ```

3. Verify `BUILD SUCCESSFUL` with zero errors and no new compiler warnings in
   the modified files, then check `git status --short` to ensure no untracked
   build artifacts were left behind.

4. For a full APK build (when Rust or Tauri config changed too), use
   `./tauri/android.sh --debug`.
