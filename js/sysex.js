// Low-level SysEx helpers for ZOOM MS Plus pedals.
// 7-bit packing and CRC32 framing as documented by zoom-zt2 (mungewell, MIT,
// https://github.com/mungewell/zoom-zt2) and zoom-explorer (Thomas Hammer, MIT,
// https://github.com/thammer/zoom-explorer). Full notices in THIRD-PARTY-NOTICES.md.
// Not documented or supported by ZOOM.

export const hex = (bytes) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');

// 8-bit → 7-bit: per group of up to 7 bytes, one byte with their high bits
// (first byte's bit 7 → 0x40, second → 0x20, …) followed by the bytes masked to 7 bits.
export function pack(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 7) {
    const group = Array.from(data.slice(i, i + 7));
    let hi = 0;
    group.forEach((b, k) => { hi |= (b & 0x80) >> (k + 1); });
    out.push(hi, ...group.map((b) => b & 0x7f));
  }
  return out;
}

export function unpack(packed, length) {
  const out = new Uint8Array(length);
  let n = 0;
  for (let i = 0; i < packed.length && n < length; i += 8) {
    const hi = packed[i];
    for (let k = 0; k < 7 && i + 1 + k < packed.length && n < length; k++) {
      out[n++] = packed[i + 1 + k] | ((hi & (0x40 >> k)) ? 0x80 : 0);
    }
  }
  return n === length ? out : out.slice(0, n);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// The pedal frames patch data with the CRC32 register *before* the final XOR,
// sent as five 7-bit groups, lowest first.
export function crcToSysex(data) {
  const c = (crc32(data) ^ 0xffffffff) >>> 0;
  return [c & 0x7f, (c >>> 7) & 0x7f, (c >>> 14) & 0x7f, (c >>> 21) & 0x7f, (c >>> 28) & 0x0f];
}

export function crcFromSysex(tail) {
  const c = (tail[0] | (tail[1] << 7) | (tail[2] << 14) | (tail[3] << 21) | ((tail[4] & 0x0f) << 28)) >>> 0;
  return (c ^ 0xffffffff) >>> 0;
}

export const lo7 = (n) => n & 0x7f;
export const hi7 = (n) => (n >> 7) & 0x7f;
export const u14 = (lo, hi) => lo | (hi << 7);

export function toBase64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromBase64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
