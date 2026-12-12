// Run with: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectInfo, EFFECT_IDS } from '../js/effects-ms70cdrp.js';
import { effectHelp, paramHelp, helpKey, ownParamKeys, describedIds } from '../js/effect-help.js';

const visible = (id) => effectInfo(id).params.filter((q) => !/^hidden/i.test(q.name));
const hexId = (id) => id.toString(16).padStart(8, '0');

test('every effect has a summary and a description', () => {
  for (const id of EFFECT_IDS) {
    const h = effectHelp(id);
    assert.ok(h?.summary && h.text, `${hexId(id)} ${effectInfo(id).name}`);
    assert.ok(h.summary.length <= 72, `summary of ${effectInfo(id).name} fits a tooltip line pair`);
  }
  assert.deepEqual(describedIds().filter((id) => !EFFECT_IDS.includes(id)), [], 'no help for unknown IDs');
});

test('every visible parameter is explained', () => {
  for (const id of EFFECT_IDS) {
    for (const q of visible(id)) assert.ok(paramHelp(id, q), `${effectInfo(id).name} · ${q.name}`);
  }
});

test('per-effect parameter notes name parameters the effect has', () => {
  for (const id of EFFECT_IDS) {
    const keys = new Set(visible(id).map((q) => helpKey(q.name)));
    for (const k of ownParamKeys(id)) assert.ok(keys.has(k), `${effectInfo(id).name} has no parameter ${k}`);
  }
});

test('shared parameter text adapts to the parameter', () => {
  const delay = effectInfo(0x08000011);
  const mode = delay.params.find((q) => q.name === 'Mode');
  assert.match(paramHelp(0x08000011, mode), /BPM SYNC/);
  const wah = effectInfo(0x02000010).params.find((q) => q.name === 'Mode');
  assert.match(paramHelp(0x02000010, wah), /UP or DOWN/);
  const band = effectInfo(0x020000a0).params[0];
  assert.equal(paramHelp(0x020000a0, band), 'Boost or cut around 160Hz, in dB.');
});
