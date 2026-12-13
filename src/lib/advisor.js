// Gyro advisor: starting values and sanity checks for AS3X rate gains and SAFE
// attitude settings, based on Spektrum's factory presets (gyroPresets.json,
// built by scripts/preset-stats.mjs).
//
// The presets are hand-tuned for each plane's stock servos, throws and
// firmware, so everything here is a starting point to tune from, not a
// "correct" value. Plane type explains only part of the spread between presets
// (about 20% for rate gains, 35-40% for SAFE gains); wingspan mainly predicts
// yaw gain.
import PRESETS from './gyroPresets.json' with { type: 'json' }

export { PRESETS }

export const TYPES = [
  { id: 'trainer', label: 'Trainer', noun: 'trainer' },
  { id: 'sport', label: 'Sport / civil', noun: 'sport or civil plane' },
  { id: 'stol', label: 'STOL / cub', noun: 'STOL or cub' },
  { id: 'warbird', label: 'Warbird / scale', noun: 'warbird or scale plane' },
  { id: 'jet', label: 'EDF jet', noun: 'EDF jet' },
  { id: 'aerobatic', label: '3D / aerobatic', noun: '3D or aerobatic plane' },
  { id: 'glider', label: 'Glider / motor glider', noun: 'glider' },
  { id: 'wing', label: 'Flying wing', noun: 'flying wing' },
]
export const TYPE_LABEL = Object.fromEntries(TYPES.map((t) => [t.id, t.label]))
export const TYPE_NOUN = Object.fromEntries(TYPES.map((t) => [t.id, t.noun]))

// Types with fewer presets than this are checked against all presets.
const MIN_FOR_RANGE = 4
export const AXES = ['Roll', 'Pitch', 'Yaw']

export const DEFAULT_PROFILE = { type: '', span: null, speed: 'medium', throws: 'normal', servos: 'digital', beginner: false }

// Flight-mode feature bits (generalStabilitySettings.stabilityFeatures).
const AS3X = 0x01
const SAFE = 0x02 | 0x04 // self-level or envelope: both use the attitude gains

// ------------------------------------------------------------- reading a file

// The gyro settings of an open file, or null if it has none the advisor knows
// (AR636-family and transmitter files).
export function readSetup(blocks) {
  const gs = blocks.generalStabilitySettings, a3 = blocks.as3xSettings, a6 = blocks.as6xSettings, cp = blocks.cpSettings
  if (!gs || !a3 || !a6 || !cp) return null
  const v5 = Array.isArray(gs.stabilityFeatures[0])
  const count = Math.min(10, (cp.maxFlightModes ?? 0) + 1)
  const modes = []
  for (let fm = 0; fm < count; fm++) {
    const feat = v5 ? gs.stabilityFeatures[0][fm] : gs.stabilityFeatures[fm]
    modes.push({
      fm,
      feat,
      as3x: !!(feat & AS3X),
      safe: !!(feat & SAFE),
      rate: [0, 1, 2].map((ax) => a3.rateGains[fm][ax].kp),
      att: [0, 1].map((ax) => a6.attitudeGains[fm][ax].kp),
      env: [a6.envelopeRightUp[fm][0], a6.envelopeRightUp[fm][1], a6.envelopeLeftDown[fm][0], a6.envelopeLeftDown[fm][1]],
    })
  }
  const adv = cp.advancedGainChannel ?? []
  const gainKnob = adv.some((g) => g.sourceCh !== 255) || (cp.gainChannel ?? []).some((c) => c !== 255)
  return { v5, modes, prescaler: a3.pidPrescaler?.kp ?? 450, gainKnob }
}

// --------------------------------------------------------------- statistics

function quantile(list, p) {
  const a = list.filter((x) => x != null).sort((x, y) => x - y)
  if (!a.length) return null
  const i = (a.length - 1) * p, lo = Math.floor(i)
  return a[lo] + (a[Math.ceil(i)] - a[lo]) * (i - lo)
}
const median = (list) => quantile(list, 0.5)

// Lowest and highest factory value per type, for the checks.
export function typeRange(type) {
  const list = type ? PRESETS.filter((p) => p.type === type) : PRESETS
  const col = (get) => {
    const v = list.flatMap(get).filter((x) => x != null)
    return v.length ? { min: Math.min(...v), max: Math.max(...v), median: median(v) } : null
  }
  return {
    count: list.length,
    rate: [0, 1, 2].map((ax) => col((p) => [p.rate[ax], p.rateAs3x?.[ax]])),
    att: [0, 1].map((ax) => col((p) => p.att?.[ax])),
    env: [0, 1, 2, 3].map((i) => col((p) => p.env?.[i])),
  }
}

