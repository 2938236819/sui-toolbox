# 素材工具箱（sui-toolbox）

游戏素材处理工具集：网页给 wfm 手动用，同一套 REST 接口给 AI 调。

## 启动

```bash
cd server && python3 main.py
# 浏览器开 http://127.0.0.1:8898
```

依赖：fastapi + uvicorn + Pillow + numpy + scipy（`pip install fastapi uvicorn`）

## 工具清单

| 工具 | 接口 | 用途 |
|---|---|---|
| 帧对齐 | POST /api/align-frames | 透明帧统一画布锚点对齐（bottom-center 角色帧 / center 图标）；`__ref_` 前缀文件作身高基准 |
| 切帧抠图 | POST /api/sheet-cut | sprite sheet 网格切帧 + 自动抠底色（白/黑/洋红自适应） |
| UI 一图切分 | POST /api/ui-cut | 一图多元素按连通域自动切分（自动清噪） |

计划中：toonflow 画布解析（ROWS 按行切方向序列）、视频抽帧流水线。

## AI 调用示例

```bash
# 工具发现（机器可读清单：/openapi.json）
curl http://127.0.0.1:8898/api/tools

# 帧对齐（多文件上传）
curl -X POST http://127.0.0.1:8898/api/align-frames \
  -F "files=@walk_0.png" -F "files=@idle_0.png" -F "anchor=bottom-center"
# → {"job": "...", "files": [...], "download": "/output/<job>.zip"}

# 下载结果
curl http://127.0.0.1:8898/output/<job>.zip -o result.zip
```

## 结构

```
server/
├── main.py        # FastAPI 入口 + 工具 API
├── tools/         # 工具实现（纯函数，从游戏项目迁移）
└── static/        # 网页前端（原生 HTML/JS，零构建）
uploads/           # 上传暂存（按 job 分目录）
output/            # 处理结果（按 job 分目录）
```

新工具加入方式：tools/ 放实现 → main.py 加一个 POST 接口 → static/index.html 的 pick() 加参数表单 → TOOLS 列表登记。
