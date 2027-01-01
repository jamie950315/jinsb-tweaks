#!/usr/bin/env bash
set -euo pipefail

SIM_NAME="${JINSB_SIM:-jinsb Lab}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUILD_DIR="$SCRIPT_DIR/build"
DYLIB="$BUILD_DIR/libjinsbsim.dylib"
RUNTIME_SRC="$SCRIPT_DIR/runtime.m"
SB_SERVICE="system/com.apple.SpringBoard"
RUNTIME_ID="com.apple.CoreSimulator.SimRuntime.iOS-27-0"
DEVICE_TYPE="com.apple.CoreSimulator.SimDeviceType.iPhone-16"

die() { echo "error: $*" >&2; exit 1; }

find_udid() {
  xcrun simctl list devices --json | python3 -c '
import json, sys
name = sys.argv[1]
data = json.load(sys.stdin)
for rt, devs in data.get("devices", {}).items():
    for d in devs:
        if d.get("name") == name and d.get("isAvailable", True):
            print(d["udid"])
            sys.exit(0)
' "$SIM_NAME"
}

state_dir() { echo "/tmp/jinsb-sim-$1"; }
own_marker() { echo "$BUILD_DIR/owned/$1"; }

require_owned() {
  local udid="$1"
  [[ -f "$(own_marker "$udid")" ]] || die "device '$SIM_NAME' ($udid) was not created by this script; refusing to touch it"
}

build_dylib() {
  mkdir -p "$BUILD_DIR"
  if [[ ! -f "$DYLIB" || "$RUNTIME_SRC" -nt "$DYLIB" ]]; then
    echo "building $DYLIB..."
    xcrun -sdk iphonesimulator clang -arch arm64 -dynamiclib -fobjc-arc -O2 \
      -framework Foundation -framework UIKit -framework JavaScriptCore -framework CoreGraphics \
      -install_name "@rpath/libjinsbsim.dylib" \
      -o "$DYLIB" "$RUNTIME_SRC"
  fi
}

ensure_device() {
  local udid
  udid="$(find_udid || true)"
  if [[ -z "$udid" ]]; then
    echo "creating simulator '$SIM_NAME' (iPhone 16, iOS 27.0)..."
    udid="$(xcrun simctl create "$SIM_NAME" "$DEVICE_TYPE" "$RUNTIME_ID")"
    mkdir -p "$BUILD_DIR/owned"
    touch "$(own_marker "$udid")"
  else
    require_owned "$udid"
  fi
  local state
  state="$(xcrun simctl list devices --json | python3 -c '
import json, sys
u = sys.argv[1]
for devs in json.load(sys.stdin).get("devices", {}).values():
    for d in devs:
        if d.get("udid") == u:
            print(d.get("state", ""))
            sys.exit(0)
' "$udid")"
  if [[ "$state" != "Booted" ]]; then
    echo "booting '$SIM_NAME' ($udid)..."
    xcrun simctl boot "$udid"
    xcrun simctl bootstatus "$udid" -b
  fi
  echo "$udid"
}

inject_and_restart() {
  local udid="$1" dir="$2"
  # Copy dylib into device's tmp so sandboxed/SIP checks never block loading from host paths.
  local dev_dylib="$dir/libjinsbsim.dylib"
  cp -f "$DYLIB" "$dev_dylib"
  codesign -f -s - "$dev_dylib" >/dev/null 2>&1 || true

  # Try SpringBoard-only launchctl debug first; fall back to launchctl setenv if rejected.
  if xcrun simctl spawn "$udid" launchctl debug "$SB_SERVICE" --environment "DYLD_INSERT_LIBRARIES=$dev_dylib" "JINSB_SIM_DIR=$dir" >/dev/null 2>&1; then
    echo "injection: launchctl debug (SpringBoard-only)"
  else
    echo "injection: launchctl setenv fallback (runtime checks bundle id)"
    xcrun simctl spawn "$udid" launchctl setenv DYLD_INSERT_LIBRARIES "$dev_dylib"
    xcrun simctl spawn "$udid" launchctl setenv JINSB_SIM_DIR "$dir"
  fi
  xcrun simctl spawn "$udid" launchctl kickstart -k "$SB_SERVICE" >/dev/null 2>&1 \
    || xcrun simctl spawn "$udid" launchctl stop com.apple.SpringBoard
}

clear_injection() {
  local udid="$1"
  xcrun simctl spawn "$udid" launchctl debug "$SB_SERVICE" --environment "DYLD_INSERT_LIBRARIES=" "JINSB_SIM_DIR=" >/dev/null 2>&1 || true
  xcrun simctl spawn "$udid" launchctl unsetenv DYLD_INSERT_LIBRARIES >/dev/null 2>&1 || true
  xcrun simctl spawn "$udid" launchctl unsetenv JINSB_SIM_DIR >/dev/null 2>&1 || true
}

cmd="${1:-}"
shift || true

