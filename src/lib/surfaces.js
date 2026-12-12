// Works out the airplane's control-surface layout from cpSettings.surfaceSettings
// (one entry per receiver output port): throttleWeight > 0 drives the motor;
// axisWeight [roll, pitch, yaw] says which gyro axes move the surface.
//
// The receiver stores no wing or tail type, only these weights, so the layout
// is read from them:
//   roll only           aileron(s)
//   pitch only          elevator(s)
//   yaw only            rudder(s)
//   roll + pitch        elevons (no separate aileron) or tailerons (with one)
//   pitch + yaw         V-tail
// Which port of a pair is left or right is not stored either; the usual
// Spektrum port order is assumed (as in DSMTools' plane setup defaults).
// Flaps have no gyro axis, so they cannot be seen in the file.

export function surfaceRoles(surfaceSettings) {
  const list = Array.isArray(surfaceSettings) ? surfaceSettings : Object.values(surfaceSettings ?? {})
  return list.map((s, i) => {
    const w = s.axisWeight ?? [0, 0, 0]
    const key = `${w[0] ? 'r' : ''}${w[1] ? 'p' : ''}${w[2] ? 'y' : ''}`
    return { port: i + 1, sourceCh: s.sourceCh, throttle: s.throttleWeight > 0, axes: key, weights: w }
  }).filter((p) => p.throttle || p.axes)
}

export function detectLayout(surfaceSettings) {
  const ports = surfaceRoles(surfaceSettings)
  const by = (key) => ports.filter((p) => !p.throttle && p.axes === key)
  const motor = ports.filter((p) => p.throttle && !p.axes)
  const ail = by('r'), ele = by('p'), rud = by('y'), rp = by('rp'), py = by('py')
  const known = new Set([...motor, ...ail, ...ele, ...rud, ...rp, ...py])
  const odd = ports.filter((p) => !known.has(p))

  // Surfaces to draw: { part, side: 'L' | 'R' | 'both', ports: [n], role }.
  const surfaces = []
  const pair = (list, part, role, rightIsLower) => {
    if (list.length === 1) surfaces.push({ part, side: 'both', port: list[0].port, role })
    else if (list.length >= 2) {
      const [lo, hi] = list
      surfaces.push({ part, side: rightIsLower ? 'R' : 'L', port: lo.port, role })
      surfaces.push({ part, side: rightIsLower ? 'L' : 'R', port: hi.port, role })
    }
  }

  let wing, tail
  if (rp.length && !ail.length) {
    wing = { kind: 'delta', label: 'Delta / elevons' }
    pair(rp, 'elevon', 'mix', false)
  } else {
    wing = ail.length >= 2 ? { kind: 'dual', label: 'Dual ailerons' }
      : ail.length === 1 ? { kind: 'single', label: 'Single aileron' }
        : { kind: 'none', label: 'No ailerons' }
    pair(ail, 'aileron', 'roll', true)
  }

  if (py.length) {
    tail = { kind: 'vtail', label: 'V-tail' }
    pair(py, 'ruddervator', 'mix', false)
  } else if (wing.kind === 'delta') {
    tail = rud.length ? { kind: 'fin', label: 'Rudder only' } : { kind: 'none', label: 'No tail' }
  } else if (rp.length) {
    tail = { kind: 'taileron', label: 'Tailerons' }
    pair(rp, 'elevator', 'mix', true)
  } else {
    const dualEle = ele.length >= 2, dualRud = rud.length >= 2
    tail = dualEle && dualRud ? { kind: 'normal', label: 'Dual elevators, dual rudders' }
      : dualEle ? { kind: 'normal', label: 'Dual elevators' }
        : dualRud ? { kind: 'normal', label: 'Dual rudders' }
          : ele.length || rud.length ? { kind: 'normal', label: 'Normal tail' } : { kind: 'normal', label: 'No tail surfaces' }
    pair(ele, 'elevator', 'pitch', true)
  }
  if (tail.kind !== 'vtail') pair(rud, rud.length >= 2 ? 'twin-rudder' : 'rudder', 'yaw', false)

  return { wing, tail, motor, surfaces, odd, ports }
}

export const ROLE_LABEL = { roll: 'Roll', pitch: 'Pitch', yaw: 'Yaw', mix: 'Mixed' }
export const PART_LABEL = {
  aileron: 'Aileron', elevon: 'Elevon', elevator: 'Elevator', rudder: 'Rudder',
  'twin-rudder': 'Rudder', ruddervator: 'Ruddervator',
}

// Example port assignments for the configurations the editor recognises
// (port order as in DSMTools' plane setup defaults).
const ex = (rows) => rows.map(([t, r, p, y]) => ({ throttleWeight: t, axisWeight: [r, p, y] }))
const T = [100, 0, 0, 0], R = [0, 100, 0, 0], P = [0, 0, 100, 0], Y = [0, 0, 0, 100], O = [0, 0, 0, 0]
const RP = [0, 100, 100, 0], PY = [0, 0, 100, 100]
export const EXAMPLE_LAYOUTS = [
  { name: 'Normal', surfaces: ex([T, R, P, Y]) },
  { name: 'Dual ailerons', surfaces: ex([T, R, P, Y, O, R]) },
  { name: 'Delta / elevons', surfaces: ex([T, RP, RP, Y]) },
  { name: 'V-tail', surfaces: ex([T, R, PY, PY]) },
  { name: 'Tailerons', surfaces: ex([T, R, RP, Y, RP]) },
  { name: 'Dual elevators', surfaces: ex([T, R, P, Y, P]) },
  { name: 'Dual rudders', surfaces: ex([T, R, P, Y, Y]) },
]
