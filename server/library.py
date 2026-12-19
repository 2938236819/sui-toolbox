"""素材库：动作库、零件库、骨架模板。网页管理端给人用，toonflow 节点来读同一份数据。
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
import tempfile
import threading
from pathlib import Path

from fastapi import APIRouter, Body, File, Form, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from PIL import Image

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
    "slots": [{"id": "head", "name": "头"}, {"id": "hair", "name": "头饰"}, {"id": "body", "name": "身体"},
              {"id": "arm", "name": "手臂"}, {"id": "leg", "name": "腿"}, {"id": "hem", "name": "下摆"},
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
}

# ---- 字段清单：管理端照它画列表和表单。type：text 文字 / select 下拉（options 写死，或 from = 从哪拿）/ sliders / images ----
COLLECTIONS = {
    "motions": {"label": "动作库", "item": "动作", "new": "copy", "fields": [
        {"key": "name", "label": "名称", "type": "text"},
        {"key": "base", "label": "动作类型", "type": "select", "options": [[k, v["name"]] for k, v in TEMPLATES.items()]},
        {"key": "params", "type": "sliders", "from": "templates"}]},
    "parts": {"label": "零件库", "item": "零件", "new": "blank", "fields": [
        {"key": "name", "label": "名称", "type": "text"},
        {"key": "slot", "label": "零件位", "type": "select", "from": "rig.slots"},
        {"key": "images", "label": "零件图", "type": "images", "from": "rig.views"}]},
    "rigs": {"label": "骨架模板", "item": "骨架", "readonly": True,
             "fields": [{"key": "name", "label": "名称", "type": "text"}]},
}
# ---- 存盘：整份读、整份写；先写临时文件再改名，中途断电也不会留下半个文件 ----
def _load(kind):
    if kind not in DEFAULTS:
        raise Bad("没有这一类")
    f = DATA / f"{kind}.json"
    if not f.exists():
        _dump(kind, DEFAULTS[kind])
    return json.loads(f.read_text("utf-8"))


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
    """整份素材库：字段清单 + 动作类型 + 骨架模板 + 三类内容。管理端和 toonflow 节点都读这一个接口。"""
    rig = _load("rigs")[0]
    templates = {k: {"name": v["name"], "fields": v["fields"] + [dict(DUR, default=v["dur"])]} for k, v in TEMPLATES.items()}
    return {"collections": COLLECTIONS, "templates": templates, "rig": rig,
            "items": {"motions": _load("motions"),
                      "parts": [{**p, "views": _views(p["id"])} for p in _load("parts")],
                      "rigs": [rig]}}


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
    print("素材库自检通过")


if __name__ == "__main__":
    selfcheck()