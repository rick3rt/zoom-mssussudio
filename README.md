# MSSUSSUDIO

Browser dashboard for the ZOOM MS-70CDR+ (firmware 1.20), talking to the pedal
over Web MIDI + SysEx. No build step, no dependencies.

## Run

```bash
cd zoom-mssussudio
python3 tools/serve.py        # or: npm start
```

Open http://localhost:8070 in **Chrome, Chromium or Edge**. Web MIDI with
SysEx needs a secure context, and `localhost` counts. Firefox and Safari won't
work. Close Zoom's own editor (or any other app) that holds the pedal's MIDI
port, then press **CONNECT** and allow MIDI access.

**SIMULATE** starts a built-in fake MS-70CDR+ that speaks the same protocol,
so you can try everything without the pedal.

## What it does (v0.4)

The top bar stays put: connection keys, status, MIDI lamps, and on the right
the page keys **PATCH**, **BUILD**, **BANK** and **UTILITY**. CONNECT and
SIMULATE light up while in use; click the lit one again to let go of the pedal. Each page fills the window;
the page itself never scrolls (long lists scroll inside their panel).

| Page | |
|---|---|
| Patch | **01** current memory: 7-segment number, the patch name (click it to type a new one, Enter sets it, Esc undoes), DUPLICATE into an empty memory (the copy is then loaded), encoder / PREV / NEXT, and the signal path IN → 6 slots → OUT (click an effect to switch it on/off). **02** editor: the effects side by side across the full width, each with its on/off switch at top right and its parameters as a column of knobs (60 px knobs; a column with more parameters than fit shrinks its own knobs, and on very short windows switches to one-line rows); drag an effect's header sideways to move it |
| Build | The Patch page with the editor as builder: every empty slot has **ADD EFFECT**, which opens the effect library (all 150 effects grouped by category, with search; type, ↑↓, Enter); **DELETE** under each on/off switch removes that effect (click twice). New effects start at their default settings and go after the last one; drag them into place. A **DSP** meter in the builder head shows the estimated load of the patch (amber above 90%, rust and OVER above 100%), each effect shows its own share, the library shows every effect's load and dims the ones that no longer fit, and adding one that would go over 100% asks first |
| Bank | All memories filling the page, with name and effect list (as many effects as fit, then "+N MORE"); click one to load it, double-click to load it and open the editor |
| Utility | Backup (export `.json`), import a backup for restore, local archive, restore with safety cover, system details, MIDI log |

Knobs: drag up/down (or left/right), hold Shift for fine steps, scroll for one
step, double-click for the default value, or use the arrow keys. Edits go to the
pedal's edit buffer live, like turning its own knobs; store them on the pedal
(or with auto-save on). Knob turns on the pedal show up in the editor.

Renaming, moving, adding and deleting effects send the whole patch to the
edit buffer (SysEx `28`, as zoom-explorer does) and read it back to check.
Nothing is stored until you save on the pedal. Moving an effect also moves its
PRM2 slot flags (line selector, BPM, preamp, edited slot); adding or deleting
one changes the slot count, the ID list and the EDTB block, and recomputes
those flags (zoom-explorer `addEffectInSlot` / `deleteEffectInSlot`).

**DSP load** is an estimate: the per-effect percentages zoom-zt2 read from the
effect files, scaled by 0.925 as Patch Studio does to match the Handy Guitar
Lab "Processor" meter (calibrated on an MS-60B+, not checked on the
MS-70CDR+). Every effect in the chain counts, on or off. Above 100% the pedal
shows PROCESS OVERFLOW.

**LINE SELECTOR:** while it is OFF it sends its input straight to the outputs
(ZOOM effect list), so every effect after it is skipped. The signal path and
the editor show that with a bypass line to OUT and hatched, "SKIPPED" effects.

**Duplicate** copies the current patch (as it sounds now, unsaved edits
included) into a memory named "Empty". The target is read again first, to be
sure it is still empty, and the copy is read back and compared. Only a
verified copy is loaded.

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
js/pedal.js     SysEx protocol (identify, read/write memory, select, edit buffer read/write) + Web MIDI transport
js/ptcf.js      PTCF patch reader/writer (name, effects, on/off, parameters, rename, reorder, add/delete)
js/effects-ms70cdrp.js  effect names + parameters (generated, see below)
js/sim.js       simulated pedal
js/backup.js    backup files and local archive
js/ui.js        7-segment display, encoder, parameter knob, meter, dialog
js/library.js   effect library popup (categories, search, DSP per effect)
js/dsp-ms70cdrp.js  estimated DSP load per effect (generated, see below)
js/app.js       the dashboard
tools/serve.py  local web server that disables browser caching
```

Tests (protocol against the simulator): `node --test`

`js/effects-ms70cdrp.js` is generated from zoom-explorer's
`zoom-effect-mappings-ms70cdrp.json` (1.5 MB → 36 KB, value lists packed):

```bash
python3 -I tools/build-effect-data.py ../inspiration/zoom-explorer/public/zoom-effect-mappings-ms70cdrp.json > js/effects-ms70cdrp.js
```

`js/dsp-ms70cdrp.js` is generated from Patch Studio's MS-70CDR+ firmware table
(DSP figures from zoom-zt2):

```bash
python3 -I tools/build-dsp-data.py ../inspiration/ZOOM-MultiStomp-Patch-Studio/dist/ms-70cdr/firmware-data.js > js/dsp-ms70cdrp.js
```

## Credits

The SysEx protocol is undocumented by ZOOM and was reverse-engineered by the
community: [zoom-zt2](https://github.com/mungewell/zoom-zt2) (mungewell, MIT; also
the per-effect DSP figures),
[zoom-explorer](https://github.com/thammer/zoom-explorer) (Thomas Hammer, MIT; also
the MS-70CDR+ effect and parameter tables) and
[ZOOM-MultiStomp-Patch-Studio](https://github.com/tongatron/ZOOM-MultiStomp-Patch-Studio)
(PTCF format notes, the DSP calibration factor).
