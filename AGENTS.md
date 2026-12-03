# Niche Notes Workspace Rules

- Whenever files under `tauri/gen/android/` are changed, validate them before finishing by compiling Kotlin and Java inside the `nichenotes-tauri-android` Docker image (see the `validate-android` skill) rather than relying on host Java/Android tools or code inspection alone.
