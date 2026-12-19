#!/bin/bash
# 骨骼场景 → Godot 的回归检查：用插件里真正的导出代码写出场景（自己的零件图版 + 示例小人版）→ Godot 无界面加载、
# 逐个关键帧量出每个关节的位置和朝向 → 和预览引擎算出来的比。以后改「导出 Godot 场景」，跑一下它就知道有没有导歪。
# 用法：bash server/test/godot-export/run.sh
# Godot 不在默认位置时用环境变量指路：GODOT=/path/to/Godot bash server/test/godot-export/run.sh
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
GODOT="${GODOT:-/Volumes/PSSD/app/Godot.app/Contents/MacOS/Godot}"
[ -x "$GODOT" ] || { echo "找不到 Godot（$GODOT）。装了的话用 GODOT=... 指路"; exit 1; }

cd "$HERE" || exit 1
rm -f ./*.tscn ./*.png ./*.import out.txt  # 每次从头生成，免得上次留下的场景混进来
node make.mjs || { echo "写场景失败"; exit 1; }
# 零件图随便画一张纯色的：检查的是关节和枢轴的位置，不看画面
python3 -c "import sys; from PIL import Image; im = Image.new('RGBA', (160, 160), (200, 120, 60, 255)); [im.save('part_' + n + '.png') for n in sys.argv[1:]]" \
  head backhair hair body arm leg hem belt weapon leg_t leg_s arm_u arm_f || { echo "生成零件图失败（要装 Pillow：pip install pillow）"; exit 1; }

# 跑 Godot：输出写进 out.txt；60 秒还没完就结束掉，免得卡住
run() { ( "$GODOT" --headless --path "$HERE" "$@" > out.txt 2>&1 & pid=$!; ( sleep 60; kill "$pid" 2>/dev/null ) & w=$!; wait "$pid"; r=$?; kill "$w" 2>/dev/null; exit "$r" ); }
run --import || { echo "Godot 导入图片失败，看 out.txt"; exit 1; }  # 新图片要先导入一次（编辑器开着时它会自动做）
run --script res://check.gd

if grep -q 'ERROR\|WARNING' out.txt; then echo "Godot 报了错："; grep 'ERROR\|WARNING' out.txt | head -5; exit 1; fi
node make.mjs --check
