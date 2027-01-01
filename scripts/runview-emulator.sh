#!/usr/bin/env bash
set -uo pipefail
mkdir -p evidence
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
timeout 240 adb shell am instrument -w -r -e class com.aether.app.HtmlRunViewTest \
  com.aether.app.debug.test/androidx.test.runner.AndroidJUnitRunner | tee evidence/instrumentation.log
adb pull /sdcard/Android/data/com.aether.app.debug/files/runview/. evidence/ || true
adb logcat -d > evidence/logcat.txt || true
grep -q "OK (1 test)" evidence/instrumentation.log
