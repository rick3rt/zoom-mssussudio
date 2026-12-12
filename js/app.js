// MSSUSSUDIO · dashboard for the ZOOM MS-70CDR+
// U01 connect · U02 current patch · U03 memory bank · U04 backup/restore · U05 MIDI log

import { Pedal, openWebMidi, MS70CDR_PLUS } from './pedal.js';
import { createSimTransport } from './sim.js';
import { parsePatch } from './ptcf.js';
import { hex, sameBytes } from './sysex.js';
import * as store from './backup.js';
import { renderSegments, Encoder, renderMeter, confirmDialog, CATEGORY } from './ui.js';

const $ = (id) => document.getElementById(id);
const pad = (n, w = 2) => String(n).padStart(w, '0');
const DEFAULT_GEOMETRY = { count: 50, bankSize: 10 };
const MAX_SLOTS = 6;

const state = {
  pedal: null,
  kind: null,        // 'midi' | 'sim'
  memories: [],      // index → { bytes, patch } | null
  current: null,     // memory loaded on the pedal
  pending: null,     // memory under the encoder, not loaded yet
  live: null,        // parsed edit buffer of the current patch
  busy: null,        // label of the running job
  restore: null,     // { b, byIndex, source, archiveId, selected, results }
};

// ── tiny DOM helper (text always goes in as textContent) ──────────────────

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

const entry = (bytes) => ({ bytes, patch: parsePatch(bytes) });
const geometry = () => state.pedal?.info ?? DEFAULT_GEOMETRY;
const nameOf = (i) => state.memories[i]?.patch.name || '';
const fmtDate = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// ── status, log, LEDs ─────────────────────────────────────────────────────

function setStatus(text, { error = false } = {}) {
  const el = $('status');
  el.textContent = text;
  el.classList.toggle('is-error', error);
  el.title = text;
}

function fail(e, prefix = 'ERROR') {
  console.error(e);
  setStatus(`${prefix} · ${e?.message ?? e}`, { error: true });
  addLog('err', null, e?.message ?? String(e));
}

const ledTimers = {};
function flash(id) {
  const el = $(id);
  el.classList.add('on');
  clearTimeout(ledTimers[id]);
  ledTimers[id] = setTimeout(() => el.classList.remove('on'), 70);
}

function describe(b, dir) {
  if (b[0] === 0xf0 && b[1] === 0x7e) return dir === 'out' ? 'IDENTITY REQUEST' : 'IDENTITY';
  if ((b[0] & 0xf0) === 0xc0) return `PROGRAM CHANGE ${b[1]}`;
  if ((b[0] & 0xf0) === 0xb0) return `CC ${b[1]} = ${b[2]}${b[1] === 0x20 ? ' (BANK)' : ''}`;
  if (b[0] === 0xf0 && b[1] === 0x52) {
    const c = b[4];
    if (c === 0x00) return b[5] === 0 ? 'ACK' : `ERROR ${hex([b[5]])}`;
    if (c === 0x45) return dir === 'out' ? `WRITE MEMORY (BANK ${b[7]} PRG ${b[9]})` : `MEMORY DATA (BANK ${b[7]} PRG ${b[9]})`;
    if (c === 0x46) return `READ MEMORY (BANK ${b[7]} PRG ${b[9]})`;
    if (c === 0x64) return { 0x12: 'EDIT BUFFER', 0x13: 'GET EDIT BUFFER', 0x26: 'BANK / PROGRAM', 0x20: 'PARAMETER' }[b[5]] ?? `64 ${hex([b[5]])}`;
    return { 0x33: 'GET CURRENT', 0x43: 'GEOMETRY', 0x44: 'GET GEOMETRY', 0x50: 'EDITOR ON', 0x51: 'EDITOR OFF' }[c] ?? `CMD ${hex([c])}`;
  }
  return '';
}

