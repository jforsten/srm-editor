# SRM Editor

A browser editor for Spektrum receiver model files (`.srm`), the files Spektrum
Programmer saves and loads with **Save/Load model** for receivers like the
AR637T+. Everything runs locally in the browser: files are never uploaded.

**Online:** <https://srm-editor.netlify.app>, built automatically from `main`.

```
npm install
npm run dev                                # http://localhost:5173
npm run build                              # static site in dist/
npm run verify -- model.srm some/folder    # offline codec check (files or folders)
```

## Supported formats

| Format | Receivers (product code) | Layout source | Editing |
|---|---|---|---|
| Sectioned, parameter version 0x05, 13 sections | AR637T/AR637TA (0x83), and the 0x89, 0x8D, 0x6C, 0x6B, 0x6E presets | schema embedded in SpmProgrammer.exe | all fields |
| Sectioned, parameter version 0x04, 8 sections | earlier Smart AR637T / AR630 / AR631 / AR8360T presets | schema embedded in SpmProgrammer.exe, plus one alignment byte | all fields |
| Single blob `rawData`, 1856 bytes | AR636 (0xD9), AR9350 (0xDB) | reconstructed (see below) | all fields |
| Single blob `rawData`, 1564 bytes | DXe transmitter (0xEF, parameter versions 0x00/0x01) | schema embedded in SpmProgrammer.exe | all fields |
| Anything else | n/a | n/a | metadata and raw hex |

## How it works

An AR637T-family `.srm` is Qt JSON that holds each settings block twice:

- `rawSectionData`: 13 hex blobs, the receiver's memory image per section.
  This is what Spektrum Programmer writes to the receiver and checks by CRC.
- `sectionData`: the same data decoded into named fields.

Spektrum Programmer embeds the binary layout of every section as a small
schema language (`receiverSettings: { orientation: { xSource: u8, … } … }`).
`src/lib/schemaV5.js` is that schema for `parameterVersion` `0x05`, taken
from SpmProgrammer.exe in binary order, so its 13 blocks match sections
`"0"`…`"12"`.

On open, the editor decodes the raw bytes with the schema (packed,
little-endian). It warns if the result differs from the file's own
`sectionData`. On save, it re-encodes the raw bytes over the original ones,
so bytes the schema does not cover are kept. It then regenerates
`sectionData` and writes the JSON in Qt's indented format. An unedited file
saves byte-for-byte identical (`npm run verify` checks this).

| File | Role |
|---|---|
| `src/lib/schema.js` | Schema parser, a port of `spmlinux/schema.py` |
| `src/lib/schemaV5.js` | Section schema for parameter version 0x05 |
| `src/lib/schemaV4.js` | Section schema for parameter version 0x04 |
| `src/lib/schemaD9.js` | Reconstructed AR636-family blob layout |
| `src/lib/schemaEF.js` | DXe transmitter blob schema |
| `src/lib/srm.js` | `.srm` load/save, binary codec, `sectionData`, JSON writers, text encoding |
| `src/lib/labels.js` | Page titles, row/column labels, named values for receiver fields |
| `src/components/FieldEditor.vue` | Generic editor that renders any schema field |
| `src/components/FeatureTable.vue` | Per-flight-mode feature flags as a table |
| `src/components/OrientationPicker.vue` | Receiver mounting as one of the 24 positions |
| `src/components/OrientationIcon.vue` | SVG picture of one mounting position |
| `src/components/ModelLayout.vue`, `AircraftLayout.vue` | Model setup: surface layout picture, port table, gallery |
| `src/lib/surfaces.js` | Reads the surface layout from the port weights |
| `src/lib/view3d.js` | Shared 3D view and airplane outlines for the pictures |
| `src/components/ReceiverPanel.vue` | Receiver panel: connect, read into editor, write with review and verify |
| `src/lib/spm/protocol.js` | Spektrum cable protocol: frames, power, identify, read/write/save |
| `src/lib/spm/transports.js` | Cable transports: spm-helper (Windows) and WebUSB (other systems) |
| `src/lib/spm/session.js` | Read a receiver into `.srm` text; plan and verify a write |
| `helper/` | `spm-helper.exe`: Windows bridge to FTDI's D2XX driver (Go, standard library only) |
| `helper/logo/` | The logo (plane with radio waves), drawn for the tray and exe icons; `go run ./cmd/mkassets` writes `src/assets/logo.svg` from it |
| `tools/spmcli.mjs` | Command-line client for the protocol |
| `tools/d2xxlog/` | Hook that logs Spektrum Programmer's cable traffic (reverse-engineering aid) |
| `docs/usb-protocol.md` | The cable protocol as far as it is known |

