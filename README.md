# 素材工具箱（sui-toolbox）

游戏素材处理工具集：网页给 wfm 手动用，同一套 REST 接口给 AI 调。

每个工具只做一件事，不把几件事混在一起（比如切帧不负责抠图）；要几步就串几个工具。

## 启动

**用 Docker（推荐）**：不依赖任何 AI 会话，起来后一直在；电脑重启后 Docker 一开，它自己回来。

```bash
docker compose up -d --build     # 启动（第一次会先构建，要几分钟）；在本目录运行
# 浏览器开 http://127.0.0.1:8898 ；管理端在 /admin.html
docker compose logs -f           # 看日志
docker compose down              # 停掉
```

- 端口只开在本机（`127.0.0.1:8898`），局域网里别的机器连不进来；toonflow 插件里的工具箱地址不用改。
- 数据不在容器里：素材库在 `server/data/`（动作、零件图、工具设置），处理结果在 `output/`。容器删了重建、电脑重启，数据都还在。
- 改了 `server/` 里的代码后要重新构建：`docker compose up -d --build`。
- 前提是 Docker Desktop 开着；在它的设置里设成登录时启动，就彻底不用管了。

**不用 Docker**（临时跑一下）：

```bash
pip install -r server/requirements.txt
cd server && python3 main.py
# 浏览器开 http://127.0.0.1:8898
```

## 工具清单

| 工具 | 接口 | 用途 |
|---|---|---|
| 切帧 | POST /api/run/sheet-cut | 按列数 / 行数把精灵图切成单帧。只切不抠，每帧和格子一样大、底色原样保留。从左到右、一行切完再下一行，文件名从 01 起编号（`frame_01`…，补了零，按文件名排序、打包下载的顺序都等于格子顺序；编号和 toonflow「分格切图」的格子编号一样） |
| 抠背景 | POST /api/run/remove-bg | 去掉纯色背景，一张或多张（可直接接切帧的结果）。只抠不裁，大小位置不变；四角自动识别底色，或指定 hex 颜色 + 容差 |
| 挑选帧 | POST /api/run/pick-frames | 从上一步的一组文件里挑出要留的、排好顺序（网页 / 节点里勾选和排序），另有三个筛子：去掉空白帧、每隔几张留一张、倒序。文件原样复制 |
| 帧对齐 | POST /api/run/align-frames | 透明帧统一画布锚点对齐（bottom-center 角色帧 / center 图标）；`__ref_` 前缀文件作身高基准 |
| 裁透明边 | POST /api/run/trim-alpha | 去掉透明图四周的透明留白（可留边），一张或多张；各裁各的，要统一大小再接帧对齐 |
| UI 一图切分 | POST /api/run/ui-cut | 透明底大图里多个元素按连通域自动切分（白底的先接抠背景） |
| 帧插值 | POST /api/run/interpolate | 按动作顺序给 2 张以上关键帧 → 每相邻两张之间光流补帧（关键帧原样保留） |

计划中：toonflow 画布解析（ROWS 按行切方向序列）、视频抽帧流水线。

## 网页功能

