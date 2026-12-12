// Run with: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack, crc32, crcToSysex, crcFromSysex, sameBytes } from '../js/sysex.js';
import { parsePatch, buildPatch } from '../js/ptcf.js';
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
