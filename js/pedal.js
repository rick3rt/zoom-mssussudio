// SysEx protocol for ZOOM MS Plus pedals (MS-70CDR+ and siblings).
//
// Every ZOOM command is F0 52 00 <device> <command…> F7, where <device> is the
// family byte from the identity reply (0x6E for the Plus series). Commands and
// replies were reverse-engineered by zoom-explorer (Thomas Hammer, MIT,
// https://github.com/thammer/zoom-explorer) and zoom-zt2 (mungewell, MIT,
// https://github.com/mungewell/zoom-zt2); this file follows their notes.
// Full notices in THIRD-PARTY-NOTICES.md.
//
//   7E 7F 06 01          identity request      → 7E xx 06 02 52 <family 2> <model 2> <version 4>
//   50 / 51              parameter edit on/off → 00 00
//   44                   memory geometry       → 43 <count 2> <size 2> ?? ?? <per bank 2> …
//   46 00 00 <bank 2> <program 2>              → 45 00 00 <bank 2> <program 2> <len 2> <packed> <crc 5>
//   45 00 00 <bank 2> <program 2> <len 2> <packed> <crc 5>  (write a memory) → 00 00
//   33                   current bank/program  → B0 00 00, B0 20 <bank>, C0 <program>
//   64 13                current edit buffer   → 64 12 01 <len 2> <packed> <crc 5>
//   28 <packed>          replace the edit buffer with a whole patch (no length, no CRC; as zoom-explorer sends it)
//   64 20 00 <slot> <n> <value 5×7 bits>       edit the current patch (n: 0 on/off, 1 effect ID, 2.. parameters)
//                                              → 64 20 01 … (ack); the pedal sends 64 20 00 … when its own knobs move
//
// A transport is { send(bytes), onmessage: (Uint8Array) => void, close() }.

import { hex, pack, unpack, crc32, crcToSysex, crcFromSysex, lo7, hi7, u14 } from './sysex.js';

export const ZOOM = 0x52;

export const MODEL_NAMES = {
  0x23: 'MS-50G+',
  0x25: 'MS-200D+',
  0x26: 'MS-70CDR+',
  0x27: 'MS-60B+',
  0x28: 'MS-80IR+',
  0x2b: 'MS-90LP+',
};
export const MS70CDR_PLUS = 0x26;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class PedalError extends Error {}

export class Pedal {
  #t;
  #waiting = [];
  #queue = Promise.resolve();
  #bank = 0;

  device = 0x6e;
  identity = null;
  info = null; // { count, size, bankSize }

  // handlers: log(dir, bytes), program(index), dump(index, bytes), current(bytes), param(slot, n, value, isAck), disconnect()
  constructor(transport, handlers = {}) {
    this.#t = transport;
    this.on = handlers;
    transport.onmessage = (bytes) => this.#receive(bytes);
    transport.ondisconnect = () => this.on.disconnect?.();
  }

  get transportName() { return this.#t.name; }

  close() {
    this.#waiting.splice(0).forEach((w) => { clearTimeout(w.timer); w.reject(new PedalError('Disconnected')); });
    this.#t.onmessage = null;
    this.#t.close();
  }

  #send(bytes) {
    this.on.log?.('out', bytes);
    this.#t.send(bytes);
  }

  #receive(raw) {
    const bytes = raw instanceof Uint8Array ? raw : Uint8Array.from(raw);
    const status = bytes[0];
    if (status === 0xf8 || status === 0xfe) return; // clock / active sensing
    this.on.log?.('in', bytes);

    // Channel messages: track bank select (LSB, CC 32) so a program change maps to a memory.
    if ((status & 0xf0) === 0xb0 && bytes[1] === 0x20) this.#bank = bytes[2];

    const i = this.#waiting.findIndex((w) => w.match(bytes));
    if (i !== -1) {
      const [w] = this.#waiting.splice(i, 1);
      clearTimeout(w.timer);
      w.resolve(bytes);
      return;
    }

