"""骨骼导出样例：用代码写出一个 Godot 4 场景（骨头 + 零件图 + 动画），给 Godot 无界面加载验证。
以后真正的导出功能就是从这里长出来的。运行：python3 make.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).parent
PARTS = {"torso": (40, 14, "#3fa66a"), "arm_upper": (30, 10, "#3fa66a"), "forearm": (28, 8, "#f2c9a0")}  # 名字: (长, 宽, 颜色)；图沿骨头方向（+x）画
BONES = {"hip": ("", (96, 150)), "arm": ("hip", (40, 0)), "forearm": ("arm", (30, 0))}  # 骨头: (父骨头, 在父骨头里的位置)
ATTACH = {"torso": "hip", "arm_upper": "arm", "forearm": "forearm"}  # 零件图挂在哪根骨头上
ANIM = {"wave": {"arm": [(0, -1.2), (0.5, 0.2), (1.0, -1.2)], "forearm": [(0, -0.6), (0.5, -1.6), (1.0, -0.6)]}}  # 动画: {骨头: [(秒, 旋转弧度)]}


def path(bone):  # 这根骨头在场景树里的路径
    chain = []
    while bone:
        chain.append(bone)
        bone = BONES[bone][0]
    return "/".join(reversed(chain))


def make_images():
    for name, (length, width, color) in PARTS.items():
        im = Image.new("RGBA", (length, width), (0, 0, 0, 0))
        ImageDraw.Draw(im).rounded_rectangle((0, 0, length - 1, width - 1), radius=width // 2, fill=color, outline=(27, 22, 34, 255))
        im.save(HERE / f"{name}.png")


def animation(name, bones):  # 一段动画 = 若干根骨头各自的旋转关键帧
    out = [f'[sub_resource type="Animation" id="Animation_{name}"]', f'resource_name = "{name}"', "length = 1.0", "loop_mode = 1"]
    for i, (bone, keys) in enumerate(bones.items()):
        out += [f'tracks/{i}/type = "value"', f"tracks/{i}/imported = false", f"tracks/{i}/enabled = true",
                f'tracks/{i}/path = NodePath("Skeleton2D/{path(bone)}:rotation")', f"tracks/{i}/interp = 1", f"tracks/{i}/loop_wrap = true",
                "tracks/%d/keys = {" % i,
                '"times": PackedFloat32Array(%s),' % ", ".join(str(t) for t, _ in keys),
                '"transitions": PackedFloat32Array(%s),' % ", ".join("1" for _ in keys),
                '"update": 0,', '"values": [%s]' % ", ".join(f"{float(v):.6g}" for _, v in keys), "}"]
    return "\n".join(out)


def scene() -> str:
    out = [f"[gd_scene load_steps={len(PARTS) + len(ANIM) + 2} format=3]", ""]
    out += [f'[ext_resource type="Texture2D" path="res://{n}.png" id="1_{n}"]' for n in PARTS]
    out += [animation(a, b) + "\n" for a, b in ANIM.items()]
    out += ['[sub_resource type="AnimationLibrary" id="AnimationLibrary_1"]', "_data = {",
            ",\n".join(f'&"{a}": SubResource("Animation_{a}")' for a in ANIM), "}\n"]
    out += ['[node name="Rig" type="Node2D"]', "rotation = -1.5707963", "", '[node name="Skeleton2D" type="Skeleton2D" parent="."]']
    for bone, (parent, (x, y)) in BONES.items():  # 骨头：自己的位置和「休息姿势」要写成一样
        out += ["", f'[node name="{bone}" type="Bone2D" parent="{"Skeleton2D" if not parent else "Skeleton2D/" + path(parent)}"]',
                f"position = Vector2({x}, {y})", f"rest = Transform2D(1, 0, 0, 1, {x}, {y})"]
        if not any(p == bone for p, _ in BONES.values()):  # 末端骨头后面没有子骨头，长度要自己写
            out += ["auto_calculate_length_and_angle = false", f"length = {PARTS['forearm'][0]}.0", "bone_angle = 0.0"]
    for name, bone in ATTACH.items():  # 零件图：跟着骨头走，图的左边贴在关节上、居中
        w = PARTS[name][1]
        out += ["", f'[node name="{name}" type="Sprite2D" parent="Skeleton2D/{path(bone)}"]',
                f"position = Vector2(0, {-w / 2:g})", f'texture = ExtResource("1_{name}")', "centered = false"]
    out += ["", '[node name="AnimationPlayer" type="AnimationPlayer" parent="."]', "libraries = {", '&"": SubResource("AnimationLibrary_1")', "}"]
    return "\n".join(out) + "\n"


make_images()
(HERE / "rig.tscn").write_text(scene(), "utf-8")
print("写好了:", ", ".join(p.name for p in sorted(HERE.iterdir()) if p.suffix in {".png", ".tscn"}))
