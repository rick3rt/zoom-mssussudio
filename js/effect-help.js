// Plain-language help for every MS-70CDR+ effect: a one-line summary, a
// longer description, what the effect was modeled on, and what each
// parameter does. Written for this project (MIT, see LICENSE).
//
// Facts (what an effect models, what a parameter controls) were checked
// against ZOOM's MS-70CDR+ effect list; the wording is our own. Product names
// are trademarks of their owners. They are named only to describe the sound
// an effect was modeled on; their owners have no part in this project.
//
// Parameters many effects share are described once (COMMON, per category in
// BY_CAT); an effect's own `p` entry wins over those. Keys are parameter
// names in upper case with everything but letters and digits removed
// ("Pre DLY" → PREDLY, "ON/OFF" → ONOFF).

export const helpKey = (name) => String(name).toUpperCase().replace(/[^A-Z0-9]/g, '');

const trimmed = (q) => (q.values ?? []).map((v) => v.trim().toUpperCase());
const syncs = (q) => trimmed(q).some((v) => /^1\/\d/.test(v));
const signed = (q) => (q.values?.[0] ?? '').trim().startsWith('-');
const SYNC = ' Note values (1/4, 1/8D, …) follow the patch tempo.';

const COMMON = {
  VOL: 'Output level of the effect. Match it to the level with the effect off.',
  MIX: 'How much effect sound is mixed in with the dry signal.',
  TONE: 'Tone of the effect sound: higher values are brighter.',
  BAL: 'Balance between dry and effect sound: 0 is dry only, 100 is effect only.',
  DRY: (q) => (q.max === 1
    ? 'ON mixes the dry signal in with the effect; OFF outputs the effect sound only.'
    : 'Level of the dry, unprocessed signal.'),
  WET: 'Level of the effect sound.',
  TAIL: 'ON lets the effect sound ring out when you switch the effect off; OFF cuts it at once.',
  ONOFF: 'Foot switch action: LATCH toggles the effect with each press, UNLATCH keeps it on only while you hold the switch.',
  OUTPUT: 'Mono or stereo output.',
  DEPTH: 'Depth of the modulation.',
  RATE: (q) => `Speed of the modulation.${syncs(q) ? SYNC : ''}`,
  SPEED: (q) => `Speed of the modulation.${syncs(q) ? SYNC : ''}`,
  RESO: 'Resonance: a higher peak gives a sharper, more pronounced effect.',
  SENSE: (q) => `How strongly the effect reacts to your playing level.${signed(q) ? ' Negative values reverse the response.' : ''}`,
  LO: 'Level of the low frequencies.',
  HI: 'Level of the high frequencies.',
  Q: 'Width of the band: low values affect a broad range, high values a narrow one.',
  GAIN: 'Boost or cut, in dB.',
  WAVE: 'Shape of the modulation wave.',
  LOCUT: 'Removes the lows from the effect sound only, so the low end stays tight and centered.',
  HIDMP: 'Cuts treble from the effect sound for a darker tone.',
  LODMP: 'Cuts lows from the effect sound.',
  CLIP: 'Clips the modulation wave: higher values make the movement more abrupt and pronounced.',
  SIZE: 'Size of the simulated space.',
  PREDLY: 'Delay before the effect sound starts.',
  DECAY: 'How long the effect sound lasts.',
  REPEAT: 'Feedback: how many echoes you hear before they fade out.',
  TIME: (q) => (syncs(q) ? 'Delay time, in milliseconds or as a note value that follows the patch tempo.' : 'Delay time in milliseconds.'),
  MODE: (q) => {
    const v = trimmed(q);
    if (v.includes('BPM SYNC') && v.includes('SHORT')) return 'Range of the TIME knob: SHORT or LONG delay times in milliseconds, or BPM SYNC for note values that follow the patch tempo.';
    if (v.includes('BPM SYNC')) return 'TIME in milliseconds, or BPM SYNC for note values that follow the patch tempo.';
    if (v.includes('UP') && v.includes('DOWN')) return 'Direction of the filter sweep: UP or DOWN.';
    return null;
  },
};

// category (high byte of the effect ID) → shared parameter meanings
const BY_CAT = {
  0x01: { // dynamics
    THRSH: 'Level at which the effect starts to work.',
    RATIO: 'Compression ratio: how hard the signal above the threshold is squeezed.',
    ATTCK: 'Attack: how quickly the compressor reacts to a new note.',
    DECAY: 'Release: how quickly it closes after the signal drops.',
  },
  0x02: { // filter
    SENSE: (q) => `How strongly your picking moves the filter.${signed(q) ? ' Negative values reverse the response.' : ''}`,
    RESO: 'Resonance: a higher peak gives a more vocal, quacky sound.',
  },
  0x06: { // modulation
    PREDLY: 'Base delay of the effect sound; changes the color of the sweep.',
    RESO: (q) => `Resonance (feedback): higher values give a stronger, more metallic sweep.${signed(q) ? ' Negative values invert it for a hollower sound.' : ''}`,
  },
  0x08: { // delay
    HIDMP: 'Cuts treble from each repeat, like an old tape or analog delay.',
    DAMP: 'How quickly the repeats lose treble and fade away.',
    DEPTH: 'Depth of the modulation on the repeats.',
  },
  0x09: { // reverb
    PREDLY: 'Gap between your note and the start of the reverb. A longer gap keeps the attack clear.',
    DECAY: 'How long the reverb rings out.',
    MIX: 'Level of the reverb mixed in with the dry signal.',
    TONE: 'Brightness of the reverb.',
    HIDMP: 'Damps the highs of the reverb for a darker, softer tail.',
    LODMP: 'Damps the lows of the reverb so the tail stays clear.',
    REPEAT: 'Feedback of the echoes.',
  },
};

