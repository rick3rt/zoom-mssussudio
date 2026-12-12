# MSSUSSUDIO

A patch editor for the ZOOM MS-70CDR+ that runs in your browser. It talks to
the pedal over USB with Web MIDI, has no build step and no dependencies.

![The patch page, connected to an MS-70CDR+](docs/patch.png)

This is an unofficial tool, not made or endorsed by ZOOM. The pedal's SysEx
protocol is undocumented and was reverse-engineered by others (see
[Credits](#credits)). Back up your patches before you edit them.

## Features

- Browse the pedal's memories and load one with a click.
- Edit parameters live: every knob change goes straight to the pedal.
- Switch effects on and off, rename a patch, drag effects into a new order.
- Click an effect in the signal chain to bring it up on the pedal's display.
  Turning the effect selector on the pedal moves the marker in the editor too.
- Build patches: add effects from a searchable library of all 150 effects,
  remove them, and watch an estimate of the DSP load.
- Look up what an effect does: hover an effect or a knob for a short note.
  Double-click an effect (or press its ?) for its full description and every
  parameter, with its knobs beside the text. The library shows the same for
  the effect under the cursor.
- See line selector routing in the signal path: effects that the signal
  never reaches are hatched and marked as skipped.
- Duplicate a patch into an empty memory.
- Back up every memory to a JSON file, and restore from it. Each memory written
  is read back and compared.
- Try it without a pedal: SIMULATE starts a fake MS-70CDR+ that speaks the
  same protocol.

| Build | Bank |
|---|---|
| ![The build page with the effect library buttons and DSP meter](docs/build.png) | ![The bank page with all 100 memories](docs/bank.png) |

## Getting started

You need a Chromium-based browser (Chrome, Chromium or Edge; other browsers
are untested) and Python 3 for the local web server.

```bash
git clone https://github.com/rick3rt/zoom-mssussudio.git
cd zoom-mssussudio
python3 tools/serve.py
```

Then open http://localhost:8070, connect the pedal over USB and press
CONNECT. The browser asks for MIDI access. Close ZOOM Handy Guitar Lab or
anything else that holds the pedal's MIDI port first.

Web MIDI with SysEx only works in a secure context, and `localhost` counts.
`tools/serve.py` is a plain static server that turns off caching. Any other
static server works too (`npm start` runs the same script).

## Usage

The bar at the top holds the connection keys and the four pages:

- **Patch**: the current memory, its signal chain and the editor. Click the
  name to rename it (Enter sets it, Esc undoes). Turn the encoder or use
  PREV / NEXT to pick another memory.
- **Build**: the same page with the editor in builder mode. Empty slots get an
  ADD EFFECT button, every effect gets DELETE (click it twice).
- **Bank**: all memories with their effects. Click to load, double-click to
  load and open the editor.
- **Utility**: backup, restore, a local archive of backups, device details,
  the keyboard shortcuts and a MIDI log.

Knobs: drag up and down, hold Shift for fine steps, scroll for single steps,
double-click to reset. Drag an effect's header sideways to move it, click the
header to show it on the pedal. Double-click anywhere else on an effect to
show it on the pedal and open its info window.

### Keyboard shortcuts

| Key | Does |
|---|---|
| 1 to 4 | Go to Patch, Build, Bank or Utility |
| ↑ ↓ | Next or previous memory (loads once you let go, like the encoder) |
| ← → | Previous or next effect of the current patch, shown on the pedal |
| Space | Turn the effect shown on the pedal on or off |
| Delete | Delete the effect shown on the pedal (press it twice) |

← →, Space and Delete work on the Patch and Build pages, the others on every
page. None of them work while you type a name or have a dialog open. A knob
you reach with Tab takes the arrow keys itself, and a button you reach with
Tab takes Space; Tab away to use them for the shortcuts again.

### When are changes saved?

Edits go to the pedal's edit buffer, just like turning its own knobs. What
happens next depends on the pedal's AUTO SAVE setting. With AUTO SAVE on, the
pedal stores the current memory a few seconds after every change, including
changes made from the browser. With it off, nothing is kept until you save on
the pedal.

### Line selector

A LINE SELECTOR that is off sends its input straight to the outputs; when it
is on, the signal goes on to the next effect. Effects after a line selector
that is off are not heard, and the signal path shows the bypass to OUT.

ZOOM's manual allows one line selector per patch, but a patch can hold more.
In that case every line selector that is off forks to OUT. The first one takes
the signal, so forks further down are drawn dashed: no signal reaches them.

### DSP meter

The DSP load is an estimate. The per-effect figures come from zoom-zt2, scaled
by 0.925 to match the Handy Guitar Lab "Processor" meter. That factor was
measured on an MS-60B+, not on the MS-70CDR+. Every effect in the chain counts,
whether it is on or not. Above 100% the pedal shows PROCESS OVERFLOW.

## Status

Developed against an MS-70CDR+ running firmware 1.20.

Tested on the pedal: connecting, reading all memories and the edit buffer, and
selecting the effect on the display. Everything else that writes to the pedal
(parameter edits, rename, reorder, adding and deleting effects, duplicate,
restore) has so far only been tested against the built-in simulator. Keep a
backup, and please open an issue if something does not behave.

Other MS Plus pedals use the same protocol but different effect tables. They
are detected but not supported: effect names will be wrong.

## How it works

Every ZOOM command is a SysEx message `F0 52 00 6E … F7`. The app switches the
pedal into editor mode, reads the memory layout, reads each memory (PTCF
patches, see `js/ptcf.js`) and the current edit buffer. Knob turns are single
value messages (`64 20 00 <slot> <param> <value>`). Renaming, moving, adding
and deleting effects change the whole patch, send it to the edit buffer and
read it back to check the result. Moving an effect also moves the slot flags in
the patch's PRM2 block (line selector, BPM, preamp, displayed effect).

Backups are plain JSON (`format: "mssussudio-backup"`): device info, memory
layout, and for each memory its name, a CRC32 and the raw bytes as base64. See
`js/backup.js`.

## Development

```
js/app.js              the dashboard
js/pedal.js            SysEx protocol and Web MIDI transport
js/ptcf.js             patch reader and writer
js/sysex.js            7-bit packing and CRC32 framing
js/sim.js              simulated pedal
js/backup.js           backup files and local archive
js/library.js          effect library popup
js/ui.js               7-segment display, encoder, knobs, meter, dialog
js/effects-ms70cdrp.js effect names and parameters (generated)
js/dsp-ms70cdrp.js     DSP load per effect (generated)
tools/serve.py         local web server without caching
```

The tests run the protocol code against the simulator:

```bash
node --test
```

The two data files are generated from upstream projects. To rebuild them:

```bash
curl -LO https://raw.githubusercontent.com/thammer/zoom-explorer/main/public/zoom-effect-mappings-ms70cdrp.json
python3 -I tools/build-effect-data.py zoom-effect-mappings-ms70cdrp.json > js/effects-ms70cdrp.js
```

```bash
curl -LO https://raw.githubusercontent.com/mungewell/zoom-zt2/master/zoom_fx_ms-plus/ms-70cdrp/effects_sort.txt
python3 -I tools/build-dsp-data.py effects_sort.txt > js/dsp-ms70cdrp.js
```

## Credits

This project builds on the work of people who reverse-engineered ZOOM's
pedals and shared it:

- [zoom-explorer](https://github.com/thammer/zoom-explorer) by Thomas Hammer
  (MIT): the MS-70CDR+ effect and parameter tables, most of the MS Plus SysEx
  protocol, and the PTCF/PRM2 details that `js/ptcf.js` ports.
- [zoom-zt2](https://github.com/mungewell/zoom-zt2) by mungewell (MIT): the
  SysEx framing and the per-effect DSP figures.
- [ZOOM-MultiStomp-Patch-Studio](https://github.com/tongatron/ZOOM-MultiStomp-Patch-Studio)
  by tongatron: notes on the patch format, the DSP calibration factor, and
  the extract of ZOOM's effect list that the effect descriptions were checked
  against. No code or text from it is used.

Their license notices are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## License

MIT, see [LICENSE](LICENSE). Parts derived from zoom-explorer and zoom-zt2
keep their own MIT notices, listed in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
