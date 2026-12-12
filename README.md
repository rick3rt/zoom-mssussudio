# MSSUSSUDIO

Browser dashboard for the ZOOM MS-70CDR+ (firmware 1.20), talking to the pedal
over Web MIDI + SysEx. No build step, no dependencies.

## Run

```bash
cd zoom-mssussudio
python3 -m http.server 8070 --bind 127.0.0.1
```

Open http://localhost:8070 in **Chrome, Chromium or Edge**. Web MIDI with
SysEx needs a secure context, and `localhost` counts. Firefox and Safari won't
work. Close Zoom's own editor (or any other app) that holds the pedal's MIDI
port, then press **CONNECT** and allow MIDI access.

**SIMULATE** starts a built-in fake MS-70CDR+ that speaks the same protocol,
so you can try everything without the pedal.

## What it does (v0.1)

| Unit | |
|---|---|
| 01 接続 System | Connect over USB MIDI (or the simulator), identify model and firmware, read memory size |
| 02 音色 Patch | Current memory on a 7-segment display, patch name, rotary encoder / PREV / NEXT to load another memory, signal path showing the 6 effect slots |
| 03 記憶 Memory bank | All memories with names; click one to load it on the pedal |
| 04 保存 Archive | **Backup**: read all memories → `.json` file plus a copy in the browser's local archive. **Restore**: open a backup file or archive entry, see which memories differ from the pedal, pick some, lift the safety cover, write |
| 05 記録 MIDI log | Every SysEx message in and out, decoded |

Restore safety: before writing, the app reads all memories into an automatic
"Before restore" snapshot in the local archive. Every written memory is read
back and compared byte for byte.

## Backup format

Plain JSON (`format: "mssussudio-backup"`, `version: 1`): device info, memory
geometry, and per memory the name, a CRC32 and the full raw memory as base64.
See `js/backup.js`.

## Code

```
js/sysex.js     7-bit packing, CRC32 framing
js/pedal.js     SysEx protocol (identify, read/write memory, select, edit buffer) + Web MIDI transport
js/ptcf.js      PTCF patch reader (name, effect IDs, on/off)
js/effects-ms70cdrp.js  effect ID → name (from zoom-explorer, MIT)
js/sim.js       simulated pedal
js/backup.js    backup files and local archive
js/ui.js        7-segment display, encoder, meter, dialog
js/app.js       the dashboard
```

Tests (protocol against the simulator): `node --test`

## Credits

The SysEx protocol is undocumented by ZOOM and was reverse-engineered by the
community: [zoom-zt2](https://github.com/mungewell/zoom-zt2) (mungewell),
[zoom-explorer](https://github.com/thammer/zoom-explorer) (Thomas Hammer, MIT; also
the MS-70CDR+ effect ID table) and
[ZOOM-MultiStomp-Patch-Studio](https://github.com/tongatron/ZOOM-MultiStomp-Patch-Studio)
(PTCF format notes).
