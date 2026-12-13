// .srm model-file codec for Spektrum receivers that use the sectioned format
// (rawSectionData + sectionData), e.g. AR637T/AR637TA.
//
// File layout (Qt QJsonDocument, indented, keys sorted):
//   deviceProductCode  "0x83"
//   image              base64 PNG shown in Spektrum Programmer
//   name, notes        model metadata
//   parameterVersion   "0x05"  -> selects the schema
//   rawSectionData     { "0": "<HEX>", ... "12": "<HEX>" }  memory image per section
//   sectionData        { "<blockName>": { decoded fields } }  the same data, decoded
//   serialNumber       receiver serial the model was read from
//
// The raw sections are the source of truth (they are what is written to the
// receiver and what the per-section CRC check covers). The editor decodes them
// with the schema, lets you edit the decoded values, then re-encodes the raw
// bytes and regenerates sectionData so both stay consistent.
//
// Container handling extends the idea of spmlinux/srm.py from
// https://github.com/pefman/REA-Spektrum-PC-Programmer (GPL-3.0), which only
// covers the older single-blob "rawData" format.

import { parseSchema } from './schema.js'
import { SCHEMA_V4 } from './schemaV4.js'
import { SCHEMA_V5 } from './schemaV5.js'
import { SCHEMA_D9 } from './schemaD9.js'
import { SCHEMA_EF } from './schemaEF.js'

// Sectioned files: schema per parameterVersion; block i describes section "i".
const SCHEMAS = {
  0x04: parseSchema(SCHEMA_V4),
  0x05: parseSchema(SCHEMA_V5),
}

// Single-blob rawData files: one root block per deviceProductCode. `layout`
// tells the UI which page titles to use.
const D9_ROOT = Object.assign(parseSchema(SCHEMA_D9)[0], { layout: 'd9' })
const EF_ROOT = Object.assign(parseSchema(SCHEMA_EF)[0], { layout: 'ef' })
const BLOB_SCHEMAS = {
  0xd9: D9_ROOT, // AR636 receiver
  0xdb: D9_ROOT, // AR9350 receiver (same layout in Spektrum's presets)
  0xef: EF_ROOT, // DXe transmitter (parameter versions 0x00 and 0x01)
}

// Names in the decoded "data" block that this layout cannot place (see schemaD9.js).
const UNMAPPED_DATA = /(^|\.)(trimEnabled|geoRadius)$/

// ------------------------------------------------------------ text encoding
//
// .srm files are normally UTF-8, but a few of Spektrum's own presets contain
// Windows-1252 characters (e.g. curly quotes in the notes). Read either, and
// write back in the same encoding.

const CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'

export function decodeSrmBytes(bytes) {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' }
  } catch {
    let text = ''
    for (const b of bytes) text += b >= 0x80 && b < 0xa0 ? CP1252_HIGH[b - 0x80] : String.fromCharCode(b)
    return { text, encoding: 'windows-1252' }
  }
}

export function encodeSrmText(text, encoding = 'utf-8') {
  if (encoding !== 'windows-1252') return new TextEncoder().encode(text)
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    const hi = CP1252_HIGH.indexOf(text[i])
    if (hi >= 0) out[i] = 0x80 + hi
    else if (c < 0x100) out[i] = c
    else out[i] = 0x3f // '?': not representable in Windows-1252
  }
  return out
}

export const RESERVED = /^rfu\d*$/

export const TYPE_RANGE = {
  u8: [0, 0xff],
  i8: [-0x80, 0x7f],
  u16: [0, 0xffff],
  i16: [-0x8000, 0x7fff],
  u32: [0, 0xffffffff],
  i32: [-0x80000000, 0x7fffffff],
}

// ---------------------------------------------------------------- hex helpers

export function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 || /[^0-9a-fA-F]/.test(hex)) {
    throw new Error('not a valid hex string')
  }
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16)
  return out
}

export function bytesToHex(bytes) {
  let s = ''
  for (const b of bytes) s += b.toString(16).toUpperCase().padStart(2, '0')
  return s
}

// ------------------------------------------------------------ binary codec

function readPrim(dv, off, type) {
  switch (type) {
    case 'u8': case 'bool': return dv.getUint8(off)
    case 'i8': return dv.getInt8(off)
    case 'u16': return dv.getUint16(off, true)
    case 'i16': return dv.getInt16(off, true)
    case 'u32': return dv.getUint32(off, true)
    case 'i32': return dv.getInt32(off, true)
    case 'f32': return dv.getFloat32(off, true)
    case 'f64': return dv.getFloat64(off, true)
    default: throw new Error(`unknown type ${type}`)
  }
}

