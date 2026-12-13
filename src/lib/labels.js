// Display labels. Section and field names come straight from the schema that
// Spektrum Programmer embeds; the titles below only make them easier to scan,
// and the internal name is always shown next to them.

export const SECTION_INFO = {
  receiverSettings: { title: 'Receiver & gyro', group: 'Receiver' },
  servoFailSafeMode: { title: 'Failsafe mode per port', group: 'Receiver' },
  servoFramerate: { title: 'Servo frame rate', group: 'Receiver' },
  portMapping: { title: 'Port mapping', group: 'Receiver' },
  cpSettings: { title: 'Model setup', group: 'Model', note: 'Surfaces, dual rates, expo, flight modes, mixes.' },
  generalStabilitySettings: { title: 'Stability (general)', group: 'Stability' },
  as3xSettings: { title: 'AS3X rate gains', group: 'Stability' },
  as6xSettings: { title: 'SAFE attitude', group: 'Stability', note: 'Attitude gains, bank/pitch envelopes, throttle-to-pitch.' },
  safeFailsafeSettings: { title: 'SAFE failsafe', group: 'Stability' },
  panicSettings: { title: 'Panic recovery', group: 'Stability' },
  handLaunchAssistSettings: { title: 'Hand launch assist', group: 'Stability' },
  nosewheelSettings: { title: 'Nosewheel steering', group: 'Stability' },
  txConfig: {
    title: 'Transmitter config',
    group: 'Other',
    note: 'No named fields in the schema (all reserved). Spektrum\'s presets keep text such as the product number here; see the raw bytes.',
  },
  // parameterVersion 0x04 only
  identification: { title: 'Identification', group: 'Model', note: 'BNF SKU and product name, stored as text.' },
  orientation: { title: 'Receiver orientation', group: 'Receiver' },
}

// Pages for single-blob layouts, keyed by layout and then by member path
// ("general" = the plain values of a block that is split into pages).
export const BLOB_INFO = {
  // AR636-family receivers (0xD9 / 0xDB)
  d9: {
    system: { title: 'System & channels', group: 'Receiver', note: 'Channel-to-slot map, orientation, flight mode switches.' },
    axis: { title: 'Rates & expo', group: 'Model', note: 'Per axis: stick gain, dual rates, expo, heading hold delay.' },
    surface: { title: 'Surfaces', group: 'Model' },
    mixes: {
      title: 'Mixes',
      group: 'Model',
      note: 'The mixMaster byte also holds a "trim enabled" flag whose bit position is not known (it is 0 in all of Spektrum\'s presets).',
    },
    differential: { title: 'Differential', group: 'Model' },
    model: { title: 'Model extras', group: 'Model', note: 'Autopilot gains, trims, and helicopter/tail settings.' },
    autopilot: { title: 'SAFE & autopilot', group: 'Stability', note: 'Attitude envelopes, throttle-to-pitch, panic, PID gains, failsafe.' },
    legacy: { title: 'Rate & heading gains', group: 'Stability' },
    servo: { title: 'Servo outputs', group: 'Receiver', note: 'Surface-to-servo map, failsafe, frame rate, phase.' },
  },
  // DXe transmitter (0xEF)
  ef: {
    'model.general': { title: 'Model', group: 'Model', note: 'Bind type, model number, frame rate, channel phasing.' },
    'model.cp.general': { title: 'Model type & trims', group: 'Model', note: 'Aircraft type and sub-types, trim mode, trim and flight-mode inputs.' },
    'model.cp.flightMode': { title: 'Flight modes', group: 'Inputs' },
    'model.cp.trainer': { title: 'Trainer', group: 'Inputs' },
    'model.cp.analog': { title: 'Analog inputs', group: 'Inputs', note: 'Positions per analog input (sticks, knobs).' },
    'model.cp.digital': { title: 'Digital inputs', group: 'Inputs', note: 'Positions per digital input (switches).' },
    'model.cp.trim': { title: 'Trims', group: 'Inputs' },
    'model.cp.servo': { title: 'Servos', group: 'Outputs', note: 'Per channel: source, travel, sub-trim, reverse, speed, limits.' },
    'model.cp.drExpo': { title: 'Dual rates & expo', group: 'Outputs' },
    'model.cp.thrCut': { title: 'Throttle cut', group: 'Outputs' },
    'model.cp.thrCurve': { title: 'Throttle curve', group: 'Outputs' },
    'model.cp.pitCurve': { title: 'Pitch curve', group: 'Outputs' },
    'model.cp.acro': { title: 'Differential', group: 'Outputs' },
  },
}

