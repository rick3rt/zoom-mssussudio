# Third-party notices

MSSUSSUDIO is MIT licensed (see `LICENSE`). It includes data and code
derived from the projects below, which are MIT licensed too. Their notices
follow. Thanks to their authors: without their reverse engineering this
project would not exist.

## zoom-explorer (MIT)

https://github.com/thammer/zoom-explorer

Used:

- `js/effects-ms70cdrp.js` is generated from its
  `public/zoom-effect-mappings-ms70cdrp.json` (effect names, parameters, value
  labels) by `tools/build-effect-data.py`.
- `js/ptcf.js` ports parts of `src/ZoomPatch.ts`: the EDTB parameter widths,
  the PRM2 slot masks and edit-slot pattern, and the rules for moving, adding
  and deleting effects.
- The SysEx messages in `js/pedal.js` and `js/sysex.js` follow its source and
  README.

```
MIT License

Copyright (c) 2024-2025 Thomas Hammer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## zoom-zt2 (MIT)

https://github.com/mungewell/zoom-zt2

Used:

- `js/dsp-ms70cdrp.js` is generated from its
  `zoom_fx_ms-plus/ms-70cdrp/effects_sort.txt` (per-effect DSP figures) by
  `tools/build-dsp-data.py`.
- The SysEx framing (7-bit packing, CRC32) in `js/sysex.js` and the protocol
  notes in `js/pedal.js`.

```
MIT License

Copyright (c) 2019 mungewell

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## ZOOM-MultiStomp-Patch-Studio (no license published)

https://github.com/tongatron/ZOOM-MultiStomp-Patch-Studio

This repository publishes no license, so MSSUSSUDIO copies no code or data
files from it. What it does use, with thanks to tongatron:

- the 0.925 factor that scales the zoom-zt2 DSP figures to the Handy Guitar
  Lab "Processor" meter, which they measured on an MS-60B+;
- notes on the PTCF format from its `docs/zptc-reverse-engineering.md`;
- its extract of ZOOM's MS-70CDR+ effect list, read to check the facts in
  `js/effect-help.js` (what an effect was modeled on, what a parameter does).
  The descriptions there are written for this project; no text is copied.

## ZOOM

Not affiliated with ZOOM Corporation. ZOOM and MultiStomp are trademarks of
ZOOM Corporation. Other product names in the effect descriptions are
trademarks of their owners, named only to say what an effect was modeled on. The SysEx protocol is undocumented by ZOOM.