case "$cmd" in
  start)
    [[ $# -ge 1 ]] || die "usage: $0 start <tweak dir>"
    tweak_dir="$(cd "$1" && pwd)"
    [[ -f "$tweak_dir/tweak.js" ]] || die "missing $tweak_dir/tweak.js"
    build_dylib
    udid="$(ensure_device | tail -n1)"
    dir="$(state_dir "$udid")"
    mkdir -p "$dir"
    rm -f "$dir/runtime.log" "$dir/cmd.id" "$dir/cmd.js" "$dir/cmd.out" "$dir/switch" "$dir/prefs.json"
    printf '1\n' > "$dir/switch"
    tweak_id="$(python3 -c '
import json, os, sys
tdir, outdir = sys.argv[1], sys.argv[2]
pkg_path = os.path.join(tdir, "package.json")
pkg = json.load(open(pkg_path)) if os.path.exists(pkg_path) else {}
tid = pkg.get("id") or os.path.basename(tdir)
prefs = {}
for item in pkg.get("prefs", []):
    if "key" in item and "default" in item:
        prefs[item["key"]] = item["default"]
json.dump({"id": tid, "script": os.path.join(tdir, "tweak.js"), "prefs": prefs}, open(os.path.join(outdir, "config.json"), "w"))
print(tid)
' "$tweak_dir" "$dir")"
    inject_and_restart "$udid" "$dir"
    echo "waiting for [JS $tweak_id] started..."
    deadline=$((SECONDS + 45))
    while (( SECONDS < deadline )); do
      if [[ -f "$dir/runtime.log" ]] && grep -qF "[JS $tweak_id] started" "$dir/runtime.log"; then
        sleep 1.2
        cat "$dir/runtime.log"
        exit 0
      fi
      sleep 0.5
    done
    [[ -f "$dir/runtime.log" ]] && cat "$dir/runtime.log"
    die "timed out waiting for [JS $tweak_id] started"
    ;;

  pref)
    [[ $# -ge 2 ]] || die "usage: $0 pref <key> <json>"
    udid="$(find_udid || true)"; [[ -n "$udid" ]] || die "device '$SIM_NAME' not found"
    require_owned "$udid"
    dir="$(state_dir "$udid")"
    python3 -c '
import json, os, sys
p = os.path.join(sys.argv[1], "prefs.json")
cp = os.path.join(sys.argv[1], "config.json")
data = json.load(open(p)) if os.path.exists(p) else (json.load(open(cp)).get("prefs", {}) if os.path.exists(cp) else {})
data[sys.argv[2]] = json.loads(sys.argv[3])
tmp = p + ".tmp"
with open(tmp, "w") as f: json.dump(data, f)
os.replace(tmp, p)
' "$dir" "$1" "$2"
    ;;

  switch)
    [[ $# -ge 1 && ( "$1" == "on" || "$1" == "off" ) ]] || die "usage: $0 switch on|off"
    udid="$(find_udid || true)"; [[ -n "$udid" ]] || die "device '$SIM_NAME' not found"
    require_owned "$udid"
    dir="$(state_dir "$udid")"
    [[ "$1" == "on" ]] && printf '1\n' > "$dir/switch" || printf '0\n' > "$dir/switch"
    ;;

  js)
    [[ $# -ge 1 ]] || die "usage: $0 js <code>"
    udid="$(find_udid || true)"; [[ -n "$udid" ]] || die "device '$SIM_NAME' not found"
    require_owned "$udid"
    dir="$(state_dir "$udid")"
    cid="$$-$(date +%s)-$RANDOM"
    printf '%s' "$1" > "$dir/cmd.js"
    printf '%s\n' "$cid" > "$dir/cmd.id"
    deadline=$((SECONDS + 10))
    while (( SECONDS < deadline )); do
      if [[ -f "$dir/cmd.out" ]] && [[ "$(head -n1 "$dir/cmd.out")" == "$cid" ]]; then
        tail -n +2 "$dir/cmd.out"; echo
        exit 0
      fi
      sleep 0.1
    done
    die "timed out waiting for js result"
    ;;

  log)
    udid="$(find_udid || true)"; [[ -n "$udid" ]] || die "device '$SIM_NAME' not found"
    require_owned "$udid"
    cat "$(state_dir "$udid")/runtime.log"
    ;;

  shot)
    [[ $# -ge 1 ]] || die "usage: $0 shot <file.png>"
    udid="$(find_udid || true)"; [[ -n "$udid" ]] || die "device '$SIM_NAME' not found"
    require_owned "$udid"
    xcrun simctl io "$udid" screenshot "$1"
    ;;

  stop)
    udid="$(find_udid || true)"; [[ -n "$udid" ]] || die "device '$SIM_NAME' not found"
    require_owned "$udid"
    clear_injection "$udid"
    xcrun simctl spawn "$udid" launchctl kickstart -k "$SB_SERVICE" >/dev/null 2>&1 \
      || xcrun simctl spawn "$udid" launchctl stop com.apple.SpringBoard >/dev/null 2>&1 || true
    xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true
    echo "stopped '$SIM_NAME' ($udid) cleanly"
    ;;

  *)
    die "usage: $0 {start <dir>|pref <k> <json>|switch on|off|js <code>|log|shot <file>|stop}"
    ;;
esac