export const GROUP_ORDER = ['Model', 'Stability', 'Receiver', 'Inputs', 'Outputs', 'Other']

export function sectionTitle(name) {
  return SECTION_INFO[name]?.title ?? name
}

// camelCase -> "Camel case", keeping known acronyms readable.
export function humanize(name) {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(' ')
  const fixed = words.map((w, i) => {
    const lw = w.toLowerCase()
    if (/^(as3x|as6x)$/.test(lw)) return lw.toUpperCase()
    if (lw === 'hz') return 'Hz'
    if (lw === 'id') return 'ID'
    if (lw === 'fc') return 'FC'
    if (/^(kp|ki|kd)$/.test(lw)) return lw
    if (/^(rfu\d*)$/.test(lw)) return lw
    return i === 0 ? lw[0].toUpperCase() + lw.slice(1) : lw
  })
  return fixed.join(' ')
}

const AXES3 = ['Roll', 'Pitch', 'Yaw']
const AXES2 = ['Roll', 'Pitch']

// Labels for one dimension of an array.
//   name   field name, dims  all dims of the field, i  which dim
export function dimLabels(name, dims, i) {
  const n = dims[i]
  const prev = dims[i - 1]
  // [10] is per flight mode wherever it appears in these sections.
  if (n === 10 && !/advancedGainChannel/.test(name)) return range(n, (k) => `FM ${k + 1}`)
  if (n === 3 && (prev === 10 || /axis/i.test(name))) return AXES3
  if (n === 2 && (prev === 10 || /envelope|angles|trim/i.test(name))) return AXES2
  if (name === 'mixes') return range(n, (k) => `Mix ${k + 1}`)
  if (name === 'points') return range(n, (k) => `Pt ${k + 1}`)
  if (n === 32) return range(n, (k) => `${k + 1}`)
  return range(n, (k) => `${k + 1}`)
}

function range(n, f) {
  return Array.from({ length: n }, (_, k) => f(k))
}

// Byte arrays that hold text (v0x04 identification block).
export function isTextField(field) {
  return field.type === 'u8' && field.dims.length === 1 && /(Sku|Name)$/.test(field.name)
}

// Flags/bit fields read better in hex.
export function showsHex(name) {
  return /(Flags|Bits)$/.test(name)
}

// ---------------------------------------------------------------------------
// Value names for the receiver formats (parameterVersion 0x04 / 0x05).
//
// The schema gives only field names. These meanings come from the receiver's
// own forward-programming menus (as documented by the DSMTools project for
// EdgeTX), checked against 132 receiver test files (83 v0x05, 49 v0x04).
// Only facts are used from there; no code or text is copied.
//
// Paths are "<block>.<member>…" without array indices. Single-blob layouts
// (AR636, DXe) get a "<layout>:" prefix and never match these rules.

const CH_ROLE = ['Thr', 'Ail', 'Ele', 'Rud', 'Gear', 'Aux1', 'Aux2', 'Aux3', 'Aux4', 'Aux5', 'Aux6', 'Aux7']