    // Unsolicited messages from the pedal.
    if ((status & 0xf0) === 0xc0 && this.info) {
      this.on.program?.(this.#bank * this.info.bankSize + bytes[1]);
    } else if (this.#isZoom(bytes) && bytes[4] === 0x64 && bytes[5] === 0x26 && this.info && bytes.length >= 13) {
      this.on.program?.(u14(bytes[8], bytes[9]) * this.info.bankSize + u14(bytes[10], bytes[11]));
    } else if (this.#isZoom(bytes) && bytes[4] === 0x45 && bytes[5] === 0 && bytes[6] === 0 && this.info) {
      // auto-save dump after the user edits a patch on the pedal
      const index = u14(bytes[7], bytes[8]) * this.info.bankSize + u14(bytes[9], bytes[10]);
      const frame = this.#frame(bytes, 11);
      if (frame.crcOk) this.on.dump?.(index, frame.bytes);
    } else if (this.#isZoom(bytes) && bytes[4] === 0x64 && bytes[5] === 0x20 && bytes[6] <= 0x01 && bytes[7] === 0x64 && bytes[8] === 0x01 && bytes.length >= 15) {
      // the effect on the pedal's display changed (00 = turned on the pedal, 01 = ack of selectEffect)
      this.on.effect?.(bytes[9], bytes[6] === 0x01);
    } else if (this.#isZoom(bytes) && bytes[4] === 0x64 && bytes[5] === 0x20 && bytes[6] <= 0x01 && bytes[7] < 0x10 && bytes.length >= 15) {
      // effect value changed (01 = ack of our edit, 00 = the user turned a knob on the pedal);
      // slots 0x5F (name) and 0x64 (patch settings) are not effects
      const value = bytes[9] | (bytes[10] << 7) | (bytes[11] << 14) | (bytes[12] << 21);
      this.on.param?.(bytes[7], bytes[8], value, bytes[6] === 0x01);
    } else if (this.#isZoom(bytes) && bytes[4] === 0x64 && bytes[5] === 0x12) {
      const frame = this.#frame(bytes, 7);
      if (frame.crcOk) this.on.current?.(frame.bytes);
    }
  }

