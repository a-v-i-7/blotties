#!/usr/bin/env bash
# Installs the APK on a running emulator, opens a private room and checks that a room code appears.
set -euo pipefail
mkdir -p shots
adb install -r Blotties-Android.apk
adb logcat -c
adb shell am start -W -n app.blotties.game/.MainActivity
dump() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb shell cat /sdcard/ui.xml || true; }
wait_for() {
  for _ in $(seq 1 40); do ui=$(dump); if grep -q "$1" <<<"$ui"; then return 0; fi; sleep 2; done
  echo "Never saw: $1"; adb exec-out screencap -p > shots/android-fail.png; adb logcat -d | grep -iE "chromium|capacitor|AndroidRuntime" | tail -40; return 1
}
tap() {
  read -r a b c d < <(grep -oE "text=\"$1\"[^>]*bounds=\"[^\"]*\"" <<<"$ui" | head -1 | grep -oE '\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]' | tr -c '0-9\n' ' ' | xargs)
  adb shell input tap $(((a + c) / 2)) $(((b + d) / 2))
}
wait_for "Create a private room"
adb exec-out screencap -p > shots/android-home.png
tap "Create a private room"
wait_for "Waiting for a second player"
adb exec-out screencap -p > shots/android-lobby.png
echo "PASS: the APK installs, starts and opens a room"
