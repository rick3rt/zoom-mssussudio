// Reader/writer for the PTCF patch format used by the ZOOM MS Plus pedals.
//
// Portions are ported from zoom-explorer src/ZoomPatch.ts: the EDTB parameter
// widths, the PRM2 slot masks and edit-slot pattern (effectSlotToPrm2BitPattern),
// and the rules for moving, adding and deleting effects.
// MIT License, Copyright (c) 2024-2025 Thomas Hammer. https://github.com/thammer/zoom-explorer
// Full notice in THIRD-PARTY-NOTICES.md.
// Format notes also from ZOOM-MultiStomp-Patch-Studio (tongatron),
// docs/zptc-reverse-engineering.md: https://github.com/tongatron/ZOOM-MultiStomp-Patch-Studio
//
// Layout:
//
//   0x00 "PTCF"   0x04 u32 size   0x08 u32 version   0x0C u32 slot count
//   0x10 10 bytes target mask / metadata
//   0x1A 10 chars short name
//   0x24 slot count × u32 effect ID
//   then blocks [tag(4)][u32 length][data]: TXJ1, TXE1, EDTB, PRM2, NAME
//
// EDTB holds 24 bytes per slot, read as one 192-bit little-endian integer.
// From the least significant bit: ON/OFF (1), effect ID (29), then 19 parameter
// fields with the widths below; the last 3 bits are unused.

import { effectName } from './effects-ms70cdrp.js';

// from zoom-explorer ZoomPatch.ts (MIT, Thomas Hammer)
export const PARAM_WIDTHS = [12, 12, 12, 12, 12, 8, 8, 8, 12, 8, 8, 8, 12, 8, 8, 8, 1, 1, 1];
const ENTRY = 24;

const ascii = (bytes) => String.fromCharCode(...bytes).replace(/\0.*$/s, '').trimEnd();

export function decodeEntry(bytes) {
  let v = 0n;
  for (let i = ENTRY - 1; i >= 0; i--) v = (v << 8n) | BigInt(bytes[i] ?? 0);
  const on = (v & 1n) === 1n; v >>= 1n;
  const id = Number(v & 0x1fffffffn); v >>= 29n;
  const params = PARAM_WIDTHS.map((w) => {
    const x = Number(v & ((1n << BigInt(w)) - 1n));
    v >>= BigInt(w);
    return x;
  });
  return { on, id, params, rest: v };
}

export function encodeEntry({ on, id, params = [], rest = 0n }) {
  let v = rest;
  for (let i = PARAM_WIDTHS.length - 1; i >= 0; i--) {
    const w = BigInt(PARAM_WIDTHS[i]);
    v = (v << w) | (BigInt(params[i] ?? 0) & ((1n << w) - 1n));
  }
  v = (v << 29n) | BigInt(id & 0x1fffffff);
  v = (v << 1n) | (on ? 1n : 0n);
  const out = new Uint8Array(ENTRY);
  for (let i = 0; i < ENTRY; i++) { out[i] = Number(v & 0xffn); v >>= 8n; }
  return out;
}

// Locate header fields and blocks; null if this is not a PTCF patch.
function layout(bytes) {
  if (!bytes || bytes.length < 0x24 || ascii(bytes.slice(0, 4)) !== 'PTCF') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = view.getUint32(4, true);
  const slots = view.getUint32(12, true);
  if (slots > 16 || 0x24 + slots * 4 > bytes.length) return null;
  const ids = [];
  for (let i = 0; i < slots; i++) ids.push(view.getUint32(0x24 + i * 4, true));
  const blocks = {};
  let p = 0x24 + slots * 4;
  const end = Math.min(size || bytes.length, bytes.length);
  while (p + 8 <= end) {
    const tag = ascii(bytes.slice(p, p + 4));
    const len = view.getUint32(p + 4, true);
    if (!/^[A-Z0-9]{4}$/.test(tag) || p + 8 + len > end) break;
    blocks[tag] = { offset: p + 8, length: len };
    p += 8 + len;
  }
  return { size, slots, ids, blocks };
}

