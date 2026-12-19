"""素材库：动作库、零件库、骨架模板，加上工具设置。网页管理端给人用，toonflow 节点来读同一份数据。
配置驱动：每一类内容在 COLLECTIONS 里写一份字段清单，管理端页面照清单自动生成表单；
加一类内容 = 加一份清单 + 一份默认数据，不用改页面、不用改插件。
数据：data/library/<类别>.json（第一次运行按 DEFAULTS 生成）；零件图：data/library/parts/<零件id>/<朝向>.png。
自检：python3 server/library.py
"""
import io
import json
import math
import os
import re
import secrets
import shutil
import sys
import tempfile
import threading
from pathlib import Path

from fastapi import APIRouter, Body, File, Form, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent / "tools"))  # tool_defs 里 import 具体工具模块用
from tools_registry import REGISTRY  # noqa: E402
import tool_defs  # noqa: F401,E402  # import 触发注册（工具设置要知道有哪些工具、各有哪些参数）

ROOT = Path(__file__).parent.parent
DATA = ROOT / "server" / "data" / "library"
MAX_SIDE = 2048  # 零件图最长边；再大的先在 toonflow 里缩小
ID_OK = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$")
LOCK = threading.Lock()  # 读-改-写整段锁住，两个请求同时保存不会互相盖掉

# ---- 骨架模板：有哪些关节、哪些零件位、要几个朝向的零件图（没列出的朝向由镜像得到）----
RIGS = [{
    "id": "humanoid", "name": "人形 · 8 个方向",
    "joints": ["hip", "neck", "head", "shoulder_l", "shoulder_r", "elbow_l", "elbow_r", "hand_l", "hand_r",
               "hip_l", "hip_r", "knee_l", "knee_r", "ankle_l", "ankle_r"],
    # 零件位的顺序 = 九宫格拆件图里从左到右、从上到下的顺序；要和 toonflow 插件里的 rigged.ts 一致（检查：node toonflow-plugins/suiMotion/test/sync.check.mjs）
    "slots": [{"id": "head", "name": "头"}, {"id": "backhair", "name": "后发"}, {"id": "hair", "name": "头饰"}, {"id": "body", "name": "身体"},
              {"id": "arm", "name": "手臂"}, {"id": "leg", "name": "腿"}, {"id": "hem", "name": "裙摆"}, {"id": "belt", "name": "腰带"},
              {"id": "weapon", "name": "武器"}],
    "views": ["右", "右下", "下", "右上", "上"],
    "mirror": {"左": "右", "左下": "右下", "左上": "右上"},
}]


class Bad(Exception):
    """数据不合规。文案直接给 wfm 看，说人话。"""


def _t(key, label, lo, hi, step, default):
    return {"key": key, "label": label, "min": lo, "max": hi, "step": step, "default": default}


RANGE = [_t("amp", "幅度", .5, 1.5, .05, 1)]
# ---- 动作类型 = 预览引擎里的一段动作程序；每个类型有自己的可调项（网页上是一根滑杆）----
TEMPLATES = {
    "walk": {"name": "走路", "dur": 0.9, "fields": [
        _t("amp", "步幅", 10, 50, 1, 30), _t("lift", "抬腿", 10, 80, 1, 52),
        _t("arm", "摆臂", 0, 45, 1, 22), _t("lean", "身体前倾", -5, 20, 1, 6)]},
    "idle": {"name": "待机", "dur": 2.8, "fields": RANGE},
    "attack": {"name": "攻击", "dur": 1.1, "fields": RANGE},
    "cast": {"name": "施法", "dur": 1.4, "fields": RANGE},
    "hurt": {"name": "受击", "dur": 0.9, "fields": RANGE},
}
DUR = _t("dur", "时长·秒", 0.4, 3.0, 0.05, 1)


def _motion(mid, name, base, **params):
    fields = TEMPLATES[base]["fields"] + [dict(DUR, default=TEMPLATES[base]["dur"])]
    return {"id": mid, "name": name, "base": base, "builtin": True,
            "params": {f["key"]: params.get(f["key"], f["default"]) for f in fields}}


