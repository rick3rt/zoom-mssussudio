// A simulated MS-70CDR+ speaking the same SysEx protocol as the real pedal,
// so the UI and the protocol code can be exercised without hardware.
// Geometry (50 memories, 10 per bank, 848-byte memories) is a stand-in: the
// app always uses what the pedal reports.

import { pack, unpack, crc32, crcToSysex, crcFromSysex, lo7, hi7, u14 } from './sysex.js';
import { buildPatch, withEffectValue, withEditSlot } from './ptcf.js';
import { EFFECT_IDS, effectInfo } from './effects-ms70cdrp.js';

const COUNT = 50;
const BANK = 10;
const SIZE = 848;
const DEV = 0x6e;
const LINE_SEL = 0x07000f00;

const NAMES = [
  'Glass Hall', 'Tape Echoes', 'Slow Tide', 'Night Bus', 'Kyoto Rain', 'Shimmer 7', 'Dub Plate',
  'Cloud Chorus', 'Room 302', 'Velvet Delay', 'Lo-Fi Radio', 'Neon Wash', 'Mono Plate',
  'Ping Pong', 'Deep Space', 'Warm Spring', 'Ghost Notes', 'Rotary Club', 'Frozen Lake',
  'Analog Bloom', 'Short Slap', 'Wide Stereo', 'Octave Cloud', 'Granite Room', 'Pad Machine',
  'Vibe Station', 'Reverse Sky', 'Soft Focus', 'Long Corridor', 'Studio B',
];

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function seedMemories() {
  const r = rng(70);
  const byCat = (cat) => EFFECT_IDS.filter((id) => id >>> 24 === cat && effectInfo(id).params.length > 0);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const mod = byCat(0x06), sfx = byCat(0x07), dly = byCat(0x08), rev = byCat(0x09), flt = byCat(0x02), dyn = byCat(0x01);
  return Array.from({ length: COUNT }, (_, i) => {
    const mem = new Uint8Array(SIZE);
    if (i >= NAMES.length) { mem.set(buildPatch('Empty', [0])); return mem; }
    const chain = [];
    if (r() < 0.3) chain.push(pick(dyn));
    if (r() < 0.3) chain.push(pick(flt));
    if (r() < 0.7) chain.push(pick(r() < 0.75 ? mod : sfx));
    if (r() < 0.8) chain.push(pick(dly));
    if (r() < 0.6) chain.push(pick(dly));
    chain.push(pick(rev));
    const on = chain.map(() => r() > 0.15);
    if (i === 6) { // one patch with a LINE SELECTOR (off) in the middle, to show the bypass
      chain.splice(1, 0, LINE_SEL);
      on.splice(1, 0, false);
    }
    if (i === 13) { // two LINE SELECTORS: the first passes the signal on, the second sends it out
      chain.splice(1, 0, LINE_SEL);
      on.splice(1, 0, true);
      chain.splice(3, 0, LINE_SEL);
      on.splice(3, 0, false);
    }
    // defaults from the effect map, nudged a little so patches differ
    const params = chain.map((id) => effectInfo(id).params.map((p) => {
      if (p.max < 4 || r() < 0.5) return p.def;
      return Math.max(0, Math.min(p.max, Math.round(p.def + (r() - 0.5) * p.max * 0.4)));
    }));
    mem.set(buildPatch(NAMES[i], chain.slice(0, 6), on, params));
    return mem;
  });
}