function writePrim(dv, off, type, value, path) {
  const range = TYPE_RANGE[type]
  if (range) {
    if (!Number.isInteger(value) || value < range[0] || value > range[1]) {
      throw new Error(`${path}: ${value} is out of range for ${type} (${range[0]}..${range[1]})`)
    }
  }
  switch (type) {
    case 'u8': case 'bool': return dv.setUint8(off, value)
    case 'i8': return dv.setInt8(off, value)
    case 'u16': return dv.setUint16(off, value, true)
    case 'i16': return dv.setInt16(off, value, true)
    case 'u32': return dv.setUint32(off, value, true)
    case 'i32': return dv.setInt32(off, value, true)
    case 'f32': return dv.setFloat32(off, value, true)
    case 'f64': return dv.setFloat64(off, value, true)
    default: throw new Error(`unknown type ${type}`)
  }
}

// Decode `field` (including all its array dimensions) starting at byte `off`.
// Arrays become nested JS arrays; blocks become plain objects.
function decodeAt(field, dv, off, dims = field.dims) {
  if (dims.length) {
    const [n, ...rest] = dims
    const stride = field.elementSize * rest.reduce((a, d) => a * d, 1)
    return Array.from({ length: n }, (_, i) => decodeAt(field, dv, off + i * stride, rest))
  }
  if (field.isBlock) {
    const obj = {}
    for (const c of field.children) obj[c.key] = decodeAt(c, dv, off + c.offset - field.offset)
    return obj
  }
  return readPrim(dv, off, field.type)
}

function encodeAt(field, dv, off, value, path, dims = field.dims) {
  if (dims.length) {
    const [n, ...rest] = dims
    const stride = field.elementSize * rest.reduce((a, d) => a * d, 1)
    if (!Array.isArray(value) || value.length !== n) {
      throw new Error(`${path}: expected an array of ${n}`)
    }
    value.forEach((v, i) => encodeAt(field, dv, off + i * stride, v, `${path}[${i}]`, rest))
    return
  }
  if (field.isBlock) {
    for (const c of field.children) {
      encodeAt(c, dv, off + c.offset - field.offset, value[c.key], `${path}.${c.name}`)
    }
    return
  }
  writePrim(dv, off, field.type, value, path)
}

export function decodeSection(block, bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return decodeAt(block, dv, 0)
}

// Writes `value` over a copy of `original`, so bytes past the schema's end
// (e.g. the 4 trailing bytes of nosewheelSettings) are preserved untouched.
export function encodeSection(block, value, original) {
  const out = new Uint8Array(original)
  const dv = new DataView(out.buffer)
  encodeAt(block, dv, 0, value, block.name)
  return out
}

// ------------------------------------------- sectionData (decoded JSON form)
//
// Matches what Spektrum Programmer writes: members named "rfu" are left out
// (but rfu1/rfu2 are kept), arrays of plain values stay JSON arrays, and
// arrays of blocks become objects keyed by index ("0", "1", ...).

function toSectionDataAt(field, value, dims = field.dims) {
  if (dims.length) {
    if (!field.isBlock) return value
    const [, ...rest] = dims
    const obj = {}
    value.forEach((v, i) => { obj[String(i)] = toSectionDataAt(field, v, rest) })
    return obj
  }
  if (field.isBlock) {
    const obj = {}
    for (const c of field.children) {
      if (c.name === 'rfu') continue
      obj[c.name] = toSectionDataAt(c, value[c.key])
    }
    return obj
  }
  return value
}

export function toSectionData(block, value) {
  return toSectionDataAt(block, value)
}

// ------------------------------------------------- Qt-style JSON writer
//
// Reproduces QJsonDocument::Indented output (4-space indent, keys sorted by
// UTF-16 code unit, empty containers as "{\n<indent>}"), so an unedited file
// round-trips byte for byte.

function qtJson(v, level) {
  const pad = (n) => '    '.repeat(n)
  if (Array.isArray(v)) {
    const items = v.map((x) => pad(level + 1) + qtJson(x, level + 1))
    return '[\n' + items.join(',\n') + (items.length ? '\n' : '') + pad(level) + ']'
  }
  if (v !== null && typeof v === 'object') {
    const keys = Object.keys(v).sort()
    const items = keys.map((k) => pad(level + 1) + JSON.stringify(k) + ': ' + qtJson(v[k], level + 1))
    return '{\n' + items.join(',\n') + (items.length ? '\n' : '') + pad(level) + '}'
  }
  return JSON.stringify(v)
}

export function toQtJson(doc) {
  return qtJson(doc, 0) + '\n'
}