The version 0x04 schema text in the exe leaves out one C alignment byte, in
`cpSettings` before the 16-bit `outputScaler`. Spektrum's own `sectionData`
calls it `_padding`, and with it the block is exactly the 2484 bytes of the
raw section. One block also has two members named `rfu`, so every member
gets a unique key (`rfu`, `rfu#2`) to keep them apart.

### AR636-family files (0xD9 / 0xDB)

These files hold one 1856-byte `rawData` image. Spektrum Programmer decodes
it in C++ rather than from an embedded schema, so `schemaD9.js` was
reconstructed:

- Member order comes from the exe's field-name strings, which are stored in
  serialization order.
- Offsets and types were fitted against the decoded `data` block that seven
  of Spektrum's presets carry. All 6713 decoded values match.

Two names in `data` could not be placed:

- `mixes[].mixMaster.trimEnabled` is a flag inside the `mixMaster` byte. It
  is 0 in every sample, so its bit is unknown, and the editor shows the
  whole byte.
- `autopilot.geoRadius` is an older Programmer's 16-bit view of the
  `thrustLimit` and `pitchOffset` bytes.

In the editor the blob's nine blocks (system, axes, surfaces, mixes, servo,
differential, autopilot, model, legacy gains) appear as separate pages.
When a setting changes, the file's `data` copy is left out of the saved
file, because it would no longer match. Spektrum's own default models carry
no such copy.

### DXe transmitter files (0xEF)

DXe files hold one 1564-byte `rawData` image. Unlike the AR636 blob, this
layout is embedded in SpmProgrammer.exe: it is the
`root: { model: { boundType, modelNum, cp: { … }, frameRate, channelPhasing } }`
block at file offset 0x13f2a0. 49 of Spektrum's DXe presets carry a decoded
`data` copy, and all 45570 of its values match the decode. The same layout
covers parameter versions 0x00 and 0x01.

The editor shows the blob as pages: Model, Model type & trims, the input
blocks (trainer, flight modes, analog and digital inputs, trims) and the
output blocks (servos, dual rates & expo, throttle cut, throttle and pitch
curves, differential). A large block that contains sub-blocks gets one page
per sub-block. Its loose values are collected on a "general" page (Model,
Model type & trims), which edits the same bytes.

### Named values (receiver files, 0x04 / 0x05)

The schema gives only field names, so value meanings were taken from the
receiver's forward-programming menus, as documented by
[frankiearzu/DSMTools](https://github.com/frankiearzu/DSMTools) (EdgeTX
forward programming). They were then checked against all of Spektrum's
receiver presets. Only facts are used from DSMTools, not its code or text.

- **Channels** (`flightModeCh`, `panicSource`, `sourceCh`, `gainChannel`,
  `mixMaster`/`mixSlave`, nosewheel channels…) count from 0: 0 = Ch1
  throttle, 4 = Ch5 gear, 5 = Ch6 Aux1. 255 means off. They are shown as
  drop-downs (Ch1 Thr … Ch20).
- **Flight modes:** `maxFlightModes` is the last enabled mode counted from 0
  (2 = FM1–FM3). `panicFlightMode` and `handLaunchAssistFlightMode` use
  0 = off, n = FMn.
- **Gain channels:** `advancedGainChannel.mode` 0 = AS3X, 1 = SAFE;
  `axis` 0/1/2 = roll/pitch/yaw, 3 = all. `is…GainAdjustable` 0 = fixed,
  1 = adjustable.
- **Feature flags:** `stabilityFeatures` (one value per flight mode) is
  shown as a table, with bits in the order of the receiver's F-Mode Setup
  menu:
  - 0x01 AS3X;
  - 0x02 SAFE self-level, 0x04 SAFE envelope;
  - 0x08 panic;
  - 0x10 / 0x20 high / low throttle-to-pitch;
  - 0x40 hand-launch assist.

  Spektrum's Apprentice preset decodes to beginner = self-level + panic,
  intermediate = envelope + panic and experienced = AS3X + panic, as
  expected.
