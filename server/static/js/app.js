// 入口装配：工具列表 → 表单 → 提交 → 结果（网络走 api.js，渲染走 ui.js）
import { listTools, runTool } from "./api.js";
import { $, collectParams, mountDropzone, renderParams, renderResult, renderToolHeader,
         renderToolList, setBusy, showError } from "./ui.js";

let cur = null;
let pickedFiles = [];

function onFiles(files) {
  pickedFiles = files;
}

async function pick(t) {
  cur = t;
  renderToolHeader(t);
  renderParams(t);
  $("#result").style.display = "none";
  showError("");
  pickedFiles = [];
  mountDropzone($("#dropzone"), { multi: !!t.multi, onFiles });
}

$("#go").onclick = async () => {
  setBusy(true);
  showError("");
  try {
    if (!pickedFiles.length) throw new Error("请先选择或拖入文件");
    const params = collectParams(cur);
    const j = await runTool(cur.id, pickedFiles, params);
    renderResult(j.job, j.files);
  } catch (ex) {
    showError(ex.message);
  }
  setBusy(false);
};

(async () => {
  const { tools } = await listTools();
  renderToolList(tools, pick);
})();