// Channel bytes count from 0 (0 = Ch1 throttle); 255 means not assigned.
export const CHANNEL_OPTIONS = [
  { value: 255, label: 'Off' },
  ...Array.from({ length: 20 }, (_, i) => ({ value: i, label: `Ch${i + 1}${CH_ROLE[i] ? ' ' + CH_ROLE[i] : ''}` })),
]

export function channelName(v) {
  return CHANNEL_OPTIONS.find((o) => o.value === v)?.label ?? `#${v}`
}

const fmOptions = (zeroLabel) => [
  { value: 0, label: zeroLabel },
  ...Array.from({ length: 10 }, (_, i) => ({ value: i + 1, label: `FM${i + 1}` })),
]
const offOn = [
  { value: 0, label: 'Off' },
  { value: 1, label: 'On' },
]

const ENUM_RULES = [
  {
    test: /(^|\.)(flightModeCh|panicSource|sourceCh|gainChannel|gainChannelSafe|mixMaster|mixSlave|mixRateChannel|nosewheelChannel|gearChannel)$/,
    options: CHANNEL_OPTIONS,
  },
  {
    test: /\.maxFlightModes$/,
    options: Array.from({ length: 10 }, (_, i) => ({
      value: i,
      label: i === 0 ? 'FM1 only' : `FM1–FM${i + 1} (${i + 1} modes)`,
    })),
    note: 'Enabled flight modes: the number of the last enabled mode, counted from 0.',
  },
  { test: /\.panicFlightMode$/, options: fmOptions('Off') },
  {
    test: /\.handLaunchAssistFlightMode$/,
    options: fmOptions('Off'),
    note: 'Inferred: presets with hand launch use 1, and only their FM1 has the hand-launch flag.',
  },
  {
    test: /advancedGainChannel\.mode$/,
    options: [
      { value: 0, label: 'AS3X' },
      { value: 1, label: 'SAFE' },
    ],
  },
  {
    test: /advancedGainChannel\.axis$/,
    options: ['Roll', 'Pitch', 'Yaw', 'All'].map((label, value) => ({ value, label })),
  },
  { test: /\.(panicDelay|stabilityEnabled|safeEnabled|bindPlugSafeToggle)$/, options: offOn },
  {
    test: /\.is(Rate|Attitude)GainAdjustable$/,
    options: [
      { value: 0, label: 'Fixed' },
      { value: 1, label: 'Adjustable' },
    ],
    note: 'Fixed, or adjustable in flight with a gain channel.',
  },
  {
    // Confirmed on a real AR637T+: ports 1–4 set to 11 ms stored 2, ports 5–6
    // at 22 ms stored 1. The receiver menu also offers 5.5 ms; its stored
    // code is unknown (no test file uses it).
    test: /^servoFramerate\.servoFramerate$/,
    options: [
      { value: 1, label: '22 ms' },
      { value: 2, label: '11 ms' },
    ],
    note: '11 ms needs digital servos; 22 ms works with any servo.',
  },
]

// { options: [{value, label}], note? } for fields with named values, else null.
export function fieldEnum(path) {
  if (!path || path.includes(':')) return null
  return ENUM_RULES.find((r) => r.test.test(path)) ?? null
}

// Notes for fields whose values are not known well enough to name.
const FIELD_NOTES = [
  {
    test: /^cpSettings\.modelType$/,
    note: 'Not the wing or tail type: 0 in all of Spektrum\'s receiver files, whatever the layout. The layout (Wing type / Tail type) is read from the surface table; see the picture above.',
  },
]
export function fieldNote(path) {
  if (!path || path.includes(':')) return null
  return FIELD_NOTES.find((r) => r.test.test(path))?.note ?? null
}

