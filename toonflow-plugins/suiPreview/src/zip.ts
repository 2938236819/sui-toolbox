/** 把若干文件打成一个 zip（给「PNG 序列」导出用）。只存不压缩——PNG 本身已经压过了；按 zip 格式手写最简结构，不引第三方库。
 * 自检：node toonflow-plugins/suiPreview/test/zip.check.mjs */
export type ZipEntry = { name: string; data: Uint8Array };

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data: Uint8Array): number => {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

// zip 里的多字节数字一律小端
const u16 = (v: number) => [v & 255, (v >>> 8) & 255];
const u32 = (v: number) => [...u16(v), ...u16(v >>> 16)];
const time = new Date();
const stamp = [...u16((time.getHours() << 11) | (time.getMinutes() << 5) | (time.getSeconds() >> 1)), ...u16(((time.getFullYear() - 1980) << 9) | ((time.getMonth() + 1) << 5) | time.getDate())];

export function zip(entries: ZipEntry[]): Uint8Array {
  const parts: Uint8Array[] = [], directory: Uint8Array[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBytes = new TextEncoder().encode(name), sum = crc32(data), head = [20, 0, 0, 0, 0, 0, ...stamp, ...u32(sum), ...u32(data.length), ...u32(data.length), ...u16(nameBytes.length)];
    const local = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...head, 0, 0, ...nameBytes]); // 版本 2.0、不压缩、无附加数据
    directory.push(new Uint8Array([0x50, 0x4b, 0x01, 0x02, ...head.slice(0, 2), ...head, ...Array<number>(12).fill(0), ...u32(offset), ...nameBytes])); // 中央目录里多记了：在哪个盘、属性、这一项在文件里的位置
    parts.push(local, data);
    offset += local.length + data.length;
  }
  const dirSize = directory.reduce((n, d) => n + d.length, 0);
  const end = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, ...u16(entries.length), ...u16(entries.length), ...u32(dirSize), ...u32(offset), 0, 0]);
  const out = new Uint8Array(offset + dirSize + end.length);
  let at = 0;
  for (const part of [...parts, ...directory, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
