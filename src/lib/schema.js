// Parser for the model-memory schema DSL that Spektrum Programmer embeds.
//
// JavaScript port of spmlinux/schema.py from
// https://github.com/pefman/REA-Spektrum-PC-Programmer (GPL-3.0).
//
// The DSL looks like:
//
//   receiverSettings: {
//       orientation: { xSource: u8, ... },
//       attitudeTrim: i8[2],
//       gyroPassbandHz: u32,
//   }
//
// Members are plain values, arrays (u8[10][3]), nested blocks, arrays of
// nested blocks ({ ... }[32]) or bit fields (u16 { gain: 0..10 }).
// Layout is packed little-endian: no alignment padding between members.

export const TYPE_SIZES = {
  u8: 1, i8: 1, bool: 1,
  u16: 2, i16: 2,
  u32: 4, i32: 4,
  f32: 4, f64: 8,
}

const BIT_RE = /([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(\d+)\s*\.\.\s*(\d+)/g
const NAME_RE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/

export class Field {
  constructor({ name, type = null, dims = [], bits = [], children = [] }) {
    this.name = name
    this.type = type // null => block
    this.dims = dims
    this.bits = bits
    this.children = children
    this.offset = 0
    this.parent = null
  }

  get isBlock() {
    return this.type === null
  }

  get count() {
    return this.dims.reduce((n, d) => n * d, 1)
  }

  get elementSize() {
    if (this.type) return TYPE_SIZES[this.type] ?? 1
    return this.children.reduce((s, c) => s + c.size, 0)
  }

  get size() {
    return this.elementSize * this.count
  }

  path() {
    const parts = []
    for (let n = this; n && n.parent; n = n.parent) parts.push(n.name)
    return parts.reverse().join('.')
  }
}

function parseDims(text) {
  return [...(text || '').matchAll(/\[\s*(\d+)\s*\]/g)].map((m) => Number(m[1]))
}

function attach(roots, stack, node) {
  if (stack.length) {
    node.parent = stack[stack.length - 1]
    stack[stack.length - 1].children.push(node)
  } else {
    roots.push(node)
  }
}

export function parseBlocks(text) {
  const roots = []
  const stack = []

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line === '}' || line === '},') {
      if (stack.length) attach(roots, stack, stack.pop())
      continue
    }
    if (line.startsWith('}')) {
      // "}[32]," closes a block with array dimensions
      const m = line.match(/^\}\s*((?:\[\s*\d+\s*\])*)\s*,?$/)
      if (stack.length) {
        const done = stack.pop()
        if (m) done.dims = parseDims(m[1])
        attach(roots, stack, done)
      }
      continue
    }

    const m = line.match(NAME_RE)
    if (!m) continue
    const name = m[1]
    const rest = m[2].trim()

    if (rest.startsWith('{')) {
      const blk = new Field({ name })
      const close = rest.lastIndexOf('}')
      if (close >= 0) {
        // block body on the same line:  name: { a: u8, }[32],
        blk.children = parseBlocks(rest.slice(1, close))
        for (const c of blk.children) c.parent = blk
        blk.dims = parseDims(rest.slice(close + 1))
        attach(roots, stack, blk)
      } else {
        stack.push(blk)
      }
      continue
    }

    // plain value, possibly with an inline bit-field block
    let bits = []
    let typePart = rest
    const bm = rest.match(/\{(.*)\}\s*,?$/)
    if (bm) {
      typePart = rest.slice(0, bm.index).trim().replace(/,$/, '').trim()
      bits = [...bm[1].matchAll(BIT_RE)].map((b) => ({
        name: b[1],
        start: Number(b[2]),
        end: Number(b[3]),
      }))
    }
    typePart = typePart.replace(/,$/, '').trim()
    const m2 = typePart.match(/^([A-Za-z_][A-Za-z0-9_]*)/)
    if (!m2) continue
    attach(
      roots,
      stack,
      new Field({ name, type: m2[1], dims: parseDims(typePart.slice(m2[0].length)), bits }),
    )
  }
  return roots
}

function assign(node, off) {
  node.offset = off
  if (node.isBlock) {
    let cur = off
    for (const c of node.children) cur = assign(c, cur)
    // a block with dimensions repeats the whole block `count` times
    return off + (cur - off) * node.count
  }
  return off + node.size
}

// Members of one block can share a name (the v0x04 surface block has two
// "rfu" members). Each member gets a unique `key` for its decoded object:
// the name, or "name#2", "name#3"... for repeats.
function assignKeys(node) {
  const seen = {}
  for (const c of node.children) {
    seen[c.name] = (seen[c.name] ?? 0) + 1
    c.key = seen[c.name] === 1 ? c.name : `${c.name}#${seen[c.name]}`
    assignKeys(c)
  }
}

// Offsets are relative to the start of each top-level block, because every
// block is stored as its own section in the .srm file.
export function parseSchema(text) {
  const blocks = parseBlocks(text)
  for (const b of blocks) {
    assign(b, 0)
    b.key = b.name
    assignKeys(b)
  }
  return blocks
}