function addLog(dir, bytes, text) {
  const list = $('log');
  const now = new Date();
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(now.getMilliseconds(), 3)}`;
  let body;
  if (bytes) {
    const shown = bytes.length > 24 ? `${hex(bytes.slice(0, 24))} … (${bytes.length} B)` : hex(bytes);
    body = [h('span', { class: 'msg' }, describe(bytes, dir).padEnd(26, ' ')), ' ', shown];
  } else {
    body = [h('span', { class: 'msg' }, text)];
  }
  list.append(h('li', { class: dir }, h('span', { class: 'time' }, time), h('span', { class: 'dir' }, dir.toUpperCase()), ...body));
  while (list.children.length > 400) list.firstChild.remove();
  list.scrollTop = list.scrollHeight;
}

function setBusy(label) {
  state.busy = label;
  updateControls();
}

function progress(which, fraction, text) {
  renderMeter($(`meter-${which}`), fraction);
  $(`meter-${which}-txt`).textContent = text;
}

// ── connection ────────────────────────────────────────────────────────────

function handlers() {
  return {
    log: (dir, bytes) => { addLog(dir, bytes); flash(dir === 'out' ? 'led-tx' : 'led-rx'); },
    program: (index) => {
      if (index >= state.memories.length) return;
      state.current = index;
      state.pending = null;
      state.live = null;
      renderPatch();
      paintBank();
      scheduleLive(120);
    },
    dump: (index, bytes) => {
      if (index >= state.memories.length) return;
      state.memories[index] = entry(bytes);
      paintBankCell(index);
      if (index === state.current) renderPatch();
    },
    current: (bytes) => { state.live = parsePatch(bytes); renderPatch(); },
    disconnect: () => {
      setStatus('PEDAL DISCONNECTED', { error: true });
      release({ quiet: true });
    },
  };
}

async function connect(kind) {
  if (state.busy) return;
  await release({ quiet: true });
  const key = kind === 'sim' ? $('btn-sim') : $('btn-connect');
  key.classList.add('is-active');
  setBusy('CONNECT');
  try {
    setStatus(kind === 'sim' ? 'STARTING SIMULATED PEDAL…' : 'REQUESTING MIDI ACCESS…');
    const transport = kind === 'sim' ? createSimTransport() : await openWebMidi();
    if (kind === 'sim') window.mssSim = transport; // dev hook: poke the simulated pedal from the console
    const pedal = new Pedal(transport, handlers());
    state.pedal = pedal;
    state.kind = kind;
    setStatus('IDENTIFYING…');
    const id = await pedal.identify();
    await pedal.editorOn();
    const info = await pedal.patchInfo();
    state.memories = new Array(info.count).fill(null);
    state.current = await pedal.queryCurrent().catch(() => null);
    renderAll();
    setBusy(null);
    await readAll('READ', 'bank');
    await refreshLive();
    setStatus(id.model === MS70CDR_PLUS
      ? `LINKED · ${id.name} · FW ${id.firmware} · ${info.count} MEMORIES READ`
      : `LINKED · ${id.name} IS NOT AN MS-70CDR+ · EFFECT NAMES MAY BE WRONG`, { error: id.model !== MS70CDR_PLUS });
  } catch (e) {
    fail(e, 'CONNECT FAILED');
    await release({ quiet: true });
  } finally {
    key.classList.remove('is-active');
    setBusy(null);
    renderAll();
  }
}

async function release({ quiet = false } = {}) {
  const p = state.pedal;
  if (!p) return;
  Object.assign(state, { pedal: null, kind: null, memories: [], current: null, pending: null, live: null });
  try { await p.editorOff(); } catch { /* port may be gone */ }
  p.close();
  if (!quiet) setStatus('RELEASED · PORT CLOSED');
  progress('bank', 0, '—');
  renderAll();
}

// ── reading ───────────────────────────────────────────────────────────────

async function readAll(label, meter) {
  const p = state.pedal;
  const { count } = p.info;
  const out = [];
  setBusy(label);
  try {
    for (let i = 0; i < count; i++) {
      setStatus(`${label} · MEMORY ${pad(i + 1)} / ${count}`);
      const bytes = await p.readMemoryChecked(i);
      if (state.pedal !== p) throw new Error('Pedal disconnected');
      out.push(bytes);
      state.memories[i] = entry(bytes);
      paintBankCell(i);
      progress(meter, (i + 1) / count, `${label} ${pad(i + 1)}/${count}`);
    }
    if (state.restore) paintRestore();
    return out;
  } finally {
    setBusy(null);
  }
}

async function refreshLive() {
  const p = state.pedal;
  if (!p) return;
  try {
    const f = await p.readCurrent();
    state.live = f.crcOk ? parsePatch(f.bytes) : null;
  } catch { state.live = null; }
  renderPatch();
}

let liveTimer;
function scheduleLive(ms) {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(refreshLive, ms);
}

// ── patch selection ───────────────────────────────────────────────────────

function selectMemory(index) {
  const p = state.pedal;
  if (!p || state.busy) return;
  const n = p.info.count;
  index = ((index % n) + n) % n;
  p.select(index);
  state.current = index;
  state.pending = null;
  state.live = null;
  setStatus(`LOADED MEMORY ${pad(index + 1)} · ${nameOf(index) || '—'}`);
  renderPatch();
  paintBank();
  scheduleLive(150);
}

let pendingTimer;
function encoderStep(dir) {
  const p = state.pedal;
  if (!p || state.busy) return;
  const n = p.info.count;
  state.pending = ((state.pending ?? state.current ?? 0) + dir + n) % n;
  renderPatch();
  paintBank();
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => selectMemory(state.pending), 320);
}

// ── rendering: U01 system ─────────────────────────────────────────────────

function renderSystem() {
  const p = state.pedal;
  const id = p?.identity;
  $('ro-device').textContent = id ? `${id.name}${state.kind === 'sim' ? '  [SIMULATED]' : ''}` : '— — —';
  $('ro-fw').textContent = id ? `${id.firmware}  ·  MODEL ${hex([id.model])}` : '—';
  $('ro-mem').textContent = p?.info ? `${p.info.count} × ${p.info.size} B  ·  ${p.info.bankSize} PER BANK` : '—';
  $('ro-port').textContent = p ? p.transportName : 'NOT CONNECTED';
}

// ── rendering: U02 patch ──────────────────────────────────────────────────

function renderPatch() {
  const p = state.pedal;
  const g = geometry();
  const digits = g.count >= 100 ? 3 : 2;
  const idx = state.pending ?? state.current;
  const known = idx != null;
  renderSegments($('seg-mem'), known ? pad(idx + 1, digits) : '-'.repeat(digits), { digits, blink: state.pending != null });
  $('mem-sub').textContent = known ? `MIDI BANK ${Math.floor(idx / g.bankSize)} · PC ${idx % g.bankSize}` : 'MIDI BANK — · PC —';
  $('encoder').setAttribute('aria-valuenow', known ? idx + 1 : 1);
  $('encoder').setAttribute('aria-valuemax', g.count);

  const useLive = state.pending == null && state.live;
  const patch = known ? (useLive ? state.live : state.memories[idx]?.patch) : null;
  const nameEl = $('patch-name');
  const vfd = nameEl.parentElement;
  nameEl.textContent = patch?.name || (p && known ? 'READING…' : 'NO PATCH');
  vfd.classList.toggle('is-empty', !patch);
  $('patch-meta').textContent = patch
    ? `${patch.effects.length} EFFECT${patch.effects.length === 1 ? '' : 'S'} · ${state.pending != null ? 'PREVIEW · RELEASE TO LOAD' : useLive ? 'EDIT BUFFER' : 'STORED MEMORY'}`
    : '—';
  renderChain(patch, !!p);
}

function renderChain(patch, linked) {
  const chain = $('chain');
  const fx = patch?.effects ?? [];
  const slots = Math.max(MAX_SLOTS, fx.length);
  const parts = [h('div', { class: 'jack' }, h('span', { class: 'jack__socket' }), 'IN')];
  for (let i = 0; i < slots; i++) {
    const e = fx[i];
    parts.push(h('div', { class: 'wire' }));
    parts.push(h('div', { class: `slot${e ? (e.on ? '' : ' is-off') : ' is-empty'}`, title: e ? `${e.name} · ID ${e.id.toString(16).padStart(8, '0')}` : 'Empty slot' },
      h('div', { class: 'slot__top' },
        h('span', { class: 'slot__no' }, pad(i + 1)),
        e && h('span', { class: 'slot__cat' }, CATEGORY[e.id >>> 24] ?? 'FX'),
        h('i', { class: `led${e?.on ? ' on' : ''}` })),
      h('div', { class: 'slot__name' }, e ? e.name : 'EMPTY')));
  }
  parts.push(h('div', { class: 'wire' }));
  parts.push(h('div', { class: 'jack' }, h('span', { class: 'jack__socket' }), 'OUT'));
  chain.replaceChildren(...parts);
  chain.classList.toggle('is-live', linked && !!patch);
}

// ── memory grids (U03 bank, U04 restore) ──────────────────────────────────

function buildGrid(el, { count, bankSize }, onPick) {
  const key = `${count}/${bankSize}`;
  if (el.dataset.geom === key) return;
  el.dataset.geom = key;
  el.style.setProperty('--cols', bankSize);
  const rows = [];
  for (let b = 0; b * bankSize < count; b++) {
    const cells = [];
    for (let k = 0; k < bankSize && b * bankSize + k < count; k++) {
      const i = b * bankSize + k;
      cells.push(h('button', { class: 'cell', type: 'button', 'data-i': i, onclick: () => onPick(i) },
        h('span', { class: 'cell__top' }, h('span', { class: 'cell__no' }, pad(i + 1, count >= 100 ? 3 : 2)), h('i', { class: 'led' })),
        h('span', { class: 'cell__name' }, '')));
    }
    rows.push(h('div', { class: 'grid__row' }, h('div', { class: 'grid__bank' }, `B${b}`, h('small', {}, 'BANK')), ...cells));
  }
  el.replaceChildren(...rows);
}

const cellOf = (grid, i) => grid.querySelector(`.cell[data-i="${i}"]`);

function paintBank() {
  const grid = $('bank-grid');
  const g = geometry();
  buildGrid(grid, g, (i) => selectMemory(i));
  $('bank-geom').textContent = state.pedal ? `${g.count} MEMORIES · ${Math.ceil(g.count / g.bankSize)} BANKS × ${g.bankSize}` : 'OFFLINE';
  for (let i = 0; i < g.count; i++) paintBankCell(i);
}

function paintBankCell(i) {
  const cell = cellOf($('bank-grid'), i);
  if (!cell) return;
  const m = state.memories[i];
  const linked = !!state.pedal;
  cell.querySelector('.cell__name').textContent = m ? (m.patch.valid ? m.patch.name || '(NO NAME)' : '(UNREADABLE)') : linked ? '· · ·' : '- - - -';
  cell.classList.toggle('is-unknown', !m);
  cell.classList.toggle('is-current', i === state.current);
  cell.classList.toggle('is-pending', i === state.pending);
  cell.querySelector('.led').classList.toggle('on', i === state.current);
  cell.disabled = !linked || !!state.busy;
  cell.title = m ? `${pad(i + 1)} · ${m.patch.name} · ${m.patch.effects.map((e) => e.name).join(' → ') || 'no effects'}` : '';
}

// ── U04 archive ───────────────────────────────────────────────────────────

function renderArchive() {
  const list = store.listArchive();
  $('archive-count').textContent = `${list.length} STORED`;
  const ol = $('archive-list');
  if (!list.length) {
    ol.replaceChildren(h('li', { class: 'empty t' }, 'NO BACKUPS IN THIS BROWSER YET · PRESS BACKUP'));
    return;
  }
  ol.replaceChildren(...list.map((e, n) => h('li', { class: state.restore?.archiveId === e.id ? 'is-loaded' : '' },
    h('span', { class: 'a-no' }, pad(n + 1)),
    h('div', { class: 'a-main' },
      h('span', { class: 'a-title' }, `${fmtDate(e.created)}${e.label ? ` · ${e.label}` : ''}`),
      h('span', { class: 't' }, `${e.device} · FW ${e.firmware} · ${e.count} MEM `, e.auto && h('span', { class: 'a-auto' }, '· AUTO SNAPSHOT'))),
    h('div', { class: 'a-keys' },
      h('button', { class: 'key key--tiny', type: 'button', title: 'Load into restore', onclick: () => openFromArchive(e) }, h('span', { class: 'key__label' }, 'LOAD')),
      h('button', { class: 'key key--tiny', type: 'button', title: 'Download as file', onclick: () => store.download(store.loadFromArchive(e.id)) }, h('span', { class: 'key__label' }, '↓ FILE')),
      h('button', { class: 'key key--tiny', type: 'button', title: 'Delete from this browser', onclick: () => deleteArchived(e) }, h('span', { class: 'key__label' }, '✕'))))));
}

function openFromArchive(e) {
  try {
    openRestore(store.loadFromArchive(e.id), { archiveId: e.id, source: `ARCHIVE ${fmtDate(e.created)}` });
  } catch (err) { fail(err, 'CANNOT LOAD'); }
}

async function deleteArchived(e) {
  const ok = await confirmDialog({
    title: 'Delete stored backup?',
    body: [`${fmtDate(e.created)}${e.label ? ` · ${e.label}` : ''} (${e.count} memories) will be removed from this browser.`, 'Download it first if you want to keep a copy.'],
    confirm: 'DELETE', danger: true,
  });
  if (!ok) return;
  store.deleteFromArchive(e.id);
  if (state.restore?.archiveId === e.id) state.restore.archiveId = null;
  renderArchive();
}

async function doBackup() {
  const p = state.pedal;
  if (!p || state.busy) return;
  $('btn-backup').classList.add('is-active');
  try {
    const memories = await readAll('BACKUP', 'io');
    const b = store.createBackup({ identity: p.identity, info: p.info, memories, label: state.kind === 'sim' ? 'Simulator' : '' });
    let note = '';
    try { store.saveToArchive(b); } catch (e) { note = ` · NOT ARCHIVED: ${e.message}`; }
    store.download(b);
    renderArchive();
    setStatus(`BACKUP COMPLETE · ${memories.length} MEMORIES · ${store.backupFilename(b)}${note}`, { error: !!note });
    progress('io', 1, 'BACKUP OK');
  } catch (e) {
    fail(e, 'BACKUP FAILED');
    progress('io', 0, 'FAILED');
  } finally {
    $('btn-backup').classList.remove('is-active');
  }
}

// ── restore ───────────────────────────────────────────────────────────────

function openRestore(raw, { archiveId = null, source }) {
  const b = store.readBackup(raw);
  const byIndex = new Map(b.patches.map((p) => [p.index, p]));
  state.restore = { b, byIndex, source, archiveId, selected: new Set(), results: new Map() };
  delete $('restore-grid').dataset.geom;
  selectRestore('diff');
  $('restore').hidden = false;
  renderArchive();
  setStatus(`LOADED BACKUP · ${b.patches.length} MEMORIES · ${b.device.name} FW ${b.device.firmware}`);
  $('restore').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function closeRestore() {
  state.restore = null;
  closeGuard();
  $('restore').hidden = true;
  renderArchive();
}

// SAME / DIFF against what was last read from the pedal; null when unknown.
function compare(i) {
  const r = state.restore;
  const src = r.byIndex.get(i);
  if (!src) return 'none';
  if (!state.pedal) return 'unknown';
  if (i >= state.pedal.info.count) return 'n/a';
  const m = state.memories[i];
  if (!m) return 'unknown';
  return sameBytes(m.bytes, padTo(src.bytes, m.bytes.length)) ? 'same' : 'diff';
}

function padTo(bytes, size) {
  if (bytes.length >= size) return bytes;
  const out = new Uint8Array(size);
  out.set(bytes);
  return out;
}

const writable = (i) => {
  const c = compare(i);
  return c !== 'none' && c !== 'n/a';
};

function selectRestore(mode) {
  const r = state.restore;
  const all = [...r.byIndex.keys()].filter(writable);
  // 'diff': everything that differs from the pedal, or that we cannot compare yet
  const changed = all.filter((i) => compare(i) !== 'same');
  r.selected = new Set(mode === 'all' ? all : mode === 'none' ? [] : changed);
  r.results.clear();
  paintRestore();
}

function toggleRestore(i) {
  const r = state.restore;
  if (!r || state.busy || !writable(i)) return;
  if (r.selected.has(i)) r.selected.delete(i); else r.selected.add(i);
  r.results.delete(i);
  paintRestore();
}

function writeProblem() {
  const r = state.restore;
  const p = state.pedal;
  if (!r) return 'NO BACKUP LOADED';
  if (!p) return 'CONNECT THE PEDAL TO WRITE';
  if (state.busy) return `BUSY · ${state.busy}`;
  if (r.b.device.model !== p.identity.model) return `BACKUP IS FROM A ${r.b.device.name}, THE PEDAL IS A ${p.identity.name}`;
  const big = [...r.selected].find((i) => r.byIndex.get(i).bytes.length > p.info.size);
  if (big != null) return `MEMORY ${pad(big + 1)} IS LARGER THAN THE PEDAL'S ${p.info.size} B`;
  if (!r.selected.size) return 'SELECT AT LEAST ONE MEMORY';
  return null;
}