# ---- 默认内容。「跑步」就是复制走路再调参，正好说明新动作不用写代码 ----
DEFAULTS = {
    "rigs": RIGS,
    "motions": [_motion("idle", "待机", "idle"), _motion("walk", "走路", "walk"),
                _motion("run", "跑步", "walk", amp=46, lift=78, arm=40, lean=14, dur=0.55),
                _motion("attack", "攻击", "attack"), _motion("cast", "施法", "cast"), _motion("hurt", "受击", "hurt")],
    "parts": [],
    "tools": {},  # 工具设置：只存改过的（{工具id: {name, desc, hidden, defaults}}）；工具本身是代码里带的
}

# ---- 字段清单：管理端照它画列表和表单。type：text 文字（max = 最多几个字）/ select 下拉（options 写死，或 from = 从哪拿）/
#      sliders 滑杆 / images 每个朝向一张图 / switch 开关 / defaults 工具参数的默认值 ----
COLLECTIONS = {
    "motions": {"label": "动作库", "item": "动作", "new": "copy", "hint": "拖滑杆，左边马上变；点「保存」后 toonflow 里的节点马上用新参数。", "fields": [
        {"key": "name", "label": "名称", "type": "text"},
        {"key": "base", "label": "动作类型", "type": "select", "options": [[k, v["name"]] for k, v in TEMPLATES.items()]},
        {"key": "params", "type": "sliders", "from": "templates"}]},
    "parts": {"label": "零件库", "item": "零件", "new": "blank", "hint": "节点里的「武器、衣服、头饰」下拉就是从这里来的。点「加一件」，再把 toonflow 里生成的零件图放进格子。", "fields": [
        {"key": "name", "label": "名称", "type": "text"},
        {"key": "slot", "label": "零件位", "type": "select", "from": "rig.slots"},
        {"key": "images", "label": "零件图", "type": "images", "from": "rig.views"}]},
    "rigs": {"label": "骨架模板", "item": "骨架", "readonly": True, "hint": "一般不用改。要加新体型（四足、飞行）时由 AI 加一份模板，加完出现在这里。",
             "fields": [{"key": "name", "label": "名称", "type": "text"}]},
    "tools": {"label": "工具设置", "item": "工具", "new": None, "hint": "改名称、说明、参数默认值，或把不常用的工具藏起来。保存后工具箱网页和 toonflow 节点都跟着变，不用改插件。", "fields": [
        {"key": "name", "label": "名称", "type": "text"},
        {"key": "desc", "label": "说明", "type": "text", "max": 200},
        {"key": "hidden", "label": "在工具箱里隐藏这个工具", "type": "switch"},
        {"key": "defaults", "label": "参数默认值", "type": "defaults"}]},
}
# ---- 存盘：整份读、整份写；先写临时文件再改名，中途断电也不会留下半个文件 ----
def _load(kind):
    if kind not in DEFAULTS:
        raise Bad("没有这一类")
    f = DATA / f"{kind}.json"
    if not f.exists():
        _dump(kind, DEFAULTS[kind])
    items = json.loads(f.read_text("utf-8"))
    if kind == "rigs" and items != DEFAULTS["rigs"]:  # 骨架模板是代码里带的、管理端只读：代码更新了（比如加了零件位），硬盘上这份跟着换
        _dump(kind, DEFAULTS["rigs"])
        items = DEFAULTS["rigs"]
    return items


def _dump(kind, items):
    DATA.mkdir(parents=True, exist_ok=True)
    f = DATA / f"{kind}.json"
    tmp = f.with_name(f"{kind}.tmp")
    tmp.write_text(json.dumps(items, ensure_ascii=False, indent=1), "utf-8")
    os.replace(tmp, f)


def _views(pid):  # 这个零件已经有哪些朝向的图（以硬盘为准）
    d = DATA / "parts" / pid
    return sorted(p.stem for p in d.glob("*.png")) if d.is_dir() else []


