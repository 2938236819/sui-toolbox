"""工具注册表：新工具 = tool_defs/ 放一个定义文件（TOOL dict + run 函数），零路由代码。

TOOL 结构：
{
    "id": "align-frames",           # 接口路径 /api/run/<id>
    "name": "帧对齐",                # 网页显示名
    "desc": "...",                  # 描述（网页 + AI /api/tools）
    "multi": True,                  # 是否多文件上传
    "params": [                     # 参数表单 schema（前端自动渲染）
        {"id": "anchor", "label": "锚点", "type": "select", "default": "bottom-center",
         "options": [["bottom-center", "底部中心（角色帧：脚贴地）"], ["center", "内容中心（图标/框类）"]]},
        {"id": "cols", "label": "列数", "type": "number", "default": 7},
        {"id": "center", "label": "每格内容居中", "type": "checkbox", "default": False},
    ],
    "run": fn,                      # run(files: list[Path], params: dict) -> list[(name, PIL.Image)]
}
"""
REGISTRY = []


def register(tool: dict) -> None:
    assert all(k in tool for k in ("id", "name", "desc", "multi", "params", "run")), f"工具定义缺字段: {tool.get('id')}"
    REGISTRY.append(tool)
