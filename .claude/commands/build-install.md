---
description: Build the release APK and install it to the connected test phones (Redmi + Samsung)
---

Build the Android release APK and install it to whichever of the known test devices are connected.

## Steps

1. Run `adb devices` and note which device IDs are attached. Known devices:
   - **Redmi (family / 家屬)** — `3363c9e30804` — MIUI. **Must install with `--user 0`** or the app lands in MIUI's second space and is invisible in the main space.
   - **Samsung (elder / 長輩)** — `R58M96VQC2W`. Note: a prior build was signed with a different keystore, so `adb install -r` may fail with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. If so, STOP and ask the user before uninstalling — uninstall wipes the elder's AsyncStorage / pairing data.
   - If `adb devices` shows a device as `offline`, run `adb kill-server` then `adb start-server`.

2. Build the release APK:
   ```
   cd android && ./gradlew assembleRelease
   ```
   Output: `android/app/build/outputs/apk/release/app-release.apk`

3. Install (overwrite, keep existing data) to each connected known device:
   - Redmi: `adb -s 3363c9e30804 install -r --user 0 android/app/build/outputs/apk/release/app-release.apk`
   - Samsung: `adb -s R58M96VQC2W install -r android/app/build/outputs/apk/release/app-release.apk`

4. Report which devices were updated and the APK's build time. If the build fails, show the Gradle error and stop (do not attempt to install a stale APK).

$ARGUMENTS