function paintRestore() {
  const r = state.restore;
  if (!r) return;
  const grid = $('restore-grid');
  buildGrid(grid, { count: r.b.memory.count || r.b.patches.length, bankSize: r.b.memory.bankSize || 10 }, toggleRestore);
  $('restore-src').textContent = `${r.source} · ${r.b.device.name} FW ${r.b.device.firmware} · ${fmtDate(r.b.created)}${r.b.label ? ` · ${r.b.label}` : ''}`;
  for (const cell of grid.querySelectorAll('.cell')) {
    const i = Number(cell.dataset.i);
    const src = r.byIndex.get(i);
    const c = compare(i);
    const tag = { same: 'SAME', diff: 'CHANGED', unknown: '?', 'n/a': 'N/A', none: '' }[c];
    cell.querySelector('.cell__name').textContent = src ? src.patch.name || '(NO NAME)' : '—';
    const top = cell.querySelector('.cell__top');
    top.querySelector('.cell__tag')?.remove();
    top.querySelector('.led').hidden = true;
    if (tag) top.append(h('span', { class: `cell__tag${c === 'diff' ? ' cell__tag--diff' : ''}` }, tag));
    cell.classList.toggle('is-selected', r.selected.has(i));
    cell.classList.toggle('is-unknown', !src);
    cell.classList.toggle('is-result-ok', r.results.get(i) === true);
    cell.classList.toggle('is-result-fail', r.results.get(i) === false);
    cell.disabled = !!state.busy || !writable(i);
    const now = state.memories[i]?.patch.name;
    cell.title = src ? `Backup: ${src.patch.name}${now != null ? `\nOn pedal now: ${now}` : ''}` : '';
  }
  $('restore-count').textContent = `${r.selected.size} SELECTED`;
  const problem = writeProblem();
  const note = $('restore-note');
  note.textContent = problem && problem !== 'SELECT AT LEAST ONE MEMORY'
    ? problem
    : r.b.device.firmware !== state.pedal?.identity.firmware && state.pedal
      ? `NOTE: BACKUP FIRMWARE ${r.b.device.firmware} ≠ PEDAL FIRMWARE ${state.pedal.identity.firmware} · SELECTED MEMORIES WILL BE OVERWRITTEN`
      : 'CLICK MEMORIES TO SELECT · SELECTED MEMORIES ON THE PEDAL WILL BE OVERWRITTEN';
  note.classList.toggle('is-error', !!problem && problem !== 'SELECT AT LEAST ONE MEMORY');
  updateControls();
}

