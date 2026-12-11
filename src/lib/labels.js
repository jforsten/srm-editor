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

// In this format, channel/source selectors use 255 for "not assigned".
export function isChannelLike(name) {
  return /(Ch|Channel|Source|ID|Master|Slave)$/.test(name) && !/^[xyz]Source$/.test(name)
}