def library():
    """整份素材库：字段清单 + 动作类型 + 骨架模板 + 各类内容。管理端和 toonflow 节点都读这一个接口。"""
    rig = _load("rigs")[0]
    templates = {k: {"name": v["name"], "fields": v["fields"] + [dict(DUR, default=v["dur"])]} for k, v in TEMPLATES.items()}
    return {"collections": COLLECTIONS, "templates": templates, "rig": rig,
            "items": {"motions": _load("motions"),
                      "parts": [{**p, "views": _views(p["id"])} for p in _load("parts")],
                      "rigs": [rig], "tools": tool_views()}}


def _params(base, got):
    if not isinstance(got, dict):
        raise Bad("参数格式不对")
    out = {}
    for f in TEMPLATES[base]["fields"] + [dict(DUR, default=TEMPLATES[base]["dur"])]:  # 时长没给 = 用这种动作的默认时长
        v = got.get(f["key"], f["default"])  # 没给的项用默认值
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not f["min"] <= v <= f["max"]:
            raise Bad(f"「{f['label']}」要在 {f['min']} 到 {f['max']} 之间")
        out[f["key"]] = float(v)
    return out


def _new_id(kind, items):  # 编号由服务端发，不认外面传进来的（编号会拼进文件路径）
    taken = {x["id"] for x in items}
    while True:
        iid = ("m-" if kind == "motions" else "p-") + secrets.token_hex(3)
        if iid not in taken:
            return iid


def save_item(kind, item):
    """新增或修改一项。带已有编号 = 修改；不带（或编号不存在）= 新增。返回存下来的那一项。"""
    if kind not in COLLECTIONS or COLLECTIONS[kind].get("readonly") or not isinstance(item, dict):
        raise Bad("这一类不能改")
    return _save_tool(item) if kind == "tools" else _save_content(kind, item)


def _save_content(kind, item):
    with LOCK:
        items = _load(kind)
        cur = next((x for x in items if x["id"] == item.get("id")), None)
        name = str(item.get("name", "")).strip()
        if not 1 <= len(name) <= 30:
            raise Bad("名称要 1 到 30 个字")
        new = {"id": cur["id"] if cur else _new_id(kind, items), "name": name}
        if cur and cur.get("builtin"):
            new["builtin"] = True
        if kind == "motions":
            base = item.get("base") or (cur or {}).get("base")
            if base not in TEMPLATES:
                raise Bad("没有这种动作类型")
            new["base"] = base
            new["params"] = _params(base, item.get("params") or {})
        else:
            slot = item.get("slot") or (cur or {}).get("slot")
            if slot not in [s["id"] for s in _load("rigs")[0]["slots"]]:
                raise Bad("请选一个零件位")
            new["slot"] = slot
        _dump(kind, [new if x["id"] == new["id"] else x for x in items] + ([] if cur else [new]))
    return {**new, "views": _views(new["id"])} if kind == "parts" else new


def delete_item(kind, iid):
    if kind not in COLLECTIONS or COLLECTIONS[kind].get("readonly"):
        raise Bad("这一类不能删")
    if kind == "tools":  # 工具的「恢复默认」= 去掉这个工具的修改
        with LOCK:
            ovs = _load("tools")
            if iid not in ovs:
                raise Bad("这个工具没有改过")
            del ovs[iid]
            _dump("tools", ovs)
        return
    with LOCK:
        items = _load(kind)
        cur = next((x for x in items if x["id"] == iid), None)
        if not cur:
            raise Bad("没找到这一项")
        if cur.get("builtin"):
            raise Bad("内置的动作不能删（可以改名、调参数）")
        _dump(kind, [x for x in items if x["id"] != iid])
        if kind == "parts":
            shutil.rmtree(DATA / "parts" / iid, ignore_errors=True)


