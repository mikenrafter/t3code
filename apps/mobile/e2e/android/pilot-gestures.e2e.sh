#!/usr/bin/env bash
set -Eeuo pipefail

usage() {
  echo "Usage: $0 APK SERVER_ENTRY EVIDENCE_DIR [emulator-PORT]" >&2
  echo "Runs on a disposable, booted Android phone emulator. Clears the Dev app's data." >&2
  echo "Requires adb, Node, Python 3, curl and a built T3 server entry point." >&2
  exit 2
}

(( $# >= 3 && $# <= 4 )) || usage
apk=$(realpath "$1")
server=$(realpath "$2")
mkdir -p "$3"
evidence=$(realpath "$3")
serial=${4:-emulator-5554}
[[ $serial =~ ^emulator-[0-9]+$ && -r $apk && -r $server ]] || usage
ADB=(adb -s "$serial")
device() { "${ADB[@]}" "$@"; }
package=com.t3tools.t3code.dev
fixture_script=$(dirname "$(realpath "$0")")/pilot-gestures-fixture.py
scratch=$(mktemp -d)
base=$scratch/t3
mkdir -p "$base/userdata"
server_log=$scratch/server.log
step=setup
app_pid=
server_pid=
recording_pid=
recording_job=
tree=$evidence/window.xml
remote_tree=/sdcard/t3-pilot-window.xml
remote_video=/sdcard/t3-pilot-gestures.mp4
errors='FATAL|AndroidRuntime|TypeError|ReanimatedError'

stop_server() {
  if [[ -n $server_pid ]]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
    server_pid=
  fi
}

stop_recording() {
  if [[ -n $recording_pid ]]; then
    device shell kill -2 "$recording_pid" >/dev/null 2>&1 || true
    wait "$recording_job" 2>/dev/null || true
    device pull "$remote_video" "$evidence/b-e.mp4" >/dev/null || true
    device shell rm -f "$remote_video" >/dev/null 2>&1 || true
    recording_pid=
  fi
}

save_log() {
  device logcat -d -v threadtime > "$evidence/$step.logcat"
  {
    if [[ -n $app_pid ]]; then
      device logcat -d --pid="$app_pid" -v threadtime
    fi
    device logcat -d -b crash -v threadtime
  } | grep -E "$errors" > "$evidence/$step.errors.log" || true
}

finish() {
  local status=$?
  trap - EXIT
  set +e
  if (( status != 0 )); then
    save_log
    device exec-out screencap -p > "$evidence/$step-failure.png"
    echo "FAIL $step. Evidence in $evidence" >&2
    cat "$evidence/$step.errors.log" >&2
  fi
  stop_recording
  stop_server
  device shell rm -f "$remote_tree" >/dev/null 2>&1
  rm -r "$scratch"
  exit "$status"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

die() { echo "$step: $*" >&2; exit 1; }
snap() { device exec-out screencap -p > "$evidence/$1.png"; }

dump() {
  # A running turn animates continuously, so uiautomator may report no idle state; retry until a tree is written.
  local try
  for ((try=0; try<8; try++)); do
    device shell "rm -f '$remote_tree'; uiautomator dump '$remote_tree'" > "$scratch/dump.out" 2>&1 || true
    device exec-out cat "$remote_tree" > "$tree"
    grep -q "^<?xml" "$tree" && return 0
  done
  cp "$scratch/dump.out" "$evidence/dump-failure.txt"
  return 1
}

# Read names and bounds from UIAutomator. React Native exposes either text or content-desc.
ui() {
  python3 - "$tree" "$@" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

file, mode, pattern = sys.argv[1:4]
nodes = list(ET.parse(file).iter("node"))
if mode == "scrub-target":
    for parent in nodes:
        for label, message in zip(parent, list(parent)[1:]):
            text = message.get("text", "")
            if label.get("text") == "You" and re.fullmatch(r"Check-in \d{2}", text):
                print(text)
                sys.exit(0)
    sys.exit(1)
for node in reversed(nodes) if mode == "button" else nodes:
    if mode == "button" and (node.get("class") != "android.widget.Button" or node.get("enabled") != "true"):
        continue
    if mode in ("checked", "switch") and node.get("checkable") != "true":
        continue
    if not any(re.search(pattern, node.get(key, "")) for key in ("text", "content-desc", "resource-id")):
        continue
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds", "")))
    if x2 <= x1 or y2 <= y1:
        continue
    if mode in ("bounds", "button", "switch"):
        print((x1 + x2) // 2, (y1 + y2) // 2)
    elif mode == "checked":
        print(node.get("checked", ""))
    sys.exit(0)
sys.exit(1)
PY
}

wait_ui() {
  local pattern=$1 attempts=${2:-6}
  for ((attempt=0; attempt<attempts; attempt++)); do
    if dump && ui has "$pattern"; then return; fi
    sleep 0.15
  done
  die "missing UI element matching $pattern"
}

tap_match() {
  local point x y
  point=$(ui "${2:-bounds}" "$1") || die "cannot tap $1"
  read -r x y <<< "$point"
  device shell input tap "$x" "$y"
}

wait_keyboard() {
  local shown=$1
  for ((attempt=0; attempt<30; attempt++)); do
    if device shell dumpsys input_method | grep -E "mInputShown=$shown" > "$evidence/$step-ime.txt"; then return; fi
    sleep 0.15
  done
  die "expected keyboard shown=$shown"
}

start_step() {
  step=$1
  echo "RUN $step"
  app_pid=$(device shell pidof -s "$package" | tr -d '\r')
  device logcat -c
}

verify_log() {
  save_log
  [[ ! -s $evidence/$step.errors.log ]] || die "runtime error in logcat"
}

end_step() {
  verify_log
  cp "$tree" "$evidence/$step.xml"
  snap "$step"
  echo "PASS $step"
}

port=$(python3 - <<'PY'
import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])
PY
)

start_server() {
  node "$server" serve --host 127.0.0.1 --port "$port" --base-dir "$base" > "$server_log" 2>&1 &
  server_pid=$!
  for ((attempt=0; attempt<100; attempt++)); do
    kill -0 "$server_pid" 2>/dev/null || die "fixture server exited during startup"
    if grep -q '^Pairing URL: ' "$server_log" && curl -fsS "http://127.0.0.1:$port/.well-known/t3/environment" >/dev/null; then return; fi
    sleep 0.2
  done
  die "fixture server did not become ready"
}

settings() {
  printf '{"questionInboxEnabled":%s,"sidebarAutoSettleAfterDays":null}\n' "$1" > "$base/userdata/settings.json"
}

pair_app() {
  device shell pm clear "$package" >/dev/null
  device shell monkey -p "$package" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  wait_ui '^Add environment$'
  tap_match '^Add environment$' button
  wait_ui '^192[.]168[.]1[.]100:3773$'
  tap_match '^192[.]168[.]1[.]100:3773$'
  device shell input text "10.0.2.2:$port"
  wait_ui '^Pairing code$'
  tap_match '^Pairing code$'
  local pairing_code
  pairing_code=$(sed -n 's/^Token: //p' "$server_log" | tail -1)
  [[ $pairing_code =~ ^[A-Z0-9]+$ ]] || die "fixture server provided no pairing code"
  device shell input text "$pairing_code"
  device shell input keyevent KEYCODE_BACK
  dump
  tap_match '^Add environment$' button
  wait_ui '^Chats$'
  tap_match '^Chats$'
  wait_ui 'Pilot Alpha' 15
}

enable_gestures() {
  wait_ui '^Settings$'
  tap_match '^Settings$'
  for ((attempt=0; attempt<5; attempt++)); do
    dump
    if ui has '^Labs$'; then break; fi
    device shell input swipe "$center_x" "$scroll_bottom" "$center_x" "$scroll_top" 350
  done
  tap_match '^Labs$'
  for ((attempt=0; attempt<6; attempt++)); do
    dump
    if ui has '^Composer gestures(,|$)'; then break; fi
    device shell input swipe "$center_x" "$scroll_bottom" "$center_x" "$scroll_top" 350
  done
  local pattern='^Composer gestures(,|$)'
  [[ $(ui checked "$pattern") == false ]] || die "Composer gestures should start disabled"
  tap_match "$pattern" switch
  wait_ui "$pattern"
  [[ $(ui checked "$pattern") == true ]] || die "Composer gestures did not enable"
  device shell input keyevent KEYCODE_BACK
  wait_ui '^Chats$'
  tap_match '^Chats$'
}

read -r width height < <(device shell wm size | tail -1 | awk -F '[: x]+' '{print $(NF-1),$NF}')
center_x=$((width / 2))
scroll_top=$((height / 4))
scroll_bottom=$((height * 3 / 4))
distance=$((width * 23 / 100))
composer='^Ask anything$'
alpha='^Pilot Alpha$'
bravo='^Pilot Bravo$'
charlie='^Pilot Charlie$'

open_thread() {
  local row="^${1#^}"
  row="${row%\$}(,|$)"
  wait_ui "$row"
  tap_match "$row"
  wait_ui "$composer"
  ui has "$1" || die "opened a different thread than $1"
}

composer_point() {
  local point
  point=$(ui bounds "$composer") || die "composer missing"
  read -r composer_x composer_y <<< "$point"
}

held_drag() {
  local x=$1 y=$2 dx=$3 dy=$4 pause=$5
  local x1=$((x + dx / 3)) y1=$((y + dy / 3))
  local x2=$((x + dx * 2 / 3)) y2=$((y + dy * 2 / 3))
  local end_x=$((x + dx)) end_y=$((y + dy))
  device shell "input motionevent DOWN $x $y && sleep 0.25 &&
    input motionevent MOVE $x1 $y1 && sleep $pause &&
    input motionevent MOVE $x2 $y2 && sleep $pause &&
    input motionevent MOVE $end_x $end_y"
}

release_drag() { device shell input motionevent UP "$1" "$2"; }

start_recording() {
  device shell "echo \$\$; exec screenrecord --time-limit 60 '$remote_video'" > "$scratch/screenrecord.log" 2>&1 &
  recording_job=$!
  for ((attempt=0; attempt<20; attempt++)); do
    recording_pid=$(head -1 "$scratch/screenrecord.log" | tr -d '\r\n')
    if [[ $recording_pid =~ ^[0-9]+$ ]]; then return; fi
    sleep 0.1
  done
  recording_pid=
  die "screenrecord did not return a device PID"
}

device shell getprop ro.kernel.qemu | grep -q '^1'
device install -r "$apk"
if [[ ${T3_ANDROID_PILOT_PANELS:-} == panels ]]; then
  # WHY: A running thread animates, and uiautomator then reports no idle state.
  for scale in window_animation_scale transition_animation_scale animator_duration_scale; do
    device shell settings put global "$scale" 0
  done
fi
settings true
start_server
stop_server
python3 "$fixture_script" "$base" "${T3_ANDROID_PILOT_PANELS:-}"
start_server
if [[ ${T3_ANDROID_PILOT_PANELS:-} == panels ]]; then
  python3 "$fixture_script" "$base" working-run
fi
pair_app
wait_ui '^Needs you [(]3[)]$'
if [[ ${T3_ANDROID_PILOT_PANELS:-} == panels || ${T3_ANDROID_PILOT_PANELS:-} == derived-panels ]]; then
  source "$(dirname "$(realpath "$0")")/thread-panels.e2e.sh"
  exit 0
fi
enable_gestures
open_thread "$alpha"
wait_ui 'Rehearsal 30'

start_step a
composer_point
device shell input tap "$composer_x" "$composer_y"
wait_keyboard true
wait_ui "$composer"
end_step
device shell input keyevent KEYCODE_BACK
wait_keyboard false
wait_ui '^Back(,|$)'
tap_match '^Back(,|$)'
open_thread "$alpha"

start_recording
start_step b
composer_point
scrub_distance=$((height / 8))
held_drag "$composer_x" "$composer_y" 0 "-$scrub_distance" 0.16
snap b-held
wait_ui '^You$'
scrub_target=$(ui scrub-target '') || die "scrub preview did not identify a check-in"
cp "$tree" "$evidence/b-held.xml"
release_drag "$composer_x" "$((composer_y - scrub_distance))"
verify_log
wait_ui "^$scrub_target$"
wait_keyboard false
if ui has '^You$'; then die "scrub preview stayed open after release"; fi
read -r _ scrub_y <<< "$(ui bounds "^$scrub_target$")"
(( scrub_y > height / 8 && scrub_y < height / 2 )) || die "selected check-in did not jump into the feed"
end_step

switch_held() {
  local dx=$1 target=$2 evidence_name=$3
  composer_point
  held_drag "$composer_x" "$composer_y" "$dx" 0 0.09
  release_drag "$((composer_x + dx))" "$composer_y"
  sleep 0.25
  verify_log
  wait_ui "$target"
  snap "$evidence_name"
}

start_step c
switch_held "-$distance" "$bravo" c-forward
switch_held "$distance" "$alpha" c-back
switch_held "$distance" "$charlie" c-at-last
switch_held "-$distance" "$alpha" c-wrapped
end_step

start_step d
composer_point
# Cross at least two thresholds after the hold so this exercises the fast release cap.
fast_dx=$((composer_x - width / 40))
fast_end=$((composer_x - fast_dx))
fast_mid=$((composer_x - fast_dx / 2))
device shell "start=\$(date +%s%3N)
  input motionevent DOWN $composer_x $composer_y && sleep 0.21 &&
  input motionevent MOVE $fast_mid $composer_y &&
  input motionevent MOVE $fast_end $composer_y &&
  input motionevent UP $fast_end $composer_y || exit 1
  echo \"\$start \$(date +%s%3N)\"" > "$evidence/d-timing-ms.txt"
read -r d_down d_up < "$evidence/d-timing-ms.txt"
duration=$((d_up - d_down))
(( duration < 500 )) || die "fast drag took $duration ms"
sleep 0.25
verify_log
wait_ui "$bravo" 1
end_step

start_step e
composer_point
# Prime the plain drag with a scrub so UIAutomator's idle wait in d cannot consume the window.
prime_y=$((composer_y - height / 12))
held_drag "$composer_x" "$composer_y" 0 "$((prime_y - composer_y))" 0.06
device shell "input motionevent UP $composer_x $prime_y && date +%s%3N &&
  sleep 0.25 && date +%s%3N &&
  input swipe $composer_x $composer_y $((composer_x + distance)) $composer_y 260" > "$evidence/e-timing-ms.txt"
read -r prime_up e_down < <(tr '\n' ' ' < "$evidence/e-timing-ms.txt"; echo)
(( e_down - prime_up < 4000 )) || die "plain drag started after the four-second window"
sleep 0.25
verify_log
wait_ui "$alpha"
end_step
stop_recording
[[ -s $evidence/b-e.mp4 ]] || die "screen recording was not captured"

# Gestures above visit every thread. Reset the disposable client to exercise unread counts.
step=setup-inbox
stop_server
start_server
pair_app
enable_gestures
open_thread "$alpha"

start_step f
composer_point
device shell input tap "$composer_x" "$composer_y"
wait_keyboard true
dump
if ui has 'unanswered question'; then die "legacy composer question indicator is visible"; fi
wait_ui '^thread-status-bar$'
tap_match '^thread-status-bar$'
wait_ui '^Questions$'
snap f-sheet
wait_ui 'Approve Pilot Alpha[?]'
tap_match 'Approve Pilot Alpha[?]' button
wait_ui '^Approve Pilot Alpha[?]$'
if ui has '^Questions$|^1 unanswered'; then
  die "question did not jump into view and dismiss the sheet"
fi
end_step

start_step g
wait_ui '^Back, 2 new questions in other threads$'
snap g-before
tap_match '^Back, 2 new questions in other threads$'
open_thread "$bravo"
wait_ui '^Back, 1 new question in another thread$'
end_step

# Use fresh client preferences and turn off the server-side lab before reconnecting.
step=setup-labs-off
stop_server
# Legacy pending input replaces Alpha's composer with the answer form when the inbox is off.
python3 "$fixture_script" "$base" clear-alpha-question
settings false
start_server
pair_app
open_thread "$alpha"

start_step h
if ui has '^Back, .*new question|unanswered'; then die "question inbox is visible with Labs off"; fi
composer_point
device shell input tap "$composer_x" "$composer_y"
wait_keyboard true
device shell input text "native%sselection"
wait_ui '^native selection$'
local_point=$(ui bounds '^native selection$')
read -r selection_x selection_y <<< "$local_point"
selection_x=$((selection_x - width / 5))
device shell input swipe "$selection_x" "$selection_y" "$selection_x" "$selection_y" 750
# UIAutomator omits the floating editor toolbar on Android. Check the IME selection range.
selected=false
for ((attempt=0; attempt<20; attempt++)); do
  if device shell dumpsys input_method | grep -E 'mCursorSelStart=0 mCursorSelEnd=6( |$)' > "$evidence/h-selection.txt"; then
    selected=true
    break
  fi
  sleep 0.1
done
[[ $selected == true ]] || die "long press did not select the word native"
snap h-selection
device shell input keyevent KEYCODE_BACK
if ! device shell dumpsys input_method | grep -F 'mInputShown=false' >/dev/null; then
  device shell input keyevent KEYCODE_BACK
fi
wait_keyboard false
wait_ui 'Rehearsal 30'
device shell input swipe "$center_x" "$scroll_top" "$center_x" "$scroll_bottom" 500
wait_ui 'Rehearsal|Check-in'
if ui has 'Rehearsal 30'; then die "ordinary feed scroll did not leave the newest rehearsal"; fi
end_step
echo "PASS all eight pilot gesture and question inbox checks"
