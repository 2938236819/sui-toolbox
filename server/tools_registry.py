"""工具注册表：新工具 = tool_defs/ 放一个定义文件（TOOL dict + run 函数），零路由代码（重启后自动注册）。

约定：每个工具只做一件事，不把几件事混在一起（切帧不负责抠图、抠图不负责裁边）；要几步就串几个工具。

TOOL 结构：
{
    "id": "align-frames",           # 接口路径 /api/run/<id>
    "name": "帧对齐",                # 网页显示名
    "desc": "...",                  # 一句话说明：做什么、什么时候用（网页 + AI /api/tools）
    "slots": [                      # 上传格：告诉用户（和 AI）要准备几份、各是什么；顺序 = files[] 的顺序
        {"id": "frames", "label": "要对齐的帧", "hint": "透明底 PNG，可多选", "multi": True},
        {"id": "ref", "label": "大小基准", "optional": True, "prefix": "__ref_"},
        # multi=True 这格收多张（min = 至少几张）；optional=True 可以不传；prefix = 上传文件名前缀（run 里靠它认出这份文件）
    ],
    "outputs": "...",               # 会输出什么（网页结果区空态展示 + AI）
    "anim": {"loop": "cols"},       # 可选：输出是一串帧，网页结果区会直接播放；loop = 默认几帧一组循环的那个参数 id（不写 = 全部连着播）
    "params": [                     # 参数表单 schema（前端自动渲染）
        {"id": "anchor", "label": "锚点", "type": "select", "default": "bottom-center",
         "hint": "可选的说明文字",
         "options": [["bottom-center", "底部中心（角色帧：脚贴地）"], ["center", "内容中心（图标/框类）"]]},
        {"id": "cols", "label": "列数", "type": "number", "default": 7, "min": 1, "max": 64},  # number 可带 min/max/step
        {"id": "center", "label": "每格内容居中", "type": "checkbox", "default": False},
        {"id": "key_color", "label": "要去掉的底色", "type": "color", "default": "", "auto": "自动"},  # color = 网页上用吸管在图上取色；值为 #rrggbb，空字符串 = 自动
        {"id": "order", "label": "留下哪些、什么顺序", "type": "files", "slot": "frames"},  # files = 列出某个格子里已有的文件让人勾选、排序；值 = 留下的文件在格子里的序号（从 0 数）按顺序排成的列表，不设置 = 全部
    ],
    "run": fn,                      # run(files: list[Path], params: dict) -> list[(name, PIL.Image 或 bytes)]；bytes = 原样写出的文件内容
}
"""
REGISTRY = []


def register(tool: dict) -> None:
    assert all(k in tool for k in ("id", "name", "desc", "slots", "outputs", "params", "run")), f"工具定义缺字段: {tool.get('id')}"
    REGISTRY.append(tool)
