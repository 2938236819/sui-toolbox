"""tool_defs 包：本目录每个文件 import 即注册（文件末尾 register(...)）。加新工具 = 本目录放一个文件，不用改这里。"""
import importlib
import pkgutil

for _module in pkgutil.iter_modules(__path__):
    importlib.import_module(f"{__name__}.{_module.name}")