# ---- 工具设置：工具是代码里带的（tool_defs/），这里只管被改过的部分 ----
VIEW_KEYS = ("id", "label", "type", "min", "max", "step", "options")  # 管理端画「默认值」控件要知道的参数信息


def _effective(t, ov):
    """工具定义盖上修改后的名称、说明、参数默认值。"""
    return (ov.get("name", t["name"]), ov.get("desc", t["desc"]),
            [{**p, "default": ov.get("defaults", {}).get(p["id"], p.get("default"))} for p in t["params"]])


def tool_views():  # 管理端看到的工具
    ovs, out = _load("tools"), []
    for t in REGISTRY:
        ov = ovs.get(t["id"], {})
        name, desc, params = _effective(t, ov)
        out.append({"id": t["id"], "builtin": True, "overridden": bool(ov), "hidden": bool(ov.get("hidden")), "name": name, "desc": desc,
                    "params": [{**{k: p[k] for k in VIEW_KEYS if k in p}, "default": p["default"]} for p in params]})
    return out


def tools_with_settings():
    """/api/tools 用：代码里的工具定义盖上管理端改过的设置，隐藏的不返回。网页和 toonflow 节点看到的都是这一份。"""
    ovs, out = _load("tools"), []
    for t in REGISTRY:
        ov = ovs.get(t["id"], {})
        if ov.get("hidden"):
            continue
        name, desc, params = _effective(t, ov)
        out.append({"id": t["id"], "name": name, "desc": desc, "slots": t["slots"], "outputs": t["outputs"], "params": params,
                    "anim": t.get("anim"), "multi": any(s.get("multi") for s in t["slots"])})
    return out


def _default_ok(p, v):
    """工具参数的默认值合不合这个参数自己的规矩（范围、选项）。返回 False = 这一种参数的默认值不在这里改。"""
    kind = p["type"]
    if kind == "number":
        lo, hi = p.get("min", -math.inf), p.get("max", math.inf)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not lo <= v <= hi:
            raise Bad(f"「{p['label']}」要填 {lo:g} 到 {hi:g} 之间的数" if math.isfinite(lo) and math.isfinite(hi) else f"「{p['label']}」填的不对")
    elif kind == "select":
        if v not in [o[0] for o in p["options"]]:
            raise Bad(f"「{p['label']}」没有这个选项")
    elif kind == "checkbox":
        if not isinstance(v, bool):
            raise Bad(f"「{p['label']}」只能是要或不要")
    elif kind == "text":
        if not isinstance(v, str) or len(v) > 200:
            raise Bad(f"「{p['label']}」最多 200 个字")
    else:
        return False  # 取色、文件挑选
    return True


def _save_tool(item):
    t = next((x for x in REGISTRY if x["id"] == item.get("id")), None)
    if not t:
        raise Bad("没有这个工具（工具是代码里带的，不能在这里新增）")
    cur = _load("tools").get(t["id"], {})
    name, desc = str(item.get("name", cur.get("name", t["name"]))).strip(), str(item.get("desc", cur.get("desc", t["desc"]))).strip()
    hidden = item.get("hidden", cur.get("hidden", False))  # 没写的项保持原样（管理端总是全给；AI 调接口可以只给要改的）
    if not 1 <= len(name) <= 30:
        raise Bad("名称要 1 到 30 个字")
    if len(desc) > 200:
        raise Bad("说明最多 200 个字")
    if not isinstance(hidden, bool):
        raise Bad("「隐藏」只能是要或不要")
    got = item.get("defaults") or {}
    if not isinstance(got, dict):
        raise Bad("参数默认值的格式不对")
    defaults = {p["id"]: got[p["id"]] for p in t["params"] if p["id"] in got and _default_ok(p, got[p["id"]])}
    with LOCK:
        ovs = _load("tools")
        ovs[t["id"]] = {"name": name, "desc": desc, "hidden": hidden, **({"defaults": defaults} if defaults else {})}
        _dump("tools", ovs)
    return next(x for x in tool_views() if x["id"] == t["id"])


