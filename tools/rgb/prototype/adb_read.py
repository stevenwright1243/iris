"""Read-only questions to the TRYX screen. Only the exact commands in READS can be run."""
import sys

import adb_look as adb

SERIAL = "BYZLTRYX024700"
READS = {
    "model": "getprop ro.product.model",
    "android": "getprop ro.build.version.release",
    "build": "getprop ro.build.display.id",
    "uid": "id",
    "brightness": "settings get system screen_brightness",
    "brightness mode": "settings get system screen_brightness_mode",
    "off timeout": "settings get system screen_off_timeout",
    "stay on": "settings get global stay_on_while_plugged_in",
    "power": "dumpsys power | grep -E 'mWakefulness=|Display Power|mScreenBrightnessSetting=|mStayOn=|mScreenOffTimeout|mHalInteractive|mBootCompleted|Wake Locks|WAKE_LOCK'",
    "display": "dumpsys display | grep -E 'mScreenState|mActualState|mScreenBrightness|mGlobalDisplayState|state (ON|OFF)|mBrightness=' | head -20",
    "packages": "pm list packages | grep -vE 'com.android|com.google|^package:android$'",
    "front": "dumpsys activity activities | grep -E 'mResumedActivity|mFocusedApp|topResumedActivity' | head -5",
    "backlight dir": "ls -l /sys/class/backlight /sys/class/leds 2>&1 | head -20",
    "backlight": "for f in /sys/class/backlight/*/brightness /sys/class/backlight/*/bl_power /sys/class/backlight/*/actual_brightness; do echo $f $(cat $f 2>&1); done",
    "processes": "ps -A -o USER,PID,NAME | grep -vE '\\[|kworker' | grep -iE 'tryx|serial|panorama|kanali|cm01|fan|lcd|display|screen'",
    "clock": "date '+%m-%d %H:%M:%S'; uptime",
    "timeouts": "logcat -d | grep -E 'MSG_TIMEOUT' | cut -c1-18 | head -4; echo ...; logcat -d | grep -E 'MSG_TIMEOUT' | cut -c1-18 | tail -8; logcat -d | grep -c MSG_TIMEOUT; logcat -d | head -2 | cut -c1-40",
    "serial log": "logcat -d -s 'SerialMsgManager:*' '--SerialMsgManager--:*' 'SerialManage:*' | cut -c1-220 | tail -30",
    "range": "logcat -d | head -2 | cut -c1-30; logcat -d | wc -l",
    "requests": "logcat -d | grep -E 'msgData--' | grep -v 'STATE all' | cut -c1-300 | tail -40",
    "dimming": "logcat -d | grep -iE 'DisplayPower|brightness|LightsService|lights|backlight|BrightnessTracker|screenEnable' | grep -viE 'sendRequest|send serial' | cut -c1-240 | tail -60",
    "around off": "logcat -d -t '11-25 11:40:07.000' | grep -vE 'SerialHelper|SerialMsg|DataConvert|rockit|MediaRouter|mpp|RT[A-Z]' | cut -c1-220 | head -70",
    "window brightness": "dumpsys window windows | grep -iE 'Window #|sbrt|brightness|screenBrightness|mAttrs' | cut -c1-260 | head -40",
    "brightness detail": "dumpsys display | grep -iE 'bright' | cut -c1-200 | head -60",
    "surface": "dumpsys SurfaceFlinger --list | head -40",
    "shell rights": "dumpsys package com.android.shell | grep -E 'granted=true' | grep -E 'HARDWARE_TEST|SURFACE|WRITE_SECURE|WRITE_SETTINGS|OVERLAY|ALERT_WINDOW|BRIGHTNESS|DREAM|DEVICE_POWER|STATUS_BAR|CONTROL_DISPLAY'",
    "all packages": "pm list packages | sort",
    "activities": "cmd package query-activities --brief -a android.intent.action.MAIN | grep '/' | sort -u | head -90",
    "colour": "dumpsys SurfaceFlinger | grep -iE 'color ?matrix|colorMode|daltonize|has.*transform|colorTransform|panel|HWC layers' | head; dumpsys color_display | head -30",
    "panel": "getprop | grep -iE 'panel|oled|lcd|sf\\.' | head -20; ls /sys/class/drm 2>&1 | head; cat /proc/device-tree/backlight/compatible 2>&1; ls /proc/device-tree | head -80",
    "display commands": "cmd display help 2>&1 | head -40",
    "input commands": "cmd statusbar help 2>&1 | head -30",
    "tasks": "dumpsys activity activities | grep -E 'Stack #|Task\\{|Hist #|mResumed|nowVisible' | head -30",
    "log":"logcat -d -t 400 | grep -iE 'screen|brightness|POST |STATE|serial|display' | grep -viE 'availableStorage|cpu' | tail -25",
}


def shell(command: str) -> str:
    assert command in READS.values()
    with adb._connect(f"host:transport:{SERIAL}", f"shell:{command}", timeout=15) as s:
        data = b""
        while part := s.recv(65536):
            data += part
    return data.decode(errors="replace").strip()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for name in sys.argv[1:] or READS:
        print(f"== {name}\n{shell(READS[name])[:3000]}")