- **上传**：点击选择、拖拽、`⌘V` 粘贴截图（鼠标停在哪格就进哪格）。
- **外观**：右上角「外观」换底色 / 主色 / 圆角，点了立刻生效，记在浏览器里（`localStorage` 的 `sui-look`）。加主题或改默认值：`static/css/style.css` 顶部的变量 + `static/js/look.js` 的清单。
- **动画预览**：工具定义里带 `"anim"` 的（输出是一串帧），结果区左侧直接播放，可调速、放大、分组循环；`{"loop": "参数id"}` = 默认按那个参数分组（切帧按列数，一行一个动作）。
- **切帧的结果按精灵图排**：结果区照精灵图的列数排成格子、每张带格子编号，和 toonflow「分格切图」的预览一样——比如 5 列 4 行，第 1 列就是 1、6、11、16。toonflow 节点里的结果缩略图和挑帧的格子也是这样排的。
- **文件挑选**（「挑选帧」）：把文件放进格子后，参数区列出每一张；点一下切换留不留，留着的有顺序号，鼠标移上去用箭头挪动；没留的只是变灰、内容照样看得清；有全留、全不留、倒序、恢复原顺序。一张都不留时「开始处理」会灰掉。
- **管理端**（右上角「管理端」，或开 `/admin.html`）：所有要配置的东西都在这一页，**加东西、改设置都不用改插件**。
  - 动作库：复制一个动作，拖滑杆改步幅、速度，边看边调；内置的能改名、调参数，不能删。
  - 零件库：武器、衣服、头饰等零件，每个朝向一张透明底 PNG（点格子选图、拖图、`⌘V`）；左、左下、左上不用画。
  - 骨架模板：只看不改；要新体型时加一份模板。
  - 工具设置：改每个工具的名称、说明、参数默认值，或把不常用的工具藏起来。保存后工具箱网页和 toonflow 的「素材工具箱」节点都跟着变（它们读的都是 `/api/tools`）；改过的可以「恢复默认」。工具本身是代码里带的，这里只存改过的部分。
  - 做法是「配置驱动」：每类内容在 `server/library.py` 的 `COLLECTIONS` 里有一份字段清单，管理端照清单自动生成列表和表单。加一类内容 = 加一份清单 + 一份默认数据，页面和插件都不用动。

## toonflow 节点插件

`toonflow-plugins/` 里有五个 toonflow 节点插件：`suiToolbox`（素材工具箱）、`suiPreview`（精灵预览），以及做角色动作的三件套 `suiParts`（角色拆件）→ `suiRig`（骨骼绑定）→ `suiMotion`（骨骼动作）。

**素材工具箱（`suiToolbox/`）**：在 toonflow 画布上拖出「素材工具箱」节点，选工具、调参数、点运行，节点直接调本机工具箱接口（`http://127.0.0.1:8898`），结果存回 toonflow 项目。工具清单、上传格、参数表单都来自 `/api/tools`——工具箱加了新工具，节点里自动出现，不用改插件。

- **用之前先启动工具箱**（`cd server && python3 main.py`），节点顶部显示「工具箱已连接」才能运行。
- **工具箱地址在 toonflow 里统一改**：toonflow 的「设置 → 插件」里找到「素材工具箱」点「配置」，填后端地址（默认 `http://127.0.0.1:8898`）。所有素材工具箱节点共用这一份，保存后已有的节点立刻重连；配置存在那台机器的 toonflow 里，不随画布走，所以本机和外网服务器各填各的。
- **入口 = 上传格**：接上游节点的图片即可；没连线的格子点「＋」从本机选图，多张的格子可以接多条线。
- **文件挑选**（如「挑选帧」）：节点里列出上游的全部文件，留着的彩色、有顺序号，没留的变灰（内容照样看得清）；鼠标停在一格上，旁边放大看这一格。点一下切换留不留、箭头挪动，只把留下的按排好的顺序交给下一步。
- **拖着线松手就能接上**：从别的节点拖一根线到空白处松手，弹出的「添加节点」菜单里能选到「素材工具箱」和「精灵预览」，新节点自动接上这根线。toonflow 2.0 自己有个毛病：这个菜单认不出任何插件（永远显示「没有可连接的节点」，图标也全是默认的）——装着这两个插件，在任何画布上拖线时插件都会替 toonflow 把菜单补好（画布上所有插件都跟着恢复），不改 toonflow 的任何文件；toonflow 哪天自己修好了，这段补丁就自动不起作用（`src/canvas.ts`）。
- **工具箱里的工具有变化时**（加了新工具、改了名）：打开节点的「工具」下拉会自动重新读取，不用刷新画布。
- **两个出口**：「第一张」是普通图片口，能接 toonflow 自带的图片相关节点；「全部结果」是整串结果的清单文件（`assets/<节点ID>/<任务号>_frames.json`），接给下游的素材工具箱节点，例如 切帧 → 抠背景 → 帧对齐。
- **节点函数（给 AI 用）**：`node:status`（看连接、工具、参数）、`node:run`（运行，可指定工具）、`node:setInputs`（设工具 / 参数，把工作区里的图片放进上传格）。

