// Run with: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack, crc32, crcToSysex, crcFromSysex, sameBytes } from '../js/sysex.js';
import { parsePatch, buildPatch, decodeEntry, encodeEntry, withEffectValue, withName, withOrder, prm2Info, isEmptyPatch, withEffectAdded, withEffectRemoved, withEditSlot, MAX_EFFECTS, PARAM_WIDTHS } from '../js/ptcf.js';
import { effectInfo, EFFECT_IDS, effectName } from '../js/effects-ms70cdrp.js';
import { dspOf } from '../js/dsp-ms70cdrp.js';
import { Pedal } from '../js/pedal.js';
import { createSimTransport } from '../js/sim.js';
import { createBackup, readBackup } from '../js/backup.js';

test('7-bit pack/unpack round-trips any length', () => {
  for (const len of [0, 1, 6, 7, 8, 13, 14, 848, 1000]) {
    const data = Uint8Array.from({ length: len }, (_, i) => (i * 37 + 11) & 0xff);
    const packed = pack(data);
    assert.ok(packed.every((b) => b < 0x80), 'packed bytes are 7-bit');
    assert.ok(sameBytes(unpack(packed, len), data), `length ${len}`);
  }
});

test('CRC framing round-trips', () => {
  const data = Uint8Array.from({ length: 848 }, (_, i) => (i * 13) & 0xff);
  const tail = crcToSysex(data);
  assert.ok(tail.every((b) => b < 0x80));
  assert.equal(crcFromSysex(tail), crc32(data));
});

test('PTCF build/parse', () => {
  const p = parsePatch(buildPatch('Glass Hall', [0x08000021, 0x090000c1], [true, false]));
  assert.equal(p.valid, true);
  assert.equal(p.name, 'Glass Hall');
  assert.deepEqual(p.effects.map((e) => [e.name, e.on]), [['AnalogDly', true], ['AirReverb', false]]);
  assert.equal(parsePatch(new Uint8Array(100)).valid, false);
});

async function connect() {
  const sim = createSimTransport({ latency: 0 });
  const pedal = new Pedal(sim);
  await pedal.identify();
  await pedal.editorOn();
  await pedal.patchInfo();
  return { sim, pedal };
}

test('identify and geometry from the simulated pedal', async () => {
  const { pedal } = await connect();
  assert.equal(pedal.identity.name, 'MS-70CDR+');
  assert.equal(pedal.identity.firmware, '1.20');
  assert.deepEqual(pedal.info, { count: 50, size: 848, bankSize: 10 });
});

test('read every memory with a valid CRC', async () => {
  const { sim, pedal } = await connect();
  for (let i = 0; i < pedal.info.count; i++) {
    const bytes = await pedal.readMemoryChecked(i);
    assert.ok(sameBytes(bytes, sim.memories[i]), `memory ${i + 1}`);
  }
  assert.equal(parsePatch(await pedal.readMemoryChecked(0)).name, 'Glass Hall');
});

test('write a memory and read it back', async () => {
  const { sim, pedal } = await connect();
  const patch = buildPatch('Written', [0x090000a1]);
  await pedal.writeMemory(42, patch);
  const back = await pedal.readMemoryChecked(42);
  assert.equal(parsePatch(back).name, 'Written');
  assert.ok(sameBytes(back.slice(0, patch.length), patch));
  assert.equal(sim.memories[42].length, 848);
  await assert.rejects(pedal.writeMemory(50, patch), /does not exist/);
});

test('select, query current, and follow footswitch changes', async () => {
  const { sim, pedal } = await connect();
  pedal.select(23);
  assert.equal(await pedal.queryCurrent(), 23);
  const cur = await pedal.readCurrent();
  assert.ok(sameBytes(cur.bytes, sim.memories[23]));
  const seen = new Promise((resolve) => { pedal.on.program = resolve; });
  sim.footswitch(+1);
  assert.equal(await seen, 24);
});

test('backup file round-trip and damage detection', async () => {
  const { pedal } = await connect();
  const memories = [];
  for (let i = 0; i < pedal.info.count; i++) memories.push(await pedal.readMemoryChecked(i));
  const b = createBackup({ identity: pedal.identity, info: pedal.info, memories, label: 'test' });
  const json = JSON.stringify(b);
  const back = readBackup(json);
  assert.equal(back.patches.length, 50);
  assert.ok(back.patches.every((p, i) => sameBytes(p.bytes, memories[i])));
  const damaged = JSON.parse(json);
  damaged.patches[3].data = damaged.patches[4].data;
  assert.throws(() => readBackup(damaged), /memory 4 fails/);
});

