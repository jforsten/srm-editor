// Read an spmhook D2XX log and print the conversation compactly.
//
//   node tools/d2xxlog/parse.mjs <log> [--from ms] [--to ms] [--full] [--json out.json]
//
// The cable is single-wire half duplex, so every byte the app sends comes
// back as an echo first. Echo bytes are removed from the RX stream; what is
// left is the receiver's answer. Trailing zero padding is trimmed in the
// printout (use --full to keep it).
import { readFileSync, writeFileSync } from 'node:fs'

export function parseLog(text) {
  const ev = []
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([\d.]+) (TX|RX) h=\S+ req=(\d+) n=(\d+) -> (\d+) :(.*)$/)
    if (m) {
      const bytes = m[6].trim() ? m[6].trim().split(/\s+/).map((h) => parseInt(h, 16)) : []
      ev.push({ t: +m[1], dir: m[2], bytes, st: +m[5] })
      continue
    }
    const c = line.match(/^\s*([\d.]+) (FT_\w+.*)$/)
    if (c) ev.push({ t: +c[1], dir: 'CALL', text: c[2] })
  }
  return ev
}

// Merge RX chunks into messages and strip the echo of each TX.
export function conversation(ev) {
  const out = []
  let echo = [] // bytes still expected as echo
  let rx = null
  const flushRx = () => { if (rx && rx.bytes.length) out.push(rx); rx = null }
  for (const e of ev) {
    if (e.dir === 'CALL') { flushRx(); out.push(e); continue }
    if (e.dir === 'TX') { flushRx(); out.push({ t: e.t, dir: 'TX', bytes: e.bytes }); echo.push(...e.bytes); continue }
    // RX: consume echo first
    let b = e.bytes
    let i = 0
    while (i < b.length && echo.length && b[i] === echo[0]) { echo.shift(); i++ }
    if (i < b.length && echo.length) {
      // mismatch: echo lost or corrupted; drop the rest of the expected echo
      out.push({ t: e.t, dir: 'NOTE', text: `echo mismatch, ${echo.length} echo bytes outstanding` })
      echo = []
    }
    b = b.slice(i)
    if (!b.length) continue
    if (rx && e.t - rx.tEnd < 30) { rx.bytes.push(...b); rx.tEnd = e.t }
    else { flushRx(); rx = { t: e.t, tEnd: e.t, dir: 'RX', bytes: [...b] } }
  }
  flushRx()
  return out
}

const hex = (a) => a.map((x) => x.toString(16).padStart(2, '0')).join(' ')
export function trimZeros(a) {
  let n = a.length
  while (n > 0 && a[n - 1] === 0) n--
  return a.slice(0, n)
}

if (process.argv[1]?.endsWith('parse.mjs')) {
  const args = process.argv.slice(2)
  const file = args.find((a) => !a.startsWith('--') && !/^\d/.test(a))
  const num = (k, d) => { const i = args.indexOf(k); return i >= 0 ? +args[i + 1] : d }
  const from = num('--from', 0), to = num('--to', Infinity)
  const full = args.includes('--full')
  const conv = conversation(parseLog(readFileSync(file, 'utf8'))).filter((e) => e.t >= from && e.t <= to)
  const ji = args.indexOf('--json')
  if (ji >= 0) writeFileSync(args[ji + 1], JSON.stringify(conv))
  for (const e of conv) {
    const ts = e.t.toFixed(1).padStart(10)
    if (e.dir === 'CALL' || e.dir === 'NOTE') console.log(`${ts} ${e.dir === 'NOTE' ? '!! ' : ''}${e.text}`)
    else {
      const b = full ? e.bytes : trimZeros(e.bytes)
      console.log(`${ts} ${e.dir} ${String(e.bytes.length).padStart(4)} | ${hex(b)}${b.length < e.bytes.length ? ` (+${e.bytes.length - b.length} zero)` : ''}`)
    }
  }
}
