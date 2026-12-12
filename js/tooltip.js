// Tooltips in the rack style, replacing the browser's own.
//
// Any element with a title attribute gets one: the first time the pointer
// reaches it, the title moves to data-tip, so the native tooltip never shows
// and code that sets .title later keeps working. Text separated by " · " or a
// newline is shown one part per line, the first one brighter.
//
// setTip(el, content) gives an element richer content, built each time the
// tooltip opens so it always shows the current state:
//   { title, kicker, text, rows: [[label, value]], foot, tone: 'warn' }
// content may be a function returning that object, a string, or null (no tip).
//
// Hover shows the tip after a short delay (at once while another tip was just
// open); Tab focus shows it too. Pressing a button hides it until the pointer
// leaves. The tip is a manual popover, so it sits above open dialogs.

const rich = new WeakMap();
const DELAY = 450;   // ms before a tip opens
const WARM = 350;    // ms after a tip closes in which the next one opens at once

let tip = null;
let current = null;  // element whose tip is open or about to open
let shown = false;
let viaFocus = false;
let muted = null;    // element that was clicked: no tip until the pointer leaves it
let timer = 0;
let downAt = -1e9;   // time of the last pointerdown
let warmUntil = 0;
let px = 0, py = 0;  // last pointer position

export function setTip(el, content) {
  rich.set(el, typeof content === 'function' ? content : () => content);
  el.removeAttribute('title');
}

export function hideTip() {
  clearTimeout(timer);
  if (shown) {
    warmUntil = performance.now() + WARM;
    tip.hidePopover();
    shown = false;
  }
  current = null;
  viaFocus = false;
}

function ownerOf(node) {
  for (let n = node instanceof Element ? node : node?.parentElement; n && n !== document.documentElement; n = n.parentElement) {
    if (rich.has(n)) return n;
    if (n.hasAttribute('title')) {
      const t = n.getAttribute('title');
      n.removeAttribute('title');
      n.setAttribute('data-tip', t);
      if (t) n.setAttribute('aria-description', t.replace(/\n/g, ' · ')); else n.removeAttribute('aria-description');
    }
    // an empty title means "no tip here", not "use the parent's"
    if (n.hasAttribute('data-tip')) return n.getAttribute('data-tip') ? n : null;
  }
  return null;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function fill(content) {
  tip.className = 'tip';
  tip.replaceChildren();
  if (typeof content === 'string') {
    content.split('\n').flatMap((l) => l.split(' · ')).map((l) => l.trim()).filter(Boolean)
      .forEach((line, i) => tip.append(el('p', i ? 'tip__line' : 'tip__line tip__line--main', line)));
    return;
  }
  const { title, kicker, text, rows, foot, tone } = content;
  tip.classList.add('tip--rich');
  if (tone) tip.classList.add(`tip--${tone}`);
  if (title || kicker) {
    const head = el('div', 'tip__head');
    if (title) head.append(el('span', 'tip__title', title));
    if (kicker) head.append(el('span', 'tip__kicker', kicker));
    tip.append(head);
  }
  if (text) tip.append(el('p', 'tip__text', text));
  if (rows?.length) {
    const dl = el('dl', 'tip__rows');
    for (const [k, v] of rows) dl.append(el('dt', null, k), el('dd', null, v));
    tip.append(dl);
  }
  const f = [].concat(foot ?? []).filter(Boolean);
  if (f.length) tip.append(el('p', 'tip__foot', f.join(' · ')));
}

function place(owner) {
  const m = 8, gap = 9;
  let r = owner.getBoundingClientRect();
  // big elements (a whole strip): put the tip by the pointer, not under the box
  const free = !viaFocus && (r.height > 140 || r.width > 420);
  if (free) r = { left: px, right: px, top: py - 4, bottom: py + 14, width: 0, height: 18 };
  const w = tip.offsetWidth, h = tip.offsetHeight;
  const below = r.bottom + gap + h <= innerHeight - m || r.top - gap - h < m;
  const cx = r.left + r.width / 2;
  const left = Math.max(m, Math.min(innerWidth - w - m, cx - w / 2));
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(below ? r.bottom + gap : r.top - gap - h)}px`;
  tip.style.setProperty('--ax', `${Math.round(Math.max(10, Math.min(w - 10, cx - left)))}px`);
  tip.classList.toggle('is-above', !below);
  tip.classList.toggle('is-free', free);
}

function show(owner) {
  if (owner !== current || !owner.isConnected) return;
  const content = rich.has(owner) ? rich.get(owner)() : owner.getAttribute('data-tip');
  if (!content) return;
  fill(content);
  if (tip.matches(':popover-open')) tip.hidePopover(); // re-show: back on top of a dialog opened since
  tip.showPopover();
  shown = true;
  place(owner);
}

function arm(owner, focus = false) {
  hideTip();
  current = owner;
  viaFocus = focus;
  timer = setTimeout(() => show(owner), performance.now() < warmUntil ? 0 : DELAY);
}

function install() {
  tip = el('div', 'tip');
  tip.id = 'tip';
  tip.setAttribute('popover', 'manual');
  tip.setAttribute('role', 'tooltip');
  document.body.append(tip);

  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const o = ownerOf(e.target);
    if (o && o === muted) return;
    muted = null;
    if (o === current && !viaFocus) return;
    if (!o) { if (!viaFocus) hideTip(); return; }
    if (e.buttons) { hideTip(); return; } // dragging a knob or a strip
    arm(o);
  }, true);
  document.addEventListener('pointermove', (e) => {
    px = e.clientX; py = e.clientY;
    if (current && !current.isConnected) hideTip(); // re-rendered away under the pointer
  }, { capture: true, passive: true });
  document.addEventListener('pointerout', (e) => { if (!e.relatedTarget && !viaFocus) hideTip(); }, true); // left the window
  document.addEventListener('pointerdown', (e) => { muted = ownerOf(e.target); downAt = performance.now(); hideTip(); }, true);
  document.addEventListener('scroll', () => hideTip(), true);
  window.addEventListener('blur', () => hideTip());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && shown) hideTip(); }, true);
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !t.matches(':focus-visible')) return;
    // a click that focuses (a knob focuses itself) is not keyboard focus
    if (performance.now() - downAt < 300) return;
    const o = ownerOf(t);
    if (o) arm(o, true); else if (viaFocus) hideTip();
  });
  document.addEventListener('focusout', () => { if (viaFocus) hideTip(); });
}

if (typeof document !== 'undefined') install();
