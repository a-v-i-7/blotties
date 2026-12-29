#!/usr/bin/env bash
# Installs the APK on two emulators, each behind its own network, and has one join the other's room.
set -euo pipefail
mkdir -p shots
A=emulator-5554 B=emulator-5556 PKG=app.blotties.game

if ! adb devices | grep -q "^$B"; then
  echo no | "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd --force -n second --package "system-images;android-34;google_apis;x86_64" --device pixel_6 >/dev/null
  "$ANDROID_HOME/emulator/emulator" -avd second -port 5556 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 2048 -cores 2 >/dev/null 2>&1 &
fi
timeout 300 adb -s $B wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
for d in $A $B; do
  for s in window_animation_scale transition_animation_scale animator_duration_scale; do adb -s $d shell settings put global $s 0; done
  # Two phones on one small machine are slow. Don't let "Pixel Launcher isn't responding" pop up over the game.
  adb -s $d shell settings put global hide_error_dialogs 1
  adb -s $d shell am wait-for-broadcast-idle >/dev/null 2>&1 || true
done

# The timer moves during a turn, so the first screen can be missed. Any of these proves the game reached the second phone.
PLAYING='is choosing a word|Type your guess|The word was|Your turn to draw|Pick a word to draw'
snap() { adb -s "$1" exec-out screencap -p > "shots/android-$2.png"; }
# Reading the screen fails while something on it keeps moving, so never fall back to an old copy.
dump() { adb -s "$1" shell 'rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml 2>/dev/null' || true; }
crashed() { adb -s "$1" logcat -b crash -d | grep -A25 "$PKG" || true; }
wait_for() { # device, pattern
  for _ in $(seq 1 45); do ui=$(dump "$1"); if grep -qE "$2" <<<"$ui"; then return 0; fi
    # Only ever dismiss this for other apps: if Blotties itself hangs, the test should fail.
    if grep -q "isn&apos;t responding\|isn't responding" <<<"$ui" && ! grep -q "Blotties isn" <<<"$ui"; then tap "$1" 'text="Wait"'; fi
    sleep 1; done
  echo "Crash log:"; crashed "$1" | head -60; echo "In front:"; adb -s "$1" shell dumpsys activity activities | grep -m3 -E "ResumedActivity" || true
  echo "What opened and closed:"; adb -s "$1" logcat -b events -d | grep -E "wm_(create|set_resumed|pause|destroy|finish|task_to|new_intent)|am_(proc_died|crash|anr)" | grep -E "$PKG|launcher" | tail -20 | cut -c1-200 || true
  echo "FAIL: $1 never showed: $2"; echo "It showed:"; grep -oE 'text="[^"]+"' <<<"$ui" | head -40
  snap $A fail-a; snap $B fail-b; return 1
}
tap() { # device, attribute pattern; uses the last dump
  local a b c d
  read -r a b c d < <(grep -oE "$2[^>]*bounds=\"[^\"]*\"" <<<"$ui" | head -1 | grep -oE '\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]' | tr -c '0-9\n' ' ' | xargs)
  adb -s "$1" shell input tap $(((a + c) / 2)) $(((b + d) / 2))
}

# A slow phone sometimes misses a tap while its keyboard is moving. The code only stays in the box if the game never started joining,
# so tapping again can't hide a failed connection.
press_join() {
  for n in 1 2 3; do
    wait_for $B 'text="Join"'; tap $B 'text="Join"'; sleep 4
    ui=$(dump $B); grep -q "text=\"$code\"" <<<"$ui" && grep -q 'text="Join"' <<<"$ui" || return 0
    echo "The phone missed tap $n on Join"
  done
}

for d in $A $B; do
  adb -s $d install -r Blotties-Android.apk
  adb -s $d logcat -b crash -c || true
done

front() { adb -s "$1" shell dumpsys activity activities | grep -m1 ResumedActivity || true; }
# A freshly booted phone puts its home screen back on top while it settles. Let that finish on both before opening the game.
for d in $A $B; do
  adb -s $d shell input keyevent KEYCODE_HOME
  for _ in $(seq 1 40); do front $d | grep -qi launcher && break; sleep 2; done
done
sleep 20
open_game() {
for d in $A $B; do
  steady=0
  for _ in $(seq 1 24); do
    if front $d | grep -q "$PKG"; then steady=$((steady + 1)); [ $steady -ge 4 ] && break
    else
      steady=0; echo "$d: opening the game (in front: $(front $d | grep -oE '[a-zA-Z0-9_.]+/[a-zA-Z0-9_.]+' | head -1); game process: $(adb -s $d shell pidof $PKG || echo none))"
      adb -s $d shell am start -W -n $PKG/.MainActivity | grep -E "Status|TotalTime" || true
    fi
    [ -z "$(crashed $d)" ] || { echo "FAIL: the app crashed on $d"; crashed $d; exit 1; }
    sleep 3
  done
  [ $steady -ge 4 ] || { echo "FAIL: the game never stayed open on $d"; exit 1; }
done
}
open_game
wait_for $A 'text="Create a private room"'; snap $A home
tap $A 'text="Create a private room"'
wait_for $A 'text="[^"]*needs 1 more player"'; snap $A lobby
code=$(grep -oE 'text="[A-HJ-NP-Z2-9]{6}"' <<<"$ui" | head -1 | cut -d'"' -f2)
echo "Room $code"
nearby() { adb -s "$1" shell dumpsys wifi | grep -c "blotties-nearby" || true; }
[ "$(nearby $A)" -gt 0 ] || { echo "FAIL: the host isn't listening for phones on the same Wi-Fi"; adb -s $A shell dumpsys wifi | grep -i -A4 multicast | head -40; exit 1; }