  #isZoom(b) {
    return b[0] === 0xf0 && b[1] === ZOOM && b[2] === 0x00 && b[3] === this.device;
  }

  // One request at a time: the pedal answers in order and replies are not tagged.
  // optional: the answer may never come; resolve with null after the timeout.
  #request(bytes, match, { timeout = 2500, what = 'request', optional = false } = {}) {
    const run = () => new Promise((resolve, reject) => {
      const w = { match, resolve, reject };
      w.timer = setTimeout(() => {
        const i = this.#waiting.indexOf(w);
        if (i !== -1) this.#waiting.splice(i, 1);
        if (optional) resolve(null);
        else reject(new PedalError(`No answer from the pedal (${what})`));
      }, timeout);
      this.#waiting.push(w);
      try { this.#send(bytes); } catch (e) {
        this.#waiting.splice(this.#waiting.indexOf(w), 1);
        clearTimeout(w.timer);
        reject(e);
      }
    });
    const p = this.#queue.then(run, run);
    this.#queue = p.catch(() => {});
    return p;
  }

  #zoom(command, match, opts) {
    return this.#request([0xf0, ZOOM, 0x00, this.device, ...command, 0xf7], (b) => this.#isZoom(b) && match(b), opts);
  }

  #frame(r, at) {
    const length = u14(r[at], r[at + 1]);
    const bytes = unpack(r.slice(at + 2, r.length - 6), length);
    const crcOk = bytes.length === length && crcFromSysex(r.slice(r.length - 6, r.length - 1)) === crc32(bytes);
    return { bytes, crcOk };
  }

  #address(index) {
    const { count, bankSize } = this.info;
    if (!Number.isInteger(index) || index < 0 || index >= count) throw new PedalError(`Memory ${index + 1} does not exist (1–${count})`);
    return { bank: Math.floor(index / bankSize), program: index % bankSize };
  }

  async identify() {
    const r = await this.#request([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7],
      (b) => b[0] === 0xf0 && b[1] === 0x7e && b[3] === 0x06 && b[4] === 0x02, { what: 'identity' });
    if (r[5] !== ZOOM) throw new PedalError(`The device answering is not a ZOOM product (${hex(r)})`);
    this.device = r[6];
    const family = u14(r[6], r[7]);
    const model = u14(r[8], r[9]);
    const firmware = String.fromCharCode(...r.slice(10, 14)).trim();
    this.identity = { family, model, firmware, name: (family === 0x6e && MODEL_NAMES[model]) || `ZOOM ${hex([r[6], r[8]])}` };
    return this.identity;
  }

  editorOn() { return this.#zoom([0x50], (b) => b[4] === 0x00, { what: 'editor mode on' }); }
  editorOff() { return this.#zoom([0x51], (b) => b[4] === 0x00, { what: 'editor mode off', timeout: 800 }); }

  async patchInfo() {
    const r = await this.#zoom([0x44], (b) => b[4] === 0x43, { what: 'memory geometry' });
    this.info = { count: u14(r[5], r[6]), size: u14(r[7], r[8]), bankSize: u14(r[11], r[12]) || 10 };
    if (!this.info.count || !this.info.size) throw new PedalError(`Unexpected memory geometry reply: ${hex(r)}`);
    return this.info;
  }

  async readMemory(index) {
    const { bank, program } = this.#address(index);
    const r = await this.#zoom(
      [0x46, 0x00, 0x00, lo7(bank), hi7(bank), lo7(program), hi7(program)],
      (b) => (b[4] === 0x45 && b[5] === 0 && b[6] === 0 && u14(b[7], b[8]) === bank && u14(b[9], b[10]) === program)
        || (b[4] === 0x00 && b[5] !== 0x00),
      { what: `read memory ${index + 1}`, timeout: 3000 });
    if (r[4] === 0x00) throw new PedalError(`The pedal refused to read memory ${index + 1} (code ${hex([r[5]])})`);
    return this.#frame(r, 11);
  }

  // Overwrites a stored memory. `bytes` is a full memory as read by readMemory()
  // (or a PTCF patch, padded with zeros to the memory size).
  async writeMemory(index, bytes) {
    const { bank, program } = this.#address(index);
    if (bytes.length > this.info.size) throw new PedalError(`Patch is ${bytes.length} bytes; a memory holds ${this.info.size}`);
    const data = new Uint8Array(this.info.size);
    data.set(bytes);
    const r = await this.#zoom(
      [0x45, 0x00, 0x00, lo7(bank), hi7(bank), lo7(program), hi7(program), lo7(data.length), hi7(data.length), ...pack(data), ...crcToSysex(data)],
      (b) => b[4] === 0x00,
      { what: `write memory ${index + 1}`, timeout: 5000 });
    if (r[5] !== 0x00) throw new PedalError(`The pedal rejected the write to memory ${index + 1} (code ${hex([r[5]])})`);
  }

  // Which memory is loaded now. The pedal answers with bank select + program change.
  async queryCurrent() {
    const r = await this.#request([0xf0, ZOOM, 0x00, this.device, 0x33, 0xf7], (b) => (b[0] & 0xf0) === 0xc0, { what: 'current memory', timeout: 1500 });
    return this.#bank * this.info.bankSize + r[1];
  }

  // Loads a memory on the pedal (bank select MSB/LSB + program change, channel 1).
  // On the Plus series this reloads the stored patch: unsaved edits on the pedal are dropped.
  select(index) {
    const { bank, program } = this.#address(index);
    this.#send([0xb0, 0x00, 0x00]);
    this.#send([0xb0, 0x20, bank & 0x7f]);
    this.#send([0xc0, program & 0x7f]);
    this.#bank = bank;
  }

  async readCurrent() {
    const r = await this.#zoom([0x64, 0x13], (b) => b[4] === 0x64 && b[5] === 0x12, { what: 'current patch' });
    return this.#frame(r, 7);
  }

  // Replaces the pedal's edit buffer with a whole patch: it plays at once, nothing
  // is stored. Used for renaming and reordering. Not every pedal acknowledges
  // this, so wait briefly for an answer and carry on without one.
  async writeCurrent(bytes) {
    if (!this.info) throw new PedalError('Read the memory geometry first');
    if (bytes.length > this.info.size) throw new PedalError(`Patch is ${bytes.length} bytes; the edit buffer holds ${this.info.size}`);
    const data = new Uint8Array(this.info.size);
    data.set(bytes);
    const r = await this.#zoom([0x28, ...pack(data)], (b) => b[4] === 0x00, { what: 'write edit buffer', timeout: 400, optional: true });
    if (r && r[5] !== 0x00) throw new PedalError(`The pedal rejected the patch (code ${hex([r[5]])})`);
  }

  // Changes one value of the current patch (edit buffer only, nothing is stored).
  // n: 0 = on/off, 2.. = parameter 1… Fire and forget: knob drags send many of these.
  setEffectValue(slot, n, value) {
    if (!Number.isInteger(slot) || slot < 0 || slot > 15) throw new PedalError(`Effect slot ${slot} is out of range`);
    if (!Number.isInteger(n) || n < 0 || n > 0x7f || n === 1) throw new PedalError(`Effect value number ${n} is not editable`);
    if (!Number.isInteger(value) || value < 0 || value > 0xfffff) throw new PedalError(`Effect value ${value} is out of range`);
    this.#send([0xf0, ZOOM, 0x00, this.device, 0x64, 0x20, 0x00, slot, n,
      value & 0x7f, (value >> 7) & 0x7f, (value >> 14) & 0x7f, (value >> 21) & 0x7f, 0x00, 0xf7]);
  }

  // Shows an effect of the current patch on the pedal's display, as turning its
  // effect selector does (zoom-explorer setCurrentEffectSlot: 64 20 00 64 01 <slot>).
  selectEffect(slot) {
    if (!Number.isInteger(slot) || slot < 0 || slot > 15) throw new PedalError(`Effect slot ${slot} is out of range`);
    this.#send([0xf0, ZOOM, 0x00, this.device, 0x64, 0x20, 0x00, 0x64, 0x01, slot, 0x00, 0x00, 0x00, 0x00, 0xf7]);
  }

  // Read a memory, retrying once on a timeout or a CRC mismatch.
  async readMemoryChecked(index, attempts = 2) {
    let last;
    for (let a = 0; a < attempts; a++) {
      try {
        const f = await this.readMemory(index);
        if (f.crcOk) return f.bytes;
        last = new PedalError(`CRC mismatch reading memory ${index + 1}`);
      } catch (e) { last = e; }
      await sleep(80);
    }
    throw last;
  }
}

