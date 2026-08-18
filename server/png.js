// PNG 元数据读写：tEXt / zTXt / iTXt 块解析与注入（CRC32 实现）
import zlib from 'node:zlib';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// CRC32 表
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'latin1');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

export function isPng(buf) {
  return buf && buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG);
}

// 读取 PNG 中所有文本元数据，返回 { keyword: value }
export function readPngMetadata(buf) {
  if (!isPng(buf)) return {};
  const result = {};
  let offset = 8;
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('latin1', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const data = buf.subarray(dataStart, dataStart + length);
    if (type === 'tEXt') {
      const sep = data.indexOf(0);
      const key = data.toString('latin1', 0, sep);
      const val = data.toString('latin1', sep + 1);
      result[key] = val;
    } else if (type === 'zTXt') {
      const sep = data.indexOf(0);
      const key = data.toString('latin1', 0, sep);
      const cmf = data[sep + 1];
      const compressed = data.subarray(sep + 2);
      if (cmf === 0) result[key] = zlib.inflateSync(compressed).toString('latin1');
    } else if (type === 'iTXt') {
      const sep = data.indexOf(0);
      const key = data.toString('latin1', 0, sep);
      const compFlag = data[sep + 1];
      const compMethod = data[sep + 2];
      let p = sep + 3;
      const langEnd = data.indexOf(0, p); p = langEnd + 1;
      const transEnd = data.indexOf(0, p); p = transEnd + 1;
      const textBytes = data.subarray(p);
      if (compFlag === 1 && compMethod === 0) result[key] = zlib.inflateSync(textBytes).toString('utf8');
      else result[key] = textBytes.toString('utf8');
    }
    offset = dataStart + length + 4;
    if (type === 'IEND') break;
  }
  return result;
}

// 生成一张合法的 1x1 占位 PNG（无原生依赖，避免手写 base64 出错）
export function makeBlankPng() {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const raw = Buffer.from([0, 200, 120, 40]);
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([sig, makeChunk('IHDR', ihdr), makeChunk('IDAT', idat), makeChunk('IEND', Buffer.alloc(0))]);
}

// 在 IEND 前注入一条 tEXt 元数据（覆盖同名旧块），返回新 Buffer
export function writePngMetadata(buf, keyword, value) {
  if (!isPng(buf)) throw new Error('不是有效的 PNG 文件');
  const chunk = makeChunk('tEXt', Buffer.from(keyword + '\0' + value, 'latin1'));
  // 找到 IEND 位置，从后往前定位：IEND 块 = 4(length)+4(type)+0+4(crc)=12 字节
  const iendPos = buf.length - 12;
  return Buffer.concat([buf.subarray(0, iendPos), chunk, buf.subarray(iendPos)]);
}
