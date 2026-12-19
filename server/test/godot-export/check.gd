# Godot 导出回归检查的第二步：把这个目录里每个场景（make.mjs 写出来的）加载进来，逐个关键帧量出每个关节的位置和朝向。
# 每行格式：J <场景> <时刻> <关节名> 位置x 位置y 骨头方向x 骨头方向y；rest = 还没播放时的站姿
#           S <场景> <零件名> 枢轴x 枢轴y 宽度 底边中点x 底边中点y（站姿；宽度、底边用来验零件图有没有被拉错、切错）
# 运行：Godot --headless --path <这个目录> --import，然后 --script res://check.gd
extends SceneTree

const NODES := ["hip", "spine", "head", "arm_n_u", "arm_n_f", "arm_f_u", "arm_f_f", "leg_n_t", "leg_n_s", "leg_f_t", "leg_f_s"]
const PATHS := {
	"hip": "Skeleton/hip", "spine": "Skeleton/hip/spine", "head": "Skeleton/hip/spine/head",
	"arm_n_u": "Skeleton/hip/spine/arm_n_u", "arm_n_f": "Skeleton/hip/spine/arm_n_u/arm_n_f",
	"arm_f_u": "Skeleton/hip/spine/arm_f_u", "arm_f_f": "Skeleton/hip/spine/arm_f_u/arm_f_f",
	"leg_n_t": "Skeleton/hip/leg_n_t", "leg_n_s": "Skeleton/hip/leg_n_t/leg_n_s",
	"leg_f_t": "Skeleton/hip/leg_f_t", "leg_f_s": "Skeleton/hip/leg_f_t/leg_f_s",
}

var _ran := false

func _process(_delta: float) -> bool:  # 等场景树准备好了再验；返回 true = 结束
	if _ran:
		return true
	_ran = true
	_check()
	return true

func _dump(tag: String, rig: Node) -> void:
	for n in NODES:
		var j: Node2D = rig.get_node(PATHS[n])
		var d: Vector2 = j.global_transform.y.normalized()  # 关节节点的 +y 轴 = 这根骨头的方向
		print("J %s %s %.3f %.3f %.5f %.5f" % [tag, n, j.global_position.x, j.global_position.y, d.x, d.y])

func _check() -> void:
	for f in DirAccess.get_files_at("res://"):
		if not f.ends_with(".tscn"):
			continue
		var rig = load("res://" + f).instantiate()
		root.add_child(rig)
		for s in rig.find_children("*", "Sprite2D", true, false):
			var size: Vector2 = s.region_rect.size if s.region_enabled else s.texture.get_size()  # 实际画出来的那块有多大
			var bottom: Vector2 = s.to_global(s.offset + Vector2(size.x / 2, size.y))
			print("S %s %s %.3f %.3f %.3f %.3f %.3f" % [f.get_basename(), s.name, s.global_position.x, s.global_position.y, s.global_scale.x * size.x, bottom.x, bottom.y])
		_dump("%s rest" % f.get_basename(), rig)
		var player: AnimationPlayer = rig.get_node("AnimationPlayer")
		var anim: Animation = player.get_animation("motion")
		player.play("motion")  # 先播放，再跳到各个关键帧量
		for i in anim.track_get_key_count(0):
			var t: float = anim.track_get_key_time(0, i)
			player.seek(t, true)
			_dump("%s %.4f" % [f.get_basename(), t], rig)
		rig.queue_free()