**精灵预览（`suiPreview/`）**：在画布上直接看精灵动画，先看效果再决定要不要处理；不需要开着工具箱。

- **精灵图不切分直接播**：接一张精灵图，填列数 / 行数就连上自动播；可只播某一行，空白格自动跳过。接「全部结果」就播整串帧。
- **试看处理**：「去底色」「底边对齐」只在画面上模拟抠背景 / 帧对齐之后的样子，不生成文件；「切分线」把整张图和格子线叠在一起，高亮当前帧。
- **一张照片、多张照片都能看**：只接了一张图时，「整张一帧」开关打开就整张原样看（看普通照片用这个）、关掉就按网格切。本机的图可以选（可多选）、点「粘贴」加进剪贴板里的图片、直接拖进节点，都是往里加（toonflow 自己的 `⌘V` 是贴成图片节点，没有改它）；几张图就按顺序当几帧播，画面下面写着来源（如「上游 1 张 + 本机 3 张 · 4 帧」）。上游接好但还没运行时，画面写明在等哪个上游，同时照样能选图、粘贴、拖图进来先看自己的图。
- **播放**：帧率、循环方式、背景、缩放、点缩略图跳帧、角上按钮全屏（Esc 关闭）。
- **播放方向**：左→右 / 右→左 / 上→下 / 下→上，决定选中的范围按什么顺序播（一行是一个动作选左→右，一列是一个动作选上→下）；播放范围里也能直接选「第 N 列」。
- **自选一段**：播放范围选「自选一段」，或者在「切分线」画面上点两下（先起点、后终点，Esc 还原）。同一行沿行、同一列沿列，其余按从左到右、从上到下取中间的格子；也可以填起点终点的行列。
- **导出**：把当前这一段导出（原大 / 2 倍 / 4 倍），画面是棋盘底时导出透明底，可以直接当游戏素材：**精灵图 PNG**（所有帧排在一张透明图里，每帧一格）或 **PNG 序列**（每帧一张透明 PNG，打包成 zip）。另有 GIF / WebP 动图、MP4 视频拿来看效果（GIF、WebP 也是透明的；MP4 不支持透明）。导出完弹出保存窗口；动图和视频用 toonflow 自带的视频引擎生成。
- **串在线上**：右边两个出口把接进来的图片和清单原样递给下游，例如 图片 → 精灵预览 → 切帧 → 抠背景 → 精灵预览。

- **节点函数（给 AI 用）**：`node:status`、`node:set`（改设置，或指定工作区里的图片）、`node:export`（导出演示）。

**角色拆件（`suiParts/`）**：把一张「零件图」切成角色的零件。零件图 = 同一个朝向的角色零件排在一张图里（头、头饰、身体、手臂、腿、下摆、武器各占一格），可以让 AI 生成。填列数、行数、朝向，点「切出零件」：节点调工具箱的「切帧」切出来，原图不是透明底再调「抠背景」去掉底色，每个零件存成一张透明 PNG，并按「头、头饰、身体、手臂、腿、下摆、武器」的顺序先认一遍（认错了在下拉里改）。产出「零件包」（`assets/<节点ID>/parts.json`），接给「骨骼绑定」。用 `node:status` 给 AI 调。

**骨骼绑定（`suiRig/`）**：把零件装到骨架上。接一个或几个「零件包」（每个朝向一个包），卡片里按朝向预览角色站着的样子；每个零件两根滑杆——「大小」「位置」（沿着它那根骨头前后挪：头饰往下压到头上、武器挪到手上…）。零件图自动裁掉透明边、按骨头长度缩放，所以 AI 生成的图不用管分辨率和留白；要求是透明底、竖着画、朝右。不用点保存：零件或滑杆一变，产出「角色」（`assets/<节点ID>/rig.json`）就自动重写，接给「骨骼动作」。不需要开着工具箱。