let guardTimer;
function openGuard() {
  if (writeProblem()) return;
  $('guard').classList.add('is-open');
  updateControls();
  clearTimeout(guardTimer);
  guardTimer = setTimeout(closeGuard, 10000);
}
function closeGuard() {
  clearTimeout(guardTimer);
  $('guard').classList.remove('is-open');
  updateControls();
}

function samePtcf(a, b) {
  const size = (x) => (x.length >= 8 ? new DataView(x.buffer, x.byteOffset).getUint32(4, true) : 0);
  const n = size(a);
  return n > 0 && n === size(b) && n <= a.length && n <= b.length && sameBytes(a.slice(0, n), b.slice(0, n));
}

async function doRestore() {
  closeGuard();
  const r = state.restore;
  const p = state.pedal;
  if (writeProblem()) return;
  const list = [...r.selected].sort((a, b) => a - b);
  const n = list.length;
  const fw = r.b.device.firmware !== p.identity.firmware ? `The backup was made on firmware ${r.b.device.firmware}; the pedal runs ${p.identity.firmware}.` : null;
  const ok = await confirmDialog({
    title: `Overwrite ${n} memor${n === 1 ? 'y' : 'ies'}?`,
    body: [
      `Memor${n === 1 ? 'y' : 'ies'} ${list.map((i) => pad(i + 1)).join(', ')} on the ${p.identity.name} will be replaced with the backup.`,
      `First all ${p.info.count} memories are read into an automatic snapshot in the local archive, so you can undo this.`,
      'Every written memory is read back and compared.',
      fw,
    ].filter(Boolean),
    confirm: 'WRITE', danger: true,
  });
  if (!ok) return;

  try {
    const snapshot = await readAll('SNAPSHOT', 'io');
    store.saveToArchive(store.createBackup({ identity: p.identity, info: p.info, memories: snapshot, label: 'Before restore', auto: true }));
    renderArchive();

    setBusy('WRITE');
    r.results.clear();
    const failed = [];
    for (const [k, i] of list.entries()) {
      const src = r.byIndex.get(i);
      setStatus(`WRITING MEMORY ${pad(i + 1)} · ${src.patch.name || '—'} (${k + 1}/${n})`);
      progress('io', k / n, `WRITE ${k + 1}/${n}`);
      try {
        await p.writeMemory(i, src.bytes);
        const back = await p.readMemoryChecked(i);
        state.memories[i] = entry(back);
        const verified = sameBytes(padTo(src.bytes, p.info.size), back) || samePtcf(src.bytes, back);
        r.results.set(i, verified);
        if (!verified) { failed.push(i); addLog('err', null, `memory ${i + 1}: read-back differs from backup`); }
      } catch (e) {
        r.results.set(i, false);
        failed.push(i);
        addLog('err', null, e.message);
      }
      paintBankCell(i);
      paintRestore();
      if (state.pedal !== p) throw new Error('Pedal disconnected during restore');
    }
    progress('io', 1, failed.length ? 'CHECK LOG' : 'RESTORE OK');
    if (state.current != null && list.includes(state.current)) {
      p.select(state.current); // reload the rewritten patch into the edit buffer
      scheduleLive(150);
    }
    setStatus(failed.length
      ? `RESTORE · ${n - failed.length} VERIFIED · ${failed.length} FAILED (${failed.map((i) => pad(i + 1)).join(' ')}) · SNAPSHOT IN ARCHIVE`
      : `RESTORE COMPLETE · ${n} MEMOR${n === 1 ? 'Y' : 'IES'} WRITTEN AND VERIFIED`, { error: failed.length > 0 });
  } catch (e) {
    fail(e, 'RESTORE ABORTED');
    progress('io', 0, 'ABORTED');
  } finally {
    setBusy(null);
    renderAll();
  }
}

