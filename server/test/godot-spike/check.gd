# 验证：程序写出来的骨骼场景，Godot 能不能直接加载并播放。运行：
# Godot --headless --path <这个目录> --import          （先把图片导入一次；编辑器开着时它会自动做）
# Godot --headless --path <这个目录> --script res://check.gd
extends SceneTree

var _ran := false

func _process(_delta: float) -> bool:  # 等场景树准备好了再验；返回 true = 结束
	if _ran:
		return true
	_ran = true
	_check()
	return true

func _check() -> void:
	var scene = load("res://rig.tscn")
	if scene == null:
		push_error("rig.tscn 加载失败")
		return
	var rig = scene.instantiate()
	root.add_child(rig)
	var player: AnimationPlayer = rig.get_node("AnimationPlayer")
	var arm: Bone2D = rig.get_node("Skeleton2D/hip/arm")
	var fore: Bone2D = rig.get_node("Skeleton2D/hip/arm/forearm")
	var sprite: Sprite2D = rig.get_node("Skeleton2D/hip/arm/forearm/forearm")
	print("动画: ", player.get_animation_list(), " | 骨头数: ", rig.get_node("Skeleton2D").get_bone_count(), " | 零件图大小: ", sprite.texture.get_size())
	player.play("wave")  # 先播放，再跳到各个时间点读角度
	for t in [0.0, 0.25, 0.5, 0.75]:
		player.seek(t, true)
		var tip: Vector2 = sprite.to_global(Vector2(sprite.texture.get_size().x, 0))
		print("t=%.2f  上臂=%s  小臂=%s  手尖落在=(%.1f, %.1f)" % [t, snappedf(arm.rotation, 0.001), snappedf(fore.rotation, 0.001), tip.x, tip.y])
