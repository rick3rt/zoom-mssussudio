// Small UI building blocks: 7-segment display, rotary encoder, LED meter, confirm dialog.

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
    // Wheel: the first event of a gesture always moves one detent (mouse notch),
    // after that every 100 px of delta is one detent (trackpads, fast spins).
    let wheelAcc = 0, wheelAt = 0;
    el.addEventListener('wheel', (e) => {
      if (this.disabled) return;
      e.preventDefault();
      const d = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      if (!d) return;
      const now = performance.now();
      if (now - wheelAt > 150) {
        this.step(d < 0 ? 1 : -1);
        wheelAcc = d - Math.sign(d) * Math.min(Math.abs(d), 100);
      } else {
        wheelAcc += d;
      }
      wheelAt = now;
      while (Math.abs(wheelAcc) >= 100) {
        const s = Math.sign(wheelAcc);
        wheelAcc -= s * 100;
        this.step(s < 0 ? 1 : -1);
      }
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

// ── LED bar meter ──────────────────────────────────────────────────────────

export function renderMeter(el, fraction, { segments = 24 } = {}) {
  if (el.children.length !== segments) el.innerHTML = '<i></i>'.repeat(segments);
  const lit = Math.round(Math.max(0, Math.min(1, fraction)) * segments);
  [...el.children].forEach((s, i) => s.classList.toggle('on', i < lit));
}

// ── Confirm dialog (styled <dialog>, resolves true/false) ─────────────────

export function confirmDialog({ title, body, confirm = 'OK', cancel = 'CANCEL', danger = false }) {
  const dlg = document.getElementById('dialog');
  dlg.querySelector('.dialog__title').textContent = title;
  dlg.querySelector('.dialog__body').replaceChildren(...[].concat(body).map((p) => {
    const el = document.createElement('p');
    el.textContent = p;
    return el;
  }));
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
