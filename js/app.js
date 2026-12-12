// MSSUSSUDIO · dashboard for the ZOOM MS-70CDR+
// Top bar: connect + page keys · PATCH page: U01 current memory, U02 editor
// BUILD page: the PATCH page with the editor as builder (add / delete effects)
// BANK page: U03 memory bank · UTILITY page: U04 archive / restore / MIDI log

import { Pedal, openWebMidi, MS70CDR_PLUS } from './pedal.js';
import { createSimTransport } from './sim.js';
import { parsePatch, withName, withOrder, withEffectAdded, withEffectRemoved, cleanName, isEmptyPatch, NAME_MAX } from './ptcf.js';
import { pickEffect } from './library.js';
import { hex, sameBytes } from './sysex.js';
import * as store from './backup.js';
import { renderSegments, Encoder, ParamKnob, renderMeter, confirmDialog, CATEGORY } from './ui.js';
import { effectInfo, valueLabel } from './effects-ms70cdrp.js';
import { dspOf } from './dsp-ms70cdrp.js';
import { setTip } from './tooltip.js';
import { effectTip, paramTip, openEffectInfo } from './fxinfo.js';

const $ = (id) => document.getElementById(id);
const pad = (n, w = 2) => String(n).padStart(w, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEFAULT_GEOMETRY = { count: 50, bankSize: 10 };
const MAX_SLOTS = 6;
const PAGES = ['patch', 'build', 'bank', 'utility'];
const pageEl = (page) => (page === 'build' ? 'patch' : page); // BUILD shows the PATCH page in builder mode
const SVG = 'http://www.w3.org/2000/svg';

const state = {
  pedal: null,
  kind: null,        // 'midi' | 'sim'
  memories: [],      // index → { bytes, patch } | null
  current: null,     // memory loaded on the pedal
  pending: null,     // memory under the encoder, not loaded yet
  live: null,        // parsed edit buffer of the current patch
  busy: null,        // label of the running job
  restore: null,     // { b, byIndex, source, archiveId, selected, results }
  page: PAGES.includes(localStorage.getItem('mssussudio.page')) ? localStorage.getItem('mssussudio.page') : 'patch',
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

function s(tag, attrs = {}) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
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
    if (c === 0x64 && b[5] === 0x20) {
      if (b[7] >= 0x10) return `PATCH SETTING ${hex([b[7], b[8]])}`;
      const v = b[9] | (b[10] << 7) | (b[11] << 14);
      return `${b[6] ? 'ACK ' : ''}FX ${b[7]} ${b[8] === 0 ? 'ON/OFF' : b[8] === 1 ? 'TYPE' : `P${b[8] - 1}`} = ${v}`;
    }
    if (c === 0x64) return { 0x12: 'EDIT BUFFER', 0x13: 'GET EDIT BUFFER', 0x26: 'BANK / PROGRAM' }[b[5]] ?? `64 ${hex([b[5]])}`;
    return { 0x28: 'WRITE EDIT BUFFER', 0x33: 'GET CURRENT', 0x43: 'GEOMETRY', 0x44: 'GET GEOMETRY', 0x50: 'EDITOR ON', 0x51: 'EDITOR OFF' }[c] ?? `CMD ${hex([c])}`;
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

// ── pages ─────────────────────────────────────────────────────────────────

function setPage(page) {
  state.page = page;
  localStorage.setItem('mssussudio.page', page);
  for (const id of ['patch', 'bank', 'utility']) $(`page-${id}`).hidden = id !== pageEl(page);
  for (const k of document.querySelectorAll('[data-page]')) {
    const on = k.dataset.page === page;
    k.classList.toggle('is-lit', on);
    k.setAttribute('aria-selected', String(on));
  }
  if (page === 'utility') $('log').scrollTop = $('log').scrollHeight; // lines added while hidden
  if (pageEl(page) === 'patch') renderPatch(); // editor or builder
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
    effect: (slot, isAck) => {
      if (isAck || state.pending != null) return;
      const patch = editablePatch();
      if (!patch?.effects.some((e) => e.slot === slot)) return;
      patch.editSlot = slot; // effect selector turned on the pedal
      renderPatch();
    },
    param: (slot, n, value, isAck) => {
      if (isAck) return; // echo of our own edit: local state is already ahead of it
      const fx = effectAt(slot);
      if (!fx) return;
      if (n === 0) fx.on = value !== 0;
      else if (n >= 2) fx.params[n - 2] = value;
      else { scheduleLive(100); return; } // effect type changed on the pedal: reread the patch
      renderPatch();
    },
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

// ── rendering: system readouts (top bar + utility) ────────────────────────

function renderSystem() {
  const p = state.pedal;
  const id = p?.identity;
  const device = id ? `${id.name}${state.kind === 'sim' ? '  [SIMULATED]' : ''}` : '— — —';
  const port = p ? p.transportName : 'NOT CONNECTED';
  $('ro-device').textContent = device;
  $('ro-fw').textContent = id ? id.firmware : '—';
  $('ro-port').textContent = port;
  $('ro-device-full').textContent = device;
  $('ro-fw-full').textContent = id ? `${id.firmware}  ·  MODEL ${hex([id.model])}` : '—';
  $('ro-mem').textContent = p?.info ? `${p.info.count} × ${p.info.size} B  ·  ${p.info.bankSize} PER BANK` : '—';
  $('ro-port-full').textContent = port;
}

// ── signal routing ────────────────────────────────────────────────────────
// LINE SELECTOR (ZOOM effect list): OFF sends its input straight to the
// outputs, ON passes it to the next effect. So while it is off, every effect
// after it is out of the signal path, whatever its own switch says.
// A patch can hold more than one (the manual allows one, the pedal keeps
// more): each one that is off forks to the outputs, and the first of those
// takes the signal there, so forks after it are skipped with the rest.

function routing(patch) {
  const fx = patch?.effects ?? [];
  const sels = fx.flatMap((e, i) => (e.name === 'LineSel' ? [i] : []));
  const forks = sels.filter((i) => !fx[i].on && i < fx.length - 1); // the last effect goes to OUT anyway
  const cut = forks.length ? forks[0] + 1 : -1;
  return {
    forks, cut,
    isSel: (pos) => sels.includes(pos),
    skipped: (pos) => cut !== -1 && pos >= cut,
    count: cut === -1 ? 0 : fx.length - cut,
  };
}

// ── rendering: U01 current memory ─────────────────────────────────────────

// The patch the pedal is playing: its edit buffer when read, else the stored memory.
function viewedPatch() {
  if (state.current == null) return null;
  return state.live ?? state.memories[state.current]?.patch ?? null;
}

// Edits need a private copy: never change the parsed stored memory.
function editablePatch() {
  if (!state.live && state.current != null && state.memories[state.current]) {
    state.live = structuredClone(state.memories[state.current].patch);
  }
  return state.live;
}

const effectAt = (slot) => editablePatch()?.effects.find((e) => e.slot === slot);
const visibleParams = (info) => (info?.params ?? []).map((q, index) => ({ ...q, index })).filter((q) => !/^hidden/i.test(q.name));
const canEdit = () => !!state.pedal && !state.busy && state.current != null && state.pending == null;

function renderPatch() {
  const p = state.pedal;
  const g = geometry();
  const digits = g.count >= 100 ? 3 : 2;
  const idx = state.pending ?? state.current;
  const known = idx != null;
  renderSegments($('seg-mem'), known ? pad(idx + 1, digits) : '-'.repeat(digits), { digits, blink: state.pending != null });
  $('encoder').setAttribute('aria-valuenow', known ? idx + 1 : 1);
  $('encoder').setAttribute('aria-valuemax', g.count);

  const useLive = state.pending == null && state.live;
  const patch = known ? (useLive ? state.live : state.memories[idx]?.patch) : null;
  renderName(patch, p && known ? 'READING…' : 'NO PATCH');
  renderChain(patch, !!p);
  renderEditor();
  $('btn-dup').disabled = !canEdit();
}

function renderName(patch, placeholder) {
  const input = $('patch-name');
  const vfd = $('name-vfd');
  const editable = canEdit() && !!patch;
  input.readOnly = !editable;
  vfd.classList.toggle('is-editable', editable);
  vfd.classList.toggle('is-empty', !patch);
  vfd.title = editable ? `Click to rename · up to ${NAME_MAX} characters · Enter = set · Esc = undo` : '';
  if (document.activeElement !== input) {
    input.value = patch ? patch.name : placeholder;
    fitName();
  }
}

// monospace: every character is 1ch plus the 0.1em letter spacing wide
function fitName() {
  const input = $('patch-name');
  input.style.width = `calc(${Math.max(1, input.value.length)} * (1ch + 0.1em))`;
}

function renderChain(patch, linked) {
  const chain = $('chain');
  const fx = patch?.effects ?? [];
  const slots = Math.max(MAX_SLOTS, fx.length);
  const route = routing(patch);
  const clickable = linked && canEdit();
  const shown = patch?.editSlot ?? null;
  const parts = [s('svg', { class: 'chain__route', 'aria-hidden': 'true' }), h('div', { class: 'jack' }, h('span', { class: 'jack__socket' }), 'IN')];
  for (let i = 0; i < slots; i++) {
    const e = fx[i];
    const skipped = route.skipped(i);
    parts.push(h('div', { class: `wire${route.cut !== -1 && i >= route.cut ? ' is-dead' : ''}` }));
    if (!e) {
      parts.push(h('div', { class: `slot is-empty${skipped ? ' is-skipped' : ''}` },
        h('div', { class: 'slot__top' }, h('span', { class: 'slot__no' }, pad(i + 1)), h('i', { class: 'led' })),
        h('div', { class: 'slot__name' }, 'EMPTY')));
      continue;
    }
    const isSel = route.isSel(i);
    const isShown = e.slot === shown;
    const tag = skipped ? h('span', { class: 'slot__tag' }, 'SKIPPED')
      : isSel ? h('span', { class: `slot__tag${e.on ? ' slot__tag--ok' : ''}` }, e.on ? '→ NEXT' : '→ OUTPUT')
        : h('span', { class: 'slot__cat' }, CATEGORY[e.id >>> 24] ?? 'FX');
    const state_ = skipped ? 'skipped: a LINE SEL before it is off, so this effect is not heard' : e.on ? 'on' : 'off';
    const fork = route.forks.indexOf(i);
    const slotEl = h('button', {
      class: `slot${e.on ? '' : ' is-off'}${skipped ? ' is-skipped' : ''}${isSel ? ' is-linesel' : ''}${isShown ? ' is-shown' : ''}`,
      type: 'button',
      disabled: !clickable,
      'aria-current': isShown ? 'true' : null,
      'data-fork': fork === -1 ? null : fork === 0 ? 'live' : 'dead',
      onclick: () => showEffect(e.slot),
      ondblclick: () => openFxInfo(e.slot),
    },
      h('div', { class: 'slot__top' }, h('span', { class: 'slot__no' }, pad(i + 1)), tag, h('i', { class: `led${e.on ? ' on' : ''}` })),
      h('div', { class: 'slot__name' }, e.name));
    setTip(slotEl, () => ({
      ...effectTip(e.id, { name: e.name, foot: [state_, isShown && 'on the pedal display', clickable && 'click (or ← →) to show it on the pedal · double-click for its info'] }),
      tone: skipped ? 'warn' : null,
    }));
    parts.push(slotEl);
  }
  parts.push(h('div', { class: `wire${route.cut !== -1 ? ' is-dead' : ''}` }));
  parts.push(h('div', { class: 'jack jack--out' }, h('span', { class: 'jack__socket' }), 'OUT'));
  chain.replaceChildren(...parts);
  chain.classList.toggle('is-live', linked && !!patch);
  chain.classList.toggle('has-bypass', route.cut !== -1);
  drawChainRoute();
}

// The LINE SEL → OUTPUT routes, drawn over the chain once it is laid out:
// the live one from the first LINE SEL that is off, a dashed (dead) riser
// from each one after it, joining the same lane.
function drawChainRoute() {
  const chain = $('chain');
  const svg = chain.querySelector('.chain__route');
  if (!svg) return;
  svg.replaceChildren();
  const a = chain.querySelector('.slot[data-fork="live"]');
  const b = chain.querySelector('.jack--out .jack__socket');
  if (!chain.classList.contains('has-bypass') || !a || !b || !chain.offsetWidth) return;
  const mid = (n) => n.offsetLeft + n.offsetWidth / 2;
  const x1 = mid(a), y1 = a.offsetTop;
  const x2 = mid(b), y2 = b.offsetTop;
  const lane = 5;
  const dead = [...chain.querySelectorAll('.slot[data-fork="dead"]')];
  svg.setAttribute('viewBox', `0 0 ${chain.offsetWidth} ${chain.offsetHeight}`);
  svg.append(
    s('path', { d: `M${x1} ${y1} V${lane} H${x2} V${y2 - 2}` }),
    s('path', { class: 'route-arrow', d: `M${x2 - 4} ${y2 - 7} H${x2 + 4} L${x2} ${y2 - 1} Z` }),
    ...dead.map((d) => s('path', { class: 'route-dead', d: `M${mid(d)} ${d.offsetTop} V${lane + 1}` })),
  );
  // the label sits on the lane between the live fork and the next riser
  const end = dead.length ? mid(dead[0]) : x2;
  const t = s('text', { x: (x1 + end) / 2, y: lane + 10, 'text-anchor': 'middle' });
  t.textContent = end - x1 > 230 ? 'LINE SEL OFF · DIRECT TO OUTPUT' : 'DIRECT TO OUTPUT';
  svg.append(t);
}

// ── U02 patch editor (horizontal strips) ──────────────────────────────────

const ed = { key: null, routeKey: null, strips: new Map(), dragEnd: 0 };
let drag = null;

function renderEditor() {
  const el = $('editor');
  const patch = viewedPatch();
  const linked = !!state.pedal;
  const locked = !canEdit() || !patch;
  const route = routing(patch);
  const build = state.page === 'build';
  const key = `${build ? 'B' : 'E'}|${patch ? `${state.current}|${patch.effects.map((e) => `${e.slot}:${e.id}`).join(',')}` : `none|${linked}|${state.current}`}`;
  $('editor-title').textContent = build ? 'PATCH BUILDER' : 'PATCH EDITOR';
  $('editor-index').textContent = build ? 'BUILDER' : 'EDITOR';
  $('editor-help').textContent = build
    ? 'ADD = PICK FROM THE EFFECT LIBRARY · DELETE TWICE TO REMOVE · CLICK A HEADER OR ← → = SHOW ON PEDAL · DRAG IT = MOVE'
    : 'DRAG KNOB · SHIFT = FINE · DOUBLE-CLICK KNOB = DEFAULT · DOUBLE-CLICK EFFECT = INFO · ← → = SHOW ON PEDAL · DRAG HEADER = MOVE';
  el.classList.toggle('is-build', build);
  renderDsp(build ? patch : null);
  $('editor-meta').textContent = !linked ? '· OFFLINE' : !patch ? '· NO PATCH'
    : `· MEMORY ${pad(state.current + 1)} · ${patch.name} · ${state.live ? 'EDIT BUFFER · LIVE' : 'STORED MEMORY'}`;
  el.classList.toggle('is-live', linked && !!patch);
  el.classList.toggle('is-busy', !!state.busy);
  el.classList.toggle('is-locked', locked);
  if (key !== ed.key && !drag?.started) {
    buildEditor(el, patch, linked);
    ed.key = key;
    ed.routeKey = null;
    fitKnobs();
  }
  (patch?.effects ?? []).forEach((fx, pos) => {
    const st = ed.strips.get(fx.slot);
    if (!st) return;
    const skipped = route.skipped(pos);
    st.el.classList.toggle('is-off', !fx.on);
    st.el.classList.toggle('is-skipped', skipped);
    st.el.classList.toggle('is-shown', fx.slot === patch.editSlot);
    paintSwitch(st.sw, fx.on, locked);
    if (st.del) st.del.disabled = locked;
    const isSel = route.isSel(pos);
    st.tag.textContent = skipped ? 'SKIPPED' : isSel ? (fx.on ? '→ NEXT EFFECT' : '→ OUTPUT') : '';
    st.tag.classList.toggle('strip__tag--ok', !skipped && isSel && fx.on);
    st.el.title = skipped ? 'A LINE SEL before it is off: this effect is not in the signal path' : '';
    for (const [i, knob] of st.knobs) {
      knob.set(fx.params[i] ?? 0);
      knob.setDisabled(locked);
    }
  });
  for (const b of el.querySelectorAll('.strip__add')) b.disabled = locked;
  if (armed.slot != null && !patch?.effects.some((e) => e.slot === armed.slot && e.id === armed.id)) disarmDelete();
  paintArmed();
  syncFxInfo();
  const routeKey = `${ed.key}|${route.forks}|${(patch?.effects ?? []).map((e) => +e.on).join('')}`;
  if (routeKey !== ed.routeKey) { ed.routeKey = routeKey; drawBus(); }
}

function buildEditor(el, patch, linked) {
  ed.strips = new Map();
  const fx = patch?.effects ?? [];
  const n = Math.max(MAX_SLOTS, fx.length);
  el.style.setProperty('--n', n);
  // IN and OUT sit at the ends of the signal line, above the strips
  const jack = (label, cls) => h('div', { class: `editor__jack ${cls}` }, h('span', { class: 'jack__socket' }), h('span', { class: 'editor__lbl' }, label));
  const parts = [
    s('svg', { class: 'editor__bus', 'aria-hidden': 'true' }),
    jack('IN', 'editor__jack--in'),
    jack('OUT', 'editor__jack--out'),
  ];
  if (!patch) {
    parts.push(h('div', { class: 'editor__msg t' }, linked ? 'READING THE CURRENT PATCH…' : 'CONNECT THE PEDAL (OR SIMULATE) TO VIEW AND EDIT THE CURRENT PATCH'));
  } else if (!fx.length && state.page !== 'build') {
    parts.push(h('div', { class: 'editor__msg t' }, 'THIS PATCH HAS NO EFFECTS · ADD THEM ON THE BUILD PAGE'));
  }
  if (patch) {
    fx.forEach((e, pos) => parts.push(buildStrip(e, pos)));
    for (let pos = fx.length; pos < n; pos++) {
      // the pedal has no gaps: every ADD key fills the first free slot
      const add = state.page === 'build' && h('button', { class: 'key strip__add', type: 'button', title: `Add an effect in slot ${pad(fx.length + 1)}`, onclick: () => addEffect() },
        h('span', { class: 'strip__plus', 'aria-hidden': 'true' }), h('span', { class: 'key__label' }, 'ADD EFFECT'));
      parts.push(h('div', { class: `strip strip--empty${add ? ' strip--add' : ''}`, style: `grid-column: ${pos + 1}` },
        h('span', { class: 'strip__no' }, pad(pos + 1)), h('span', { class: 't t--faint' }, 'EMPTY SLOT'), add));
    }
  }
  el.replaceChildren(...parts);
}

function buildStrip(fx, pos) {
  const info = effectInfo(fx.id);
  const params = visibleParams(info);
  const sw = onOffSwitch(fx);
  const tag = h('span', { class: 'strip__tag' });
  const del = state.page === 'build' ? deleteKey(fx) : null;
  const knobs = new Map();
  const knobEls = params.map((q) => {
    const knob = new ParamKnob({
      name: q.name,
      max: q.max,
      def: q.def,
      value: fx.params[q.index] ?? 0,
      compact: true,
      format: (v) => valueLabel(q, v).trim(),
      onInput: (v) => editParam(fx.slot, q, v),
      tip: () => paramTip(fx.id, q, { format: (v) => valueLabel(q, v).trim() }),
    });
    knobs.set(q.index, knob);
    return knob.el;
  });
  const id = `ID ${fx.id.toString(16).padStart(8, '0').toUpperCase()}`;
  const name = h('h3', { class: 'strip__name' }, fx.name);
  setTip(name, () => effectTip(fx.id, { name: fx.name, foot: ['double-click or ? = full description', id] }));
  const helpKey = h('button', { class: 'strip__help', type: 'button', 'aria-label': `About ${fx.name}`, onclick: () => openFxInfo(fx.slot) }, '?');
  setTip(helpKey, () => effectTip(fx.id, { name: fx.name, foot: [id] }));
  // double-click anywhere but on a control: show it on the pedal and open its
  // info (a knob's own double-click sets its default)
  const el = h('article', {
    class: `strip${fx.on ? '' : ' is-off'}`, 'data-slot': fx.slot, style: `grid-column: ${pos + 1}`,
    ondblclick: (e) => {
      if (e.target.closest('.knob, .switch, .strip__del, .strip__help')) return;
      if (viewedPatch()?.editSlot !== fx.slot) showEffect(fx.slot);
      openFxInfo(fx.slot);
    },
  },
    h('header', {
      class: 'strip__head',
      title: 'Click (or ← →) to show this effect on the pedal · double-click for its info and knobs · drag sideways to move it',
      onpointerdown: (e) => startDrag(e, fx.slot),
      onclick: (e) => { if (!e.target.closest('.switch, .strip__del, .strip__help') && performance.now() - ed.dragEnd > 250) showEffect(fx.slot); },
    },
      h('span', { class: 'strip__grip', title: 'Drag to move this effect' }),
      h('span', { class: 'strip__no' }, pad(pos + 1)),
      name,
      h('div', { class: 'strip__sub' }, h('span', { class: 'strip__cat' }, CATEGORY[fx.id >>> 24] ?? 'FX'), helpKey, tag),
      state.page === 'build' && dspTag(fx.id), sw, del),
    knobEls.length
      ? h('div', { class: 'strip__params' }, knobEls)
      : h('p', { class: 't strip__none' }, info ? 'NO PARAMETERS' : 'UNKNOWN EFFECT · NO PARAMETER MAP'));
  ed.strips.set(fx.slot, { el, sw, del, tag, knobs });
  return el;
}

function onOffSwitch(fx) {
  return h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(fx.on), 'aria-label': `${fx.name} on/off`, onclick: () => toggleEffect(fx.slot) },
    h('span', { class: 'switch__track' }, h('span', { class: 'switch__thumb' })),
    h('span', { class: 'switch__txt' }, fx.on ? 'ON' : 'OFF'));
}

function paintSwitch(sw, on, disabled) {
  sw.setAttribute('aria-checked', String(on));
  sw.querySelector('.switch__txt').textContent = on ? 'ON' : 'OFF';
  sw.disabled = disabled;
}

// DELETE asks twice: the first press (the strip's DELETE key or the Delete
// key, for the effect on the pedal's display) arms it for 3 s, the second
// deletes the effect.
const armed = { slot: null, id: null, timer: 0 };
function armDelete(slot, again) {
  const fx = effectAt(slot);
  if (!fx || !canEdit()) return;
  if (armed.slot === slot) { disarmDelete(); deleteEffect(slot); return; }
  disarmDelete();
  armed.slot = slot;
  armed.id = fx.id;
  armed.timer = setTimeout(disarmDelete, 3000);
  paintArmed();
  setStatus(`DELETE ${fx.name}? · ${again}`);
}
function disarmDelete() {
  if (armed.slot == null) return;
  clearTimeout(armed.timer);
  armed.slot = null;
  paintArmed();
}
function paintArmed() {
  for (const [slot, st] of ed.strips) {
    const on = slot === armed.slot;
    st.el.classList.toggle('is-armed', on);
    if (!st.del) continue;
    st.del.classList.toggle('is-armed', on);
    st.del.querySelector('.key__label').textContent = on ? 'SURE?' : 'DELETE';
  }
}

function deleteKey(fx) {
  return h('button', {
    class: 'key key--tiny key--warn strip__del', type: 'button', title: `Delete ${fx.name} from the patch (click twice)`,
    onclick: () => armDelete(fx.slot, 'CLICK SURE? TO DELETE'),
    onblur: () => { if (armed.slot === fx.slot) disarmDelete(); },
  }, h('span', { class: 'lamp' }), h('span', { class: 'key__label' }, 'DELETE'));
}

// Knobs are 60 px where the column has room. A column with more parameters
// than fit shrinks its own knobs. Below 34 px the name and value stacked
// beside the knob set the row height, so the column switches to tight rows
// (name and value on one line) and the knob may go down to 18 px. Only past
// that does the column scroll.
const KNOB_MAX = 60, KNOB_MIN = 34, KNOB_TIGHT = 18;
function fitKnobs() {
  for (const { el } of ed.strips.values()) {
    const box = el.querySelector('.strip__params');
    if (!box || !box.clientHeight || !box.firstElementChild) continue;
    const rows = box.children.length;
    const size = () => {
      const bs = getComputedStyle(box), rs = getComputedStyle(box.firstElementChild);
      const avail = box.clientHeight - parseFloat(bs.paddingTop) - parseFloat(bs.paddingBottom);
      const extra = parseFloat(rs.paddingTop) + parseFloat(rs.paddingBottom); // per row, plus a 1 px divider between rows
      return Math.floor((avail - (rows - 1)) / rows - extra);
    };
    box.classList.remove('is-tight');
    let k = size();
    let min = KNOB_MIN;
    if (k < KNOB_MIN) {
      box.classList.add('is-tight');
      min = KNOB_TIGHT;
      k = size();
    }
    k = Math.max(min, Math.min(KNOB_MAX, k));
    box.style.setProperty('--knob', `${k}px`);
    while (k > min && box.scrollHeight > box.clientHeight) box.style.setProperty('--knob', `${(k -= 2)}px`);
  }
}

// Signal bus over the strips: IN → each effect → OUT, plus the LINE SEL bypass.
function drawBus() {
  const el = $('editor');
  const svg = el.querySelector('.editor__bus');
  if (!svg) return;
  svg.replaceChildren();
  const patch = viewedPatch();
  const inS = el.querySelector('.editor__jack--in .jack__socket');
  const outS = el.querySelector('.editor__jack--out .jack__socket');
  if (!inS || !outS || !el.offsetWidth) return;
  const fx = patch?.effects ?? [];
  const route = routing(patch);
  const cx = (n) => n.offsetLeft + n.offsetWidth / 2;
  const xIn = inS.parentElement.offsetLeft + cx(inS);
  const xOut = outS.parentElement.offsetLeft + cx(outS);
  const Y = inS.parentElement.offsetTop + inS.offsetTop + inS.offsetHeight / 2; // socket centre
  const TOP = parseFloat(getComputedStyle(el).gridTemplateRows) || 56; // first grid row: the bus
  const LANE = 9;
  const xs = fx.map((e) => { const st = ed.strips.get(e.slot)?.el; return st ? st.offsetLeft + st.offsetWidth / 2 : null; });
  if (xs.some((x) => x == null)) return;
  svg.setAttribute('viewBox', `0 0 ${el.offsetWidth} ${TOP}`);
  svg.style.height = `${TOP}px`;
  const line = (d, cls = 'bus') => svg.append(s('path', { d, class: cls }));
  const [split, ...dead] = route.forks.map((pos) => xs[pos]);
  line(`M${xIn} ${Y} H${split ?? xOut}`);
  if (split != null) {
    line(`M${split} ${Y} H${xOut}`, 'bus bus--dead');
    line(`M${split} ${Y} V${LANE} H${xOut} V${Y}`, 'bus bus--by');
    for (const x of dead) line(`M${x} ${Y} V${LANE + 1}`, 'bus bus--dead'); // later LINE SELs: no signal reaches them
    const end = dead[0] ?? xOut;
    const t = s('text', { x: (split + end) / 2, y: LANE + 11, 'text-anchor': 'middle' });
    t.textContent = end - split > 230 ? 'LINE SEL OFF · DIRECT TO OUTPUT' : 'DIRECT TO OUTPUT';
    svg.append(t);
  }
  fx.forEach((e, pos) => {
    const dead = route.skipped(pos);
    line(`M${xs[pos]} ${Y} V${TOP}`, dead ? 'bus bus--dead' : 'bus');
    svg.append(s('circle', { cx: xs[pos], cy: Y, r: 5, class: dead ? 'node node--dead' : e.on ? 'node' : 'node node--off' }));
  });
}

// ── drag and drop to reorder effects ──────────────────────────────────────

function startDrag(e, slot) {
  const editor = $('editor');
  if (e.button !== 0 || e.target.closest('.switch, .strip__del, .strip__help') || editor.classList.contains('is-locked')) return;
  const patch = viewedPatch();
  if (!patch || patch.effects.length < 2) return;
  const order = patch.effects.map((f) => f.slot);
  const strips = order.map((sl) => ed.strips.get(sl)?.el);
  if (strips.some((x) => !x)) return;
  const head = e.currentTarget;
  head.setPointerCapture(e.pointerId);
  drag = { slot, order, strips, from: order.indexOf(slot), to: order.indexOf(slot), x0: e.clientX, started: false, pitch: strips[1].offsetLeft - strips[0].offsetLeft };

  const move = (ev) => {
    const d = drag;
    if (!d) return;
    const dx = ev.clientX - d.x0;
    if (!d.started) {
      if (Math.abs(dx) < 5) return;
      d.started = true;
      d.strips[d.from].classList.add('is-dragging');
      editor.classList.add('is-dragging');
    }
    const last = d.strips.length - 1;
    const min = -d.from * d.pitch - d.pitch * 0.4, max = (last - d.from) * d.pitch + d.pitch * 0.4;
    d.strips[d.from].style.transform = `translateX(${Math.max(min, Math.min(max, dx))}px)`;
    d.to = Math.max(0, Math.min(last, d.from + Math.round(dx / d.pitch)));
    d.strips.forEach((st, k) => {
      if (k === d.from) return;
      const shift = d.from < k && k <= d.to ? -d.pitch : d.to <= k && k < d.from ? d.pitch : 0;
      st.style.transform = shift ? `translateX(${shift}px)` : '';
    });
  };
  const end = (commit) => {
    const d = drag;
    if (!d) return;
    drag = null;
    if (d.started) ed.dragEnd = performance.now(); // the click that ends a drag does not select
    head.removeEventListener('pointermove', move);
    head.removeEventListener('pointerup', up);
    head.removeEventListener('pointercancel', cancel);
    editor.classList.remove('is-dragging');
    d.strips.forEach((st) => { st.style.transform = ''; st.classList.remove('is-dragging'); });
    if (commit && d.started && d.to !== d.from) {
      const next = d.order.slice();
      next.splice(d.to, 0, ...next.splice(d.from, 1));
      reorderEffects(next);
    }
  };
  const up = () => end(true);
  const cancel = () => end(false);
  head.addEventListener('pointermove', move);
  head.addEventListener('pointerup', up);
  head.addEventListener('pointercancel', cancel);
}

// ── live editing (edit buffer) ────────────────────────────────────────────

// Puts an effect on the pedal's display, as its effect selector does. The
// sound does not change.
function showEffect(slot) {
  const p = state.pedal;
  const patch = editablePatch();
  const pos = patch?.effects.findIndex((e) => e.slot === slot) ?? -1;
  if (pos === -1 || !canEdit()) return;
  try { p.selectEffect(slot); } catch (e) { fail(e, 'SELECT FAILED'); return; }
  patch.editSlot = slot;
  setStatus(`ON THE PEDAL · ${pad(pos + 1)} ${patch.effects[pos].name}`);
  renderPatch();
}

function toggleEffect(slot) {
  const fx = effectAt(slot);
  if (!fx || !canEdit()) return;
  fx.on = !fx.on;
  sendValue(slot, 0, fx.on ? 1 : 0);
  setStatus(`EDIT · ${fx.name} ${fx.on ? 'ON' : 'OFF'}`);
  renderPatch();
}

function editParam(slot, q, value) {
  const fx = effectAt(slot);
  if (!fx || !state.pedal) return;
  fx.params[q.index] = value;
  sendValue(slot, q.index + 2, value);
  setStatus(`EDIT · ${fx.name} · ${q.name} = ${valueLabel(q, value).trim()}`);
  // the same parameter has a knob on the strip and one in the info window
  ed.strips.get(slot)?.knobs.get(q.index)?.set(value);
  if (fxWin?.slot === slot) fxWin.knobs.get(q.index)?.set(value);
}

// ── EFFECT INFO with the effect's knobs ───────────────────────────────────
// Double-click an effect (or press its ? key): its help on the left, its
// on/off switch and knobs on the right. They follow the patch as the strip's
// do, and lock when it can't be edited or the effect is gone.

let fxWin = null; // { slot, id, knobs, sw, note }

function openFxInfo(slot) {
  const fx = viewedPatch()?.effects.find((e) => e.slot === slot);
  if (!fx) return;
  const knobs = new Map();
  const knobEls = visibleParams(effectInfo(fx.id)).map((q) => {
    const knob = new ParamKnob({
      name: q.name,
      max: q.max,
      def: q.def,
      value: fx.params[q.index] ?? 0,
      format: (v) => valueLabel(q, v).trim(),
      onInput: (v) => editParam(slot, q, v),
      tip: () => paramTip(fx.id, q, { format: (v) => valueLabel(q, v).trim() }),
    });
    knobs.set(q.index, knob);
    return knob.el;
  });
  const sw = onOffSwitch(fx);
  const note = h('p', { class: 'fxinfo__note' });
  const pos = viewedPatch().effects.indexOf(fx);
  const panel = h('section', { class: 'fxinfo__ctl', 'aria-label': `${fx.name} controls` },
    h('div', { class: 'fxinfo__ctlhead' }, h('span', { class: 'fxinfo__ctltitle' }, 'CONTROLS'), h('span', { class: 'fxinfo__slot' }, `SLOT ${pad(pos + 1)}`), sw),
    note,
    knobEls.length ? h('div', { class: 'fxinfo__knobs' }, knobEls) : h('p', { class: 'fxinfo__note' }, 'NO PARAMETERS'));
  const win = { slot, id: fx.id, knobs, sw, note };
  fxWin = win;
  syncFxInfo();
  openEffectInfo(fx.id, { controls: panel }).then(() => { if (fxWin === win) fxWin = null; });
}

function syncFxInfo() {
  if (!fxWin) return;
  const fx = viewedPatch()?.effects.find((e) => e.slot === fxWin.slot && e.id === fxWin.id);
  const locked = !fx || !canEdit();
  fxWin.note.textContent = !fx ? 'NOT IN THE CURRENT PATCH ANY MORE' : !state.pedal ? 'OFFLINE · VIEW ONLY' : locked ? 'BUSY · WAIT' : '';
  fxWin.note.hidden = !fxWin.note.textContent;
  paintSwitch(fxWin.sw, !!fx?.on, locked);
  for (const [i, knob] of fxWin.knobs) {
    if (fx) knob.set(fx.params[i] ?? 0);
    knob.setDisabled(locked);
  }
}

// Knob drags produce many values: send at most one per SEND_GAP ms per control, and always the last one.
const SEND_GAP = 30;
const sends = new Map();
function sendValue(slot, n, value) {
  const key = `${slot}:${n}`;
  const st = sends.get(key) ?? { at: 0, timer: null };
  sends.set(key, st);
  st.value = value;
  if (st.timer) return;
  const flush = () => {
    st.timer = null;
    st.at = performance.now();
    try { state.pedal?.setEffectValue(slot, n, st.value); } catch (e) { fail(e, 'EDIT FAILED'); }
  };
  const wait = st.at + SEND_GAP - performance.now();
  if (wait <= 0) flush(); else st.timer = setTimeout(flush, wait);
}

// Whole-patch edits (rename, reorder): read the edit buffer fresh from the
// pedal, change it, send it back, and read it again to see that it took.
async function uploadEdit(label, transform, check) {
  const p = state.pedal;
  if (!p || state.busy || state.current == null) return null;
  setBusy(label);
  try {
    await sleep(SEND_GAP * 3); // let throttled knob values go out first
    const cur = await p.readCurrent();
    if (!cur.crcOk) throw new Error('The current patch arrived damaged (CRC mismatch)');
    const next = transform(cur.bytes);
    await p.writeCurrent(next);
    const back = await p.readCurrent();
    if (state.pedal !== p) return null;
    state.live = back.crcOk ? parsePatch(back.bytes) : null;
    const ok = !!state.live && check(state.live);
    if (!ok) addLog('err', null, `${label}: the edit buffer read back from the pedal does not show the change`);
    return ok;
  } finally {
    setBusy(null);
  }
}

async function renamePatch(name) {
  const clean = cleanName(name).trimEnd();
  try {
    const ok = await uploadEdit('RENAME', (bytes) => withName(bytes, clean), (patch) => patch.name === clean);
    if (ok == null) return;
    setStatus(ok ? `RENAMED · ${clean} · EDIT BUFFER (STORE ON THE PEDAL TO KEEP IT)` : 'RENAME NOT CONFIRMED BY THE PEDAL · CHECK THE LOG', { error: !ok });
  } catch (e) {
    fail(e, 'RENAME FAILED');
    scheduleLive(50);
  }
}

async function reorderEffects(order) {
  const live = editablePatch();
  if (!live) return;
  const bySlot = new Map(live.effects.map((e) => [e.slot, e]));
  const expect = order.map((sl) => bySlot.get(sl).id);
  const slots = live.effects.map((e) => e.slot);
  // show the new order straight away; the read-back below replaces it
  live.effects = order.map((sl, k) => ({ ...bySlot.get(sl), slot: slots[k] }));
  renderPatch();
  const transform = (bytes) => {
    const now = new Map(parsePatch(bytes).effects.map((e) => [e.slot, e.id]));
    if (order.some((sl) => now.get(sl) !== bySlot.get(sl).id)) throw new Error('The patch changed on the pedal; try again');
    return withOrder(bytes, order);
  };
  try {
    const ok = await uploadEdit('REORDER', transform, (patch) => patch.effects.map((e) => e.id).join() === expect.join());
    if (ok == null) return;
    setStatus(ok ? `ORDER · ${live.effects.map((e) => e.name).join(' → ')} · EDIT BUFFER` : 'REORDER NOT CONFIRMED BY THE PEDAL · CHECK THE LOG', { error: !ok });
  } catch (e) {
    fail(e, 'REORDER FAILED');
    state.live = null;
    scheduleLive(50);
  } finally {
    renderPatch();
  }
}

// ── builder: add and delete effects (whole patch through the edit buffer) ──

const idsOf = (patch) => patch.effects.map((e) => e.id).join();

async function changeEffects(label, transform, expect, done) {
  try {
    const ok = await uploadEdit(label, transform, (patch) => idsOf(patch) === expect.join());
    if (ok == null) return;
    setStatus(ok ? done : `${label} NOT CONFIRMED BY THE PEDAL · CHECK THE LOG`, { error: !ok });
  } catch (e) {
    fail(e, `${label} FAILED`);
    state.live = null;
    scheduleLive(50);
  } finally {
    renderPatch();
  }
}

// The patch must still hold the effects we showed; otherwise stop.
const unchanged = (bytes, before) => {
  if (idsOf(parsePatch(bytes)) !== before) throw new Error('The patch changed on the pedal; try again');
};

async function addEffect() {
  const live = editablePatch();
  if (!live || !canEdit() || live.effects.length >= MAX_SLOTS) return;
  const pos = live.effects.length;
  const load = patchDsp(live).total;
  const id = await pickEffect({ title: `ADD TO SLOT ${pad(pos + 1)}`, inPatch: new Set(live.effects.map((e) => e.id)), load, dspOf });
  if (id == null || !canEdit() || state.live !== live) return;
  const info = effectInfo(id);
  const after = load + (dspOf(id) ?? 0);
  if (after > DSP_LIMIT + 0.05) {
    const go = await confirmDialog({
      title: 'Over the DSP budget',
      body: [
        `Adding ${info.name} (about ${fmtDsp(dspOf(id))}) brings the estimated load of this patch from ${fmtDsp(load)} to ${fmtDsp(after)}.`,
        'Above 100% the pedal shows PROCESS OVERFLOW and the patch does not play as it should.',
        'The figures are estimates (zoom-zt2, calibrated on an MS-60B+), not checked on the MS-70CDR+.',
      ],
      confirm: 'ADD ANYWAY',
      danger: true,
    });
    if (!go || !canEdit() || state.live !== live) return;
  }
  const before = idsOf(live);
  const expect = [...live.effects.map((e) => e.id), id];
  await changeEffects('ADD EFFECT', (bytes) => { unchanged(bytes, before); return withEffectAdded(bytes, pos, id, info); },
    expect, `ADDED · ${info.name} · SLOT ${pad(pos + 1)} · EDIT BUFFER (STORE ON THE PEDAL TO KEEP IT)`);
}

async function deleteEffect(slot) {
  const live = editablePatch();
  const fx = live?.effects.find((e) => e.slot === slot);
  if (!fx || !canEdit()) return;
  const pos = live.effects.indexOf(fx);
  const before = idsOf(live);
  const expect = live.effects.filter((e) => e !== fx).map((e) => e.id);
  await changeEffects('DELETE EFFECT', (bytes) => { unchanged(bytes, before); return withEffectRemoved(bytes, slot); },
    expect, `DELETED · ${fx.name} · SLOT ${pad(pos + 1)} · EDIT BUFFER (STORE ON THE PEDAL TO KEEP IT)`);
}

// ── DSP load (estimate, see js/dsp-ms70cdrp.js) ────────────────────────────
// Every effect in the chain takes its share, on or off, skipped or not.

const DSP_LIMIT = 100;
const DSP_WARN = 90;
const DSP_SEGMENTS = 25; // 4 % each
const fmtDsp = (v) => `${v.toFixed(1)}%`;

function patchDsp(patch) {
  const fx = patch?.effects ?? [];
  const known = fx.map((e) => dspOf(e.id)).filter((v) => v != null);
  return { total: known.reduce((a, b) => a + b, 0), unknown: fx.length - known.length };
}

const dspTag = (id) => {
  const v = dspOf(id);
  return h('span', { class: 'strip__dsp', title: v == null ? 'DSP load not known' : `Estimated DSP load ${fmtDsp(v)}` }, v == null ? 'DSP ?' : `DSP ${v.toFixed(1)}%`);
};

function renderDsp(patch) {
  const box = $('dsp');
  box.hidden = !patch;
  if (!patch) return;
  const { total, unknown } = patchDsp(patch);
  const bar = $('dsp-bar');
  if (bar.children.length !== DSP_SEGMENTS) bar.replaceChildren(...Array.from({ length: DSP_SEGMENTS }, (_, i) => h('i', { class: (i + 1) * 4 > DSP_WARN ? 'is-high' : '' })));
  const lit = Math.min(DSP_SEGMENTS, Math.round((total / DSP_LIMIT) * DSP_SEGMENTS));
  [...bar.children].forEach((seg, i) => seg.classList.toggle('on', i < lit));
  const over = total > DSP_LIMIT + 0.05;
  box.classList.toggle('is-over', over);
  box.classList.toggle('is-high', !over && total > DSP_WARN);
  $('dsp-val').textContent = over ? `${fmtDsp(total)} OVER` : fmtDsp(total);
  box.title = `Estimated DSP load of this patch: ${fmtDsp(total)} of 100%${unknown ? ` (${unknown} effect without a figure)` : ''}`
    + `${over ? '. Over 100% the pedal shows PROCESS OVERFLOW' : ''}. Figures from zoom-zt2, calibrated on an MS-60B+, not checked on the MS-70CDR+.`;
}

// ── duplicate the current patch into an empty memory ──────────────────────

function samePtcf(a, b) {
  const size = (x) => (x.length >= 8 ? new DataView(x.buffer, x.byteOffset).getUint32(4, true) : 0);
  const n = size(a);
  return n > 0 && n === size(b) && n <= a.length && n <= b.length && sameBytes(a.slice(0, n), b.slice(0, n));
}

function padTo(bytes, size) {
  if (bytes.length >= size) return bytes;
  const out = new Uint8Array(size);
  out.set(bytes);
  return out;
}

async function duplicatePatch() {
  const p = state.pedal;
  if (!canEdit()) return;
  const from = state.current;
  const name = viewedPatch()?.name || '—';
  const empties = state.memories.map((m, i) => (m && i !== from && isEmptyPatch(m.patch) ? i : -1)).filter((i) => i !== -1);
  if (!empties.length) {
    setStatus('NO EMPTY MEMORY ON THE PEDAL · NOTHING TO DUPLICATE INTO', { error: true });
    return;
  }
  const first = empties.find((i) => i > from) ?? empties[0];
  const select = h('select', { class: 'dialog__select' },
    empties.map((i) => h('option', { value: String(i), selected: i === first }, `${pad(i + 1)} · ${nameOf(i) || 'EMPTY'}`)));
  const ok = await confirmDialog({
    title: 'Duplicate patch?',
    body: [
      `"${name}" (memory ${pad(from + 1)}) is copied into the empty memory you pick, as it sounds now: edits that are not stored yet are included.`,
      `Then the copy is loaded, so you go on editing there. Memory ${pad(from + 1)} keeps its stored version.`,
      'Only empty memories are offered. The copy is read back and compared before it is loaded.',
    ],
    extra: h('label', { class: 'dialog__field' }, h('span', { class: 't' }, 'TARGET MEMORY'), select),
    confirm: 'DUPLICATE',
  });
  if (!ok) return;
  const target = Number(select.value);
  let done = null;
  setBusy('DUPLICATE');
  try {
    // the pedal may have changed since the names were read: check the target again
    const now = await p.readMemoryChecked(target);
    state.memories[target] = entry(now);
    paintBankCell(target);
    if (!isEmptyPatch(state.memories[target].patch)) throw new Error(`Memory ${pad(target + 1)} is no longer empty; nothing was written`);
    await sleep(SEND_GAP * 3);
    const cur = await p.readCurrent();
    if (!cur.crcOk) throw new Error('The current patch arrived damaged (CRC mismatch); nothing was written');
    setStatus(`WRITING MEMORY ${pad(target + 1)} · ${name}`);
    await p.writeMemory(target, cur.bytes);
    const back = await p.readMemoryChecked(target);
    state.memories[target] = entry(back);
    paintBankCell(target);
    const verified = samePtcf(cur.bytes, back) || sameBytes(padTo(cur.bytes, p.info.size), back);
    if (verified) done = `DUPLICATED · ${pad(from + 1)} → ${pad(target + 1)} · ${name} · VERIFIED · NOW EDITING ${pad(target + 1)}`;
    else {
      addLog('err', null, `memory ${target + 1}: read-back differs from the patch that was sent`);
      setStatus(`DUPLICATE · MEMORY ${pad(target + 1)} READ-BACK DIFFERS · NOT LOADED · CHECK THE LOG`, { error: true });
    }
  } catch (e) {
    fail(e, 'DUPLICATE FAILED');
  } finally {
    setBusy(null);
  }
  if (done && state.pedal === p) {
    selectMemory(target); // only a verified copy is loaded
    setStatus(done);
  }
}

// ── memory grids (U03 bank, U04 restore) ──────────────────────────────────

function buildGrid(el, { count, bankSize }, onPick, { fx = false, labels = true, onOpen = null } = {}) {
  const key = `${count}/${bankSize}`;
  if (el.dataset.geom === key) return;
  el.dataset.geom = key;
  el.style.setProperty('--cols', bankSize);
  const rows = [];
  for (let b = 0; b * bankSize < count; b++) {
    const cells = [];
    for (let k = 0; k < bankSize && b * bankSize + k < count; k++) {
      const i = b * bankSize + k;
      cells.push(h('button', { class: 'cell', type: 'button', 'data-i': i, onclick: () => onPick(i), ondblclick: onOpen && (() => onOpen(i)) },
        h('span', { class: 'cell__top' }, h('span', { class: 'cell__no' }, pad(i + 1, count >= 100 ? 3 : 2)), h('i', { class: 'led' })),
        h('span', { class: 'cell__name' }, ''),
        fx && h('span', { class: 'cell__fx' })));
    }
    rows.push(h('div', { class: 'grid__row' }, labels && h('div', { class: 'grid__bank' }, `B${b}`, h('small', {}, 'BANK')), ...cells));
  }
  el.replaceChildren(...rows);
}

const cellOf = (grid, i) => grid.querySelector(`.cell[data-i="${i}"]`);

// Bank page: click loads a memory, double-click loads it and opens the editor.
// The second click of a double-click must not reload it (that would drop edits).
let lastPick = { i: -1, at: 0 };
function pickBank(i) {
  const now = performance.now();
  const repeat = lastPick.i === i && now - lastPick.at < 500 && state.current === i;
  lastPick = { i, at: now };
  if (!repeat) selectMemory(i);
}
function openBank(i) {
  if (!state.pedal || state.current !== i) return;
  setPage('patch');
}

// Effect lists in the bank cells, fitted per cell: a cell shows as many
// effects as it has room for and ends with "+N" for the rest. A cell with no
// room for two lines shows no list at all.
let fitTimer = 0;
function fitBankFx() {
  cancelAnimationFrame(fitTimer);
  fitTimer = requestAnimationFrame(() => {
    const grid = $('bank-grid');
    if (!grid.offsetHeight) return; // page hidden: the observer runs again when it shows
    for (const f of grid.querySelectorAll('.cell__fx')) fitCellFx(f);
  });
}
function fitCellFx(f) {
  f.querySelector('.cell__more')?.remove();
  const lines = [...f.children];
  for (const l of lines) l.hidden = false;
  f.hidden = false;
  if (!lines.length || f.scrollHeight <= f.clientHeight + 1) return;
  const more = h('span', { class: 'cell__more' }, '');
  f.append(more);
  for (let shown = lines.length - 1; shown >= 1; shown--) {
    lines[shown].hidden = true;
    more.textContent = `+${lines.length - shown} MORE`;
    if (f.scrollHeight <= f.clientHeight + 1) return;
  }
  f.hidden = true;
}

function paintBank() {
  const grid = $('bank-grid');
  const g = geometry();
  buildGrid(grid, g, pickBank, { fx: true, labels: false, onOpen: openBank });
  $('bank-meta').textContent = state.pedal ? `· ${g.count} MEMORIES · ${Math.ceil(g.count / g.bankSize)} BANKS × ${g.bankSize}` : '· OFFLINE';
  for (let i = 0; i < g.count; i++) paintBankCell(i);
}

function paintBankCell(i) {
  const cell = cellOf($('bank-grid'), i);
  if (!cell) return;
  const m = state.memories[i];
  const linked = !!state.pedal;
  cell.querySelector('.cell__name').textContent = m ? (m.patch.valid ? m.patch.name || '(NO NAME)' : '(UNREADABLE)') : linked ? '· · ·' : '- - - -';
  const fxEl = cell.querySelector('.cell__fx');
  if (fxEl) {
    const route = routing(m?.patch);
    fxEl.replaceChildren(...(m?.patch.effects ?? []).map((e, pos) =>
      h('span', { class: e.on && !route.skipped(pos) ? '' : 'is-off' }, `${pad(pos + 1)} ${e.name}`)));
  }
  cell.classList.toggle('is-unknown', !m);
  cell.classList.toggle('is-current', i === state.current);
  cell.classList.toggle('is-pending', i === state.pending);
  cell.querySelector('.led').classList.toggle('on', i === state.current);
  cell.disabled = !linked || !!state.busy;
  cell.title = m ? `${pad(i + 1)} · ${m.patch.name} · ${m.patch.effects.map((e) => e.name).join(' → ') || 'no effects'}${fxEl ? '\nclick = load · double-click = load and edit' : ''}` : '';
  if (fxEl) fitBankFx();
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
  $('btn-connect').title = state.kind === 'midi' ? 'Connected · click to release the pedal' : 'Connect to the pedal over USB MIDI';
  $('btn-sim').title = state.kind === 'sim' ? 'Simulating · click to stop' : 'Use a simulated pedal';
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
  renderPatch();
}

function renderAll() {
  renderSystem();
  renderPatch();
  paintBank();
  renderArchive();
  if (state.restore) paintRestore();
  updateControls();
}

// ── keyboard shortcuts ────────────────────────────────────────────────────
// 1–4 = page · ↑ ↓ = next / previous memory · on the PATCH and BUILD pages:
// ← → = previous / next effect on the pedal's display, Space = that effect
// on / off, Delete = delete it (press twice). The UTILITY page lists them.
// Off while typing, while a window is open, and with a modifier held (Alt+←
// and Ctrl+1 stay the browser's). A knob or the encoder reached with Tab
// keeps its own arrow keys, and a key reached with Tab keeps Space; a knob or
// key that was only clicked does not, so the arrows never turn the last knob
// you touched and Space never presses the last key you clicked.

let tabbed = false; // focus got where it is with Tab, not with a click
const isTyping = (el) => !!el && (el.isContentEditable || el.matches('textarea, select, input:not([readonly])'));
const PRESSABLE = 'button, a[href], label, summary, [role="button"], [role="switch"], [role="tab"]';

function stepMemory(dir) {
  if (encoder.disabled) return;
  encoder.step(dir); // turns the encoder: preview first, load once the key rests
}

function shownEffect() {
  const patch = viewedPatch();
  return patch?.effects.find((e) => e.slot === patch.editSlot) ?? null;
}

function stepEffect(dir) {
  const patch = viewedPatch();
  const fx = patch?.effects ?? [];
  if (!fx.length || !canEdit()) return;
  const at = fx.findIndex((e) => e.slot === patch.editSlot);
  const next = at === -1 ? (dir > 0 ? 0 : fx.length - 1) : (at + dir + fx.length) % fx.length;
  showEffect(fx[next].slot);
}

function toggleShown() {
  const fx = shownEffect();
  if (fx) toggleEffect(fx.slot);
}

function deleteShown() {
  const fx = shownEffect();
  if (fx) armDelete(fx.slot, 'PRESS DELETE AGAIN TO DELETE IT');
}

let spaceTaken = false; // the keyup of a Space we used must not press a key
function onKey(e) {
  if (e.key === 'Tab') { tabbed = true; return; }
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.isComposing) return;
  if (document.querySelector('dialog[open]')) return;
  const el = document.activeElement;
  if (isTyping(el)) return;
  if (tabbed && e.key.startsWith('Arrow') && el?.getAttribute('role') === 'slider') return;
  if (tabbed && e.key === ' ' && el?.matches(PRESSABLE)) return;
  const editor = state.page === 'patch' || state.page === 'build';
  const page = /^[1-9]$/.test(e.key) ? PAGES[e.key - 1] : null;
  if (page) { if (!e.repeat) setPage(page); }
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') stepMemory(e.key === 'ArrowUp' ? 1 : -1);
  else if (editor && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) stepEffect(e.key === 'ArrowRight' ? 1 : -1);
  else if (editor && e.key === ' ') { spaceTaken = true; if (!e.repeat) toggleShown(); }
  else if (editor && (e.key === 'Delete' || e.key === 'Backspace')) { if (!e.repeat) deleteShown(); }
  else return;
  e.preventDefault();
  e.stopPropagation(); // a clicked knob or encoder must not act on it as well
}