// ── controls state ────────────────────────────────────────────────────────

let encoder;
function updateControls() {
  const linked = !!state.pedal;
  const busy = !!state.busy;
  $('btn-connect').classList.toggle('is-lit', state.kind === 'midi');
  $('btn-sim').classList.toggle('is-lit', state.kind === 'sim');
  $('btn-connect').disabled = busy;
  $('btn-sim').disabled = busy;
  $('btn-release').disabled = !linked || busy;
  for (const id of ['btn-prev', 'btn-next', 'btn-read', 'btn-backup']) $(id).disabled = !linked || busy;
  encoder?.setDisabled(!linked || busy);
  $('led-link').classList.toggle('on', linked);
  $('led-busy').classList.toggle('on', busy);
  $('btn-load').classList.toggle('is-disabled', busy);
  $('file-input').disabled = busy;
  for (const c of $('bank-grid').querySelectorAll('.cell')) c.disabled = !linked || busy;

  const problem = state.restore ? writeProblem() : 'none';
  const open = $('guard').classList.contains('is-open');
  $('guard-cover').disabled = !!problem;
  $('btn-write').disabled = !!problem || !open;
  if (problem && open) $('guard').classList.remove('is-open');
}

function renderAll() {
  renderSystem();
  renderPatch();
  paintBank();
  renderArchive();
  if (state.restore) paintRestore();
  updateControls();
}