test('EDTB entry encode/decode round-trips every field width', () => {
  const params = PARAM_WIDTHS.map((w, i) => Math.max(0, (2 ** w - 1) - (i % 3)));
  const e = decodeEntry(encodeEntry({ on: true, id: 0x08000021, params }));
  assert.equal(e.on, true);
  assert.equal(e.id, 0x08000021);
  assert.deepEqual(e.params, params);
});

test('parameters survive build/parse and single-value edits', () => {
  const bytes = buildPatch('Edit Me', [0x08000021, 0x090000c1], [true, true], [[300, 50, 7], [10, 20]]);
  assert.deepEqual(parsePatch(bytes).effects[0].params.slice(0, 3), [300, 50, 7]);
  const off = withEffectValue(bytes, 1, 0, 0);
  const tweaked = withEffectValue(off, 0, 3, 99);
  const p = parsePatch(tweaked);
  assert.equal(p.effects[1].on, false);
  assert.deepEqual(p.effects[0].params.slice(0, 3), [300, 99, 7]);
  assert.equal(parsePatch(bytes).effects[1].on, true, 'original untouched');
});

test('effect map: names, ranges and value labels', () => {
  const dly = effectInfo(0x08000021);
  assert.equal(dly.name, 'AnalogDly');
  assert.ok(dly.params.length > 0 && dly.params.every((q) => q.def <= q.max));
  const comp = effectInfo(0x01000010);
  assert.equal(comp.name, 'Comp');
  assert.deepEqual(comp.params.map((q) => q.name), ['Sense', 'ATTCK', 'Tone', 'VOL']);
  assert.deepEqual(comp.params[1].values, ['SLOW', 'FAST']);
  assert.equal(comp.params[0].values, null, 'plain 0..max values are not stored');
});

test('live effect edits change the edit buffer, not the stored memory', async () => {
  const { sim, pedal } = await connect();
  pedal.select(0);
  const before = parsePatch((await pedal.readCurrent()).bytes).effects[0];
  const acks = [];
  pedal.on.param = (slot, n, v, isAck) => acks.push([slot, n, v, isAck]);
  pedal.setEffectValue(before.slot, 2, 42);
  pedal.setEffectValue(before.slot, 0, 0);
  const after = parsePatch((await pedal.readCurrent()).bytes).effects[0];
  assert.equal(after.params[0], 42);
  assert.equal(after.on, false);
  assert.deepEqual(acks, [[before.slot, 2, 42, true], [before.slot, 0, 0, true]]);
  assert.equal(parsePatch(sim.memories[0]).effects[0].params[0], before.params[0], 'stored memory unchanged');
  assert.throws(() => pedal.setEffectValue(0, 1, 5), /not editable/);
});

test('selecting an effect moves the display, not the sound', async () => {
  const { sim, pedal } = await connect();
  pedal.select(13);
  const before = (await pedal.readCurrent()).bytes;
  assert.equal(parsePatch(before).editSlot, 0);
  const seen = [];
  pedal.on.effect = (slot, isAck) => seen.push([slot, isAck]);
  pedal.selectEffect(3);
  const after = (await pedal.readCurrent()).bytes;
  const p = parsePatch(after);
  assert.equal(p.editSlot, 3);
  assert.deepEqual(p.effects, parsePatch(before).effects, 'effects untouched');
  assert.deepEqual(prm2Info(after).editBits, prm2Info(withEditSlot(before, 3)).editBits);
  sim.turnEffect(5); // the effect selector turned on the pedal
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(seen, [[3, true], [5, false]]);
  assert.throws(() => pedal.selectEffect(16), /out of range/);
});

test('rename sets the long and the short name', () => {
  const bytes = buildPatch('Old Name', [0x08000021]);
  const renamed = withName(bytes, 'Night Bus Echo / Long Tail Version');
  const p = parsePatch(renamed);
  assert.equal(p.name, 'Night Bus Echo  Long Tail Ve', '28 characters, unsupported "/" dropped');
  assert.equal(p.shortName, 'Night Bus');
  assert.equal(renamed.length, bytes.length);
  assert.deepEqual(p.effects, parsePatch(bytes).effects, 'effects untouched');
});

