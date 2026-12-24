#!/usr/bin/env bash
# Four devices, three rounds, mixed connections: two virtual phones and two browsers on this computer. Usage: npm run android:four
# Run "npm run android:test" once first: it creates the two phones. Needs about 5 GB of free memory.
set -euo pipefail
cd "$(dirname "$0")/.."
TOOLS="$HOME/AndroidTools"
if [ -d "$TOOLS/sdk" ]; then
  export JAVA_HOME="${JAVA_HOME:-$TOOLS/jdk-21}" ANDROID_HOME="${ANDROID_HOME:-$TOOLS/sdk}" GRADLE_USER_HOME="${GRADLE_USER_HOME:-$TOOLS/gradle}"
fi
export ANDROID_USER_HOME="${ANDROID_USER_HOME:-$TOOLS/user}"
if command -v cygpath >/dev/null; then
  for v in JAVA_HOME ANDROID_HOME ANDROID_USER_HOME GRADLE_USER_HOME; do [ -z "${!v:-}" ] || export "$v=$(cygpath -m "${!v}")"; done
  P="$(cygpath -u "$ANDROID_HOME")"
else P="$ANDROID_HOME"; fi
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME" ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd" PATH="$P/platform-tools:$PATH"
for n in first second; do [ -d "$ANDROID_AVD_HOME/$n.avd" ] || { echo "Run npm run android:test first: it creates the virtual phones."; exit 1; }; done

npm run android:sync
# The test version can be controlled from this computer. The published one can't.
(cd android && ./gradlew assembleDebug --no-daemon -q)
export MSYS_NO_PATHCONV=1
trap 'for d in emulator-5554 emulator-5556; do adb -s $d emu kill >/dev/null 2>&1 || true; done' EXIT
mkdir -p shots
for x in "first 5554" "second 5556"; do
  set -- $x
  "$ANDROID_HOME/emulator/emulator" -avd "$1" -port "$2" -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 2048 -cores 2 >"shots/$1.log" 2>&1 &
done
for d in emulator-5554 emulator-5556; do
  timeout 300 adb -s $d wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done'
  adb -s $d shell svc wifi enable
  adb -s $d uninstall app.blotties.game >/dev/null 2>&1 || true
  adb -s $d install android/app/build/outputs/apk/debug/app-debug.apk
done
# The second phone gets a poor mobile network: slow, uneven, and losing 3 in 100 packets. The test also blocks its direct connections.
D=emulator-5556
for _ in 1 2 3 4 5 6; do
  adb -s $D root >/dev/null 2>&1 || true; sleep 3; timeout 30 adb -s $D wait-for-device || true
  [ "$(adb -s $D shell id -u 2>/dev/null | tr -d '\r')" = 0 ] && break
done
for _ in $(seq 1 30); do adb -s $D shell 'ip route get 1.1.1.1' >/dev/null 2>&1 && break; sleep 2; done
sleep 5
adb -s $D shell 'for I in wlan0 eth0; do tc qdisc replace dev $I root netem delay 70ms 40ms loss 3%; done; tc qdisc show dev wlan0' | grep netem || { echo "FAIL: could not slow the second phone's network"; exit 1; }
node scripts/four-test.mjs
