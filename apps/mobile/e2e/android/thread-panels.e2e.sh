# Run via T3_ANDROID_PILOT_PANELS=panels ./pilot-gestures.e2e.sh APK SERVER EVIDENCE.
# The derived-panels mode also runs against a pre-panels server.

show_labs() {
  wait_ui '^Settings$'
  tap_match '^Settings$'
  for ((attempt=0; attempt<6; attempt++)); do
    dump
    if ui has '^Labs$'; then break; fi
    device shell input swipe "$center_x" "$scroll_bottom" "$center_x" "$scroll_top" 300
  done
  tap_match '^Labs$'
  for ((attempt=0; attempt<6; attempt++)); do
    dump
    if ui has '^Panels on inbox rows(,|$)'; then break; fi
    device shell input swipe "$center_x" "$scroll_bottom" "$center_x" "$scroll_top" 300
  done
  wait_ui '^Panels on inbox rows(,|$)'
}

open_status() {
  wait_ui '^thread-status-bar$'
  tap_match '^thread-status-bar$'
  wait_ui '^Questions$'
}

close_status() {
  wait_ui '^Navigate up$'
  tap_match '^Navigate up$' button
  wait_ui '^thread-status-bar$'
}

# WHY: The lab starts disabled and switches only the thread row's queue/progress slot.
# catches: replacing the row before opt-in, missing the shell summary or duplicating questions.
start_step inbox-off
dump
if ! ui has '3 of 6 tasks done' && ui has '^[0-9]+ working threads?$'; then
  tap_match '^[0-9]+ working threads?$' button
fi
wait_ui '3 of 6 tasks done'
if ui has 'Fresh APK'; then die "written panel leaked into the inbox with the lab off"; fi
end_step

start_step inbox-on
show_labs
switch='^Panels on inbox rows(,|$)'
[[ $(ui checked "$switch") == false ]] || die "Panels on inbox rows should start disabled"
tap_match "$switch" switch
wait_ui "$switch"
[[ $(ui checked "$switch") == true ]] || die "Panels on inbox rows did not enable"
device shell input keyevent KEYCODE_BACK
wait_ui '^Chats$'
tap_match '^Chats$'
wait_ui '☑ 3/6'
if [[ $T3_ANDROID_PILOT_PANELS == panels ]]; then wait_ui 'Fresh APK'; fi
if ui has '3 of 6 tasks done'; then die "work queue progress still shows with the lab enabled"; fi
wait_ui '^Needs you [(]3[)]$'
end_step

# WHY: The header hosts the status control and question taps still jump into the feed.
# catches: leaving the old indicator, or opening a separate question flow instead of jumping.
start_step bar
open_thread "$alpha"
wait_ui '^thread-status-bar$'
wait_ui '^Back, 2 new questions in other threads$'
end_step

start_step sheet
open_status
wait_ui 'Approve Pilot Alpha[?]'
if ui has '[(]paused[)]'; then die "the working run was cancelled, so the sheet shows the idle state"; fi
end_step

# WHY: The review card sits below the fold, and the working-state pair needs it undimmed.
# catches: a review card that only renders on a stopped thread.
start_step review-card
for ((attempt=0; attempt<6; attempt++)); do
  dump
  if ui has '^Full view: Review$'; then break; fi
  device shell input swipe "$center_x" "$((height * 9 / 10))" "$center_x" "$((height / 3))" 400
done
wait_ui '^Full view: Review$'
end_step
for ((attempt=0; attempt<6; attempt++)); do
  dump
  if ui has '^Full view: Questions$'; then break; fi
  device shell input swipe "$center_x" "$((height / 3))" "$center_x" "$((height * 9 / 10))" 400
done

if [[ $T3_ANDROID_PILOT_PANELS == panels ]]; then
  # WHY: A running thread animates, which makes UI dumps flaky. Startup recovery cancels the run,
  # so the remaining steps compare against the idle state.
  step=setup-idle
  stop_server
  start_server
  pair_app
  open_thread "$alpha"
  open_status
fi

start_step questions
tap_match '^Full view: Questions$' button
wait_ui '^Built-in view$'
end_step
tap_match '^Close$' button
wait_ui '^Questions$'

start_step question-jump
tap_match 'Approve Pilot Alpha[?]' button
wait_ui '^Approve Pilot Alpha[?]$'
if ui has '^Questions$|unanswered question'; then die "question jump left its sheet or legacy indicator"; fi
end_step

if [[ $T3_ANDROID_PILOT_PANELS == panels ]]; then
  # WHY: Opening a tool panel loads the live signed route and runs its fixture script.
  # catches: placeholder HTML, no JavaScript execution, or navigation outside the granted route.
  for entry in 'estimate|APK estimate|APK for thread panels' 'waiting|Running now|Session hold' 'review|Review|Review ledger'; do
    IFS='|' read -r key title heading <<< "$entry"
    start_step "$key"
    if [[ $key == estimate ]]; then open_status; fi
    for ((attempt=0; attempt<6; attempt++)); do
      dump
      if ui has "^Full view: $title$"; then break; fi
      device shell input swipe "$center_x" "$((height * 9 / 10))" "$center_x" "$((height / 2))" 400
    done
    tap_match "^Full view: $title$" button
    wait_ui "^$heading$"
    tap_match 'Leave this panel'
    wait_ui "^$heading$"
    end_step
    tap_match '^Close$' button
    wait_ui '^Navigate up$'
  done
  close_status
fi

start_step queue
open_status
wait_ui '^Full view: Work queue$'
tap_match '^Full view: Work queue$' button
wait_ui '^Built-in view$'
wait_ui '^Review round 2$'
end_step

tap_match '^Close$' button
close_status

if [[ $T3_ANDROID_PILOT_PANELS == panels ]]; then
  # WHY: A stopped thread keeps its dimensions and reports the stored idle age.
  # catches: stale waiting short form or showing a running estimate on an idle thread.
  start_step idle-bar
  wait_ui '^Back(,|$)'
  tap_match '^Back(,|$)'
  open_thread "$bravo"
  wait_ui '[(]paused[)]'
  wait_ui 'Idle · [0-9]+m ago'
  end_step

  start_step idle-sheet
  open_status
  wait_ui '^APK estimate$'
  end_step
  close_status

  # WHY: The owner's only written-panel mutation comes from its long-press menu.
  # catches: removing a derived card, removing before confirmation, or stale server state after removal.
  start_step remove
  open_status
  wait_ui '^thread-panel-estimate$'
  read -r card_x card_y <<< "$(ui bounds '^thread-panel-estimate$')"
  device shell input swipe "$card_x" "$card_y" "$card_x" "$card_y" 750
  wait_ui '^Remove$'
  tap_match '^Remove$' button
  wait_ui '^Running now$'
  if ui has '^thread-panel-estimate$'; then die "removed panel is still visible"; fi
  end_step
fi

echo "PASS thread panels on Android"