// Older files (the rawData format, e.g. Spektrum's AS3X/SAFE preset downloads)
// are one line, keys in insertion order:  { "name": "x", "rawData": { "0": "…" } }
function compactJson(v) {
  if (Array.isArray(v)) return v.length ? '[ ' + v.map(compactJson).join(', ') + ' ]' : '[ ]'
  if (v !== null && typeof v === 'object') {
    const items = Object.keys(v).map((k) => JSON.stringify(k) + ': ' + compactJson(v[k]))
    return items.length ? '{ ' + items.join(', ') + ' }' : '{ }'
  }
  return JSON.stringify(v)
}

// Which of the two layouts a file uses, so a save keeps the file's own style.
function detectStyle(text) {
  return {
    qt: /^﻿?\{\r?\n/.test(text),
    bom: text.startsWith('﻿'),
    trailingNewline: /\n$/.test(text),
    crlf: /\r\n/.test(text),
  }
}

function serialize(doc, style) {
  let out = style?.qt === false ? compactJson(doc) + (style.trailingNewline ? '\n' : '') : toQtJson(doc)
  if (style?.crlf) out = out.replace(/\n/g, '\r\n')
  if (style?.bom) out = '﻿' + out
  return out
}

// ---------------------------------------------------------------- model I/O

function deepEqual(a, b) {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  return ka.every((k) => deepEqual(a[k], b[k]))
}

const sectionSort = (a, b) => Number(a) - Number(b)

function flatLeaves(v, p = '', out = {}) {
  if (v !== null && typeof v === 'object') {
    for (const k of Object.keys(v)) flatLeaves(v[k], p ? `${p}.${k}` : k, out)
  } else {
    out[p] = v
  }
  return out
}

/**
 * Parse .srm text. Returns
 *   { doc, sections: [{ key, block|null, original, value|null, size }], warnings, legacy }
 * `block` is null for sections the schema does not describe (shown as hex only).
 */
export function loadSrm(text) {
  let doc
  try {
    doc = JSON.parse(text.replace(/^﻿/, ''))
  } catch (e) {
    throw new Error(`Not a valid .srm file (JSON error: ${e.message})`)
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error('Not a valid .srm file')
  }

  const warnings = []
  const style = detectStyle(text)
  if (doc.rawData && !doc.rawSectionData) {
    // Older single-blob format (Spektrum Programmer's DefaultModels and the
    // AR636 AS3X/SAFE preset downloads). Spektrum Programmer decodes it in
    // code; schemaD9.js is a reconstruction of that layout.
    const root = BLOB_SCHEMAS[parseInt(doc.deviceProductCode, 16)]
    const sections = Object.keys(doc.rawData).sort(sectionSort).map((key) => {
      const original = hexToBytes(doc.rawData[key])
      const block = root && key === '0' && original.length === root.size ? root : null
      return { key, block, original, value: block ? decodeSection(block, original) : null, bytes: original }
    })
    if (!sections.some((s) => s.block)) {
      warnings.push(
        `This file uses the older single-blob "rawData" format (product ${doc.deviceProductCode ?? '?'}, ${sections.map((s) => s.original.length).join('/')} bytes), which has no known layout. Only the metadata and raw hex can be edited.`,
      )
    } else if (doc.data) {
      const ours = flatLeaves(toSectionData(root, sections.find((s) => s.block).value))
      const bad = Object.entries(flatLeaves(doc.data)).filter(
        ([p, v]) => !UNMAPPED_DATA.test(p) && p in ours && ours[p] !== v,
      )
      if (bad.length) {
        warnings.push(
          `The decoded "data" block disagrees with the raw bytes in ${bad.length} field(s), e.g. ${bad[0][0]}. The raw bytes are what is shown and saved.`,
        )
      }
    }
    if (doc.data) {
      warnings.push(
        'This file also carries a decoded "data" copy of the settings. If you change any setting, that copy is left out of the saved file so it cannot contradict the raw bytes (Spektrum\'s own default models have no such copy).',
      )
    }
    return { doc, sections, warnings, legacy: true, style, source: text }
  }
  if (!doc.rawSectionData || typeof doc.rawSectionData !== 'object') {
    throw new Error('Not a supported .srm file: no rawSectionData')
  }

  const version = parseInt(doc.parameterVersion, 16)
  const blocks = SCHEMAS[version]
  if (!blocks) {
    warnings.push(
      `parameterVersion ${doc.parameterVersion} has no known schema. Only the metadata and raw hex can be edited.`,
    )
  }

  const keys = Object.keys(doc.rawSectionData).sort(sectionSort)
  const sections = keys.map((key) => {
    const original = hexToBytes(doc.rawSectionData[key])
    let block = blocks ? blocks[Number(key)] ?? null : null
    if (block && original.length < block.size) {
      warnings.push(
        `Section ${key} (${block.name}) is ${original.length} bytes but the schema needs ${block.size}; showing it as hex only.`,
      )
      block = null
    }
    const value = block ? decodeSection(block, original) : null
    return { key, block, original, value }
  })

  // Cross-check: our decode of the raw bytes should equal the file's own sectionData.
  if (doc.sectionData) {
    let partial = false
    for (const s of sections) {
      if (!s.block) continue
      const ours = toSectionData(s.block, s.value)
      const theirs = doc.sectionData[s.block.name]
      if (theirs === undefined) {
        if (!partial) {
          partial = true
          warnings.push('The file carries only part of the decoded sectionData copy; the missing parts are not added on save.')
        }
      } else if (!deepEqual(ours, theirs)) {
        warnings.push(
          `sectionData.${s.block.name} does not match its raw bytes (section ${s.key}). The raw bytes are used; sectionData is regenerated on save.`,
        )
      }
    }
  }

  return { doc, sections, warnings, legacy: false, style, source: text }
}

/**
 * The parameterVersion whose schema fits a list of section sizes (as a
 * receiver reports them), or null. Every block must fit its section.
 */
export function versionForSections(sizes) {
  for (const [v, blocks] of Object.entries(SCHEMAS)) {
    if (blocks.length === sizes.length && blocks.every((b, i) => b.size <= sizes[i])) return Number(v)
  }
  return null
}

/**
 * Build .srm text from raw section bytes read off a receiver, in the same
 * layout Spektrum Programmer writes (Qt JSON, sorted keys, uppercase hex,
 * sectionData regenerated from the raw bytes).
 */
export function buildSrm({ deviceProductCode, parameterVersion, serialNumber = '', name = 'Receiver', notes = '', sections }) {
  const blocks = SCHEMAS[parameterVersion]
  const hex2 = (v) => '0x' + v.toString(16).padStart(2, '0')
  const doc = {
    deviceProductCode: hex2(deviceProductCode),
    name,
    notes,
    parameterVersion: hex2(parameterVersion),
    rawSectionData: {},
    serialNumber,
  }
  if (blocks) doc.sectionData = {}
  sections.forEach((bytes, i) => {
    doc.rawSectionData[String(i)] = bytesToHex(bytes)
    const block = blocks?.[i]
    if (block && bytes.length >= block.size) doc.sectionData[block.name] = toSectionData(block, decodeSection(block, bytes))
  })
  return toQtJson(doc)
}

/** Current bytes of a section (re-encoded from its decoded value if it has a schema). */
export function sectionBytes(section) {
  if (section.block) return encodeSection(section.block, section.value, section.original)
  return section.bytes ?? section.original
}

/**
 * Build the .srm text for a model: re-encodes raw sections and regenerates
 * sectionData. The file's own layout (Qt-indented or one-line) is kept, and an
 * unchanged model returns the original text untouched.
 */
export function saveSrm(model) {
  const doc = { ...model.doc }
  const rawKey = model.legacy ? 'rawData' : 'rawSectionData'
  const originalHex = model.doc[rawKey] ?? {}
  // Unchanged sections keep their original hex string; changed ones follow its
  // letter case (some of Spektrum's files use lowercase hex).
  let rawChanged = false
  const raw = {}
  for (const s of model.sections) {
    const bytes = sectionBytes(s)
    const orig = originalHex[s.key]
    if (typeof orig === 'string' && bytesToHex(bytes) === orig.toUpperCase()) {
      raw[s.key] = orig
    } else {
      rawChanged = true
      const hex = bytesToHex(bytes)
      raw[s.key] = typeof orig === 'string' && /[a-f]/.test(orig) && !/[A-F]/.test(orig) ? hex.toLowerCase() : hex
    }
  }
  doc[rawKey] = raw
  if (model.legacy) {
    if (rawChanged) delete doc.data // the decoded copy would no longer match
  } else if (doc.sectionData) {
    // Refresh the decoded copy only for the blocks the file already carries.
    const sectionData = { ...doc.sectionData }
    for (const s of model.sections) {
      if (s.block && s.block.name in sectionData) sectionData[s.block.name] = toSectionData(s.block, s.value)
    }
    doc.sectionData = sectionData
  }
  if (model.source !== undefined) {
    try {
      if (deepEqual(JSON.parse(model.source.replace(/^﻿/, '')), JSON.parse(JSON.stringify(doc)))) {
        return model.source
      }
    } catch {
      /* fall through and serialize */
    }
  }
  return serialize(doc, model.style)
}
