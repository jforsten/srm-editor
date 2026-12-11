// Offline codec check:  node scripts/verify.mjs [--quiet] <file.srm> [more.srm ...]
//  - unedited save returns the file byte-identical (text encoding included)
//  - the serializer alone (no "unchanged" shortcut) reproduces the same JSON
//  - files with a layout: decoded values match the file's own decoded copy
//    (sectionData / data); one field edit changes exactly one byte and
//    survives save/reload
//  - files without a layout: one hex edit changes exactly one byte
//  - rawData files: layout kept, stale "data" copy dropped after an edit
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { decodeSrmBytes, encodeSrmText, loadSrm, saveSrm, sectionBytes } from '../src/lib/srm.js'

const quiet = process.argv.includes('--quiet')
// Arguments may be .srm files or folders (searched for *.srm, not recursive).
const files = process.argv
  .slice(2)
  .filter((a) => a !== '--quiet')
  .flatMap((a) =>
    statSync(a).isDirectory()
      ? readdirSync(a).filter((f) => /\.srm$/i.test(f)).sort().map((f) => join(a, f))
      : [a],
  )
let failed = 0
let exactSerializer = 0
const fails = []
const kinds = {}

const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
const diffOffsets = (a, b) => [...a].map((x, i) => (x !== b[i] ? i : -1)).filter((i) => i >= 0)

// Pick one numeric leaf of a decoded value and return a setter that bumps it.
function firstEditable(value) {
  const stack = [[value, null, null]]
  while (stack.length) {
    const [v, parent, key] = stack.shift()
    if (typeof v === 'number' && parent) return { parent, key, from: v }
    if (v && typeof v === 'object') for (const k of Object.keys(v)) if (!/^rfu/.test(k)) stack.push([v[k], v, k])
  }
  return null
}

for (const path of files) {
  const out = []
  let fileFailed = false
  const check = (ok, msg) => {
    out.push(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
    if (!ok) fileFailed = true
  }
  let model, encoding, bytes
  try {
    bytes = new Uint8Array(readFileSync(path))
    const dec = decodeSrmBytes(bytes)
    encoding = dec.encoding
    model = loadSrm(dec.text)
  } catch (e) {
    console.log(`\n== ${basename(path)}\nFAIL  could not load: ${e.message}`)
    failed++
    fails.push(basename(path))
    continue
  }
  const decoded = model.sections.some((s) => s.block)
  const kind = `${model.legacy ? 'rawData' : 'sections'} ${model.doc.deviceProductCode}/${model.doc.parameterVersion} ${decoded ? 'decoded' : 'hex-only'}`
  kinds[kind] = (kinds[kind] ?? 0) + 1
  if (encoding !== 'utf-8') out.push(`  note: ${encoding} text`)
  for (const w of model.warnings) out.push(`  warning: ${w}`)
  const mismatch = model.warnings.filter((w) => /does not match|disagrees/.test(w))
  check(mismatch.length === 0, 'decoded values agree with the file\'s own decoded copy (where present)')

  check(sameBytes(encodeSrmText(saveSrm(model), encoding), bytes), 'unedited save is byte-identical')
  const regenerated = saveSrm({ ...model, source: undefined })
  check(
    JSON.stringify(JSON.parse(regenerated.replace(/^﻿/, ''))) === JSON.stringify(JSON.parse(model.source.replace(/^﻿/, ''))),
    'serializer reproduces the same JSON',
  )
  if (regenerated === model.source) exactSerializer++

  const s = model.sections.find((x) => x.block) ?? model.sections[0]
  const before = sectionBytes(s)
  if (s.block) {
    const target = firstEditable(s.value)
    target.parent[target.key] = target.from === 0 ? 1 : 0
  } else {
    const edited = new Uint8Array(before)
    edited[0] ^= 0x01
    s.bytes = edited
  }
  const saved = saveSrm(model)
  const re = loadSrm(saved)
  const after = re.sections.find((x) => x.key === s.key).original
  check(diffOffsets(after, before).length === 1, `one edit in section ${s.key} changes exactly one byte after save/reload`)
  check(re.warnings.filter((w) => /does not match|disagrees/.test(w)).length === 0, 'edited file reloads consistent')
  check(model.style.qt === /^﻿?\{\r?\n/.test(saved), `layout kept (${model.style.qt ? 'Qt indented' : 'one line'})`)
  if (model.legacy) check(!('data' in re.doc), model.doc.data ? 'stale "data" copy dropped' : 'no "data" copy')

  if (fileFailed) {
    failed++
    fails.push(basename(path))
  }
  if (!quiet || fileFailed) console.log(`\n== ${basename(path)}\n${out.join('\n')}`)
}

console.log('\nBy format:')
for (const [k, n] of Object.entries(kinds).sort()) console.log(`  ${String(n).padStart(4)}  ${k}`)
console.log(`\n${files.length} files: ${files.length - failed} passed, ${failed} failed; serializer byte-exact on ${exactSerializer}/${files.length}`)
if (fails.length) console.log('failed:', fails.join(', '))
process.exit(failed ? 1 : 0)
