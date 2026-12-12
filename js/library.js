// Effect library: a modal list of every MS-70CDR+ effect, grouped by category,
// with a search field. pickEffect() resolves with the chosen effect ID, or null.
// Keys: type to search · ↑↓ ←→ move · Enter adds · Esc closes.
// Every tile shows the effect's one-line summary; the panel on the right shows
// the full help (description and parameters) of the highlighted effect.
// Search matches the name, the category, the summary and the modeled-on line.
// With a DSP table (dspOf) and the patch's current load, every effect shows
// its estimated load and the ones that would push the patch over 100% are
// marked; they can still be picked (the caller warns).

import { EFFECT_IDS, effectInfo } from './effects-ms70cdrp.js';
import { effectHelp } from './effect-help.js';
import { CATEGORY_NAMES, effectInfoView } from './fxinfo.js';

export { CATEGORY_NAMES };

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// every effect once, in category order and the pedal's own order inside it
const EFFECTS = EFFECT_IDS
  .map((id) => {
    const info = effectInfo(id);
    const cat = id >>> 24;
    const help = effectHelp(id);
    return {
      id, name: info.name, cat, catName: CATEGORY_NAMES[cat] ?? 'OTHER', summary: help?.summary ?? '',
      key: norm(info.name), catKey: norm(CATEGORY_NAMES[cat] ?? ''),
      words: `${help?.summary ?? ''} ${help?.model ?? ''}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
    };
  })
  .sort((a, b) => a.cat - b.cat || a.id - b.id);
const CATS = [...new Set(EFFECTS.map((e) => e.cat))];

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c);
  return el;
}

// every search word has to appear in the name, start the category, or start
// a word of the summary or the modeled-on line ("tape", "octave", "boss")
const matches = (e, words) => words.every((w) => e.key.includes(w) || e.catKey.startsWith(w) || e.words.some((x) => x.startsWith(w)));

export function pickEffect({ title, inPatch = new Set(), load = null, dspOf = null }) {
  const dlg = document.getElementById('library');
  const search = document.getElementById('lib-search');
  const cats = document.getElementById('lib-cats');
  const list = document.getElementById('lib-list');
  const count = document.getElementById('lib-count');
  const info = document.getElementById('lib-info');
  document.getElementById('lib-title').textContent = title;
  const dspEl = document.getElementById('lib-dsp');
  const withDsp = typeof dspOf === 'function' && load != null;
  const free = withDsp ? 100 - load : null;
  dspEl.hidden = !withDsp;
  if (withDsp) {
    dspEl.classList.toggle('is-over', free <= 0);
    dspEl.textContent = `DSP · PATCH ${load.toFixed(1)}% · FREE ${Math.max(0, free).toFixed(1)}%`;
    dspEl.title = 'Estimated DSP load (zoom-zt2 figures, calibrated on an MS-60B+, not checked on the MS-70CDR+)';
  }
  const over = (e) => withDsp && dspOf(e.id) != null && dspOf(e.id) > free + 0.05;
  let infoId = null;
  const showInfo = (e) => {
    if (!e) { infoId = null; info.replaceChildren(h('p', { class: 'lib__none t' }, 'NO EFFECT SELECTED')); return; }
    if (e.id === infoId) return;
    infoId = e.id;
    const status = [];
    if (inPatch.has(e.id)) status.push({ text: 'ALREADY IN THIS PATCH' });
    if (over(e)) status.push({ text: `DOES NOT FIT · THE PATCH WOULD GO OVER 100% (FREE ${Math.max(0, free).toFixed(1)}%)`, warn: true });
    info.replaceChildren(effectInfoView(e.id, { status }));
    info.scrollTop = 0;
  };

  let cat = null;       // category filter, null = all
  let shown = [];       // effects in the list, in order
  let at = 0;           // highlighted index in `shown`
  let resolve;

  const render = () => {
    const words = search.value.split(/\s+/).map(norm).filter(Boolean);
    const hits = EFFECTS.filter((e) => matches(e, words));
    const per = new Map(CATS.map((c) => [c, 0]));
    for (const e of hits) per.set(e.cat, per.get(e.cat) + 1);
    if (cat != null && !per.get(cat)) cat = null;

    cats.replaceChildren(
      catKey('ALL', hits.length, cat == null, () => { cat = null; at = 0; render(); }),
      ...CATS.map((c) => catKey(CATEGORY_NAMES[c] ?? 'OTHER', per.get(c), cat === c, () => { cat = c; at = 0; render(); }, !per.get(c))));

    shown = hits.filter((e) => cat == null || e.cat === cat);
    at = Math.max(0, Math.min(at, shown.length - 1));
    const groups = [];
    for (const c of CATS) {
      const items = shown.filter((e) => e.cat === c);
      if (!items.length) continue;
      groups.push(h('section', { class: 'lib__group' },
        h('h4', { class: 'lib__cat' }, h('span', {}, CATEGORY_NAMES[c] ?? 'OTHER'), h('span', { class: 't--faint' }, String(items.length))),
        h('div', { class: 'lib__tiles' }, items.map((e) => tile(e)))));
    }
    list.replaceChildren(...(groups.length ? groups : [h('p', { class: 'lib__none t' }, 'NO EFFECT MATCHES')]));
    count.textContent = `${shown.length} / ${EFFECTS.length}`;
    highlight(false);
  };

  const catKey = (label, n, on, onclick, empty = false) => h('button', {
    class: `lib__catkey${on ? ' is-lit' : ''}${empty ? ' is-empty' : ''}`, type: 'button', disabled: empty, onclick,
  }, h('span', { class: 'lamp' }), h('span', { class: 'lib__catname' }, label), h('span', { class: 'lib__catn' }, String(n)));

  const tile = (e) => h('button', {
    class: `lib__fx${inPatch.has(e.id) ? ' is-in' : ''}${over(e) ? ' is-over' : ''}`,
    type: 'button',
    role: 'option',
    'data-id': e.id,
    'aria-description': e.summary,
    onclick: () => done(e.id),
    onmousemove: () => { const i = shown.indexOf(e); if (i !== at) { at = i; highlight(false); } },
  },
    h('span', { class: 'lib__fxtop' },
      h('span', { class: 'lib__fxname' }, e.name),
      inPatch.has(e.id) && h('span', { class: 'lib__in' }, 'IN PATCH'),
      withDsp && h('span', { class: 'lib__load' }, dspOf(e.id) == null ? '?' : `${dspOf(e.id).toFixed(1)}%`)),
    h('span', { class: 'lib__sum' }, e.summary));

  const highlight = (scroll) => {
    for (const el of list.querySelectorAll('.lib__fx.is-hot')) el.classList.remove('is-hot');
    const e = shown[at];
    showInfo(e);
    const el = e && list.querySelector(`.lib__fx[data-id="${e.id}"]`);
    if (!el) return;
    el.classList.add('is-hot');
    if (scroll) el.scrollIntoView({ block: 'nearest' });
  };

  const onKey = (ev) => {
    if (ev.key === 'ArrowDown' || (ev.key === 'ArrowRight' && ev.target !== search)) { ev.preventDefault(); at = Math.min(shown.length - 1, at + 1); highlight(true); }
    else if (ev.key === 'ArrowUp' || (ev.key === 'ArrowLeft' && ev.target !== search)) { ev.preventDefault(); at = Math.max(0, at - 1); highlight(true); }
    else if (ev.key === 'Enter' && shown[at]) { ev.preventDefault(); done(shown[at].id); }
  };

  const done = (id) => {
    dlg.removeEventListener('keydown', onKey);
    search.oninput = null;
    dlg.oncancel = null;
    dlg.querySelector('[data-lib="cancel"]').onclick = null;
    dlg.close();
    resolve(id);
  };

  search.value = '';
  search.oninput = () => { at = 0; render(); list.scrollTop = 0; };
  dlg.addEventListener('keydown', onKey);
  dlg.oncancel = (e) => { e.preventDefault(); done(null); };
  dlg.querySelector('[data-lib="cancel"]').onclick = () => done(null);
  render();
  list.scrollTop = 0;
  dlg.showModal();
  search.focus();
  return new Promise((r) => { resolve = r; });
}
