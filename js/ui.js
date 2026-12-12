// Small UI building blocks: 7-segment display, rotary encoder, LED meter, confirm dialog.

import { setTip } from './tooltip.js';

// ── 7-segment display ──────────────────────────────────────────────────────

const SEGMENTS = {
  0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
  '-': 'g', ' ': '', _: 'd', A: 'abcefg', b: 'cdefg', C: 'adef', d: 'bcdeg', E: 'adefg', F: 'aefg', H: 'bcefg',
  L: 'def', n: 'ceg', o: 'cdeg', P: 'abefg', r: 'eg', S: 'afgcd', t: 'defg', U: 'bcdef', y: 'bcdfg',
};

// Hexagonal segments in a 40×70 cell; thickness 7, gap 1.6.
const T = 7, G = 1.6, L = 7.5, R = 32.5, TOP = 7.5, MID = 35, BOT = 62.5;
const hSeg = (y, x1, x2) => `${x1},${y} ${x1 + T / 2},${y - T / 2} ${x2 - T / 2},${y - T / 2} ${x2},${y} ${x2 - T / 2},${y + T / 2} ${x1 + T / 2},${y + T / 2}`;
const vSeg = (x, y1, y2) => `${x},${y1} ${x + T / 2},${y1 + T / 2} ${x + T / 2},${y2 - T / 2} ${x},${y2} ${x - T / 2},${y2 - T / 2} ${x - T / 2},${y1 + T / 2}`;
const SEG_POINTS = {
  a: hSeg(TOP, L + G, R - G), g: hSeg(MID, L + G, R - G), d: hSeg(BOT, L + G, R - G),
  f: vSeg(L, TOP + G, MID - G), b: vSeg(R, TOP + G, MID - G),
  e: vSeg(L, MID + G, BOT - G), c: vSeg(R, MID + G, BOT - G),
};

export function renderSegments(el, text, { digits = text.length, blink = false } = {}) {
  const chars = String(text).padStart(digits, ' ').slice(-digits).split('');
  const w = 44;
  let off = '', on = '';
  chars.forEach((ch, i) => {
    const lit = SEGMENTS[ch] ?? SEGMENTS[ch.toUpperCase()] ?? '';
    for (const [seg, pts] of Object.entries(SEG_POINTS)) {
      const poly = `<polygon points="${pts}" transform="translate(${i * w + 4} 0) skewX(-6)"/>`;
      if (lit.includes(seg)) on += poly; else off += poly;
    }
  });
  el.innerHTML = `<svg viewBox="0 0 ${digits * w + 4} 70" aria-hidden="true"><g class="seg-off">${off}</g><g class="seg-on">${on}</g></svg>`;
  el.classList.toggle('is-blink', blink);
  el.setAttribute('aria-label', text.trim() || 'blank');
}

// ── Mouse wheel → detent steps ─────────────────────────────────────────────
// The first event of a gesture always moves one step (a mouse notch); after
// that every 100 px of delta is one step (trackpads, fast spins).
export function wheelStepper(pxPerStep = 100) {
  let acc = 0, at = 0;
  return (e) => {
    const d = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    const steps = [];
    if (!d) return steps;
    const now = performance.now();
    if (now - at > 150) {
      steps.push(d < 0 ? 1 : -1);
      acc = d - Math.sign(d) * Math.min(Math.abs(d), pxPerStep);
    } else {
      acc += d;
    }
    at = now;
    while (Math.abs(acc) >= pxPerStep) {
      const s = Math.sign(acc);
      acc -= s * pxPerStep;
      steps.push(s < 0 ? 1 : -1);
    }
    return steps;
  };
}

// ── Rotary encoder (endless, detented) ─────────────────────────────────────

export class Encoder {
  constructor(el, { onStep, detent = 15, pixelsPerStep = 14 } = {}) {
    this.el = el;
    this.knob = el.querySelector('.encoder__knob');
    this.onStep = onStep;
    this.detent = detent;
    this.angle = 0;
    this.disabled = false;
    this.#ticks();

    let lastY = null, acc = 0;
    el.addEventListener('pointerdown', (e) => {
      if (this.disabled) return;
      el.setPointerCapture(e.pointerId);
      lastY = e.clientY; acc = 0;
      el.classList.add('is-grabbed');
    });
    el.addEventListener('pointermove', (e) => {
      if (lastY === null) return;
      acc += lastY - e.clientY;
      lastY = e.clientY;
      while (Math.abs(acc) >= pixelsPerStep) {
        const dir = Math.sign(acc);
        acc -= dir * pixelsPerStep;
        this.step(dir);
      }
    });
    const release = () => { lastY = null; el.classList.remove('is-grabbed'); };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    const wheel = wheelStepper();
    el.addEventListener('wheel', (e) => {
      if (this.disabled) return;
      e.preventDefault();
      for (const dir of wheel(e)) this.step(dir);
    }, { passive: false });
    el.addEventListener('keydown', (e) => {
      if (this.disabled) return;
      const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
      if (dir) { e.preventDefault(); this.step(dir); }
    });
  }

