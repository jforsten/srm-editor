// Builds src/lib/gyroPresets.json, the factory gyro settings the Gyro advisor
// compares against, from Spektrum's AS3X+/SAFE receiver preset files.
//
//   node scripts/preset-stats.mjs <folder-or-file>...
//
// Only parameter version 0x04/0x05 files (AR637T family) are used. A preset
// that appears in several folders (the same setup converted between file
// versions) is kept once. Plane type and wingspan come from the file name.
import fs from 'node:fs'
import path from 'node:path'
import { decodeSrmBytes, loadSrm } from '../src/lib/srm.js'

const OUT = new URL('../src/lib/gyroPresets.json', import.meta.url)

// Plane type from the product name; first match wins.
const TYPES = [
  [/apprentice|aeroscout/i, 'trainer'],
  [/opterra/i, 'wing'],
  [/radian|conscendo/i, 'glider'],
  [/edf|viper|habu|f-16|f-15|a-10|a320/i, 'jet'],
  [/extra|eratix|4-site|ultimate|pitts|sukhoi|slick|decathlon/i, 'aerobatic'],
  [/timber|cub|draco|maule|air tractor|twin otter/i, 'stol'],
  [/p-51|p-47|fw 190|t-28|corsair|spitfire|at-6|texan|f4f|pt-?19|pt-17|yak|s\.e\.5a|gee bee|d18|beech/i, 'warbird'],
  [/ultra stick|valiant|sportix|cherokee|cessna|cirrus|commander|pc-21|rv-7|electrostreak|v900|v1200|ec-1500/i, 'sport'],
]

function cleanName(file) {
  return path.basename(file, path.extname(file))
    .split(' __ ').pop()
    .replace(/---.*$/, '')
    .replace(/\(Includes STF\).*$/i, '')
    .replace(/\s+(BNF|RTF|PNP|w_|with (Smart|AS3X)|bound in|\d{1,2}-\d{1,2}-\d{4}).*$/i, '')
    .replace(/(\d)_(\d)m\b/, '$1.$2m')
    .replace(/\s+/g, ' ')
    .trim()
}

function span(name) {
  let m = name.match(/(\d+(?:[._]\d+)?)\s*m\b/i)
  if (m) return +m[1].replace('_', '.')
  m = name.match(/(\d{3,4})\s*mm(?!\s*EDF)/i)
  if (m) return +m[1] / 1000
  m = name.match(/(\d\d)[”"]/)
  return m ? Math.round(+m[1] * 25.4) / 1000 : null
}

const files = process.argv.slice(2).flatMap(function walk(p) {
  return fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap((e) => walk(path.join(p, e))) : [p]
}).filter((f) => f.toLowerCase().endsWith('.srm'))
if (!files.length) {
  console.error('usage: node scripts/preset-stats.mjs <folder-or-file>...')
  process.exit(1)
}

const out = []
const seen = new Set()
for (const f of files.sort()) {
  let m
  try {
    m = loadSrm(decodeSrmBytes(new Uint8Array(fs.readFileSync(f))).text)
  } catch {
    continue
  }
  const S = Object.fromEntries(m.sections.filter((s) => s.block && s.value).map((s) => [s.block.name, s.value]))
  const a3 = S.as3xSettings, a6 = S.as6xSettings, gs = S.generalStabilitySettings, cp = S.cpSettings
  if (!a3 || !a6 || !gs || !cp) continue
  const v5 = !!S.panicSettings
  const modes = Array.from({ length: (cp.maxFlightModes ?? 0) + 1 }, (_, i) => i)
  const feat = (fm) => (v5 ? gs.stabilityFeatures[0][fm] : gs.stabilityFeatures[fm])
  const rate = (fm) => [0, 1, 2].map((ax) => a3.rateGains[fm][ax].kp)
  const safeFm = modes.find((fm) => feat(fm) & 1 && feat(fm) & 6)
  const as3xFm = modes.find((fm) => feat(fm) & 1 && !(feat(fm) & 6))
  const main = safeFm ?? as3xFm
  if (main == null) continue
  const name = cleanName(f)
  const base = path.basename(f)
  const type = TYPES.find(([re]) => re.test(name))?.[1]
  if (!type) {
    console.warn('no type, skipped:', name)
    continue
  }
  const entry = {
    name,
    type,
    span: span(name) ?? span(base.split(' __ ').pop()),
    fan: +(name.match(/(\d\d)\s*mm EDF/i)?.[1] ?? 0) || null,
    prescaler: a3.pidPrescaler.kp,
    rate: rate(main),
    rateAs3x: as3xFm != null && safeFm != null ? rate(as3xFm) : null,
    att: safeFm != null ? [0, 1].map((ax) => a6.attitudeGains[safeFm][ax].kp) : null,
    // [roll right, pitch up, roll left, pitch down], degrees
    env: safeFm != null
      ? [a6.envelopeRightUp[safeFm][0], a6.envelopeRightUp[safeFm][1], a6.envelopeLeftDown[safeFm][0], a6.envelopeLeftDown[safeFm][1]]
      : null,
  }
  const key = JSON.stringify([name.toLowerCase(), entry.rate, entry.att, entry.env])
  if (seen.has(key)) continue
  seen.add(key)
  out.push(entry)
}
out.sort((a, b) => a.type.localeCompare(b.type) || (a.span ?? 0) - (b.span ?? 0) || a.name.localeCompare(b.name))
fs.writeFileSync(OUT, '[\n' + out.map((e) => '  ' + JSON.stringify(e)).join(',\n') + '\n]\n')
console.log(`${out.length} presets → ${path.relative(process.cwd(), OUT.pathname.replace(/^\/(\w:)/, '$1'))}`)
const byType = {}
for (const e of out) byType[e.type] = (byType[e.type] ?? 0) + 1
console.log(byType)