def save_image(pid, view, data):
    with LOCK:
        if pid not in [p["id"] for p in _load("parts")]:
            raise Bad("没找到这个零件")
        if view not in _load("rigs")[0]["views"]:
            raise Bad("没有这个朝向")
        try:
            im = Image.open(io.BytesIO(data))
            im.load()
        except Exception:
            raise Bad("这不是一张能打开的图")
        if max(im.size) > MAX_SIDE:
            raise Bad(f"图太大了（{im.width} × {im.height}），最长边不要超过 {MAX_SIDE}")
        d = DATA / "parts" / pid
        d.mkdir(parents=True, exist_ok=True)
        im.convert("RGBA").save(d / f"{view}.png")  # 一律转成透明底 PNG，文件名固定为「朝向.png」
    return {"views": _views(pid)}


def remove_image(pid, view):
    with LOCK:
        if pid not in [p["id"] for p in _load("parts")] or view not in _load("rigs")[0]["views"]:
            raise Bad("没有这一项")
        (DATA / "parts" / pid / f"{view}.png").unlink(missing_ok=True)
    return {"views": _views(pid)}


def image_file(pid, view):
    if not ID_OK.match(pid) or view not in _load("rigs")[0]["views"]:  # 路径里的东西先验过再拼路径
        return None
    p = DATA / "parts" / pid / f"{view}.png"
    return p if p.is_file() else None


# ---- 接口：只用 GET / POST，和跨页面放行的范围一致 ----
router = APIRouter(prefix="/api/library")


@router.get("")
def get_library():
    return library()


@router.post("/save")
def save(payload: dict = Body(...)):
    try:
        return {"item": save_item(str(payload.get("collection")), payload.get("item"))}
    except Bad as e:
        return JSONResponse({"error": str(e)}, status_code=400)


@router.post("/delete")
def delete(payload: dict = Body(...)):
    try:
        delete_item(str(payload.get("collection")), str(payload.get("id")))
    except Bad as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    return {"ok": True}


@router.post("/parts/{pid}/image")
async def upload(pid: str, view: str = Form(...), file: UploadFile = File(...)):
    try:
        return save_image(pid, view, await file.read())
    except Bad as e:
        return JSONResponse({"error": str(e)}, status_code=400)


@router.post("/parts/{pid}/image/remove")
def remove(pid: str, payload: dict = Body(...)):
    try:
        return remove_image(pid, str(payload.get("view")))
    except Bad as e:
        return JSONResponse({"error": str(e)}, status_code=400)


@router.get("/parts/{pid}/image")
def image(pid: str, view: str):
    p = image_file(pid, view)
    if not p:
        return JSONResponse({"error": "这张图还没有"}, status_code=404)
    return FileResponse(p, headers={"Cache-Control": "no-cache"})