// s: one-line summary · d: description · m: modeled on · p: parameters
const FX = {
  // ── DYNAMICS ──
  '01000010': {
    s: 'Classic pedal compressor that evens out your picking and adds sustain.',
    d: 'A simple stomp-box compressor. It turns loud notes down and brings quiet ones up, for a smoother, longer-sustaining sound. Good for clean funk and country parts, or in front of modulation to keep it even.',
    m: 'MXR Dyna Comp',
    p: {
      SENSE: 'Amount of compression: higher values squeeze harder and sustain longer.',
      ATTCK: 'SLOW lets the pick attack through before compressing; FAST clamps down at once.',
    },
  },
  '01000020': {
    s: 'Studio-style compressor with threshold, ratio and attack controls.',
    d: 'A rack compressor with more control than COMP: set the level where compression starts, how hard it squeezes and how fast it reacts.',
    p: { THRSH: 'Level where compression starts: lower values compress more of the signal.' },
  },
  '01000030': {
    s: 'Ross-style compressor with extra low and high tone controls.',
    d: 'Models the grey Ross Compressor, known for its smooth, soft squeeze on clean guitar. Added LO and HI controls let you shape the tone.',
    m: 'Ross Compressor',
    p: { SUSTN: 'Amount of sustain, i.e. how hard it compresses.' },
  },
  '01000040': {
    s: 'Optical compressor with a smooth, natural response.',
    d: 'An optical compressor. It reacts gently and musically, so it controls your dynamics without sounding squashed. LO and HI shape the tone.',
    p: { DRIVE: 'Depth of compression.' },
  },
  '01000048': {
    s: 'dbx 160A-style compressor with threshold, ratio and knee.',
    d: 'A compressor in the style of the dbx 160A studio unit. The threshold is set in dB, the ratio goes up to 10:1, and you can choose a soft or hard knee.',
    m: 'dbx 160A',
    p: {
      THRSHLD: 'Threshold in dB: signals above this level are compressed.',
      RATIO: 'Compression ratio, from 1:1 (none) to 10:1.',
      KNEE: 'SOFT eases into compression around the threshold for a natural sound; HARD compresses fully as soon as the threshold is passed.',
    },
  },
  '01000055': {
    s: 'Two-band compressor: compress lows and highs separately.',
    d: 'Splits the signal into a low and a high band and compresses each on its own. Use it to even out the low strings without squashing the top, or the other way round.',
    p: {
      FREQ: 'Crossover frequency between the low and the high band.',
      LOCOMP: 'Compression depth of the low band.',
      HICOMP: 'Compression depth of the high band.',
    },
  },
  '0100005a': {
    s: 'Multiband compressor with separate low and high thresholds.',
    d: 'A multiband compressor based on the MB mode of ZOOM’s MultiComp. Each band is compressed on its own, which gives a tight, even sound without the pumping of a single-band compressor.',
    p: {
      COMP: 'Overall depth of compression.',
      LOTHR: 'Threshold of the low band.',
      HITHR: 'Threshold of the high band.',
    },
  },
  '01000065': {
    s: 'Limiter that keeps signal peaks below a set level.',
    d: 'Holds peaks below a reference level and leaves the rest of the signal alone. Use it to tame spikes or to keep the effects after it from clipping.',
    p: {
      THRSH: 'Level above which peaks are held down.',
      RATIO: 'How hard peaks above the threshold are limited.',
      REL: 'Release: how quickly the limiter lets go after a peak.',
    },
  },
  '0100006a': {
    s: 'Orange Squeezer-style compressor: one knob, smooth squash.',
    d: 'Models the Orange Squeezer, a vintage compressor known for a smooth, bright squash on clean guitar. The only control is the output level.',
    m: 'Orange Squeezer',
  },
  '01000070': {
    s: 'ZOOM noise reduction: cuts noise between notes without dulling the tone.',
    d: 'ZOOM’s own noise reduction. It lowers the noise during pauses in your playing but leaves the tone alone while you play.',
    p: {
      DETCT: 'What it listens to: GTRIN is the pedal input, EFXIN is the signal arriving at this effect.',
      DEPTH: 'How much the noise is reduced.',
      THRSH: 'Level below which reduction starts. Set it just above the noise.',
      DECAY: 'How quickly the reduction closes after you stop playing.',
    },
  },
  '01000080': {
    s: 'Noise gate that mutes the signal when you stop playing.',
    d: 'Mutes the sound during pauses. Harder acting than ZNR, good for tight stops with a noisy or high-gain signal.',
    p: {
      DETCT: 'What it listens to: GTRIN is the pedal input, EFXIN is the signal arriving at this effect.',
      DEPTH: 'How far the signal is turned down when the gate closes.',
      THRSH: 'Level below which the gate closes. Set it just above the noise.',
      DECAY: 'How quickly the gate closes after you stop playing.',
    },
  },
  '01000088': {
    s: 'Vintage-style gate with a characteristic, choppy close.',
    d: 'A vintage-style gate that closes in its own audible way instead of a clean fade. Use it as an effect for a gated, sputtering decay.',
    p: { THRSH: 'Level below which the gate closes.' },
  },
  '01000090': {
    s: 'Fades in every note for violin-like swells.',
    d: 'Removes the pick attack and fades each note in, as if you turned up the volume knob after every note. Works best with clean, sustained playing.',
    p: {
      TIME: 'How long each fade-in takes.',
      CURVE: 'Shape of the fade-in: how the volume rises over time.',
    },
  },

  // ── FILTER ──
  '02000010': {
    s: 'Envelope wah that opens with your picking strength.',
    d: 'A wah that follows how hard you pick: harder notes sweep the filter further. The classic funk sound.',
  },
  '02000020': {
    s: 'Resonant filter that sweeps with your picking strength.',
    d: 'Like AUTOWAH, but with a resonance filter instead of a wah, for a more synth-like envelope sweep.',
  },
  '02000025': {
    s: 'Envelope filter with a sharp, snappy sweep.',
    d: 'A resonance filter with a sharp envelope: every note snaps the filter open. DRY blends in the unfiltered signal to keep the body of the sound.',
    p: { PEAK: 'Height of the filter peak (Q): higher is sharper and more vocal.' },
  },
  '0200002a': {
    s: 'Q-Tron style envelope filter in low-pass mode.',
    d: 'An envelope filter in the style of the Q-Tron set to low-pass mode: a thick, funky, vowel-like sweep that follows your picking.',
    m: 'Electro-Harmonix Q-Tron (LP mode)',
  },
  '02000030': {
    s: 'Low-pass filter that opens with your picking strength.',
    d: 'A low-pass filter whose cutoff follows your picking. FREQ sets where it starts, SENSE how fast it moves.',
    p: {
      FREQ: 'Lowest cutoff frequency of the filter.',
      SENSE: 'Speed of the sweep: FST values react fast, SLW values slowly.',
      RESO: 'Filter slope and resonance: 2P settings use a gentle 2-pole filter, 4P a steeper 4-pole one; the number is the resonance.',
    },
  },
  '02000035': {
    s: 'Auto-wah for bass, with a dry blend.',
    d: 'An auto-wah made for bass guitar. DRY keeps some unfiltered signal in the mix, so the low end does not get lost.',
  },
  '02000040': {
    s: 'Talking filter that makes notes sound like speech.',
    d: 'Varies the sound like a talking modulator, giving notes a vowel-like cry.',
    p: { RANGE: 'Frequency range the filter works in.' },
  },
  '02000048': {
    s: 'Talking filter tuned for bass.',
    d: 'The talking-modulator filter of CRYFILTER, set up for the bass range.',
    p: { RANGE: 'Frequency range the filter works in.' },
  },
  '02000060': {
    s: 'Filter that sweeps by itself at a set rate.',
    d: 'A filter driven by an LFO instead of your picking, for a steady, cyclic sweep.',
    p: { WAVE: 'Shape of the sweep: SINE and TRI move smoothly, SAWUP and SAWDOWN ramp and jump back.' },
  },
  '02000070': {
    s: 'Step-sequenced filter, like a Z.Vex Seek-Wah.',
    d: 'Steps the filter through a repeating sequence of positions for a rhythmic, pulsing sound. Choose the number of steps and the pattern; SPEED can follow the patch tempo.',
    m: 'Z.Vex Seek-Wah',
    p: {
      STEP: 'Number of steps in the sequence.',
      PTTRN: 'Sequence pattern.',
    },
  },
  '02000080': {
    s: 'Filter that jumps to random settings.',
    d: 'Changes the filter character at random, at a rate set by SPEED.',
    p: { TYPE: 'Filter type: HPF (high-pass), BPF (band-pass) or LPF (low-pass).' },
  },
  '02000090': {
    s: 'Stepped filter that chops the sound into rhythmic steps.',
    d: 'Gives the sound a stepped quality: the filter jumps between positions instead of sweeping.',
    p: { SHAPE: 'Envelope (shape) of each step.' },
  },
  '02000095': {
    s: 'Comb filter: a frozen flanger used like an EQ.',
    d: 'A flanger with its sweep stopped. What is left is a comb filter: evenly spaced peaks that give the tone a hollow, metallic color.',
    p: {
      FREQ: 'Frequency that is emphasized.',
      RESO: 'Strength of the resonance. Negative values invert it.',
    },
  },
  '0200009a': {
    s: 'Filter sweep triggered by each pick attack.',
    d: 'Every note you pick starts a slow filter sweep. Set how long it takes, its curve and its direction.',
    p: {
      TIME: 'How long the sweep takes.',
      CURVE: 'Shape of the sweep over time.',
      TYPE: '2Pole is a gentle filter slope, 4Pole a steeper, stronger one.',
    },
  },
  '020000a0': {
    s: '6-band graphic EQ with bands chosen for guitar.',
    d: 'A mono graphic equalizer: each band boosts or cuts up to 12 dB at a fixed frequency.',
  },
  '020000c0': {
    s: 'Stereo 6-band graphic EQ for guitar.',
    d: 'The same six guitar bands as GT GEQ, in stereo, so it keeps the stereo image of the effects before it.',
  },
  '020000d0': {
    s: 'One-band parametric EQ: pick a frequency, width and gain.',
    d: 'A single, fully parametric EQ band. Use a narrow Q to notch out a problem frequency, or a wide one for broad tone shaping.',
    p: { FREQ: 'Center frequency of the band.' },
  },
  '020000d4': {
    s: '7-band graphic EQ with bands chosen for bass.',
    d: 'A mono graphic equalizer for bass: each band boosts or cuts up to 12 dB at a fixed frequency.',
  },
  '020000d8': {
    s: 'Stereo 7-band graphic EQ for bass.',
    d: 'The same seven bass bands as BASSGEQ, in stereo.',
  },
  '020000dc': {
    s: 'One-band parametric EQ for bass, up to ±20 dB.',
    d: 'A single parametric EQ band with frequencies and gain range suited to bass.',
    p: { FREQ: 'Center frequency of the band.' },
  },
  '020000e0': {
    s: 'Exciter that adds clarity and punch to lows and highs.',
    d: 'Adds definition by correcting the phase of the low and high frequencies, so the sound gets clearer and more present without a big EQ boost.',
    p: {
      BASS: 'Amount of low-frequency enhancement.',
      TREBLE: 'Amount of high-frequency enhancement.',
    },
  },
  '020000f0': {
    s: 'Simple boost for the lows and highs.',
    d: 'Brings out the low and high frequencies with two simple controls.',
    p: {
      BASS: 'Low-frequency boost.',
      TREBLE: 'High-frequency boost.',
    },
  },
  '02000110': {
    s: 'Splits the sound into a low and a high band to rebalance them.',
    d: 'Divides the signal at a crossover frequency and lets you set the level of each band.',
    p: {
      FREQ: 'Crossover frequency between the bands.',
      LO: 'Level of the low band.',
      HI: 'Level of the high band.',
    },
  },

  // ── MODULATION ──
  '06000011': {
    s: 'Classic chorus: a shimmering, doubled sound.',
    d: 'Mixes in a copy of the signal with slowly wavering pitch, for a wide, shimmering sound. A good all-round chorus.',
  },
  '06000020': {
    s: 'Small Clone-style analog chorus, warm and watery.',
    d: 'Models the Electro-Harmonix Small Clone, the thick analog chorus heard on many grunge records. DEPTH is a two-way switch, as on the original.',
    m: 'Electro-Harmonix Small Clone',
    p: { DEPTH: 'Two depth settings, like the switch on the original.' },
  },
  '06000031': {
    s: 'BOSS CH-1 Super Chorus model: bright and clear.',
    d: 'Models the BOSS CH-1 Super Chorus, a bright, clear chorus.',
    m: 'BOSS CH-1 Super Chorus',
    p: { OUTPUT: 'MONO, or STEREO with the effect on the left output and the dry signal on the right.' },
  },
  '06000038': {
    s: 'Corona-style chorus: lush and transparent.',
    d: 'A model of the TC Electronic Corona Chorus, a lush, modern chorus.',
    m: 'TC Electronic Corona Chorus',
  },
  '06000041': {
    s: 'Tri-Chorus: three chorus voices for a dense, wide sound.',
    d: 'Models the Tri-Chorus mode of the TC Electronic Corona, which layers three chorus voices for a very thick, wide sound.',
    m: 'TC Electronic Corona (Tri-Chorus mode)',
  },
  '06000051': {
    s: 'Warm analog-style chorus with low and high EQ.',
    d: 'Simulates an analog (bucket-brigade) chorus, darker and warmer than a digital one. LO and HI shape the effect sound.',
    p: { OUTPUT: 'MONO, or STEREO with the effect on the left output and the dry signal on the right.' },
  },
  '06000053': {
    s: 'BOSS CE-1 model: vintage chorus with its preamp.',
    d: 'Simulates the BOSS CE-1 Chorus Ensemble, the first chorus pedal, including its built-in compression.',
    m: 'BOSS CE-1 Chorus Ensemble',
    p: { COMP: 'Sensitivity of the built-in compressor.' },
  },
  '06000056': {
    s: 'BOSS CE-5 model: clear chorus with low and high filters.',
    d: 'Models the BOSS CE-5 Chorus Ensemble. MIX goes past 100 to put the effect above the dry sound.',
    m: 'BOSS CE-5 Chorus Ensemble',
    p: { OUTPUT: 'MONO, or STEREO with the effect on the left output and the dry signal on the right.' },
  },
  '06000057': {
    s: 'Chorus for bass that leaves the low end untouched.',
    d: 'A chorus for bass guitar. LOCUT keeps the lows out of the effect sound, so the fundamental stays solid while the top shimmers.',
    p: { PREDLY: 'Turns a short pre-delay of the effect sound on or off.' },
  },
  '06000059': {
    s: 'Chorus ensemble with rich, three-dimensional movement.',
    d: 'A chorus ensemble with a strong sense of depth and movement.',
  },
  '0600005c': {
    s: 'Chorus ensemble voiced for bass.',
    d: 'The three-dimensional chorus ensemble of ENSEMBLE, set up for bass.',
  },
  '06000061': {
    s: 'Stereo chorus with a clear tone.',
    d: 'A clean, clear stereo chorus.',
  },
  '06000071': {
    s: 'Bends the pitch of each note as you pick it.',
    d: 'Every new note sets off a short pitch bend in the effect sound, up or down. Blended with the dry signal it smears each attack like a chorus.',
    p: {
      MODE: 'Direction of the bend: UP or DOWN.',
      DEPTH: 'How far the pitch bends.',
      TIME: 'Timing of the bend after each note.',
    },
  },
  '06000075': {
    s: 'Chorus plus two detuned bands for a silky, detailed sound.',
    d: 'Combines a chorus with two bands of detuning, a low and a high one, each with its own pitch offset and level, for fine control over a thick, smooth sound.',
    p: {
      CHOMIX: 'Level of the chorus.',
      LOPIT: 'Pitch offset of the low-band detune.',
      HIPIT: 'Pitch offset of the high-band detune.',
      LOMIX: 'Level of the low-band detune.',
      HIMIX: 'Level of the high-band detune.',
    },
  },
  '0600007a': {
    s: 'Airy chorus that shimmers like a mirage.',
    d: 'A shimmering, airy chorus with an adjustable pre-delay.',
  },
  '06000081': {
    s: 'Slightly detuned copy: chorus thickness without the wobble.',
    d: 'Mixes in a copy shifted by a few cents. It thickens the sound like a chorus, without the audible pitch wobble. A ZOOM original.',
    p: {
      CENT: 'Detune in cents (1/100 of a semitone).',
      PREDLY: 'Delay of the detuned copy.',
    },
  },
  '06000085': {
    s: 'Subtle detune for bass, with a low cut on the effect.',
    d: 'Adds a small amount of pitch-shifted sound for a natural bass chorus. A ZOOM original.',
    p: {
      CENT: 'Detune in cents (1/100 of a semitone).',
      PREDLY: 'Delay of the detuned copy.',
    },
  },
  '0600008a': {
    s: 'Classic tremolo: the volume rises and falls at a set rate.',
    d: 'Varies the volume at a regular rate, from a gentle pulse to a hard chop.',
    p: { WAVE: 'Shape of the volume wave: UP (ramp up), DWN (ramp down) or TRI. Higher numbers clip the wave more for a choppier effect.' },
  },
  '06000090': {
    s: 'Tremolo with a triangle, tube-style or square wave.',
    d: 'A tremolo with three wave types: TRI for a smooth pulse, TUBE for the rounded feel of an amp tremolo, SQR for a hard on/off chop.',
    p: { WAVE: 'Volume wave: TRI, TUBE or SQR.' },
  },
  '06000098': {
    s: 'Two tremolos, in series, in parallel or in stereo.',
    d: 'Combines two tremolos, A and B, each with its own wave, depth and rate, for complex rhythms or a moving stereo pulse.',
    p: {
      WAVEA: 'Wave shape of tremolo A.',
      WAVEB: 'Wave shape of tremolo B.',
      DEPTHA: 'Depth of tremolo A.',
      DEPTHB: 'Depth of tremolo B.',
      RATEA: `Speed of tremolo A.${SYNC}`,
      RATEB: `Speed of tremolo B.${SYNC}`,
      LINK: 'How A and B are connected: Seri (one after the other), Para (side by side) or STR (stereo).',
    },
  },
  '060000a1': {
    s: 'Phaser with 4 or 8 stages, normal or inverted.',
    d: 'Adds a sweeping, swooshing phase sound.',
    p: { COLOR: '4 STG or 8 STG stages (8 is deeper); the INV settings invert the phase for a different, hollower sweep.' },
  },
  '060000b0': {
    s: 'Small Stone-style phaser with its Color switch.',
    d: 'Models the Electro-Harmonix Small Stone phaser.',
    m: 'Electro-Harmonix Small Stone',
    p: { COLOR: 'Like the Color switch of the original: one setting is smooth, the other more pronounced and resonant.' },
  },
  '060000c0': {
    s: 'One-way phaser that keeps sweeping in one direction.',
    d: 'Instead of sweeping back and forth, this phaser keeps moving one way, like an endless rising or falling sweep.',
    p: { MODE: 'Direction of the sweep: GO or BACK.' },
  },
  '060000d0': {
    s: 'Two phasers with their own LFOs, in series, parallel or stereo.',
    d: 'Combines two phasers, A and B, each with its own depth, rate and resonance.',
    p: {
      DEPTHA: 'Depth of phaser A.',
      RATEA: `Speed of phaser A.${SYNC}`,
      RESOA: 'Resonance of phaser A.',
      LINK: 'How the two phasers are connected: Serial, Parallel or Stereo.',
      DEPTHB: 'Depth of phaser B.',
      RATEB: 'Speed of phaser B. SyncA follows phaser A, RvrsA follows it in reverse.',
      RESOB: 'Resonance of phaser B.',
    },
  },
  '060000e1': {
    s: 'Uni-Vibe style throb, as chorus or vibrato.',
    d: 'A vibe effect with an uneven, throbbing swirl in the style of the classic Uni-Vibe.',
    p: {
      MODE: 'VIBRT gives pure vibrato; CHORS mixes in the dry signal for a chorus sound.',
      WAVE: 'Shape of the modulation wave.',
      BIAS: 'Offset of the modulation wave, which changes the character of the throb.',
    },
  },
  '060000e5': {
    s: 'Jet-plane flanger in the style of the A/DA Flanger.',
    d: 'A classic flanger with a deep, jet-like sweep.',
    m: 'A/DA Flanger',
  },
  '060000ea': {
    s: 'Flanger for bass, with a low cut on the effect sound.',
    d: 'An A/DA-style flanger set up for bass. LOCUT keeps the lows out of the effect so the low end stays solid. A ZOOM original.',
    m: 'A/DA Flanger',
  },
  '060000f1': {
    s: 'Analog flanger in the style of the MXR M-117R.',
    d: 'A warm analog flanger.',
    m: 'MXR M-117R Flanger',
  },
  '060000f5': {
    s: 'Vintage MXR-style flanger for bass, with a low cut.',
    d: 'The analog flanger of VINFLNGR, with a LOCUT for bass.',
    m: 'MXR M-117R Flanger',
  },
  '060000fa': {
    s: 'BOSS BF-2 Flanger model.',
    d: 'Models the BOSS BF-2 Flanger, from subtle, chorus-like sweeps to strong metallic jets.',
    m: 'BOSS BF-2 Flanger',
    p: { PREDLY: 'Base delay of the flanger, like the Manual knob of the original.' },
  },
  '06000100': {
    s: 'Flanger whose sweep restarts when you press the foot switch.',
    d: 'Pressing the foot switch restarts the flanger sweep, so you can time the jet to the music.',
    p: { RESETF: 'Point in the sweep where it restarts when you press the foot switch.' },
  },
  '06000108': {
    s: 'Flanger whose level follows your playing dynamics.',
    d: 'The flanger sound gets louder or softer with how hard you play.',
    p: { SENSE: 'How the effect level reacts to your playing. Negative values reverse the response.' },
  },
  '06000111': {
    s: 'Automatic vibrato: a regular wobble in pitch.',
    d: 'Modulates the pitch at a set rate. With BAL at 100 you hear only the vibrato; lower values blend in the dry signal for a chorus-like sound.',
  },
  '06000120': {
    s: 'Vibrato that swells in after each note.',
    d: 'Each note starts clean and the vibrato fades in after a moment, like a singer’s vibrato.',
    p: { RISE: 'Time before the vibrato fades in.' },
  },
  '06000131': {
    s: 'Adds notes one and two octaves below.',
    d: 'Adds sub-octaves one and two octaves below what you play. Works best with single notes. A ZOOM original.',
    p: {
      OCT1: 'Level of the note one octave down.',
      OCT2: 'Level of the note two octaves down.',
      CHARA: 'Character of the octave sound.',
    },
  },
  '06000138': {
    s: 'One-octave-down octaver for bass, with 3-band EQ.',
    d: 'Adds a note one octave below. LO, MID and HI shape the tone. A ZOOM original.',
    p: {
      OCT: 'Level of the note one octave down.',
      MID: 'Level of the middle frequencies.',
    },
  },
  '06000148': {
    s: 'Analog-style octaver for bass, with modulation.',
    d: 'Simulates an analog octaver. MOD adds movement to the octave-down sound for extra depth.',
    p: {
      OCT1: 'Level of the note one octave down.',
      OCT2: 'Level of the note two octaves down.',
      MOD: 'Amount of modulation on the octave-down sound.',
    },
  },
  '06000150': {
    s: 'Polyphonic octaver that tracks chords.',
    d: 'Adds octaves that follow chords, not only single notes.',
    p: {
      LO: 'Level of the low octave.',
      HI: 'Level of the high octave.',
    },
  },
  '06000161': {
    s: 'Intelligent harmonizer: adds a harmony in key.',
    d: 'Adds a pitch-shifted harmony that follows a key and scale, so the interval stays in key. Set KEY to the root of the song and SCALE to the interval you want.',
    p: {
      SCALE: 'Harmony interval, kept in key: positive values above your note, negative below (3 = a third, 5 = a fifth; m = a minor-scale third).',
      KEY: 'Root note of the key the harmony follows.',
    },
  },
  '06000171': {
    s: 'Polyphonic pitch shifter: up to two octaves up or down.',
    d: 'Shifts the pitch by up to 24 semitones either way and works with chords.',
    p: { SHIFT: 'Pitch shift in semitones.' },
  },
  '06000180': {
    s: 'Real-time double tracking, in mono or stereo.',
    d: 'Sounds as if the part was recorded again on extra tracks, like double tracking in the studio.',
    p: {
      TIGHT: 'How tightly the extra tracks follow your playing.',
      MODE: 'MN is mono, ST is stereo; the number is how many extra tracks (1 to 3).',
    },
  },
  '06000190': {
    s: 'Ring modulator for metallic, bell-like tones.',
    d: 'Multiplies your signal with a tone for metallic, clanging sounds. Small changes of FREQ change the character a lot.',
    p: { FREQ: 'Frequency of the modulating tone.' },
  },
  '060001a1': {
    s: 'Chops the sound into rhythmic patterns.',
    d: 'Slices the signal on and off in a rhythmic pattern. Choose from 20 patterns; SPEED can follow the patch tempo.',
    p: {
      PTTRN: 'Slicing pattern.',
      THRSH: 'Input level above which slicing works.',
    },
  },

  // ── SFX ──
  '07000011': {
    s: 'Moves the sound back and forth between left and right.',
    d: 'Pans the signal across the stereo field at a set rate. You need a stereo output to hear it.',
    p: {
      WIDTH: 'Width and center of the panning movement.',
      DEPTH: 'How far the sound moves.',
    },
  },
  '07000020': {
    s: 'Foot switch captures and repeats a short loop (stutter).',
    d: 'Press the foot switch to capture what you play and repeat it as a short loop, for stutter and roll effects.',
    p: {
      TIME: 'Length of the loop, in milliseconds or as a note value of the patch tempo.',
      DUTY: 'How much of each loop cycle is heard.',
    },
  },
  '07000040': {
    s: 'Makes an explosion sound, set off by your playing or the foot switch.',
    d: 'Generates an explosion sound effect.',
    p: {
      DECAY: 'Length of the explosion.',
      TRGGR: 'What sets it off: INPUT (your playing) or FOOT SW (the foot switch).',
    },
  },
  '07000050': {
    s: 'Lo-fi bit crusher: lower bit depth and sample rate.',
    d: 'Reduces the bit depth and sample rate for a gritty, digital lo-fi sound.',
    p: {
      BIT: 'Bit depth: fewer bits sound grittier.',
      SAMPLE: 'Sample rate reduction.',
    },
  },
  '07000060': {
    s: 'Mono guitar synth that tracks the pitch you play.',
    d: 'Detects the pitch of single notes and plays a synth tone with it. Play cleanly, one note at a time.',
    p: {
      WAVE: 'Synth waveform: Sine, Tri, SawUp or SawDn.',
      SPEED: 'How smoothly the pitch glides from note to note.',
      SYNTH: 'Level of the synth sound.',
    },
  },
  '07000070': {
    s: 'Turns your guitar into an organ sound.',
    d: 'Simulates an organ sound from what you play.',
    p: {
      HPF: 'High-pass filter cutoff: cuts lows.',
      LPF: 'Low-pass filter cutoff: cuts highs.',
      UPPER: 'Level of the upper organ register.',
      LOWER: 'Level of the lower organ register.',
    },
  },
  '07000080': {
    s: 'Rotary speaker simulation with slow and fast speeds.',
    d: 'Simulates a rotary speaker cabinet with its spinning horn and drum. Switch between slow and fast to hear the speed change.',
    p: {
      MODE: 'Rotor speed: Slow or Fast.',
      DRIVE: 'Drive of the preamp.',
      BAL: 'Balance between the horn (highs) and the drum (lows).',
    },
  },
  '07000f00': {
    s: 'Routing switch: send the signal on, or straight to the outputs.',
    d: 'When on, the signal goes on to the next effect. When off, the signal arriving here goes straight to the outputs, so the effects after it are not heard. Switch it with the effect on/off to jump between two parts of a patch.',
    p: {
      EFXLVL: 'Level sent on to the next effect.',
      OUTLVL: 'Level sent straight to the outputs.',
    },
  },
  '07000ff0': {
    s: 'Gives the patch its own tempo, set on the pedal.',
    d: 'Lets you set this patch’s tempo on the pedal; effects set to note values follow it. It has no parameters in this editor.',
  },

  // ── DELAY ──
  '08000011': {
    s: 'Clean digital delay, up to 4 seconds.',
    d: 'A clear digital delay with up to 4000 ms of delay time.',
  },
  '08000021': {
    s: 'Warm analog-style delay, up to 4 seconds, with ping-pong.',
    d: 'Simulates an analog delay: each repeat gets darker and softer. Up to 4000 ms.',
    p: { PP: 'MONO, or P-P (ping-pong) to bounce the repeats between left and right.' },
  },
  '08000031': {
    s: 'Tape echo: warm repeats; turning TIME bends the pitch.',
    d: 'Simulates a tape echo. As on the real thing, changing TIME while echoes are sounding bends their pitch.',
  },
  '08000041': {
    s: 'Echoplex EP-3 model, including its preamp character.',
    d: 'Models the Maestro Echoplex EP-3 tape echo, including the tone of its preamp, which many players kept on just for its sound.',
    m: 'Maestro Echoplex EP-3',
    p: {
      GAIN: 'Preamp gain.',
      HI: 'Treble.',
      LO: 'Bass.',
      PAMP: 'ON keeps the preamp tone while the echo is off; OFF passes the signal unchanged.',
    },
  },
  '08000048': {
    s: 'Tape echo voiced for acoustic instruments.',
    d: 'A tape echo tailored to the sound of acoustic guitar and other acoustic instruments.',
  },
  '08000051': {
    s: 'Two delays with their own times and repeats, plus filter and modulation.',
    d: 'Two delays, A and B, each with its own time and feedback, in the style of the DigitalDelay mode of the Eventide TimeFactor.',
    m: 'Eventide TimeFactor (DigitalDelay)',
    p: {
      TIMEA: 'Delay time of delay A.',
      TIMEB: 'Delay time of delay B.',
      REPA: 'Repeats (feedback) of delay A.',
      REPB: 'Repeats (feedback) of delay B.',
      DLYMX: 'Balance between delay A and delay B.',
      FLTR: 'Tone of the repeats, from dark (negative) to bright (positive).',
      DEPTH: 'Modulation depth; MN values give mono output, ST values stereo.',
    },
  },
  '08000058': {
    s: 'Multi-tap delay: several echoes at different times.',
    d: 'Produces several echoes with different delay times, in rhythmic or random patterns.',
    p: { PTTRN: 'Tap pattern, from rhythmic to random.' },
  },
  '08000061': {
    s: 'Soft-toned echo with optional modulation.',
    d: 'A soft, warm echo. Turn MOD on for gently wavering repeats.',
    p: {
      MOD: 'Turns the modulation of the repeats on or off.',
      WIDTH: 'Depth of the modulation.',
    },
  },
  '08000068': {
    s: 'Wide, smooth delay modeled on the BOSS DD-20 Smooth mode.',
    d: 'A wide delay with soft, smeared repeats.',
    m: 'BOSS DD-20 (Smooth mode)',
  },
  '08000071': {
    s: 'Short slapback echo for rockabilly and muted rhythm.',
    d: 'A short single echo, the classic rockabilly and country slap.',
    p: {
      TIME: 'Delay time in milliseconds, or Sync to follow the patch tempo.',
      SUBDV: 'Note value used when TIME is Sync. P-P puts a quarter note on the left and a dotted eighth on the right.',
    },
  },
  '08000075': {
    s: 'Stomp-box delay that self-oscillates at high repeat.',
    d: 'A stomp-style delay. Turn REPEAT up and it builds into self-oscillation.',
    p: {
      MIX: 'Level of the echoes; above 100 they are louder than the dry signal.',
      OUTPUT: 'MONO, or STEREO with the echoes on the left output and the dry signal on the right.',
    },
  },
  '0800007a': {
    s: 'Stereo delay with separate left and right times.',
    d: 'A stereo delay with its own time, repeats and level for each side.',
    p: {
      TIMEL: 'Delay time of the left channel.',
      TIMER: 'Delay time of the right channel.',
      REPL: 'Repeats of the left channel.',
      REPR: 'Repeats of the right channel.',
      VOLL: 'Level of the left channel.',
      VOLR: 'Level of the right channel.',
    },
  },
  '08000080': {
    s: 'Ping-pong delay: echoes bounce between left and right.',
    d: 'The repeats alternate between the left and right outputs.',
  },
  '08000091': {
    s: 'Reverse delay: the echoes play backwards.',
    d: 'Plays the echoes backwards for a swelling, psychedelic sound. Up to 2000 ms; BAL at 100 gives only the reversed sound.',
  },
  '080000a1': {
    s: 'Delay with modulated, chorus-like repeats.',
    d: 'A delay whose repeats waver in pitch, for a lush, chorused echo.',
  },
  '080000a8': {
    s: 'Modulated delay with adjustable depth.',
    d: 'Like MODDELAY, with a DEPTH control for the modulation.',
  },
  '080000b1': {
    s: 'Delay whose repeats run through a sweeping filter.',
    d: 'Each repeat passes through a filter that sweeps at a set rate.',
    p: { RESO: 'Resonance of the filter.' },
  },
  '080000b5': {
    s: 'Ping-pong delay through a modulated filter.',
    d: 'Two delays bouncing through a modulated filter, in the style of the FilterPong preset of the Eventide TimeFactor.',
    m: 'Eventide TimeFactor (FilterPong)',
    p: {
      TIMEA: 'Delay time of delay A.',
      TIMEB: 'Delay time of delay B.',
      DLYMIX: 'Balance between delay A and delay B.',
      SLUR: 'Softens the attack of the repeats.',
      FILTER: 'How strongly the filter works on the repeats.',
      DEPTH: 'Modulation depth; M values give mono output, S values stereo.',
      WAVE: 'Modulation wave and speed: Sn (sine) or Sq (square), then the speed.',
    },
  },
  '080000ba': {
    s: 'Lo-fi delay with bit depth, sample rate and vinyl noise.',
    d: 'Lowers the audio quality of the repeats with bit depth and sample rate, like the Lo-Fi mode of the Strymon TimeLine.',
    m: 'Strymon TimeLine (Lo-Fi)',
    p: {
      SAMPLE: 'Sample rate of the repeats; smaller fractions sound grittier.',
      BIT: 'Bit depth: fewer bits sound grittier.',
      BLEND: 'Balance between the clean and the lo-fi sound.',
      FILTER: 'Character of the filter on the repeats.',
      VINYL: 'Adds random, vinyl-like crackle. With the D settings the noise follows the repeats.',
    },
  },
  '080000c1': {
    s: 'Delay with pitch-shifted repeats.',
    d: 'Each repeat is shifted in pitch, so echoes climb or fall.',
    p: { PITCH: 'Pitch shift of the repeats in semitones.' },
  },
  '080000c8': {
    s: 'Delay with tremolo on the repeats.',
    d: 'A delay whose repeats pulse with a tremolo, like the Trem mode of the Strymon TimeLine.',
    m: 'Strymon TimeLine (Trem)',
    p: {
      WAVE: 'Tremolo wave shape.',
      DEPTH: 'Tremolo depth.',
      SPEED: 'Tremolo speed, as a ratio to the delay time.',
      HPF: 'Cuts lows from the repeats below the set frequency.',
      GRIT: 'Distortion on the repeats.',
    },
  },
  '080000d1': {
    s: 'Delay with a phaser on the repeats.',
    d: 'Each repeat passes through a phaser.',
    p: { COLOR: 'Phaser type: 4 or 8 stages, normal or inverted.' },
  },
  '080000d8': {
    s: 'Echoplex EP-1 inspired echo with drive and wow.',
    d: 'A tape echo inspired by the Maestro Echoplex EP-1, with drive and tape wow and flutter.',
    m: 'Maestro Echoplex EP-1',
    p: {
      DRIVE: 'Amount of drive (distortion).',
      WOW: 'Amount of tape wow and flutter.',
      DRY: 'DRIVE sends the dry signal through the drive too; THRU leaves it clean.',
    },
  },
  '080000e1': {
    s: 'Delay plus auto-pan: echoes move across the stereo field.',
    d: 'Combines auto-pan and delay so the sound moves around the stereo image.',
    p: {
      LINK: 'Order: PAN-DLY pans before the delay, DLY-PAN pans the delayed sound.',
      CYCLE: 'Speed of the panning.',
      WIDTH: 'Width and center of the panning.',
      DEPTH: 'How far the sound moves.',
    },
  },
  '080000f1': {
    s: 'Volume swells into a delay: pads from picked notes.',
    d: 'Fades in every note and feeds it into a delay, turning picked notes into soft pads.',
    p: { SWELL: 'Fade-in time of each note.' },
  },
  '080000f8': {
    s: 'Delay whose echo level follows your playing.',
    d: 'The level of the echoes reacts to how hard you play. Set up as a ducking delay, the echoes stay down while you play and come up in the gaps.',
    p: { SENSE: 'How the echo level reacts to your playing. Negative values reverse the response.' },
  },
  '08000101': {
    s: 'Pitch-shifted slices fed into a delay for sparkling echoes.',
    d: 'Cuts your playing into slices, shifts their pitch and feeds them into the delay, for glittering, synth-like repeats.',
    p: {
      INTVL: 'Pitch interval of the slices, from an octave down to two octaves up.',
      BLEND: 'Balance between the plain and the pitch-shifted repeats.',
      SMEAR: 'Softens the attack of the repeats.',
      HPF: 'Cuts lows from the repeats below the set frequency.',
      SLICE: 'Length of the slices: SHORT or LONG.',
    },
  },
  '08000110': {
    s: 'Foot switch holds the current echoes as a loop.',
    d: 'Press the foot switch to start the delay; release it and the echoes are held and keep repeating, so you can play over them.',
    p: { PP: 'MONO, or P-P (ping-pong) to bounce the repeats between left and right.' },
  },
  '08000120': {
    s: 'Picking triggers a sample of your note that repeats.',
    d: 'Each pick attack captures a short sample and repeats it.',
    p: {
      DUTY: 'How long the held sample sounds in each cycle.',
      SENSE: 'How hard you need to pick to trigger it.',
    },
  },

  // ── REVERB ──
  '09000011': {
    s: 'Natural room reverb.',
    d: 'Simulates the acoustics of a room.',
  },
  '09000020': {
    s: 'Room reverb with a bright, open character.',
    d: 'A room reverb with bright reflections.',
  },
  '09000028': {
    s: 'Reverb of a hard, tiled room.',
    d: 'Simulates a room with hard, tiled walls: bright and reflective.',
  },
  '09000031': {
    s: 'Spring reverb, like the one in a guitar amp.',
    d: 'Simulates the spring reverb found in many guitar amps.',
  },
  '09000036': {
    s: '’63 Fender Reverb unit model: drippy, surf-style spring.',
    d: 'Models the 1963 Fender Reverb unit, the drippy spring sound of surf guitar.',
    m: '’63 Fender Reverb',
    p: {
      DWELL: 'How hard the signal drives the springs: higher is wetter and drippier.',
      MIX: 'Level of the reverb.',
    },
  },
  '09000040': {
    s: 'Spring reverb of a ’65 Fender Twin Reverb amp.',
    d: 'Simulates the built-in spring reverb of the 1965 Fender Twin Reverb.',
    m: '’65 Fender Twin Reverb',
    p: { COLOR: 'Tone character of the reverb (two settings).' },
  },
  '09000051': {
    s: 'Plate reverb: dense and smooth, a studio classic.',
    d: 'Simulates a plate reverb.',
    p: { COLOR: 'Decay time of the low frequencies.' },
  },
  '09000061': {
    s: 'Concert hall reverb.',
    d: 'Simulates the acoustics of a concert hall.',
  },
  '09000070': {
    s: 'Hall reverb with a bright character.',
    d: 'A hall reverb with bright reflections.',
  },
  '09000081': {
    s: 'Dense, high-definition hall reverb.',
    d: 'A dense, detailed hall reverb with separate low and high damping.',
  },
  '09000091': {
    s: 'Long, rich reverb of a church.',
    d: 'Simulates the long reverberation of a church.',
  },
  '09000098': {
    s: 'Huge reverb of a sports arena.',
    d: 'Simulates the acoustics of a very large space such as a sports arena.',
  },
  '090000a1': {
    s: 'Subtle ambience that adds air without obvious reverb.',
    d: 'Adds a natural sense of space around the sound.',
  },
  '090000b1': {
    s: 'Reverb of a chamber-sized room.',
    d: 'Simulates a reverb chamber.',
  },
  '090000c1': {
    s: 'Room ambience for depth: set the size and wall reflections.',
    d: 'Reproduces the ambience of a room to give the sound depth.',
    p: { REFLECT: 'Amount of reflection from the walls.' },
  },
  '090000d1': {
    s: 'Only the early reflections of a reverb, no tail.',
    d: 'Reproduces just the first reflections of a reverb.',
    p: {
      DECAY: 'Length of the reflections.',
      SHAPE: 'Envelope of the reflections; negative values give a reverse-like swell.',
    },
  },
  '090000d8': {
    s: 'Slapback echo blended with a reverb.',
    d: 'Combines a repeating echo with a reverb.',
    p: {
      TIME: 'Delay time of the echo.',
      DRBAL: 'Balance between the echo and the reverb.',
    },
  },
  '090000e1': {
    s: 'Gated reverb that cuts off abruptly: punchy, 80s style.',
    d: 'A reverb that stops abruptly instead of fading. Good for percussive playing.',
    p: {
      COLOR: 'Type of gated reverb (five colors).',
      DECAY: 'How long the reverb lasts before it is cut off.',
    },
  },
  '090000f0': {
    s: 'Foot switch holds the reverb tail as a pad.',
    d: 'Press the foot switch to start the reverb; release it and the reverb sound is held, so you can play over it.',
    p: { COLOR: 'Decay time of the low frequencies.' },
  },
  '09000101': {
    s: 'Spacey mix of delay and modulated reverb.',
    d: 'Combines delay and a modulated reverb for vast, spacey sounds.',
    p: {
      PREDLY: 'Delay time before the reverb.',
      REPEAT: 'Feedback of the delay.',
      LOW: 'Boost or cut of the lows.',
      HIGH: 'Boost or cut of the highs.',
    },
  },
  '09000111': {
    s: 'Complex, grainy reverb with three modes, from calm to chaotic.',
    d: 'A unique, complex reverb made of many small particles of sound.',
    p: {
      MODE: 'How the reverb behaves: STABLE, CRITICAL or HAZARD, from calm to chaotic.',
      GAIN: 'Output level of the reverb.',
      MONO: 'ON sums the reverb to mono; OFF keeps it stereo.',
    },
  },
  '09000120': {
    s: 'Reverb with a wavering, modulated tail.',
    d: 'A reverb whose reflections waver in pitch.',
  },
  '09000130': {
    s: 'Rough, in-your-face lo-fi reverb.',
    d: 'A rough, lo-fi reverb, like the LoFi setting of the TC Electronic Hall of Fame.',
    m: 'TC Electronic Hall of Fame (LoFi)',
    p: {
      PREDLY: 'Pre-delay: SHORT or LONG.',
      MIX: 'Level of the reverb.',
    },
  },
  '09000140': {
    s: 'Echoing reverb of a cave.',
    d: 'Simulates the echoing reverberation of a cave.',
  },
  '09000150': {
    s: 'Reverse reverb: swells up instead of fading out.',
    d: 'Sounds like a reverb played backwards: the effect builds up after each note.',
    m: 'DigiTech RV-7 (Reverse)',
  },
  '09000160': {
    s: 'Reverb with lush echoes.',
    d: 'A reverb combined with gorgeous echoes.',
  },
  '09000170': {
    s: 'Reverb with tremolo on the reverb sound only.',
    d: 'Puts a tremolo on the reverb but not on the dry signal, like the TremoloVerb of the Eventide Space.',
    m: 'Eventide Space (TremoloVerb)',
    p: {
      PREDLY: 'Gap between your note and the start of the reverb.',
      WAVE: 'Tremolo wave: SINE, TRI, PEAK, RNDM (random), RAMP or SQR.',
      DEPTH: 'Tremolo depth; MN values are mono, ST values stereo.',
      RATE: `Tremolo speed.${SYNC}`,
      LO: 'Boost or cut of the lows in the reverb.',
      HI: 'Boost or cut of the highs in the reverb.',
    },
  },
  '09000180': {
    s: 'Holy Grail Flerb: reverb with a flanger on it.',
    d: 'Combines reverb and flanger, modeled on the Electro-Harmonix Holy Grail in Flerb mode.',
    m: 'Electro-Harmonix Holy Grail (Flerb)',
  },
  '09000190': {
    s: 'Reverb whose level follows your playing dynamics.',
    d: 'A reverb that changes level with the dynamics of your playing, modeled on the TC Electronic Nova Reverb.',
    m: 'TC Electronic Nova Reverb',
    p: {
      SENSE: 'How the reverb level reacts to your playing. Negative values reverse the response.',
      COLOR: 'Tone of the reverb.',
    },
  },
  '090001a0': {
    s: 'Shimmer reverb: octave-up sparkle on the reverb.',
    d: 'Adds pitch shifting and delay to the reverb for an angelic shimmer, like the Shimmer mode of the Strymon blueSky.',
    m: 'Strymon blueSky (Shimmer)',
  },
  '090001a8': {
    s: 'Shimmer reverb whose pitch keeps rising.',
    d: 'A magical reverb in which the pitch of the reverberation keeps climbing.',
  },
  '090001b0': {
    s: 'Reverb with distortion and wild echoes.',
    d: 'A reverb with distortion and wild echoes, like the MangledVerb of the Eventide Space.',
    m: 'Eventide Space (MangledVerb)',
    p: {
      PREDLY: 'Gap between your note and the start of the reverb.',
      CLIP: 'Amount of distortion.',
      DEPTH: 'Depth of the modulation.',
      LO: 'Boost or cut of the lows.',
      HI: 'Boost or cut of the highs.',
    },
  },
  '090001c0': {
    s: 'Two reverbs, A and B, blended and shaped separately.',
    d: 'Combines two reverbs with their own pre-delay, decay and tone, like the DualVerb of the Eventide Space.',
    m: 'Eventide Space (DualVerb)',
    p: {
      PREDLYA: 'Pre-delay of reverb A.',
      PREDLYB: 'Pre-delay of reverb B.',
      ABMIX: 'Balance between reverb A and reverb B.',
      DECAYA: 'Length of reverb A.',
      DECAYB: 'Length of reverb B.',
      TONEA: 'Tone of reverb A.',
      TONEB: 'Tone of reverb B.',
      SIZE: 'Size of the spaces of reverb A and B.',
    },
  },
};

const hexId = (id) => (id >>> 0).toString(16).padStart(8, '0');

// { summary, text, model } or null
export function effectHelp(id) {
  const e = FX[hexId(id)];
  return e ? { summary: e.s, text: e.d, model: e.m ?? null } : null;
}

// What a parameter ({ name, max, def, values }) of effect `id` does, or null.
export function paramHelp(id, param) {
  const key = helpKey(param.name);
  const t = FX[hexId(id)]?.p?.[key] ?? BY_CAT[id >>> 24]?.[key] ?? COMMON[key]
    ?? (/^\d[\d.]*k?Hz$/i.test(param.name) ? `Boost or cut around ${param.name}, in dB.` : null);
  return (typeof t === 'function' ? t(param) : t) ?? null;
}

// for tests: the parameter keys an effect describes itself
export const ownParamKeys = (id) => Object.keys(FX[hexId(id)]?.p ?? {});
export const describedIds = () => Object.keys(FX).map((k) => parseInt(k, 16));
