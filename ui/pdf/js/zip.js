/* Minimal ZIP writer (stored, no compression): enough to hand several results over as one file. */
"use strict";

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const ZIP_VERSION = 20;
const ZIP_UTF8_NAMES = 0x0800;
/* Fixed timestamp (12:00:00, 2025-01-01) so the same files always give the same bytes. */
const ZIP_TIME = 0x6000;
const ZIP_DATE = 0x5a21;

function localHeader(name, crc, size) {
  const h = new DataView(new ArrayBuffer(30));
  h.setUint32(0, 0x04034b50, true);
  h.setUint16(4, ZIP_VERSION, true);
  h.setUint16(6, ZIP_UTF8_NAMES, true);
  h.setUint16(10, ZIP_TIME, true);
  h.setUint16(12, ZIP_DATE, true);
  h.setUint32(14, crc, true);
  h.setUint32(18, size, true);
  h.setUint32(22, size, true);
  h.setUint16(26, name.length, true);
  return new Uint8Array(h.buffer);
}
function centralHeader(c) {
  const h = new DataView(new ArrayBuffer(46));
  h.setUint32(0, 0x02014b50, true);
  h.setUint16(4, ZIP_VERSION, true);
  h.setUint16(6, ZIP_VERSION, true);
  h.setUint16(8, ZIP_UTF8_NAMES, true);
  h.setUint16(12, ZIP_TIME, true);
  h.setUint16(14, ZIP_DATE, true);
  h.setUint32(16, c.crc, true);
  h.setUint32(20, c.size, true);
  h.setUint32(24, c.size, true);
  h.setUint16(28, c.name.length, true);
  h.setUint32(42, c.offset, true);
  return new Uint8Array(h.buffer);
}
function endRecord(count, centralSize, centralStart) {
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, count, true);
  end.setUint16(10, count, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, centralStart, true);
  return new Uint8Array(end.buffer);
}

/* files: [{name, bytes}] -> application/zip Blob */
function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const push = (u8) => {
    parts.push(u8);
    offset += u8.length;
  };
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.bytes);
    central.push({ name, crc, size: f.bytes.length, offset });
    push(localHeader(name, crc, f.bytes.length));
    push(name);
    push(f.bytes);
  }
  const start = offset;
  for (const c of central) {
    push(centralHeader(c));
    push(c.name);
  }
  push(endRecord(central.length, offset - start, start));
  return new Blob(parts, { type: "application/zip" });
}
