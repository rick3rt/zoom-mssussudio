// Effect info: the long help for one effect (summary, description, what it was
// modeled on, every parameter with its range and default), shown in the
// EFFECT INFO window (openEffectInfo, next to the effect's knobs when it is
// opened from the editor) and in the effect library's side panel
// (effectInfoView). effectTip() is the short version for tooltips.

import { effectInfo, valueLabel } from './effects-ms70cdrp.js';
import { effectHelp, paramHelp } from './effect-help.js';
import { dspOf } from './dsp-ms70cdrp.js';

// ZOOM's category names; the high byte of the effect ID is the category.
export const CATEGORY_NAMES = { 0x01: 'DYNAMICS', 0x02: 'FILTER', 0x03: 'DRIVE', 0x04: 'AMP', 0x06: 'MODULATION', 0x07: 'SFX', 0x08: 'DELAY', 0x09: 'REVERB' };

export const categoryName = (id) => CATEGORY_NAMES[id >>> 24] ?? 'OTHER';
export const hexId = (id) => (id >>> 0).toString(16).padStart(8, '0').toUpperCase();
export const visibleParams = (info) => (info?.params ?? []).map((q, index) => ({ ...q, index })).filter((q) => !/^hidden/i.test(q.name));

// "0 – 100", "SLOW / FAST", "20Hz – 20kHz"
export function paramRange(q) {
  const v = q.values?.map((s) => s.trim());
  if (!v) return `0 – ${q.max}`;
  if (v.length <= 6) return v.join(' / ');
  return `${v[0]} – ${v[v.length - 1]}`;
}

export const fmtLoad = (id) => { const v = dspOf(id); return v == null ? null : `${v.toFixed(1)}%`; };

function h(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children.flat().filter((c) => c != null && c !== false && c !== ''));
  return e;
}

// Tooltip content (see tooltip.js) for an effect: name, category, summary.
export function effectTip(id, { name, foot = [] } = {}) {
  const info = effectInfo(id);
  const help = effectHelp(id);
  return {
    title: name ?? info?.name ?? hexId(id),
    kicker: categoryName(id),
    text: help?.summary ?? 'No description for this effect.',
    foot,
  };
}

// Tooltip content for a parameter knob.
export function paramTip(id, q, { format = (v) => String(v) } = {}) {
  return {
    title: q.name,
    kicker: paramRange(q),
    text: paramHelp(id, q),
    foot: [`DEFAULT ${format(q.def)}`, 'DOUBLE-CLICK = DEFAULT'],
  };
}

// The full help as an element. values: the effect's current parameter values
// (by parameter index), shown as NOW; status: extra lines under the header.
export function effectInfoView(id, { values = null, status = [] } = {}) {
  const info = effectInfo(id);
  const help = effectHelp(id);
  const params = visibleParams(info);
  const load = fmtLoad(id);
  const rows = params.map((q) => {
    const meta = [paramRange(q), `DEFAULT ${valueLabel(q, q.def).trim()}`];
    const now = values?.[q.index];
    return h('div', 'fxi__p',
      h('dt', null, q.name),
      h('dd', null,
        h('p', 'fxi__pt', paramHelp(id, q) ?? '—'),
        h('p', 'fxi__pm', meta.join(' · '), now != null && h('span', 'fxi__now', `NOW ${valueLabel(q, now).trim()}`))));
  });
  return h('article', 'fxi',
    h('div', 'fxi__kicker',
      h('span', 'fxi__cat', categoryName(id)),
      h('span', 'fxi__id', `ID ${hexId(id)}`),
      h('span', 'fxi__dsp', load ? `DSP ≈ ${load}` : 'DSP ?')),
    h('h3', 'fxi__name', info?.name ?? `FX ${hexId(id)}`),
    help?.model && h('p', 'fxi__model', h('span', 'fxi__mk', 'MODELED ON'), help.model),
    status.map((s) => h('p', `fxi__status${s.warn ? ' is-warn' : ''}`, s.text)),
    h('p', 'fxi__summary', help?.summary ?? 'No description for this effect.'),
    help?.text && h('p', 'fxi__text', help.text),
    h('h4', 'fxi__ph', h('span', null, 'PARAMETERS'), h('span', 'fxi__pn', String(params.length))),
    params.length ? h('dl', 'fxi__params', rows) : h('p', 'fxi__none', 'NO PARAMETERS'),
    help?.model && h('p', 'fxi__tm', 'Product names are trademarks of their owners, named only to describe the sound this effect was modeled on.'));
}

// The EFFECT INFO window: the help, and right of it an optional controls
// element (the effect's knobs). Resolves when it closes.
export function openEffectInfo(id, { controls = null, ...opts } = {}) {
  const dlg = document.getElementById('fxinfo');
  dlg.querySelector('.fxinfo__body').replaceChildren(h('div', 'fxinfo__help', effectInfoView(id, opts)), controls);
  dlg.classList.toggle('has-controls', !!controls);
  const close = dlg.querySelector('[data-fxinfo="close"]');
  return new Promise((resolve) => {
    const done = () => { dlg.close(); close.onclick = dlg.onclick = dlg.oncancel = null; resolve(); };
    close.onclick = done;
    dlg.oncancel = (e) => { e.preventDefault(); done(); };
    dlg.onclick = (e) => { if (e.target === dlg) done(); }; // click on the backdrop
    dlg.showModal();
    close.focus();
  });
}