export function parsePatch(bytes) {
  const l = layout(bytes);
  if (!l) return { valid: false, name: '', effects: [] };
  const block = (tag) => l.blocks[tag] && bytes.slice(l.blocks[tag].offset, l.blocks[tag].offset + l.blocks[tag].length);
  const shortName = ascii(bytes.slice(0x1a, 0x24));
  const nameBlock = block('NAME');
  const edtb = block('EDTB');
  const effects = l.ids
    .map((id, slot) => {
      const entry = edtb && edtb.length >= (slot + 1) * ENTRY ? decodeEntry(edtb.slice(slot * ENTRY, (slot + 1) * ENTRY)) : null;
      return { slot, id, name: effectName(id), on: entry ? entry.on : true, params: entry ? entry.params : [] };
    })
    // slot 0 with ID 0 is the BLANK placeholder Handy Guitar Lab adds
    .filter((fx) => fx.id !== 0);
  const name = (nameBlock ? ascii(nameBlock) : '') || shortName;
  // the effect the pedal's display shows (PRM2 edit slot), null when unknown
  const edit = prm2Info(bytes)?.editSlot;
  const editSlot = edit != null && effects.some((fx) => fx.slot === edit) ? edit : null;
  return { valid: true, size: l.size, name, shortName, effects, editSlot };
}

// Returns a copy of the patch with one effect value changed, using the same
// numbering as the pedal's live edit message: 0 = on/off, 2.. = parameter 1..
export function withEffectValue(bytes, slot, number, value) {
  const l = layout(bytes);
  const edtb = l?.blocks.EDTB;
  if (!edtb || (slot + 1) * ENTRY > edtb.length) return bytes;
  const at = edtb.offset + slot * ENTRY;
  const entry = decodeEntry(bytes.slice(at, at + ENTRY));
  if (number === 0) entry.on = value !== 0;
  else if (number >= 2 && number - 2 < PARAM_WIDTHS.length) entry.params[number - 2] = value;
  else return bytes;
  const out = bytes.slice();
  out.set(encodeEntry(entry), at);
  return out;
}

// Build a PTCF patch. Only used by the simulated pedal, so it does not need to
// match every metadata byte of the real format, just be parseable the same way.
export function buildPatch(name, effectIds, onFlags = [], params = []) {
  const slots = effectIds.length;
  const enc = (s, n) => Array.from({ length: n }, (_, i) => (i < s.length ? s.charCodeAt(i) & 0x7f : 0));
  const block = (tag, data) => {
    const head = new Uint8Array(8);
    head.set(enc(tag, 4));
    new DataView(head.buffer).setUint32(4, data.length, true);
    return [...head, ...data];
  };
  const edtb = [];
  effectIds.forEach((id, i) => edtb.push(...encodeEntry({ on: onFlags[i] !== false, id, params: params[i] })));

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
    ...block('EDTB', edtb),
    ...block('PRM2', new Array(32).fill(0)),
    ...block('NAME', enc(name, 32)),
  ];
  const out = new Uint8Array(head.length + body.length);
  out.set(head);
  out.set(body, head.length);
  new DataView(out.buffer).setUint32(4, out.length, true);
  return out;
}

