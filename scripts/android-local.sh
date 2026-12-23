#!/usr/bin/env bash
# Builds the Android app and runs the two-phone test on this computer. Usage: npm run android:test
# Needs a JDK 21 in JAVA_HOME and an Android SDK in ANDROID_HOME, or both in ~/AndroidTools. Pass --no-build to reuse the last APK.
set -euo pipefail
cd "$(dirname "$0")/.."
TOOLS="$HOME/AndroidTools"
if [ -d "$TOOLS/sdk" ]; then
  export JAVA_HOME="${JAVA_HOME:-$TOOLS/jdk-21}" ANDROID_HOME="${ANDROID_HOME:-$TOOLS/sdk}"
  export GRADLE_USER_HOME="${GRADLE_USER_HOME:-$TOOLS/gradle}"
fi
export ANDROID_USER_HOME="${ANDROID_USER_HOME:-$TOOLS/user}"
if command -v cygpath >/dev/null; then
  for v in JAVA_HOME ANDROID_HOME ANDROID_USER_HOME GRADLE_USER_HOME; do [ -z "${!v:-}" ] || export "$v=$(cygpath -m "${!v}")"; done
  P="$(cygpath -u "$ANDROID_HOME")"
else P="$ANDROID_HOME"; fi
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME" ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd" PATH="$P/platform-tools:$PATH"
mkdir -p "$ANDROID_AVD_HOME"

if [ "${1:-}" != --no-build ]; then
  npm run android:sync
  (cd android && ./gradlew assembleRelease --no-daemon -q)
  cp android/app/build/outputs/apk/release/app-release.apk Blotties-Android.apk
fi

"$ANDROID_HOME/emulator/emulator" -accel-check >/dev/null || { echo "This computer can't run virtual phones yet: turn on Windows Hypervisor Platform and restart."; exit 1; }
# Git Bash would otherwise turn phone paths like /sdcard into Windows ones.
export MSYS_NO_PATHCONV=1
AVD="$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager"; [ -f "$AVD.bat" ] && AVD="$AVD.bat"
stop() { for d in emulator-5554 emulator-5556; do adb -s $d emu kill >/dev/null 2>&1 || true; done; }
trap stop EXIT
IMAGE="system-images;android-34;google_apis;x86_64"
fresh=0
start() { # name, port
  # Keep the same phones between runs. A new one spends minutes setting itself up, and that gets in the way of the test.
  if [ ! -d "$ANDROID_AVD_HOME/$1.avd" ]; then fresh=1; echo no | "$AVD" create avd -n "$1" --package "$IMAGE" --device pixel_6 >/dev/null; fi
  rm -rf "$ANDROID_AVD_HOME/$1.avd/snapshots/default_boot" # gigabytes of saved memory that this test never uses
  "$ANDROID_HOME/emulator/emulator" -avd "$1" -port "$2" -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 2048 -cores 2 >"shots/$1.log" 2>&1 &
}
mkdir -p shots
start first 5554; start second 5556
for d in emulator-5554 emulator-5556; do
  timeout 300 adb -s $d wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done'
  # Undo what the last run left behind.
  adb -s $d shell svc wifi enable
  adb -s $d uninstall app.blotties.game >/dev/null 2>&1 || true
  adb -s $d logcat -b events -c || true
done
if [ $fresh = 1 ]; then echo "New phones: letting them finish setting up"; sleep 120; fi
bash scripts/android-test.sh
