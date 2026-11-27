#!/bin/bash
# S9：在隔離的 herdr 裡開 spike mod，依時間拍下四個階段（N=12/24/36/48）與換圖前後。
# 用法：spikes/s9-pixel-image/run.sh [輸出目錄]
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-/tmp/herdr-s9/$(date +%Y%m%d-%H%M%S)}
mkdir -p "$OUT"
export HERDR_APP_HOME="$OUT/home" XDG_CONFIG_HOME="$OUT/xdg" XDG_STATE_HOME="$OUT/xdg-state" XDG_RUNTIME_DIR="$OUT/run"
mkdir -p "$HERDR_APP_HOME/mods" "$XDG_CONFIG_HOME" "$XDG_STATE_HOME" "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
MOD="$HERDR_APP_HOME/mods/s9-pixel-image"
rsync -a "$HERE/mod/" "$MOD/"
mkdir -p "$HERDR_APP_HOME/s9" && cp "$MOD/t/red.png" "$HERDR_APP_HOME/s9/swap.png" && cp "$MOD/t/green.png" "$HERDR_APP_HOME/s9/swap-v2.png"
printf '{"frame.welcomed":"finished"}\n' >"$HERDR_APP_HOME/shared.json"

APP_PID=""; SPACE=""
cleanup() {
  [ -n "$SPACE" ] && herdr-app do space.close --id "$SPACE" --confirmed true >/dev/null 2>&1
  herdr-app do window.close '{}' >/dev/null 2>&1
  [ -n "$APP_PID" ] && { kill "$APP_PID" 2>/dev/null; wait "$APP_PID" 2>/dev/null; }
  hc server stop >/dev/null 2>&1
  rm -rf "$XDG_RUNTIME_DIR"
}
trap cleanup EXIT

nohup herdr-app >"$OUT/app.log" 2>&1 &
APP_PID=$!
for _ in $(seq 1 80); do herdr-app status >/dev/null 2>&1 && break; sleep 0.25; done

new_space=$(herdr-app do space.new --name s9 --focus false)
SPACE=$(printf '%s' "$new_space" | jq -r '.space // empty')
TERMINAL=$(printf '%s' "$new_space" | jq -r '.terminal // empty')
pane=$(herdr-app ls | jq -r --arg t "$TERMINAL" '[.spaces[].tabs[].terminals[] | select(.terminal == $t) | .pane][0] // empty')
split=$(herdr-app do pane.split --direction right --pane "$pane" --mod s9-pixel-image)
MOD_PANE=$(printf '%s' "$split" | jq -r '.pane // empty')
herdr-app do space.select --id "$SPACE" >/dev/null 2>&1
herdr-app do tab.select --id "$(printf '%s' "$new_space" | jq -r '.tab')" >/dev/null 2>&1
herdr-app do overlay.close '{}' >/dev/null 2>&1
# mod pane 拉寬，讓格子區大一點
herdr-app do pane.resize --pane "$MOD_PANE" --direction left --px 600 >/dev/null 2>&1

T0=$(date +%s)
at() { while [ $(( $(date +%s) - T0 )) -lt "$1" ]; do sleep 0.2; done; }
at 2;  herdr-app shot "$OUT/p0-before-swap.png"
cp "$MOD/t/green.png" "$HERDR_APP_HOME/s9/swap.png"     # 同一路徑換內容（mod 目錄外）
at 5;  herdr-app shot "$OUT/p0-plain.png"              # 不補償、無外擴；swap 若仍紅＝同路徑被快取
at 10; herdr-app shot "$OUT/p1-comp.png"               # 依 zoom 補償
at 16; herdr-app shot "$OUT/p2-comp-bleed.png"         # 補償＋外擴；swap-v2 新檔名
at 23; herdr-app shot "$OUT/p3-n48.png"                # 效能
herdr-app status >"$OUT/status.json" 2>&1
echo "$OUT"
