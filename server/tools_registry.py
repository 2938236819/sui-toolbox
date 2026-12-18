"""工具注册表：新工具 = tool_defs/ 放一个定义文件（TOOL dict + run 函数），零路由代码。

TOOL 结构：
{
    "id": "align-frames",           # 接口路径 /api/run/<id>
    "name": "帧对齐",                # 网页显示名
    "desc": "...",                  # 一句话说明：做什么、什么时候用（网页 + AI /api/tools）
    "slots": [                      # 上传格：告诉用户（和 AI）要准备几份、各是什么；顺序 = files[] 的顺序
        {"id": "frames", "label": "要对齐的帧", "hint": "透明底 PNG，可多选", "multi": True},
        {"id": "ref", "label": "大小基准", "optional": True, "prefix": "__ref_"},
        # multi=True 这格收多张；optional=True 可以不传；prefix = 上传文件名前缀（run 里靠它认出这份文件）
    ],
    "outputs": "...",               # 会输出什么（网页结果区空态展示 + AI）
    "params": [                     # 参数表单 schema（前端自动渲染）
        {"id": "anchor", "label": "锚点", "type": "select", "default": "bottom-center",
         "hint": "可选的说明文字",
         "options": [["bottom-center", "底部中心（角色帧：脚贴地）"], ["center", "内容中心（图标/框类）"]]},
        {"id": "cols", "label": "列数", "type": "number", "default": 7, "min": 1, "max": 64},  # number 可带 min/max/step
        {"id": "center", "label": "每格内容居中", "type": "checkbox", "default": False},
    ],
    "run": fn,                      # run(files: list[Path], params: dict) -> list[(name, PIL.Image)]
}
"""
REGISTRY = []


def register(tool: dict) -> None:
    assert all(k in tool for k in ("id", "name", "desc", "slots", "outputs", "params", "run")), f"工具定义缺字段: {tool.get('id')}"
    REGISTRY.append(tool)