function onKeyUp(e) {
  if (e.key !== ' ' || !spaceTaken) return;
  spaceTaken = false;
  e.preventDefault();
  e.stopPropagation();
}

// ── wiring ────────────────────────────────────────────────────────────────

function wireName() {
  const input = $('patch-name');
  let before = '';
  let cancelled = false;
  input.addEventListener('focus', () => {
    before = input.value;
    cancelled = false;
    if (!input.readOnly) input.select();
  });
  input.addEventListener('input', () => {
    const clean = cleanName(input.value);
    if (clean !== input.value) {
      const at = Math.max(0, (input.selectionStart ?? clean.length) - (input.value.length - clean.length));
      input.value = clean;
      input.setSelectionRange(at, at);
    }
    fitName();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); cancelled = true; input.value = before; fitName(); input.blur(); }
  });
  input.addEventListener('blur', () => {
    const name = input.value.trimEnd();
    if (input.readOnly || cancelled || name === before.trimEnd()) { renderPatch(); return; }
    if (!name.trim()) { setStatus('A PATCH NEEDS A NAME · KEPT THE OLD ONE', { error: true }); renderPatch(); return; }
    renamePatch(name);
  });
}

function init() {
  encoder = new Encoder($('encoder'), { onStep: encoderStep });
  $('btn-connect').addEventListener('click', () => (state.kind === 'midi' ? release() : connect('midi')));
  $('btn-sim').addEventListener('click', () => (state.kind === 'sim' ? release() : connect('sim')));
  $('btn-prev').addEventListener('click', () => selectMemory((state.current ?? 0) - 1));
  $('btn-next').addEventListener('click', () => selectMemory((state.current ?? -1) + 1));
  $('btn-dup').addEventListener('click', duplicatePatch);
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
  for (const k of document.querySelectorAll('[data-page]')) k.addEventListener('click', () => setPage(k.dataset.page));
  wireName();
  // capture: runs before a focused knob or the encoder sees the key
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('pointerdown', () => { tabbed = false; }, true);
  // routing lines are measured from the layout: redraw when it changes (resize, page shown)
  new ResizeObserver(() => drawChainRoute()).observe($('chain'));
  new ResizeObserver(() => { fitKnobs(); drawBus(); }).observe($('editor'));
  new ResizeObserver(() => fitBankFx()).observe($('bank-grid'));
  window.addEventListener('pagehide', () => { state.pedal?.editorOff().catch(() => {}); });

  progress('bank', 0, '—');
  progress('io', 0, 'IDLE');
  setPage(state.page);
  renderAll();
  if (!('requestMIDIAccess' in navigator)) setStatus('NO WEB MIDI IN THIS BROWSER · USE CHROME / EDGE · SIMULATE WORKS', { error: true });
}

init();