// ── wiring ────────────────────────────────────────────────────────────────

function init() {
  encoder = new Encoder($('encoder'), { onStep: encoderStep });
  $('btn-connect').addEventListener('click', () => (state.kind === 'midi' ? release() : connect('midi')));
  $('btn-sim').addEventListener('click', () => (state.kind === 'sim' ? release() : connect('sim')));
  $('btn-release').addEventListener('click', () => release());
  $('btn-prev').addEventListener('click', () => selectMemory((state.current ?? 0) - 1));
  $('btn-next').addEventListener('click', () => selectMemory((state.current ?? -1) + 1));
  $('btn-read').addEventListener('click', async () => {
    if (!state.pedal || state.busy) return;
    $('btn-read').classList.add('is-active');
    try {
      await readAll('READ', 'bank');
      setStatus(`READ COMPLETE · ${state.pedal.info.count} MEMORIES`);
    } catch (e) { fail(e, 'READ FAILED'); } finally { $('btn-read').classList.remove('is-active'); }
  });
  $('btn-backup').addEventListener('click', doBackup);
  $('file-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { openRestore(await file.text(), { source: file.name }); } catch (err) { fail(err, 'CANNOT OPEN FILE'); }
  });
  for (const b of document.querySelectorAll('[data-sel]')) b.addEventListener('click', () => state.restore && !state.busy && selectRestore(b.dataset.sel));
  $('btn-restore-close').addEventListener('click', closeRestore);
  $('guard-cover').addEventListener('click', openGuard);
  $('btn-write').addEventListener('click', doRestore);
  $('btn-log-clear').addEventListener('click', () => $('log').replaceChildren());
  window.addEventListener('pagehide', () => { state.pedal?.editorOff().catch(() => {}); });

  progress('bank', 0, '—');
  progress('io', 0, 'IDLE');
  renderAll();
  if (!('requestMIDIAccess' in navigator)) setStatus('NO WEB MIDI IN THIS BROWSER · USE CHROME / EDGE · SIMULATE WORKS', { error: true });
}

init();