// ── names ─────────────────────────────────────────────────────────────────
// MS Plus names are 28 characters in a 32-byte NAME block (space padded, four
// zero bytes), plus a 10-character short name in the header (zoom-explorer).
// Characters outside the set ZOOM pedals offer in their name editor are dropped.
export const NAME_MAX = 28;
const NAME_JUNK = /[^A-Za-z0-9 !#$%&'()+,\-.;=@[\]^_`{}~]/g;
export const cleanName = (s) => String(s).replace(NAME_JUNK, '').slice(0, NAME_MAX);

export function withName(bytes, name) {
  const l = layout(bytes);
  if (!l) throw new Error('Not a PTCF patch');
  const text = cleanName(name).trimEnd();
  const out = bytes.slice();
  const nb = l.blocks.NAME;
  if (nb) {
    const max = nb.length === 32 ? 28 : nb.length === 16 ? 14 : nb.length;
    const padded = text.slice(0, max).padEnd(max, ' ');
    for (let i = 0; i < nb.length; i++) out[nb.offset + i] = i < max ? padded.charCodeAt(i) : 0;
  }
  const short = text.slice(0, 10).padEnd(10, ' ');
  for (let i = 0; i < 10; i++) out[0x1a + i] = short.charCodeAt(i);
  return out;
}

// ── effect order ──────────────────────────────────────────────────────────
// PRM2 marks some slots with 6-bit masks (bit n = slot n) and stores the slot
// being edited; moving effects has to move those bits too. Offsets from
// zoom-explorer src/ZoomPatch.ts (readPTCF, swapEffectsInSlots).
// Each mask is a list of [byte, first bit, bit count] pieces, lowest slot first.
const PRM2_MASKS = {
  invalid: [[2, 6, 2], [3, 0, 4]],
  preamp: [[20, 1, 6]],
  bpm: [[21, 4, 4], [22, 0, 2]],
  lineSel: [[22, 7, 1], [23, 0, 5]],
};
const PRM2_EDIT_SLOT = [[10, 5, 3]];
const PRM2_PATTERN = 0b101010000110010000100000;
// bytes 11–12 hold a fixed pattern that depends on the edited slot and the slot count
// (port of zoom-explorer ZoomPatch.effectSlotToPrm2BitPattern, MIT, Thomas Hammer)
const editPattern = (slot, total) => ((PRM2_PATTERN & (0xffffff >> (4 * (6 - total)))) >> ((slot + 1) * 4)) & 0xffff;

function readBits(buf, parts) {
  let v = 0, k = 0;
  for (const [b, s, n] of parts) { v |= ((buf[b] >> s) & ((1 << n) - 1)) << k; k += n; }
  return v;
}
function writeBits(buf, parts, v) {
  let k = 0;
  for (const [b, s, n] of parts) {
    const m = ((1 << n) - 1) << s;
    buf[b] = (buf[b] & ~m) | (((v >> k) & ((1 << n) - 1)) << s);
    k += n;
  }
}

export function prm2Info(bytes) {
  const l = layout(bytes);
  const b = l?.blocks.PRM2;
  if (!b || b.length <= 23) return null;
  const p = bytes.subarray(b.offset, b.offset + b.length);
  const out = { editSlot: readBits(p, PRM2_EDIT_SLOT), editBits: p[11] | (p[12] << 8) };
  for (const [k, parts] of Object.entries(PRM2_MASKS)) out[k] = readBits(p, parts);
  return out;
}

// Returns a copy of the patch with another effect on the pedal's display
// (PRM2 edit slot), as the pedal stores it when you turn its effect selector.
export function withEditSlot(bytes, slot) {
  const l = layout(bytes);
  const b = l?.blocks.PRM2;
  if (!b || b.length <= 23 || slot < 0 || slot >= l.slots || l.slots > 6) return bytes;
  const out = bytes.slice();
  const p = out.subarray(b.offset, b.offset + b.length);
  const edit = readBits(p, PRM2_EDIT_SLOT);
  if ((p[11] | (p[12] << 8)) === editPattern(edit, l.slots)) {
    const np = editPattern(slot, l.slots);
    p[11] = np & 0xff;
    p[12] = np >> 8;
  }
  writeBits(p, PRM2_EDIT_SLOT, slot);
  return out;
}

// Returns a copy of the patch with its effects in a new order. `order` lists
// the current slot numbers (as parsePatch gives them) in the new signal order.
// BLANK placeholder slots stay where they are.
export function withOrder(bytes, order) {
  const l = layout(bytes);
  const edtb = l?.blocks.EDTB;
  if (!edtb || edtb.length < l.slots * ENTRY) throw new Error('Patch has no effect table');
  const real = l.ids.map((_, s) => s).filter((s) => l.ids[s] !== 0);
  const sorted = [...order].sort((a, b) => a - b);
  if (sorted.length !== real.length || sorted.some((s, i) => s !== real[i])) throw new Error('New order does not list every effect once');
  const perm = l.ids.map((_, s) => s); // perm[new slot] = old slot
  real.forEach((pos, k) => { perm[pos] = order[k]; });

  const out = bytes.slice();
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  perm.forEach((from, to) => {
    view.setUint32(0x24 + to * 4, l.ids[from], true);
    out.set(bytes.subarray(edtb.offset + from * ENTRY, edtb.offset + (from + 1) * ENTRY), edtb.offset + to * ENTRY);
  });

  const b = l.blocks.PRM2;
  if (b && b.length > 23 && l.slots <= 6) {
    const p = out.subarray(b.offset, b.offset + b.length);
    for (const parts of Object.values(PRM2_MASKS)) {
      const old = readBits(p, parts);
      let v = 0;
      perm.forEach((from, to) => { if ((old >> from) & 1) v |= 1 << to; });
      writeBits(p, parts, v);
    }
    const edit = readBits(p, PRM2_EDIT_SLOT);
    if (edit < l.slots) {
      const to = perm.indexOf(edit);
      // only touch the pattern when it is the one we understand
      if ((p[11] | (p[12] << 8)) === editPattern(edit, l.slots)) {
        const np = editPattern(to, l.slots);
        p[11] = np & 0xff;
        p[12] = np >> 8;
      }
      writeBits(p, PRM2_EDIT_SLOT, to);
    }
  }
  return out;
}

// An unused memory: ZOOM names cleared memories "Empty" (zoom-explorer checks the same).
export const isEmptyPatch = (patch) => !!patch?.valid && (/^empty$/i.test(patch.name.trim()) || (!patch.effects.length && !patch.name.trim()));

// ── adding and deleting effects ───────────────────────────────────────────
// The slot count is in the header (0x0C), so adding or deleting an effect
// rebuilds the ID list and the EDTB block and shifts the blocks after them.
// PRM2: the invalid mask moves with the effects (a new effect is valid); the
// preamp, BPM and Line Selector masks follow from the effect IDs; the edit slot
// follows its effect (zoom-explorer addEffectInSlot / deleteEffectInSlot).
// A patch with no effects keeps one slot with ID 0 and all zero, as the pedal
// writes it. BLANK placeholder slots (ID 0) are dropped otherwise.
export const MAX_EFFECTS = 6;
const LINE_SEL_IDS = [0x07000f00, 0x09000f00];
const BPM_ID = 0x07000ff0;
const GROUP_PREAMP = 4;

// The entry for a newly added effect: on, every parameter at its default.
export function newEffectEntry(id, info) {
  return encodeEntry({ on: true, id, params: (info?.params ?? []).map((q) => q.def ?? 0) });
}

// items: the new effect list, in signal order. Each is { from: slot } to keep
// an effect of this patch (slot as parsePatch gives it) or { entry } for a new
// one (24 bytes, see newEffectEntry).
export function withEffects(bytes, items) {
  const l = layout(bytes);
  const edtb = l?.blocks.EDTB;
  if (!edtb || edtb.length < l.slots * ENTRY) throw new Error('Patch has no effect table');
  if (items.length > MAX_EFFECTS) throw new Error(`A patch holds at most ${MAX_EFFECTS} effects`);
  for (const it of items) {
    if (it.entry ? it.entry.length !== ENTRY : !(it.from >= 0 && it.from < l.slots && l.ids[it.from] !== 0)) throw new Error('Unknown effect in the new list');
  }
  if (new Set(items.filter((it) => !it.entry).map((it) => it.from)).size !== items.filter((it) => !it.entry).length) throw new Error('An effect is listed twice');

  const entryAt = (s) => bytes.subarray(edtb.offset + s * ENTRY, edtb.offset + (s + 1) * ENTRY);
  const list = items.map((it) => it.entry
    ? { id: decodeEntry(it.entry).id, entry: it.entry, from: null }
    : { id: l.ids[it.from], entry: entryAt(it.from), from: it.from });
  if (!list.length) list.push({ id: 0, entry: new Uint8Array(ENTRY), from: null });
  const slots = list.length;

  // header up to the IDs, the IDs, then every block in its original order
  const parts = [bytes.slice(0, 0x24)];
  const ids = new Uint8Array(slots * 4);
  const iv = new DataView(ids.buffer);
  list.forEach((e, i) => iv.setUint32(i * 4, e.id, true));
  parts.push(ids);
  const blocks = Object.entries(l.blocks).sort((a, b) => a[1].offset - b[1].offset);
  let prm2At = -1, offset = 0x24 + ids.length;
  for (const [tag, b] of blocks) {
    const data = tag === 'EDTB' ? concatBytes(list.map((e) => e.entry)) : bytes.slice(b.offset, b.offset + b.length);
    const head = new Uint8Array(8);
    for (let i = 0; i < 4; i++) head[i] = tag.charCodeAt(i);
    new DataView(head.buffer).setUint32(4, data.length, true);
    if (tag === 'PRM2') prm2At = offset + 8;
    parts.push(head, data);
    offset += 8 + data.length;
  }
  const out = concatBytes(parts);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(4, out.length, true);
  view.setUint32(12, slots, true);

  const b = l.blocks.PRM2;
  if (b && b.length > 23 && prm2At >= 0) {
    const oldP = bytes.subarray(b.offset, b.offset + b.length);
    const p = out.subarray(prm2At, prm2At + b.length);
    const invalid = readBits(oldP, PRM2_MASKS.invalid);
    const mask = (test) => list.reduce((v, e, i) => (test(e, i) ? v | (1 << i) : v), 0);
    writeBits(p, PRM2_MASKS.invalid, mask((e) => e.from !== null && ((invalid >> e.from) & 1)));
    writeBits(p, PRM2_MASKS.preamp, mask((e) => e.id >>> 24 === GROUP_PREAMP));
    writeBits(p, PRM2_MASKS.bpm, mask((e) => e.id === BPM_ID));
    writeBits(p, PRM2_MASKS.lineSel, mask((e) => LINE_SEL_IDS.includes(e.id)));

    // the edited slot follows its effect; if that effect is gone, the one now
    // at its place (or the last one)
    const edit = readBits(oldP, PRM2_EDIT_SLOT);
    let to = list.findIndex((e) => e.from === edit);
    if (to < 0) {
      const before = list.filter((e) => e.from !== null && e.from < edit).length + list.filter((e, i) => e.from === null && i <= edit).length;
      to = Math.min(before, slots - 1);
    }
    if ((oldP[11] | (oldP[12] << 8)) === editPattern(edit, l.slots)) {
      const np = editPattern(to, slots);
      p[11] = np & 0xff;
      p[12] = np >> 8;
    }
    writeBits(p, PRM2_EDIT_SLOT, to);
  }
  return out;
}

const concatBytes = (arrays) => {
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let p = 0;
  for (const a of arrays) { out.set(a, p); p += a.length; }
  return out;
};

const realSlots = (bytes) => {
  const l = layout(bytes);
  if (!l) throw new Error('Not a PTCF patch');
  return l.ids.map((id, s) => (id !== 0 ? s : -1)).filter((s) => s >= 0);
};

// Add an effect at position `pos` of the chain (0 = first; the effect count = at the end).
export function withEffectAdded(bytes, pos, id, info) {
  const items = realSlots(bytes).map((from) => ({ from }));
  if (items.length >= MAX_EFFECTS) throw new Error(`The patch already has ${MAX_EFFECTS} effects`);
  items.splice(Math.max(0, Math.min(pos, items.length)), 0, { entry: newEffectEntry(id, info) });
  return withEffects(bytes, items);
}

// Delete the effect in `slot` (as parsePatch gives it).
export function withEffectRemoved(bytes, slot) {
  const real = realSlots(bytes);
  if (!real.includes(slot)) throw new Error('No effect in that slot');
  return withEffects(bytes, real.filter((s) => s !== slot).map((from) => ({ from })));
}