wait_for $B 'resource-id="code"'
tap $B 'resource-id="code"'; sleep 1
adb -s $B shell input text "$code"; sleep 1
press_join
wait_for $B 'text="Waiting for [^"]* to start'; snap $B joined
echo "The second phone joined"
wait_for $B 'text="Leave"'
held() { adb -s "$1" shell dumpsys wifi | sed -n '/Multicast Locks held/,/^ *$/p' | grep -c "blotties-nearby" || true; }
echo "Listening for nearby phones: host $(held $A), joined player $(held $B)"
[ "$(held $A)" -gt 0 ] && [ "$(held $B)" -eq 0 ] || { echo "FAIL: only the host should still be listening"; for d in $A $B; do echo "== $d"; adb -s $d shell dumpsys wifi | grep -i -A6 "multicast" | head -40; done; exit 1; }
# Say which route was used, so a passing test never hides what it covered.
wait_for $B 'text="Settings"'; tap $B 'text="Settings"'
wait_for $B 'text="Connected [^"]*"'; echo "Route: $(grep -oE 'text="Connected [^"]*"' <<<"$ui" | head -1)"
adb -s $B shell input keyevent KEYCODE_BACK
wait_for $B 'text="Waiting for [^"]* to start'
wait_for $A 'text="Start Draw and Guess"'

# Sharing a code means leaving the app for a while.
adb -s $A shell input keyevent KEYCODE_HOME; sleep 20
adb -s $A shell am start -n $PKG/.MainActivity >/dev/null
wait_for $A 'text="Start Draw and Guess"'; tap $A 'text="Start Draw and Guess"'
wait_for $A 'Pick a word to draw'; snap $A choose
wait_for $B "$PLAYING"; snap $B wait
echo "PASS: two Android devices joined and started a game, even after the host left the app for 20 seconds"

# ---- Again, with every direct route blocked, as on many mobile networks. Only the relay can work now. ----
for d in $A $B; do
  adb -s $d shell am force-stop $PKG
  # The phone's debug service restarts here, so the first try can be cut off.
  for _ in 1 2 3 4 5 6; do
    adb -s $d root >/dev/null 2>&1 || true; sleep 3; timeout 30 adb -s $d wait-for-device || true
    [ "$(adb -s $d shell id -u 2>/dev/null | tr -d '\r')" = 0 ] && break
  done
  [ "$(adb -s $d shell id -u | tr -d '\r')" = 0 ] || { echo "FAIL: could not block direct routes on $d"; exit 1; }
  for t in iptables ip6tables; do adb -s $d shell "$t -I OUTPUT -p udp ! --dport 53 -j DROP"; done
done
open_game
wait_for $B 'text="Settings"'; tap $B 'text="Settings"'
wait_for $B 'text="Check my connection"'; tap $B 'text="Check my connection"'
wait_for $B 'Backup relay 2'; snap $B check
echo "Connection check with direct routes blocked:"; grep -oE 'text="(Finding rooms|Direct connections|Backup relay|working|blocked|You can|This network|Good host|Better to join)[^"]*"' <<<"$ui" || true
adb -s $B shell input keyevent KEYCODE_BACK

wait_for $A 'text="Create a private room"'; tap $A 'text="Create a private room"'
wait_for $A 'text="[^"]*needs 1 more player"'
code=$(grep -oE 'text="[A-HJ-NP-Z2-9]{6}"' <<<"$ui" | head -1 | cut -d'"' -f2)
echo "Relay room $code"
# The host leaves to share the code and moves from Wi-Fi to mobile data, so its old connections die.
sleep 5
adb -s $A shell input keyevent KEYCODE_HOME; sleep 5
adb -s $A shell svc wifi disable; sleep 15
adb -s $A shell am start -n $PKG/.MainActivity >/dev/null 2>&1; sleep 8
echo "Host network now: $(adb -s $A shell ip route get 1.1.1.1 | head -1)"

wait_for $B 'resource-id="code"'; tap $B 'resource-id="code"'; sleep 1
adb -s $B shell input text "$code"; sleep 1
press_join
wait_for $B 'text="Waiting for [^"]* to start'; snap $B relay-joined
wait_for $B 'text="Settings"'; tap $B 'text="Settings"'
wait_for $B 'text="Connected to the host through the encrypted relay'
adb -s $B shell input keyevent KEYCODE_BACK
wait_for $A 'text="Start Draw and Guess"'; tap $A 'text="Start Draw and Guess"'
wait_for $A 'Pick a word to draw'; wait_for $B "$PLAYING"; snap $B relay-game
echo "PASS: with direct routes blocked, the second phone joined through the relay after the host changed network"
