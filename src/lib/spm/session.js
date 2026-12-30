// High-level receiver operations for the web app: read a receiver into .srm
// text, and work out / perform a write of an open model.
import { buildSrm, versionForSections } from '../srm.js'
import { SpmReceiver, hex, sectionCrc } from './protocol.js'

// Claim the cable and power the receiver. If any step fails, power off and
// release the cable again before throwing: a half-open connection would keep
// the cable claimed (spm-helper then refuses the next Connect as "in use")
// and could leave the receiver powered.
export async function openReceiver(transport, opts = {}) {
  const rx = new SpmReceiver(transport, opts)
  try {
    if (transport.connect) await transport.connect() // spm-helper's WebSocket
    await rx.openCable()
    opts.onStep?.('Powering the receiver…')
    await rx.powerOn()
    return rx
  } catch (e) {
    try { await rx.close() } catch { /* already gone */ }
    throw e
  }
}

// identify (0x01) reply, 11 bytes. Byte 4 is the deviceProductCode (0x83 on
// an AR637T+, which matches the .srm files). The other bytes are not decoded yet.
export function parseIdentify(p) {
  return { productCode: p[4], raw: hex(p) }
}

export async function readReceiver(rx, onProgress) {
  const ident = parseIdentify(await rx.identify())
  const { guid } = await rx.guid()
  const table = await rx.sections()
  const total = table.reduce((s, x) => s + x.size, 0)
  let done = 0
  const sections = []
  for (const s of table) {
    const before = done
    sections[s.index] = await rx.readSection(s.index, s.size, (n) => onProgress?.(before + n, total))
    done += s.size
  }
  const parameterVersion = versionForSections(table.map((s) => s.size))
  return { ...ident, guid, table, sections, parameterVersion }
}

export function srmFromRead(read, name) {
  if (read.parameterVersion == null) {
    throw new Error(`No known schema matches this receiver's ${read.table.length} sections; cannot build a .srm`)
  }
  return buildSrm({
    deviceProductCode: read.productCode,
    parameterVersion: read.parameterVersion,
    serialNumber: read.guid,
    name: name ?? `Receiver ${read.guid.slice(0, 8)}`,
    sections: read.sections,
  })
}

// Compare an open model with what is on the receiver.
// modelSections: [{ key, bytes }] (current bytes of the open file)
export function planWrite(model, read) {
  const problems = []
  const pv = parseInt(model.parameterVersion, 16)
  const pc = parseInt(model.deviceProductCode, 16)
  if (pc !== read.productCode) {
    problems.push(`The file is for product 0x${pc.toString(16)}, the receiver is 0x${read.productCode.toString(16)}.`)
  }
  if (pv !== read.parameterVersion) {
    problems.push(`The file has parameter version 0x${pv.toString(16)}, the receiver's layout is ${read.parameterVersion == null ? 'unknown' : '0x' + read.parameterVersion.toString(16)}.`)
  }
  const changes = []
  for (const t of read.table) {
    const ms = model.sections.find((s) => Number(s.key) === t.index)
    if (!ms) { problems.push(`The file has no section ${t.index}.`); continue }
    if (ms.bytes.length !== t.size) {
      problems.push(`Section ${t.index} is ${ms.bytes.length} bytes in the file but ${t.size} on the receiver.`)
      continue
    }
    const cur = read.sections[t.index]
    let n = 0
    for (let i = 0; i < t.size; i++) if (cur[i] !== ms.bytes[i]) n++
    if (n) changes.push({ index: t.index, name: ms.name, bytes: ms.bytes, differing: n })
  }
  for (const s of model.sections) {
    if (!read.table.some((t) => t.index === Number(s.key))) problems.push(`The receiver has no section ${s.key}.`)
  }
  return { problems, changes }
}

// Write the planned sections, save, then read them back to verify.
export async function writePlan(rx, plan, onProgress) {
  const total = plan.changes.reduce((s, c) => s + c.bytes.length, 0)
  let done = 0
  for (const c of plan.changes) {
    const before = done
    await rx.writeSection(c.index, c.bytes, (n) => onProgress?.('write', before + n, total))
    done += c.bytes.length
  }
  onProgress?.('save', 0, 1)
  await rx.save()
  done = 0
  const bad = []
  for (const c of plan.changes) {
    const before = done
    const back = await rx.readSection(c.index, c.bytes.length, (n) => onProgress?.('verify', before + n, total))
    done += c.bytes.length
    if (back.some((b, i) => b !== c.bytes[i])) bad.push(c.index)
  }
  if (bad.length) throw new Error(`Verify failed for section(s) ${bad.join(', ')}: the receiver does not hold what was written`)
  // and the receiver's own CRCs must agree with what was written
  const crcs = await rx.crcs(plan.changes.map((c) => c.index))
  const badCrc = plan.changes.filter((c, i) => crcs[i] !== sectionCrc(c.bytes)).map((c) => c.index)
  if (badCrc.length) throw new Error(`The receiver reports a different CRC for section(s) ${badCrc.join(', ')} after writing`)
}