// Per-flight-mode feature flags (generalStabilitySettings.stabilityFeatures).
// The bits follow the order of the receiver's F-Mode Setup menu.
export const FEATURE_FLAGS = [
  { bit: 0x01, key: 'as3x', label: 'AS3X' },
  { bit: 0x08, key: 'panic', label: 'Panic' },
  { bit: 0x10, key: 'highThr', label: 'High thr→pitch', note: 'Which of 0x10/0x20 is high and which low is inferred from the menu order.' },
  { bit: 0x20, key: 'lowThr', label: 'Low thr→pitch', note: 'Which of 0x10/0x20 is high and which low is inferred from the menu order.' },
  { bit: 0x40, key: 'hla', label: 'Hand launch', note: 'Inferred: set only in presets that enable hand-launch assist.' },
]
export const SAFE_MODE_MASK = 0x06
export const SAFE_MODES = [
  { value: 0x00, label: 'Off' },
  { value: 0x02, label: 'Self-level' },
  { value: 0x04, label: 'Envelope' },
]
export const KNOWN_FEATURE_BITS = 0x7f

export function isFeatureFlags(path) {
  return !!path && !path.includes(':') && /^generalStabilitySettings\.stabilityFeatures$/.test(path)
}

// Receiver mounting (orientation block). xSource / ySource / zSource each pick
// the sensor axis that reads the aircraft's X (forward), Y (right) and Z (down)
// axis: 0 +X, 1 −X, 2 +Y, 3 −Y, 4 +Z, 5 −Z. Position names and order follow the
// receiver's Orientation menu (Pos 1–24); Pos 1 (label up, pins back) is the
// identity 0/2/4. Confirmed on a real AR637T+ mounted label up, pins forward
// (1/3/4 = Pos 5); every value in the test files is one of these positions.
// Mirroring left and right gives the same results for all checked files, so
// positions with "left" or "right" in them are not confirmed.
const DIR = { front: [1, 0, 0], back: [-1, 0, 0], right: [0, 1, 0], left: [0, -1, 0], down: [0, 0, 1], up: [0, 0, -1] }
const ORIENT_NAMES = [
  ['up', 'back'], ['left', 'back'], ['down', 'back'], ['right', 'back'],
  ['up', 'front'], ['left', 'front'], ['down', 'front'], ['right', 'front'],
  ['up', 'left'], ['back', 'left'], ['down', 'left'], ['front', 'left'],
  ['up', 'right'], ['back', 'right'], ['down', 'right'], ['front', 'right'],
  ['back', 'down'], ['left', 'down'], ['front', 'down'], ['right', 'down'],
  ['back', 'up'], ['left', 'up'], ['front', 'up'], ['right', 'up'],
]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
function orientSources(label, pins) {
  const L = DIR[label], P = DIR[pins]
  // Where the sensor's X, Y, Z axes point in aircraft axes (pins along −X, label along −Z).
  const axes = [P.map((v) => -v), cross(L, P), L.map((v) => -v)]
  return [0, 1, 2].map((a) => {
    const s = axes.findIndex((v) => v[a] !== 0)
    return s * 2 + (axes[s][a] < 0 ? 1 : 0)
  })
}
export const ORIENTATIONS = ORIENT_NAMES.map(([label, pins], i) => {
  const [x, y, z] = orientSources(label, pins)
  const sideways = [label, pins].some((d) => d === 'left' || d === 'right')
  return { pos: i + 1, label: `Pos ${i + 1}: label ${label}, pins ${pins}`, x, y, z, unconfirmed: sideways }
})
export function findOrientation(v) {
  return v ? ORIENTATIONS.find((o) => o.x === v.xSource && o.y === v.ySource && o.z === v.zSource) ?? null : null
}
// The Model setup page (cpSettings), which gets the surface-layout picture.
export function isModelSetup(path) {
  return path === 'cpSettings'
}

export function isOrientation(path) {
  return !!path && !path.includes(':') && /^(receiverSettings\.)?orientation$/.test(path)
}

// In this format, channel/source selectors use 255 for "not assigned".
export function isChannelLike(name) {
  return /(Ch|Channel|Source|ID|Master|Slave)$/.test(name) && !/^[xyz]Source$/.test(name)
}