**骨骼动作（`suiMotion/`）**：在画布上玩纸片人骨骼动画——接上「角色」就是自己的角色（没接时是内置示例小人）；选动作（来自工具箱管理端的动作库）、选八个朝向之一，卡片里直接预览；导出 **透明 PNG 序列**（产出 `sui/frames` 清单，可接「挑选帧」继续挑）、**精灵图 PNG**，或 **Godot 场景**（`character.tscn` + 零件图，整个文件夹拷进 Godot 4 工程就能播放、随时换零件图；只导出「朝右」这一套）。角色里没有的朝向，画面上会写「『下』还没有零件图」，回「角色拆件」切一份。动作和参数在工具箱管理端调，节点不用改。用 `node:status` / `node:export`（`format: png|sheet|godot`）给 AI 调。

改插件的流程：在 toonflow 里把本仓库目录打开为项目（`openProject`）→ 改 `toonflow-plugins/<名字>/src/` → 升它的 `package.json` 的 `version` → `developPlugin build` → `developPlugin install`（`path` 填 `toonflow-plugins/<名字>`）。install 需要 toonflow 窗口在前台、并且没有别的被遮住的页面连着（比如用完的浏览器页面先关掉），否则会超时。

更稳的装法：`developPlugin build` 编译后，直接把 `toonflow-plugins/<名字>/build/<名字>.umd.js` 复制到 toonflow 的 `data/nodes/`（先备份旧的），在 toonflow 里按 `⌘R` 刷新后生效。注意：复制过去的就是 toonflow 下次刷新会加载的那一份，所以有改动先在另一个 toonflow 页面（比如浏览器里开 `http://127.0.0.1:<端口>/?desktop=1`）里试过再覆盖。

## 备份与恢复

代码托管在 GitHub（仓库 `sui-toolbox`）。跟 toonflow 插件有关的东西分两处：

| 东西 | 在哪 | 在不在 GitHub 上 |
|---|---|---|
| 插件源码 | 本仓库 `toonflow-plugins/<名字>/src/` | 在 |
| 插件编译好的安装文件 | 本仓库 `toonflow-plugins/<名字>/build/<名字>.umd.js` | 在 |
| toonflow 实际加载的那一份 | toonflow 的数据目录 `data/nodes/`（这台机器上是 `/Applications/data/nodes/`） | 不在，是从上面的文件装过去的 |

换电脑或重装 toonflow 后恢复：

1. 克隆本仓库，按上面「启动」把工具箱跑起来。
2. 把 `toonflow-plugins/*/build/*.umd.js` 这些文件复制到 toonflow 的 `data/nodes/`，重启 toonflow。也可以在 toonflow 里把本仓库目录打开为项目，对每个插件执行一次 `developPlugin install`。


## AI 调用示例

```bash
# 工具发现（机器可读清单：/openapi.json；每个工具的 slots = 要传几份文件、params = 参数 schema）
curl http://127.0.0.1:8898/api/tools

# 切帧（只切）：8 列 3 行的精灵图 → 24 帧（frame_01 … frame_24），底色原样保留
curl -X POST http://127.0.0.1:8898/api/run/sheet-cut \
  -F "files=@sheet.png" -F 'params={"cols":8,"rows":3}'
# → {"job": "...", "count": 24, "files": [...], "download": "/output/<job>.zip"}

# 抠背景（只抠，可一次多张）：接上面切出来的帧，大小位置不变
curl -X POST http://127.0.0.1:8898/api/run/remove-bg \
  -F "files=@frame_0.png" -F "files=@frame_1.png" -F 'params={"key_color":"","tolerance":110}'

# 帧对齐（多文件上传；参数放 params，JSON）
curl -X POST http://127.0.0.1:8898/api/run/align-frames \
  -F "files=@walk_0.png" -F "files=@idle_0.png" -F 'params={"anchor":"bottom-center"}'

# 下载结果
curl http://127.0.0.1:8898/output/<job>.zip -o result.zip

# 素材库（骨骼动作节点读的内容）：整份读；保存 = 带已有编号是修改、不带是新增
curl -s http://127.0.0.1:8898/api/library
curl -s -X POST http://127.0.0.1:8898/api/library/save -H 'content-type: application/json' -d '{"collection":"motions","item":{"name":"潜行","base":"walk","params":{"amp":12,"arm":0}}}'
curl -s -X POST http://127.0.0.1:8898/api/library/delete -H 'content-type: application/json' -d '{"collection":"motions","id":"m-1a2b3c"}'
# 给零件传某个朝向的图（朝向只能是 骨架模板 views 里的：右、右下、下、右上、上）
curl -s -X POST http://127.0.0.1:8898/api/library/parts/p-1a2b3c/image -F view=右 -F file=@sword.png

# 工具设置（collection = tools）：没写的项保持原样。隐藏 = "hidden": true；恢复默认 = 对它调 /api/library/delete
curl -s -X POST http://127.0.0.1:8898/api/library/save -H 'content-type: application/json' -d '{"collection":"tools","item":{"id":"sheet-cut","defaults":{"cols":6}}}'
```