- **Receiver orientation:** `xSource`/`ySource`/`zSource` pick the sensor
  axis read as the aircraft's X (forward), Y (right) and Z (down):
  0 +X, 1 −X, 2 +Y, 3 −Y, 4 +Z, 5 −Z. A drop-down sets all three to one of
  the receiver's 24 positions (Pos 1 = label up, pins back = 0/2/4).
  - Checked on a real AR637T+ mounted label up, pins forward: its setup
    stored 1/3/4 (Pos 5).
  - All 76 orientations in the test files are one of the 24 positions.
  - A left/right mirror would fit the same files, so positions with left or
    right in them are marked "?".
  - Each position has a picture: an airplane seen from behind and above,
    with the receiver box, its label and its servo leads. The box is placed
    from the stored codes, not from the position's name, so each picture
    shows what the stored numbers mean. A grid of all 24 can be clicked to
    choose one.
    The pictures are drawn by the editor; none are taken from DSMTools.
    DSMTools uses one image per receiver menu value (203–226 →
    `rx_pos_1`…`rx_pos_24`).
- **Servo frame rate:** 1 = 22 ms, 2 = 11 ms. Checked on the same AR637T+:
  ports 1–4 set to 11 ms stored 2, and ports 5–6 at 22 ms stored 1. The
  receiver menu also offers 5.5 ms, but no test file uses it, so its code is
  unknown.

Inferred and marked with "?" in the table: which of 0x10/0x20 is high or
low, and the hand-launch bit. Every value in the 133 receiver files (the
132 presets plus one real AR637T+ setup) is in these lists. A value outside
a list is still shown ("n (unknown)") and is kept on save.

### Model setup picture (receiver files)

The receiver stores no wing or tail type. Each output port in
`cpSettings.surfaceSettings` has a throttle weight and axis weights
(roll / pitch / yaw), and the Model setup page reads the layout from them:

| Port weights | Drawn as |
|---|---|
| throttle | motor (propeller) |
| roll only | aileron; two ports = dual ailerons |
| pitch only | elevator; two ports = dual elevators |
| yaw only | rudder; two ports = twin rudders |
| roll + pitch | elevons when there is no separate aileron, tailerons when there is |
| pitch + yaw | V-tail (ruddervators) |

- **The picture:** it uses the same view as the orientation pictures. Each
  surface is coloured by its gyro axis and labelled with its port. A table
  lists each port with its input channel and weights.
- **Live updates:** the picture follows edits to the surface table. A port
  with any other combination is listed as an unusual mix.
- **Gallery:** a reference gallery shows the seven layouts the editor
  recognises, with the current one highlighted.
- **Sides of a pair:** the file does not say which port of a pair is left or
  right. The picture uses the usual Spektrum port order, which is also
  DSMTools' Plane Setup default: right aileron P2, left P6; elevons and
  V-tail left on the lower port.
- **Flaps:** flaps have no gyro axis, so they cannot be seen.
- **Test files:** they contain 124 normal, 7 dual-aileron and 2 delta
  layouts. The drawings are the editor's own; DSMTools' `wt_*` / `tt_*`
  images were used only as a guide to which layouts exist.

### Direct receiver access (USB programmer)

The **Receiver…** button reads and writes an AR637T-family receiver through
the Spektrum USB programmer cable (SPMA3065), without Spektrum Programmer.
The cable powers the receiver, so no flight battery may be connected.

- **Read into editor**: reads all 13 sections (about 2 s) and opens them
  as an `.srm`, identical to what Spektrum Programmer stores, apart from
  the model picture.
- **Write editor to receiver…**: reads the receiver, lists the sections
  that differ from the editor, and after confirmation writes only those.
  It then saves them to flash, reads them back and checks the receiver's
  CRCs to verify. The file
  must have the receiver's product code and section sizes.
- **Disconnect** powers the receiver off and releases the cable.

How the browser reaches the cable (the Receiver panel picks the right way
for the system it runs on and says so; on Windows it also shows whether
spm-helper is running before you connect):

- **Windows**: download `spm-helper.exe` from the repository's Releases
  (tags `helper-v…`) and double-click it; no installer. It runs as a tray
  icon next to the clock (Quit is in its menu). Or build it yourself (see
  `helper/README.md`). It uses the FTDI driver that Spektrum Programmer
  installed, so both programs keep working; close one before using the
  other.
- **Linux, macOS, Android**: WebUSB in Chrome or Edge, no helper. On Linux
  the user needs access to the USB device (a udev rule for 0403:7C48).
  The WebUSB path is written but **not yet tested on real hardware**.
  Windows can use WebUSB too, but only after replacing the cable's driver
  with WinUSB, which hides it from Spektrum Programmer and spm-helper.
