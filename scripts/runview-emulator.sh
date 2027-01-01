#!/usr/bin/env bash
set -uo pipefail
mkdir -p evidence
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb logcat -c || true
adb logcat -v time > evidence/logcat.txt &
LOG=$!
( for i in $(seq 1 12); do sleep 15; timeout 20 adb exec-out screencap -p > evidence/screen-$i.png; done ) &
SHOTS=$!
timeout 240 adb shell am instrument -w -r -e class com.aether.app.HtmlRunViewTest \
  com.aether.app.debug.test/androidx.test.runner.AndroidJUnitRunner | tee evidence/instrumentation.log
adb pull /sdcard/Android/data/com.aether.app.debug/files/runview/. evidence/ || true
kill $LOG $SHOTS 2>/dev/null || true
grep -q "OK (1 test)" evidence/instrumentation.log