test('reorder moves effects, parameters and the PRM2 slot bits together', () => {
  const ids = [0x01000010, 0x07000f00, 0x08000021, 0x090000c1];
  const bytes = buildPatch('Order', ids, [true, false, true, true], [[1, 2], [100, 120], [300, 50], [7, 8]]);
  // mark slot 1 as the line selector and slot 3 as the edited slot, the way the pedal does
  const view = new DataView(bytes.buffer);
  let at = 0x24 + ids.length * 4;
  while (String.fromCharCode(...bytes.slice(at, at + 4)) !== 'PRM2') at += 8 + view.getUint32(at + 4, true);
  const prm2 = at + 8;
  bytes[prm2 + 23] |= 0b1;               // lineSel bit for slot 1 (byte 23 bit 0)
  bytes[prm2 + 10] |= 3 << 5;            // edit slot 3
  bytes[prm2 + 11] = 0x00; bytes[prm2 + 12] = 0x00; // pattern for slot 3 of 4
  assert.deepEqual(prm2Info(bytes), { editSlot: 3, editBits: 0x0000, invalid: 0, preamp: 0, bpm: 0, lineSel: 0b10 });

  const moved = withOrder(bytes, [2, 3, 0, 1]); // delay, reverb, comp, line selector
  const p = parsePatch(moved);
  assert.deepEqual(p.effects.map((e) => [e.slot, e.name, e.on, e.params.slice(0, 2)]), [
    [0, 'AnalogDly', true, [300, 50]], [1, 'AirReverb', true, [7, 8]], [2, 'Comp', true, [1, 2]], [3, 'LineSel', false, [100, 120]],
  ]);
  const info = prm2Info(moved);
  assert.equal(info.lineSel, 0b1000, 'line selector bit follows the effect to slot 3');
  assert.equal(info.editSlot, 1, 'edited effect (old slot 3) is now slot 1');
  assert.equal(info.editBits, 0x0064, 'pattern for slot 1 of 4');
  assert.throws(() => withOrder(bytes, [0, 1, 2]), /every effect/);
  assert.throws(() => withOrder(bytes, [0, 1, 1, 2]), /every effect/);
});

test('edit buffer write replaces the current patch only', async () => {
  const { sim, pedal } = await connect();
  pedal.select(4);
  const cur = (await pedal.readCurrent()).bytes;
  const order = parsePatch(cur).effects.map((e) => e.slot).reverse();
  const next = withName(withOrder(cur, order), 'Swapped');
  await pedal.writeCurrent(next);
  const back = await pedal.readCurrent();
  assert.ok(back.crcOk);
  assert.ok(sameBytes(back.bytes.slice(0, next.length), next));
  assert.equal(parsePatch(back.bytes).name, 'Swapped');
  assert.ok(sameBytes(sim.memories[4], (await pedal.readMemoryChecked(4))), 'stored memory untouched');
  assert.notEqual(parsePatch(sim.memories[4]).name, 'Swapped');
});

test('empty memories are recognised', () => {
  assert.equal(isEmptyPatch(parsePatch(buildPatch('Empty', [0]))), true);
  assert.equal(isEmptyPatch(parsePatch(buildPatch('Glass Hall', [0x090000c1]))), false);
  assert.equal(isEmptyPatch(parsePatch(new Uint8Array(10))), false);
});

// A 4-effect patch with the PRM2 bits set the way the pedal sets them:
// line selector in slot 1, slot 3 being edited.
function markedPatch() {
  const ids = [0x01000010, 0x07000f00, 0x08000021, 0x090000c1];
  const bytes = buildPatch('Builder', ids, [true, false, true, true], [[1, 2], [100, 120], [300, 50], [7, 8]]);
  const view = new DataView(bytes.buffer);
  let at = 0x24 + ids.length * 4;
  while (String.fromCharCode(...bytes.slice(at, at + 4)) !== 'PRM2') at += 8 + view.getUint32(at + 4, true);
  bytes[at + 8 + 23] |= 0b1;
  bytes[at + 8 + 10] |= 3 << 5;
  return bytes;
}