- **iPhone, iPad, Safari, Firefox**: no WebUSB, so no cable access; the
  panel says so.

The protocol (frames, power control, commands) is described in
`docs/usb-protocol.md`. It was worked out by logging Spektrum Programmer's
own driver calls with `tools/d2xxlog`. Read, write, save and power control
are verified on a real AR637T+. After a write the editor checks both the
read-back bytes and the receiver's own section CRCs (CRC-32 with initial
value 0x01700170 over 32-bit words, found in SpmProgrammer.exe).

### Gyro advisor (receiver files, 0x04 / 0x05)

The **Gyro advisor** page (under Stability) suggests starting values for the
AS3X rate gains and the SAFE gains and limits, and checks the current ones.
You describe the plane: type, wingspan, speed, throws, servos, and whether
it's a beginner setup. The advisor then:

- **shows the five most similar factory presets** (same type first, then the
  nearest wingspan);
- **suggests the middle of their values**, adjusted for 3D throws (about 40%
  lower), speed (fast 15% lower, slow 10% higher) and analog servos (20%
  lower). Beginner setups get SAFE limits like the trainer presets;
- **lists the changes per flight mode.** Modes with AS3X get the rate gains;
  modes with SAFE also get the SAFE gains and limits. **Apply** and **Apply
  all** make them ordinary edits: highlighted, listed under Changes and
  revertable;
- **checks the current settings**, for example:
  - AS3X or SAFE switched on with a zero gain;
  - roll gain above pitch and yaw;
  - gains outside every preset of that type (types with fewer than four
    presets are checked against all presets);
  - uneven or very steep SAFE limits;
  - no gain knob assigned.

  Once a type is chosen, the checks also appear on the AS3X and SAFE pages.

The answers are kept in the browser per model name, not in the file. The
page ends with the usual tuning steps: raise the gain on a knob until the
plane oscillates, then back off.

The data is `src/lib/gyroPresets.json`: 78 setups from Spektrum's AS3X+ and
Smart receiver presets, each kept once even when it appears in several
folders. Rebuild it with `node scripts/preset-stats.mjs <preset folders>`.
Plane type and wingspan come from the file names.

What the presets show:

- Roll has the lowest rate gain in 87% of them; pitch is about 1.6 × roll,
  and yaw about 1.1 × pitch.
- 3D planes get about half the usual gains; trainers get the most.
- Bigger planes get more yaw gain. Wingspan says little about roll or pitch.
- Plane type explains only about 20% of the spread in rate gains, and 35–40%
  for SAFE gains. Each preset was tuned by hand for its plane's servos,
  throws and firmware, so suggestions are a starting point to tune from.
- Some newer presets use half the internal rate-gain scale (prescaler 225 instead
  of 450), but the same plane keeps similar numbers in both. So values are
  compared directly. For files with a larger scale (900), suggestions are
  scaled down to match.

### Saving

Each file keeps its own layout on save: Qt-indented with sorted keys, or
the one-line style of the older files. CRLF line endings, a BOM, lowercase
hex and Windows-1252 text (used in a few presets) are all preserved. A
partial `sectionData` is not completed. An unchanged file saves
byte-identical.

### Test corpus

`npm run verify` passes on 334 files:

- an AR637T+ model;
- Spektrum Programmer's 10 default models;
- Spektrum's public preset archive: AR636, AS3X+, Smart and DXe presets.

Every file except one decodes field by field. The exception is Spektrum's
"Open Stock" default, which has no product code.

For each file it checks that:

- the decode agrees with every decoded copy the file carries;
- an unedited save is byte-identical;
- a single field edit changes exactly one byte, and the file reloads
  consistent.

## Caveats

- Field names and types come from Spektrum's own schema. What the values
  *mean* is not documented by Spektrum. The named values above come from
  the receiver's menus and the presets; everything else is shown as
  numbers. The labels *FM n*, *Roll/Pitch/Yaw* and *Roll/Pitch* are
  inferred from array shapes and field names.
- Load an edited model into the receiver only with props off, and check
  every control surface and stabilization direction before flying.
- Not affiliated with or endorsed by Horizon Hobby / Spektrum.

## Credits and license

The schema parser is a JavaScript port of `spmlinux/schema.py` from
[pefman/REA-Spektrum-PC-Programmer](https://github.com/pefman/REA-Spektrum-PC-Programmer),
which is GPL-3.0. This project is therefore also GPL-3.0 (see `LICENSE`).
