// Minimal reader for the PTCF patch format used by the ZOOM MS Plus pedals.
// Layout from ZOOM-MultiStomp-Patch-Studio docs/zptc-reverse-engineering.md:
//
//   0x00 "PTCF"   0x04 u32 size   0x08 u32 version   0x0C u32 slot count
//   0x10 10 bytes target mask / metadata
//   0x1A 10 chars short name
//   0x24 slot count × u32 effect ID
//   then blocks [tag(4)][u32 length][data]: TXJ1, TXE1, EDTB, PRM2, NAME
//
// EDTB holds 24 bytes per slot; bit 0 of each block is the effect's ON/OFF.

import { effectName } from './effects-ms70cdrp.js';

const ascii = (bytes) => String.fromCharCode(...bytes).replace(/\0.*$/s, '').trimEnd();

export function parsePatch(bytes) {
  if (!bytes || bytes.length < 0x24) return { valid: false, name: '', effects: [] };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(bytes.slice(0, 4)) !== 'PTCF') return { valid: false, name: '', effects: [] };

  const size = view.getUint32(4, true);
  const slots = view.getUint32(12, true);
  if (slots > 16 || 0x24 + slots * 4 > bytes.length) return { valid: false, name: '', effects: [] };

  const shortName = ascii(bytes.slice(0x1a, 0x24));
  const ids = [];
  for (let i = 0; i < slots; i++) ids.push(view.getUint32(0x24 + i * 4, true));

  const blocks = {};
  let p = 0x24 + slots * 4;
  const end = Math.min(size || bytes.length, bytes.length);
  while (p + 8 <= end) {
    const tag = ascii(bytes.slice(p, p + 4));
    const len = view.getUint32(p + 4, true);
    if (!/^[A-Z0-9]{4}$/.test(tag) || p + 8 + len > end) break;
    blocks[tag] = bytes.slice(p + 8, p + 8 + len);
    p += 8 + len;
  }

  const name = blocks.NAME ? ascii(blocks.NAME) : shortName;
  const edtb = blocks.EDTB;
  const effects = ids
    .map((id, i) => ({
      slot: i,
      id,
      name: effectName(id),
      on: edtb && edtb.length >= (i + 1) * 24 ? (edtb[i * 24] & 1) === 1 : true,
    }))
    // slot 0 with ID 0 is the BLANK placeholder Handy Guitar Lab adds
    .filter((fx) => fx.id !== 0);

  return { valid: true, size, name: name || shortName, shortName, effects };
}

// Build a PTCF patch. Only used by the simulated pedal, so it does not need to
// match every metadata byte of the real format, just be parseable the same way.
export function buildPatch(name, effectIds, onFlags = []) {
  const slots = effectIds.length;
  const enc = (s, n) => Array.from({ length: n }, (_, i) => (i < s.length ? s.charCodeAt(i) & 0x7f : 0));
  const block = (tag, data) => {
    const head = new Uint8Array(8);
    head.set(enc(tag, 4));
    new DataView(head.buffer).setUint32(4, data.length, true);
    return [...head, ...data];
  };
  const edtb = new Uint8Array(slots * 24);
  effectIds.forEach((id, i) => {
    // bit 0 ON/OFF, bits 1–29 effect ID, then packed parameters (left at 0)
    const v = ((id & 0x1fffffff) << 1 | (onFlags[i] === false ? 0 : 1)) >>> 0;
    new DataView(edtb.buffer).setUint32(i * 24, v, true);
  });

  const head = new Uint8Array(0x24 + slots * 4);
  head.set(enc('PTCF', 4));
  const hv = new DataView(head.buffer);
  hv.setUint32(8, 2, true);
  hv.setUint32(12, slots, true);
  hv.setUint32(0x10, 0x00040000, true); // MS-70CDR+ target mask seen in hardware exports
  head.set(enc(name.toUpperCase().padEnd(10, ' '), 10), 0x1a);
  effectIds.forEach((id, i) => hv.setUint32(0x24 + i * 4, id, true));

  const body = [
    ...block('TXJ1', []),
    ...block('TXE1', []),
    ...block('EDTB', [...edtb]),
    ...block('PRM2', new Array(32).fill(0)),
    ...block('NAME', enc(name, 32)),
  ];
  const out = new Uint8Array(head.length + body.length);
  out.set(head);
  out.set(body, head.length);
  new DataView(out.buffer).setUint32(4, out.length, true);
  return out;
}