// ── Web MIDI transport ─────────────────────────────────────────────────────

export async function openWebMidi() {
  if (!('requestMIDIAccess' in navigator)) {
    throw new PedalError('This browser has no Web MIDI. Use Chrome, Chromium or Edge (on localhost or https).');
  }
  const access = await navigator.requestMIDIAccess({ sysex: true });
  const inputs = [...access.inputs.values()];
  const outputs = [...access.outputs.values()];
  const isZoom = (p) => /zoom|ms series|ms-?\d/i.test(p.name || '') || /zoom/i.test(p.manufacturer || '');
  const input = inputs.find(isZoom);
  const output = outputs.find(isZoom);
  if (!input || !output) {
    const seen = [...inputs, ...outputs].map((p) => p.name).filter(Boolean);
    throw new PedalError(`No ZOOM MIDI port found. ${seen.length ? `Ports seen: ${[...new Set(seen)].join(', ')}` : 'No MIDI ports at all'}. Is the pedal on and connected over USB? Close other apps that hold the port.`);
  }
  await Promise.all([input.open(), output.open()]);
  const t = {
    kind: 'midi',
    name: input.name,
    onmessage: null,
    ondisconnect: null,
    send: (bytes) => output.send(bytes),
    close: () => {
      input.onmidimessage = null;
      access.onstatechange = null;
      input.close().catch(() => {});
      output.close().catch(() => {});
    },
  };
  input.onmidimessage = (e) => t.onmessage?.(e.data);
  access.onstatechange = (e) => {
    if (e.port.state === 'disconnected' && (e.port.id === input.id || e.port.id === output.id)) t.ondisconnect?.();
  };
  return t;
}