素材库的自检：`python3 server/library.py`、`node server/test/rig-engine.check.mjs`。导出的 Godot 场景对不对：`bash server/test/godot-export/run.sh`——用插件里真正的导出代码写场景，让 Godot 4 加载后逐帧量关节和零件的位置，和预览引擎比（要装了 Godot 4 和 Pillow；不在默认位置用 `GODOT=...` 指路）。插件里那几份引擎拷贝是否同步：`node toonflow-plugins/suiMotion/test/sync.check.mjs`。

## 结构

```
compose.yaml       # 用 Docker 跑后端：docker compose up -d --build（端口、数据挂载、自启都在这里）
server/
├── Dockerfile       # 后端镜像；requirements.txt 是依赖清单（版本钉死，换电脑和 Docker 装同一份）
├── main.py        # FastAPI 入口：/api/tools（已盖上工具设置）、/api/run/<工具id>、静态页
├── tool_defs/     # 工具定义（TOOL 元数据 + run 函数，import 即注册）
├── tools/         # 工具实现（纯函数，从游戏项目迁移）
├── library.py     # 素材库 + 工具设置：动作库 / 零件库 / 骨架模板 / 工具的存盘和接口（字段清单 COLLECTIONS 在这里）
├── data/library/  # 素材库的数据、零件图、工具设置（wfm 的数据，不进 git；第一次运行按默认内容生成）
├── test/          # 自检：前端纯逻辑（node server/test/rig-engine.check.mjs）；godot-export/ 导出的骨骼场景让 Godot 加载、逐帧核对（bash …/run.sh）
└── static/        # 网页前端（原生 HTML/JS，零构建）；admin.html 管理端，js/rig-engine.js 骨骼预览引擎
uploads/           # 上传暂存（按 job 分目录）
output/            # 处理结果（按 job 分目录）
toonflow-plugins/  # toonflow 节点插件：suiToolbox 素材工具箱、suiPreview 精灵预览（src/ 源码，build/ 编译好的安装文件）
```

新工具加入方式：`tools/` 放实现 → `tool_defs/` 放一个定义文件（`slots` 写清要准备几份素材、`outputs` 写清会输出什么、`params` 表单 schema（select / number / checkbox / text / color / files 文件挑选，格式见 `tools_registry.py` 顶部注释）→ 重启后接口、网页上传格、toonflow 的「素材工具箱」节点自动出现，零路由代码。定义文件末尾带一个 `selfcheck()`，`python server/tool_defs/<文件>.py` 直接跑。

一条完整的线（每个工具只做一步）：**切帧 → 挑选帧（去掉空白格、排顺序）→ 抠背景 →（裁透明边）→ 帧对齐 → 帧插值**。

做角色动作的线：**拆件图（一个朝向一张，可以让 AI 生成）→ 角色拆件 → 骨骼绑定 → 骨骼动作**，导出 PNG 序列 / 精灵图 / Godot 场景。

AI 调「挑选帧」：文件按顺序上传，`params` 里 `order` 是要留下的文件序号（从 0 数，按留下的顺序排列，重复和越界的忽略）；不传 = 全部按原顺序。例：`-F 'params={"order":[2,0,4],"skip_blank":true}'`
