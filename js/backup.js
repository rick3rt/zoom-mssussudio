// Backup files and the local archive (kept in this browser's localStorage).
//
// A backup is plain JSON so it stays readable and diffable:
// {
//   "format": "mssussudio-backup", "version": 1, "created": ISO date, "label": "...",
//   "device": { "name", "family", "model", "firmware" },
//   "memory": { "count", "size", "bankSize" },
//   "patches": [ { "memory": 1, "name": "...", "crc32": "1a2b3c4d", "data": base64 of the full memory } ]
// }

import { toBase64, fromBase64, crc32 } from './sysex.js';
import { parsePatch } from './ptcf.js';

export const FORMAT = 'mssussudio-backup';
const crcHex = (bytes) => crc32(bytes).toString(16).padStart(8, '0');

export function createBackup({ identity, info, memories, label = '', auto = false }) {
  return {
    format: FORMAT,
    version: 1,
    created: new Date().toISOString(),
    label,
    auto,
    device: { name: identity.name, family: identity.family, model: identity.model, firmware: identity.firmware },
    memory: { ...info },
    patches: memories.map((bytes, i) => ({
      memory: i + 1,
      name: parsePatch(bytes).name,
      crc32: crcHex(bytes),
      data: toBase64(bytes),
    })),
  };
}

export function readBackup(input) {
  let b;
  try { b = typeof input === 'string' ? JSON.parse(input) : input; } catch { throw new Error('Not a backup file (invalid JSON)'); }
  if (b?.format !== FORMAT) throw new Error('Not a mssussudio backup file');
  if (b.version !== 1) throw new Error(`Unsupported backup version ${b.version}`);
  if (!Array.isArray(b.patches) || !b.device || !b.memory) throw new Error('Backup file is incomplete');
  const patches = b.patches.map((p) => {
    const bytes = fromBase64(p.data);
    if (crcHex(bytes) !== p.crc32) throw new Error(`Backup is damaged: memory ${p.memory} fails its checksum`);
    return { index: p.memory - 1, bytes, patch: parsePatch(bytes) };
  });
  return { ...b, patches };
}

export function backupFilename(b) {
  const d = new Date(b.created);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  const model = (b.device.name || 'zoom').toLowerCase().replace(/\+/g, 'plus').replace(/[^a-z0-9]+/g, '-');
  return `${model}-backup-${stamp}${b.auto ? '-auto' : ''}.json`;
}

export function download(b) {
  const blob = new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = backupFilename(b);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ── Local archive ──────────────────────────────────────────────────────────

const INDEX_KEY = 'mssussudio.archive';
const itemKey = (id) => `mssussudio.archive.${id}`;
const MAX_ITEMS = 12;

export function listArchive() {
  try { return JSON.parse(localStorage.getItem(INDEX_KEY)) || []; } catch { return []; }
}

function writeIndex(list) { localStorage.setItem(INDEX_KEY, JSON.stringify(list)); }

export function saveToArchive(b) {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const entry = { id, created: b.created, label: b.label, auto: !!b.auto, device: b.device.name, firmware: b.device.firmware, count: b.patches.length };
  let list = [entry, ...listArchive()];
  // drop the oldest automatic snapshots first, then the oldest of all
  while (list.length > MAX_ITEMS) {
    const victim = [...list].reverse().find((e) => e.auto) || list.at(-1);
    localStorage.removeItem(itemKey(victim.id));
    list = list.filter((e) => e !== victim);
  }
  for (;;) {
    try {
      localStorage.setItem(itemKey(id), JSON.stringify(b));
      writeIndex(list);
      return entry;
    } catch (e) {
      const oldest = list.at(-1);
      if (!oldest || oldest.id === id) throw new Error('Browser storage is full: download the backup instead');
      localStorage.removeItem(itemKey(oldest.id));
      list = list.slice(0, -1);
    }
  }
}

export function loadFromArchive(id) {
  const text = localStorage.getItem(itemKey(id));
  if (!text) throw new Error('This archive entry is gone');
  return JSON.parse(text);
}

export function deleteFromArchive(id) {
  localStorage.removeItem(itemKey(id));
  writeIndex(listArchive().filter((e) => e.id !== id));
}
