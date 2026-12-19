import { createNodeConfig } from "@toonflow/nodes-scaffold";
import plugin from "./plugin.json";

// 插件的清单在 plugin.json（toonflow 自带的插件编译工具只认它，不用这个文件）；这里从它读，免得两处各写一份
export default createNodeConfig(
  {
    name: plugin.name,
    displayName: plugin.displayName,
    author: plugin.author,
    github: plugin.github,
    configRules: plugin.configRules,
  },
  import.meta.url,
);