export function createSimTransport({ latency = 4 } = {}) {
  const memories = seedMemories();
  let current = 0;
  let bankLsb = 0;
  let edit = memories[0].slice(); // edit buffer: the loaded patch plus unsaved edits
  const t = {
    kind: 'sim',
    name: 'SIMULATED MS-70CDR+',
    onmessage: null,
    ondisconnect: null,
    memories,
    get editBuffer() { return edit; },
    send(bytes) { setTimeout(() => handle(Uint8Array.from(bytes)), latency); },
    close() { t.onmessage = null; },
    // Emulates the user turning the pedal's effect selector.
    turnEffect(slot) {
      edit = withEditSlot(edit, slot);
      zoom(0x64, 0x20, 0x00, 0x64, 0x01, slot, 0x00, 0x00, 0x00, 0x00);
    },
    // Emulates the user stepping patches with the pedal's footswitches.
    footswitch(step) {
      current = (current + step + COUNT) % COUNT;
      edit = memories[current].slice();
      reply([0xb0, 0x00, 0x00]);
      reply([0xb0, 0x20, Math.floor(current / BANK)]);
      reply([0xc0, current % BANK]);
    },
  };

  const reply = (bytes) => setTimeout(() => t.onmessage?.(Uint8Array.from(bytes)), latency);
  const zoom = (...body) => reply([0xf0, 0x52, 0x00, DEV, ...body, 0xf7]);
  const ack = (code = 0x00) => zoom(0x00, code);
  const frame = (data) => [lo7(data.length), hi7(data.length), ...pack(data), ...crcToSysex(data)];

  function handle(m) {
    const s = m[0] & 0xf0;
    if (s === 0xb0 && m[1] === 0x20) { bankLsb = m[2]; return; }
    if (s === 0xc0) { current = Math.min(COUNT - 1, bankLsb * BANK + m[1]); edit = memories[current].slice(); return; }
    if (m[0] !== 0xf0) return;

    if (m[1] === 0x7e && m[3] === 0x06 && m[4] === 0x01) {
      reply([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x52, DEV, 0x00, 0x26, 0x00, ...[...'1.20'].map((c) => c.charCodeAt(0)), 0xf7]);
      return;
    }
    if (m[1] !== 0x52 || m[3] !== DEV) return;

    const cmd = m[4];
    if (cmd === 0x50 || cmd === 0x51) return ack();
    if (cmd === 0x44) {
      return zoom(0x43, lo7(COUNT), hi7(COUNT), lo7(SIZE), hi7(SIZE), 0x00, 0x00, lo7(BANK), hi7(BANK), 0x02, ...new Array(16).fill(0));
    }
    if (cmd === 0x33) {
      reply([0xb0, 0x00, 0x00]);
      reply([0xb0, 0x20, Math.floor(current / BANK)]);
      reply([0xc0, current % BANK]);
      return;
    }
    if (cmd === 0x46 && m[5] === 0 && m[6] === 0) {
      const bank = u14(m[7], m[8]), prog = u14(m[9], m[10]);
      const i = bank * BANK + prog;
      if (prog >= BANK || i >= COUNT) return ack(0x0a);
      return zoom(0x45, 0x00, 0x00, m[7], m[8], m[9], m[10], ...frame(memories[i]));
    }
    if (cmd === 0x45 && m[5] === 0 && m[6] === 0) {
      const bank = u14(m[7], m[8]), prog = u14(m[9], m[10]);
      const i = bank * BANK + prog;
      const len = u14(m[11], m[12]);
      const data = unpack(m.slice(13, m.length - 6), len);
      const crcOk = crcFromSysex(m.slice(m.length - 6, m.length - 1)) === crc32(data);
      if (prog >= BANK || i >= COUNT || len !== SIZE || !crcOk) return ack(0x0a);
      memories[i] = data;
      return ack();
    }
    if (cmd === 0x64 && m[5] === 0x13) return zoom(0x64, 0x12, 0x01, ...frame(edit));
    if (cmd === 0x28) { edit = unpack(m.slice(5, m.length - 1), SIZE); return; } // no answer: the real pedal's reply is unknown
    if (cmd === 0x64 && m[5] === 0x20 && m[6] === 0x00 && m[7] === 0x64 && m[8] === 0x01 && m.length === 15) {
      edit = withEditSlot(edit, m[9]); // show another effect on the display
      return zoom(0x64, 0x20, 0x01, ...m.slice(7, 14));
    }
    if (cmd === 0x64 && m[5] === 0x20 && m[6] === 0x00 && m.length === 15) {
      const [slot, n] = [m[7], m[8]];
      const value = m[9] | (m[10] << 7) | (m[11] << 14) | (m[12] << 21);
      if (slot < 0x10 && n !== 1) edit = withEffectValue(edit, slot, n, value);
      return zoom(0x64, 0x20, 0x01, ...m.slice(7, 14));
    }
    return ack(0x01);
  }

  return t;
}
