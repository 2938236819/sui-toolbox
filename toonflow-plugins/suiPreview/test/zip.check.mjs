// 自检「PNG 序列」导出用的打包函数：node toonflow-plugins/suiPreview/test/zip.check.mjs
// 逐项核对打出来的 zip：每个文件头里的校验值（和 Node 自己的 zlib 独立算出来的比）、大小、名字、内容、偏移都要对得上
import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import { zip } from "../src/zip.ts";

const files = [["frame_001.png", new TextEncoder().encode("hello png")], ["frame_002.png", Uint8Array.from({ length: 5000 }, (_, i) => (i * 7 + 3) & 255)]];
const out = zip(files.map(([name, data]) => ({ name, data })));
const view = new DataView(out.buffer);
let at = 0;
for (const [name, data] of files) {
  assert.equal(view.getUint32(at, true), 0x04034b50, "文件头标记");
  const nameLength = view.getUint16(at + 26, true);
  assert.equal(new TextDecoder().decode(out.subarray(at + 30, at + 30 + nameLength)), name, "文件名");
  assert.equal(view.getUint32(at + 14, true), crc32(data), "校验值");
  assert.equal(view.getUint32(at + 18, true), data.length, "大小");
  assert.deepEqual(out.subarray(at + 30 + nameLength, at + 30 + nameLength + data.length), data, "内容原样");
  at += 30 + nameLength + data.length;
}
assert.equal(view.getUint32(out.length - 22, true), 0x06054b50, "结尾标记");
assert.equal(view.getUint16(out.length - 12, true), files.length, "文件数");
assert.equal(view.getUint32(out.length - 6, true), at, "目录的位置");
let start = 0; // 目录里每一项记的「这一项在文件里的位置」要指回各自的文件头
for (const [i, [name, data]] of files.entries()) {
  const entry = at + files.slice(0, i).reduce((n, [previous]) => n + 46 + previous.length, 0);
  assert.equal(view.getUint32(entry + 42, true), start, "目录项指向的位置");
  assert.equal(new TextDecoder().decode(out.subarray(entry + 46, entry + 46 + name.length)), name, "目录项的文件名");
  start += 30 + name.length + data.length;
}
console.log("zip selfcheck OK:", out.length, "bytes");
