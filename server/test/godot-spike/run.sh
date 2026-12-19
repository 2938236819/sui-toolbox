#!/bin/bash
# 骨骼场景 → Godot 的验证：程序写出场景 → Godot 无界面加载并播放 → 核对骨头角度。
# 以后做「导出 Godot 骨骼场景」时，这条就是它的回归检查。用法：bash server/test/godot-spike/run.sh
# Godot 不在默认位置时用环境变量指路：GODOT=/path/to/Godot bash server/test/godot-spike/run.sh
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
GODOT="${GODOT:-/Volumes/PSSD/app/Godot.app/Contents/MacOS/Godot}"
[ -x "$GODOT" ] || { echo "找不到 Godot（$GODOT）。装了的话用 GODOT=... 指路"; exit 1; }

cd "$HERE" || exit 1
python3 make.py >/dev/null || { echo "生成场景失败"; exit 1; }
# 跑 Godot：输出写进 out.txt；60 秒还没完就结束掉，免得卡住
run() { ( "$GODOT" --headless --path "$HERE" "$@" > out.txt 2>&1 & pid=$!; ( sleep 60; kill "$pid" 2>/dev/null ) & w=$!; wait "$pid"; r=$?; kill "$w" 2>/dev/null; exit "$r" ); }
run --import || { echo "Godot 导入图片失败，看 out.txt"; exit 1; }  # 新图片要先导入一次（编辑器开着时它会自动做）
run --script res://check.gd

if grep -q 'ERROR\|WARNING' out.txt; then echo "Godot 报了错："; grep 'ERROR\|WARNING' out.txt | head -5; exit 1; fi
# 期望：0.5 秒时上臂转到 0.2、小臂转到 -1.6
if grep -q 't=0.50  上臂=0.2  小臂=-1.6' out.txt; then
  echo "Godot 骨骼场景验证通过：程序写出的场景，Godot 能直接加载并播放"
else
  echo "骨头角度不对，看 out.txt"; exit 1
fi