  step(dir) {
    this.angle += dir * this.detent;
    this.knob.style.setProperty('--angle', `${this.angle}deg`);
    this.onStep?.(dir);
  }

  setDisabled(v) {
    this.disabled = v;
    this.el.classList.toggle('is-disabled', v);
    this.el.setAttribute('aria-disabled', String(v));
  }

  #ticks() {
    const svg = this.el.querySelector('.encoder__ring');
    let s = '';
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const major = i % 6 === 0;
      const r1 = major ? 50 : 53, r2 = 58;
      s += `<line x1="${60 + Math.sin(a) * r1}" y1="${60 - Math.cos(a) * r1}" x2="${60 + Math.sin(a) * r2}" y2="${60 - Math.cos(a) * r2}" class="${major ? 'major' : ''}"/>`;
    }
    svg.innerHTML = s;
  }
}

// ── Parameter knob (bounded, with name and value readout) ─────────────────
//   drag up/down (or left/right) · Shift = fine · wheel = 1 step (large ranges: 1%)
//   double-click = default · arrows / PageUp / PageDown / Home / End

const SWEEP = 135; // degrees either side of 12 o'clock
const polar = (deg, r) => [26 + r * Math.sin((deg * Math.PI) / 180), 26 - r * Math.cos((deg * Math.PI) / 180)];
function arcPath(a0, a1, r = 22) {
  if (a1 - a0 < 0.5) return '';
  const [x0, y0] = polar(a0, r), [x1, y1] = polar(a1, r);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export class ParamKnob {
  // compact: knob left, name and value stacked on the right (for vertical columns)
  // tip: tooltip content for the whole row (see tooltip.js); without it the
  // knob gets a plain one with the default value
  constructor({ name, max, value, def = 0, format = String, onInput, compact = false, tip = null }) {
    this.max = Math.max(1, max);
    this.def = Math.min(def, this.max);
    this.format = format;
    this.onInput = onInput;
    this.value = Math.max(0, Math.min(this.max, value));
    this.drag = null;
    this.disabled = false;

    const ticks = this.max <= 12
      ? Array.from({ length: this.max + 1 }, (_, i) => {
        const [x, y] = polar(-SWEEP + (2 * SWEEP * i) / this.max, 25.5);
        return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="0.9" class="knob__tick"/>`;
      }).join('')
      : '';
    this.el = document.createElement('div');
    this.el.className = compact ? 'param param--row' : 'param';
    this.el.innerHTML = `<div class="param__name"></div>
      <div class="knob" tabindex="0" role="slider" aria-valuemin="0" aria-valuemax="${this.max}">
        <svg viewBox="0 0 52 52" aria-hidden="true"><path class="knob__track" d="${arcPath(-SWEEP, SWEEP)}"/>${ticks}<path class="knob__arc"/></svg>
        <div class="knob__body"></div>
      </div>
      <div class="param__val"></div>`;
    this.el.querySelector('.param__name').textContent = name;
    this.knob = this.el.querySelector('.knob');
    this.knob.setAttribute('aria-label', name);
    if (tip) setTip(this.el, tip);
    else this.knob.title = `${name} · double-click for default (${format(this.def)})`;
    this.arc = this.el.querySelector('.knob__arc');
    this.body = this.el.querySelector('.knob__body');
    this.readout = this.el.querySelector('.param__val');
    this.#wire();
    this.#render();
  }

  get dragging() { return !!this.drag; }

  // External update (pedal, new patch). Ignored while the user holds the knob.
  set(value) {
    if (this.drag) return;
    this.#apply(value, false);
  }

  setDisabled(v) {
    this.disabled = v;
    this.knob.tabIndex = v ? -1 : 0;
    this.el.classList.toggle('is-disabled', v);
  }

  #apply(value, emit) {
    const v = Math.max(0, Math.min(this.max, Math.round(value)));
    if (v === this.value) return;
    this.value = v;
    this.#render();
    if (emit) this.onInput?.(v);
  }

  #render() {
    const a = -SWEEP + (2 * SWEEP * this.value) / this.max;
    this.arc.setAttribute('d', arcPath(-SWEEP, a));
    this.body.style.setProperty('--a', `${a}deg`);
    const text = this.format(this.value);
    this.readout.textContent = text;
    this.knob.setAttribute('aria-valuenow', this.value);
    this.knob.setAttribute('aria-valuetext', text);
    this.el.classList.toggle('is-default', this.value === this.def);
  }

  #wire() {
    const k = this.knob;
    k.addEventListener('pointerdown', (e) => {
      if (this.disabled || e.button !== 0) return;
      e.preventDefault();
      k.focus({ preventScroll: true });
      k.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, v: this.value, fine: e.shiftKey };
      this.el.classList.add('is-active');
    });
    k.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d) return;
      if (e.shiftKey !== d.fine) Object.assign(d, { x: e.clientX, y: e.clientY, v: this.value, fine: e.shiftKey });
      // full range over ~200 px (fine: ~800 px), but never less than 8 px (fine: 24 px) per step
      const perStep = Math.max((d.fine ? 800 : 200) / this.max, d.fine ? 24 : 8);
      const delta = (d.y - e.clientY) + (e.clientX - d.x);
      this.#apply(d.v + delta / perStep, true);
    });
    const end = () => {
      if (!this.drag) return;
      this.drag = null;
      this.el.classList.remove('is-active');
    };
    k.addEventListener('pointerup', end);
    k.addEventListener('pointercancel', end);
    k.addEventListener('lostpointercapture', end);
    k.addEventListener('dblclick', () => { if (!this.disabled) this.#apply(this.def, true); });
    const wheel = wheelStepper(60);
    k.addEventListener('wheel', (e) => {
      if (this.disabled) return;
      e.preventDefault();
      const size = e.shiftKey || this.max <= 100 ? 1 : Math.ceil(this.max / 100);
      for (const dir of wheel(e)) this.#apply(this.value + dir * size, true);
    }, { passive: false });
    k.addEventListener('keydown', (e) => {
      if (this.disabled) return;
      const big = Math.max(1, Math.round(this.max / 10));
      const to = {
        ArrowUp: this.value + 1, ArrowRight: this.value + 1, ArrowDown: this.value - 1, ArrowLeft: this.value - 1,
        PageUp: this.value + big, PageDown: this.value - big, Home: 0, End: this.max,
      }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      this.#apply(to, true);
    });
  }
}

// ── LED bar meter ──────────────────────────────────────────────────────────

export function renderMeter(el, fraction, { segments = 24 } = {}) {
  if (el.children.length !== segments) el.innerHTML = '<i></i>'.repeat(segments);
  const lit = Math.round(Math.max(0, Math.min(1, fraction)) * segments);
  [...el.children].forEach((s, i) => s.classList.toggle('on', i < lit));
}

// ── Confirm dialog (styled <dialog>, resolves true/false) ─────────────────

// extra: an optional element (e.g. a select) shown under the text.
export function confirmDialog({ title, body, confirm = 'OK', cancel = 'CANCEL', danger = false, extra = null }) {
  const dlg = document.getElementById('dialog');
  dlg.querySelector('.dialog__title').textContent = title;
  dlg.querySelector('.dialog__body').replaceChildren(...[].concat(body).filter(Boolean).map((p) => {
    const el = document.createElement('p');
    el.textContent = p;
    return el;
  }), ...(extra ? [extra] : []));
  const ok = dlg.querySelector('[data-dialog="ok"]');
  const no = dlg.querySelector('[data-dialog="cancel"]');
  ok.querySelector('.key__label').textContent = confirm;
  no.querySelector('.key__label').textContent = cancel;
  ok.classList.toggle('key--warn', danger);
  return new Promise((resolve) => {
    const done = (v) => { dlg.close(); ok.onclick = no.onclick = dlg.oncancel = null; resolve(v); };
    ok.onclick = () => done(true);
    no.onclick = () => done(false);
    dlg.oncancel = (e) => { e.preventDefault(); done(false); };
    dlg.showModal();
    no.focus();
  });
}

export const CATEGORY = { 0x01: 'DYN', 0x02: 'FLT', 0x06: 'MOD', 0x07: 'SFX', 0x08: 'DLY', 0x09: 'REV' };