test('adding an effect grows the patch and keeps everything else', () => {
  const bytes = markedPatch();
  const chorus = 0x06000011;
  const info = effectInfo(chorus);
  const added = withEffectAdded(bytes, 1, chorus, info); // between Comp and LineSel
  assert.equal(added.length, bytes.length + 28, 'one ID and one 24-byte entry more');
  assert.equal(new DataView(added.buffer).getUint32(4, true), added.length, 'size field');
  const p = parsePatch(added);
  assert.equal(p.name, 'Builder');
  assert.deepEqual(p.effects.map((e) => [e.slot, e.name, e.on]), [
    [0, 'Comp', true], [1, 'Chorus', true], [2, 'LineSel', false], [3, 'AnalogDly', true], [4, 'AirReverb', true],
  ]);
  assert.deepEqual(p.effects[1].params.slice(0, info.params.length), info.params.map((q) => q.def), 'new effect starts at its defaults');
  assert.deepEqual(p.effects[3].params.slice(0, 2), [300, 50], 'existing parameters kept');
  const prm = prm2Info(added);
  assert.equal(prm.lineSel, 0b100, 'line selector bit moved to slot 2');
  assert.equal(prm.editSlot, 4, 'edited effect moved to slot 4');

  assert.equal(parsePatch(withEffectAdded(bytes, 99, chorus, info)).effects.at(-1).name, 'Chorus', 'past the end appends');
  let full = bytes;
  for (let i = 4; i < MAX_EFFECTS; i++) full = withEffectAdded(full, i, chorus, info);
  assert.equal(parsePatch(full).effects.length, MAX_EFFECTS);
  assert.throws(() => withEffectAdded(full, 0, chorus, info), /already has 6/);
});

test('deleting an effect shrinks the patch; add then delete is a no-op', () => {
  const bytes = markedPatch();
  const gone = withEffectRemoved(bytes, 1); // the line selector
  assert.equal(gone.length, bytes.length - 28);
  const p = parsePatch(gone);
  assert.deepEqual(p.effects.map((e) => e.name), ['Comp', 'AnalogDly', 'AirReverb']);
  assert.deepEqual(p.effects[2].params.slice(0, 2), [7, 8]);
  const prm = prm2Info(gone);
  assert.equal(prm.lineSel, 0, 'no line selector left');
  assert.equal(prm.editSlot, 2, 'edited effect followed to slot 2');

  const chorus = 0x06000011;
  assert.ok(sameBytes(withEffectRemoved(withEffectAdded(bytes, 2, chorus, effectInfo(chorus)), 2), bytes));

  let empty = bytes;
  for (let i = 0; i < 4; i++) empty = withEffectRemoved(empty, 0);
  const e = parsePatch(empty);
  assert.equal(e.valid, true);
  assert.deepEqual(e.effects, [], 'no effects left');
  assert.equal(new DataView(empty.buffer).getUint32(12, true), 1, 'an empty patch keeps one zero slot');
  assert.equal(prm2Info(empty).editSlot, 0);
  assert.equal(parsePatch(withEffectAdded(empty, 0, chorus, effectInfo(chorus))).effects.length, 1, 'adding to an empty patch fills its slot');
  assert.throws(() => withEffectRemoved(bytes, 7), /No effect/);
});

test('a built patch goes through the edit buffer', async () => {
  const { pedal } = await connect();
  pedal.select(2);
  const cur = (await pedal.readCurrent()).bytes;
  const n = parsePatch(cur).effects.length;
  const next = withEffectAdded(cur, n, 0x06000011, effectInfo(0x06000011));
  await pedal.writeCurrent(next);
  const back = parsePatch((await pedal.readCurrent()).bytes);
  assert.equal(back.effects.length, n + 1);
  assert.equal(back.effects.at(-1).name, 'Chorus');
});

test('DSP table covers the effect list', () => {
  const missing = EFFECT_IDS.filter((id) => dspOf(id) == null).map(effectName);
  assert.deepEqual(missing, ['BPM'], 'only the BPM pseudo-effect has no figure');
  for (const id of EFFECT_IDS) if (dspOf(id) != null) assert.ok(dspOf(id) > 0 && dspOf(id) < 60, effectName(id));
  assert.equal(dspOf(0x06000011), 6.26, 'Chorus: 6.77 × 0.925');
  assert.equal(dspOf(0), null);
});