// ------------------------------------------------------------ similar planes

// The factory presets closest to the described plane: same type first, then
// wingspan (25% apart costs as much as an unknown span), then firmware.
export function similarPresets(profile, prescaler = 450, count = 5) {
  if (!profile.type) return []
  const scored = PRESETS.map((p) => {
    let score = p.type === profile.type ? 0 : 3
    if (profile.span && p.span) score += Math.abs(Math.log(p.span / profile.span)) / Math.log(1.25)
    else score += 0.7
    if (p.prescaler !== prescaler) score += 0.3
    return { preset: p, score }
  })
  return scored.sort((a, b) => a.score - b.score).slice(0, count)
}

// ---------------------------------------------------------------- suggestion

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

// Suggested starting values: the median of the similar presets, adjusted for
// what the presets cannot know. Returns null without a plane type.
export function suggest(profile, prescaler = 450) {
  const near = similarPresets(profile, prescaler)
  if (!near.length) return null
  const ps = near.map((n) => n.preset)
  const reasons = []
  let rateScale = 1, attScale = 1
  if (profile.throws === '3d' && profile.type !== 'aerobatic') {
    rateScale *= 0.6
    attScale *= 0.6
    reasons.push('3D throws: gains about 40% lower, as in the 3D presets')
  }
  if (profile.speed === 'fast') {
    rateScale *= 0.85
    reasons.push('fast plane: rate gains 15% lower (surfaces bite harder at speed)')
  } else if (profile.speed === 'slow') {
    rateScale *= 1.1
    reasons.push('slow plane: rate gains 10% higher')
  }
  if (profile.servos === 'analog') {
    rateScale *= 0.8
    reasons.push('analog servos: rate gains 20% lower (slower servos oscillate sooner)')
  }
  if (prescaler > 450) {
    rateScale *= 450 / prescaler
    reasons.push(`this firmware scales rate gains ${prescaler / 450}× stronger than most presets: scaled down to match`)
  }
  const rate = [0, 1, 2].map((ax) => Math.round(clamp(median(ps.map((p) => p.rate[ax])) * rateScale, 0, 100)))
  const rateAs3x = [0, 1, 2].map((ax) => Math.round(clamp(median(ps.map((p) => (p.rateAs3x ?? p.rate)[ax])) * rateScale, 0, 100)))
  const att = [0, 1].map((ax) => Math.round(clamp(median(ps.map((p) => p.att?.[ax])) * attScale, 0, 100)))
  // One bank limit for both sides: presets are nearly always symmetric.
  const bank = Math.round(median(ps.flatMap((p) => (p.env ? [p.env[0], p.env[2]] : []))))
  let env = [bank, Math.round(median(ps.map((p) => p.env?.[1]))), bank, Math.round(median(ps.map((p) => p.env?.[3])))]
  if (profile.beginner) {
    const cap = [60, 40, 60, 30]
    env = env.map((v, i) => Math.min(v, cap[i]))
    reasons.push('beginner: SAFE limits capped at 60° bank, 40° climb, 30° dive, like the trainer presets')
  }
  return { near, rate, rateAs3x, att, env, reasons }
}

// The changes applying a suggestion would make to a file, per flight mode:
// rate gains where AS3X is on (the SAFE modes get the SAFE-mode values), and
// attitude gains and limits where SAFE is on.
export function plannedChanges(setup, s) {
  const out = []
  if (!setup || !s) return out
  for (const m of setup.modes) {
    if (m.as3x) {
      const want = m.safe ? s.rate : s.rateAs3x
      want.forEach((v, ax) => out.push({ fm: m.fm, area: 'rate', index: ax, label: `${AXES[ax]} rate gain`, from: m.rate[ax], to: v }))
    }
    if (m.safe) {
      s.att.forEach((v, ax) => out.push({ fm: m.fm, area: 'att', index: ax, label: `${AXES[ax]} SAFE gain`, from: m.att[ax], to: v }))
      const names = ['Bank right', 'Climb', 'Bank left', 'Dive']
      s.env.forEach((v, i) => out.push({ fm: m.fm, area: 'env', index: i, label: `${names[i]} limit`, from: m.env[i], to: v }))
    }
  }
  return out
}

// Write planned changes into the file's decoded blocks.
export function applyChange(blocks, c) {
  const a3 = blocks.as3xSettings, a6 = blocks.as6xSettings
  if (c.area === 'rate') a3.rateGains[c.fm][c.index].kp = c.to
  else if (c.area === 'att') a6.attitudeGains[c.fm][c.index].kp = c.to
  else if (c.area === 'env') {
    const [list, i] = c.index === 0 ? ['envelopeRightUp', 0] : c.index === 1 ? ['envelopeRightUp', 1] : c.index === 2 ? ['envelopeLeftDown', 0] : ['envelopeLeftDown', 1]
    a6[list][c.fm][i] = c.to
  }
}