def selfcheck():
    global DATA
    DATA = Path(tempfile.mkdtemp()) / "lib"
    lib = library()
    assert len(lib["items"]["motions"]) == 6 and lib["rig"]["id"] == "humanoid"
    m = save_item("motions", {"name": "潜行", "base": "walk", "params": {"amp": 12, "arm": 0}})
    assert m["id"] != "walk" and m["params"]["arm"] == 0 and m["params"]["lift"] == 52 and m["params"]["dur"] == 0.9  # 新动作：没给的项用这种动作的默认值
    for bad in [{"name": "", "base": "walk"}, {"name": "x", "base": "nope"}, {"name": "x", "base": "walk", "params": {"amp": 999}}]:
        try:
            save_item("motions", bad)
            raise SystemExit(f"应该拒绝: {bad}")
        except Bad:
            pass
    w = save_item("motions", {"id": "walk", "name": "走路", "base": "walk", "params": {"amp": 20}})
    assert w["id"] == "walk" and w["builtin"] and w["params"]["amp"] == 20  # 内置动作能改参数
    try:
        delete_item("motions", "walk")
        raise SystemExit("内置动作不应该能删")
    except Bad:
        pass
    try:
        save_item("parts", {"name": "剑", "slot": "nope"})
        raise SystemExit("坏的零件位应该拒绝")
    except Bad:
        pass
    p = save_item("parts", {"name": "剑", "slot": "weapon"})
    buf = io.BytesIO()
    Image.new("RGBA", (8, 8), (255, 0, 255, 255)).save(buf, "PNG")
    assert "右" in save_image(p["id"], "右", buf.getvalue())["views"]
    assert image_file(p["id"], "右").is_file() and image_file(p["id"], "上") is None
    assert image_file("../../etc", "右") is None  # 编号里塞路径：不给过
    try:
        save_image(p["id"], "斜", buf.getvalue())
        raise SystemExit("坏的朝向应该拒绝")
    except Bad:
        pass
    assert "右" not in remove_image(p["id"], "右")["views"] and image_file(p["id"], "右") is None  # 去掉一张图
    save_image(p["id"], "右", buf.getvalue())
    delete_item("parts", p["id"])
    assert not (DATA / "parts" / p["id"]).exists()

    # 工具设置：改名称和参数默认值 → /api/tools 跟着变；隐藏的不出现在 /api/tools；恢复默认 = 回到代码里的
    def default_of(tool, pid):
        return next(q for q in tool["params"] if q["id"] == pid)["default"]

    cut = next(x for x in REGISTRY if x["id"] == "sheet-cut")
    assert len(tool_views()) == len(REGISTRY) and not any(x["overridden"] for x in tool_views())
    t = save_item("tools", {"id": "sheet-cut", "name": "切帧（改）", "desc": "d", "hidden": False, "defaults": {"cols": 5, "out_prefix": "f", "order": "x"}})
    served = next(x for x in tools_with_settings() if x["id"] == "sheet-cut")
    assert t["overridden"] and t["name"] == served["name"] == "切帧（改）"
    assert [q["id"] for q in served["params"]] == [q["id"] for q in cut["params"]]  # 参数清单原样，只换了默认值
    assert default_of(served, "cols") == 5 and default_of(served, "rows") == 5 and default_of(served, "out_prefix") == "f"
    assert "order" not in _load("tools")["sheet-cut"].get("defaults", {})  # 文件挑选的默认值不在这里改：忽略
    for bad in [{"id": "nope", "name": "x"}, {"id": "sheet-cut", "name": "x", "defaults": {"cols": 999}},
                {"id": "align-frames", "name": "x", "defaults": {"anchor": "nope"}}, {"id": "sheet-cut", "name": ""},
                {"id": "sheet-cut", "name": "x", "hidden": "yes"}, {"id": "sheet-cut", "name": "x", "defaults": {"cols": True}}]:
        try:
            save_item("tools", bad)
            raise SystemExit(f"应该拒绝: {bad}")
        except Bad:
            pass
    save_item("tools", {"id": "trim-alpha", "name": "裁透明边", "hidden": True})
    assert [x["id"] for x in tools_with_settings()] == [x["id"] for x in REGISTRY if x["id"] != "trim-alpha"]
    delete_item("tools", "trim-alpha")
    assert len(tools_with_settings()) == len(REGISTRY) and not next(x for x in tool_views() if x["id"] == "trim-alpha")["overridden"]
    delete_item("tools", "sheet-cut")
    assert default_of(next(x for x in tools_with_settings() if x["id"] == "sheet-cut"), "cols") == default_of(cut, "cols")
    part = save_item("tools", {"id": "sheet-cut", "defaults": {"cols": 4}})  # 只给要改的：名称、说明保持原样
    assert part["name"] == cut["name"] and part["desc"] == cut["desc"] and not part["hidden"] and default_of(part, "cols") == 4
    delete_item("tools", "sheet-cut")
    try:
        delete_item("tools", "sheet-cut")  # 没改过的工具没有「默认」可恢复
        raise SystemExit("没改过的工具不应该能恢复默认")
    except Bad:
        pass
    print("素材库自检通过")


if __name__ == "__main__":
    selfcheck()