// -------------------------------------------------------------------- checks

// Things worth a second look in the current settings. Each note has a level
// ('warn' or 'info'), an area ('rate', 'att', 'env' or 'mode') for the page it
// belongs on, and text. Checks against factory ranges need a plane type. The
// same finding in several flight modes is reported once, naming the modes.
export function checkSetup(setup, profile = DEFAULT_PROFILE) {
  if (!setup) return []
  const found = new Map() // text with {fm} placeholder → note with list of modes
  const add = (level, area, fm, text) => {
    const key = `${level}|${area}|${text}`
    if (!found.has(key)) found.set(key, { level, area, text, fms: [] })
    if (fm != null) found.get(key).fms.push(fm)
  }
  let range = null, group = ''
  if (profile.type) {
    range = typeRange(profile.type)
    group = `${TYPE_NOUN[profile.type]} preset`
    if (range.count < MIN_FOR_RANGE) {
      range = typeRange(null)
      group = 'factory preset'
    }
  }
  for (const m of setup.modes) {
    if (m.as3x && m.rate.every((g) => g === 0)) {
      add('warn', 'rate', m.fm, '{fm}: AS3X is on but every rate gain is 0, so AS3X does nothing there.')
    }
    if (m.safe && (m.att[0] === 0 || m.att[1] === 0)) {
      add('warn', 'att', m.fm, `{fm}: SAFE is on but the ${m.att[0] === 0 ? 'roll' : 'pitch'} SAFE gain is 0, so it will not level that axis.`)
    }
    if (m.as3x && profile.type && profile.type !== 'wing' && m.rate[0] > m.rate[1] && m.rate[0] > m.rate[2]) {
      add('info', 'rate', m.fm, '{fm}: roll has the highest rate gain. In 87% of factory presets roll has the lowest (pitch is about 1.6× roll).')
    }
    if (range && m.as3x) {
      m.rate.forEach((g, ax) => {
        const r = range.rate[ax]
        if (!r || g === 0) return
        const axis = AXES[ax].toLowerCase()
        if (g > r.max * 1.1) add('warn', 'rate', m.fm, `{fm}: ${axis} rate gain ${g} is above every ${group} (highest ${r.max}). Watch for oscillation at speed.`)
        else if (g < r.min * 0.8) add('info', 'rate', m.fm, `{fm}: ${axis} rate gain ${g} is below every ${group} (lowest ${r.min}); AS3X will do little on that axis.`)
      })
    }
    if (range && m.safe) {
      m.att.forEach((g, ax) => {
        const r = range.att[ax]
        if (!r || g === 0) return
        const axis = AXES[ax].toLowerCase()
        if (g > r.max * 1.1) add('warn', 'att', m.fm, `{fm}: ${axis} SAFE gain ${g} is above every ${group} (highest ${r.max}). Watch for wobble while self-levelling.`)
        else if (g < r.min * 0.8) add('info', 'att', m.fm, `{fm}: ${axis} SAFE gain ${g} is below every ${group} (lowest ${r.min}); levelling will be slow.`)
      })
    }
    if (m.safe) {
      const [right, up, left, down] = m.env
      if (profile.beginner && Math.max(right, left) > 65) {
        add('info', 'env', m.fm, `{fm}: bank limit ${Math.max(right, left)}° is wide for a beginner; the trainer presets use 58–68°.`)
      }
      if (Math.abs(right - left) > 10) add('info', 'env', m.fm, `{fm}: bank limits differ left (${left}°) and right (${right}°).`)
      if (range?.env[3] && down > range.env[3].max + 10) {
        add('info', 'env', m.fm, `{fm}: dive limit ${down}° is steeper than any ${group} (up to ${range.env[3].max}°).`)
      }
      if (up === 0 || down === 0 || right === 0 || left === 0) add('warn', 'env', m.fm, '{fm}: a SAFE limit is 0°, which blocks that direction completely.')
    }
  }
  if (setup.modes.some((m) => m.as3x) && !setup.gainKnob) {
    add('info', 'mode', null, 'No gain knob or switch is assigned, so gains can only be changed on the ground. A knob makes tuning much quicker (Model setup → advanced gain channel).')
  }
  return [...found.values()].map(({ fms, text, ...n }) => ({
    ...n,
    fms,
    text: text.replace('{fm}', fms.length > 1 ? `FM${fms.map((f) => f + 1).join(', FM')}` : `FM${fms[0] + 1}`),
  }))
}
