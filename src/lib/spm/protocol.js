// Spektrum AS3X receiver programming protocol over the SPMA3065 USB cable.
//
// Reverse-engineered 2026-12-13 from Spektrum Programmer's own D2XX calls
// (logged with tools/d2xxlog) against a real AR637T+, cross-checked with the
// frame-builder calls in SpmProgrammer.exe.
//
// Cable:  FTDI 0403:7C48, 115200 8N1, no flow control, latency 8 ms.
//         Single-wire half duplex: every byte sent is echoed back first.
//         Receiver power is CBUS3 (active low):
//           FT_SetBitMode(mask 0x80, mode 0x20)  -> CBUS3 low  = power ON
//           FT_SetBitMode(mask 0x88, mode 0x20)  -> CBUS3 high = power OFF
//
// Frame (both directions): always 64 bytes
//   [cmd] [len] [payload: len bytes] [sum lo] [sum hi] [zero padding]
//   sum = (0x170 + all bytes from cmd to the end of the payload) & 0xFFFF
// A reply has the request's cmd | 0x80 (exception: identify 0x01 -> 0x89).
//
// Commands seen so far (request -> reply):
//   0x05 (rx)   receiver boot announcement after power-on; host answers 0x88
//   0x01 -> 0x89  identify: 11 bytes (product / firmware info)
//   0x0B -> 0x8B  32-byte arg (zeros): returns 2 bytes + 30-char model GUID ("SS4kT2...")
//   0x1C -> 0x9C  [0x00, start]: section table: [count] count x [0x4D, index, size u16] [1 byte]
//   0x30 -> 0xB0  [0x00, index...]: CRC per section (u32 LE each), see sectionCrc()
//   0x18 -> 0x98  write chunk: [id u16][offset u16][data <= 56 bytes]; id = (section+1)*2
//   0x19 -> 0x99  read chunk: [id][0][offset u16][length u16] -> [offset u16][data]
//   0x07 -> 0x87  save to flash (~100 ms)
//   0x0A -> 0x8A  keep-alive, every 2-3 s while connected
// Other command bytes the app can send (purpose unknown, never sent here):
//   0x03 0x0C 0x0E 0x10 0x11 0x12 0x1E 0x21 0x42

export const FRAME_LEN = 64
export const MAX_CHUNK = 56
export const POWER_ON = { mask: 0x80, mode: 0x20 }
export const POWER_OFF = { mask: 0x88, mode: 0x20 }

export const CMD = {
  IDENTIFY: 0x01,
  BOOT: 0x05,
  SAVE: 0x07,
  KEEPALIVE: 0x0a,
  GUID: 0x0b,
  WRITE: 0x18,
  READ: 0x19,
  SECTIONS: 0x1c,
  CRCS: 0x30,
  BOOT_ACK: 0x88,
}

// replies that are not simply cmd | 0x80
const REPLY = { [CMD.IDENTIFY]: 0x89 }

export function checksum(bytes, start = 0, end = bytes.length) {
  let s = 0x170
  for (let i = start; i < end; i++) s += bytes[i]
  return s & 0xffff
}

export function buildFrame(cmd, payload = []) {
  if (payload.length > FRAME_LEN - 4) throw new Error(`payload too long (${payload.length})`)
  const f = new Uint8Array(FRAME_LEN)
  f[0] = cmd
  f[1] = payload.length
  f.set(payload, 2)
  const c = checksum(f, 0, 2 + payload.length)
  f[2 + payload.length] = c & 0xff
  f[3 + payload.length] = c >> 8
  return f
}

export function parseFrame(f) {
  const cmd = f[0], len = f[1]
  if (len > FRAME_LEN - 4) return { cmd, len, payload: new Uint8Array(0), ok: false }
  const payload = f.slice(2, 2 + len)
  const ok = (f[2 + len] | (f[3 + len] << 8)) === checksum(f, 0, 2 + len)
  return { cmd, len, payload, ok }
}

// Section CRC as the receiver reports it (0x30) and as SpmProgrammer.exe
// computes it (0x438230): CRC-32, polynomial 0x04C11DB7, initial value
// 0x01700170, no reflection, no final xor, fed one little-endian 32-bit word
// at a time from its most significant byte (STM32 hardware-CRC style).
// Section sizes are multiples of 4; a shorter tail is zero padded.
export function sectionCrc(bytes) {
  let c = 0x01700170
  for (let i = 0; i < bytes.length; i += 4) {
    const w = ((bytes[i] ?? 0) | ((bytes[i + 1] ?? 0) << 8) | ((bytes[i + 2] ?? 0) << 16) | ((bytes[i + 3] ?? 0) << 24)) >>> 0
    c = (c ^ w) >>> 0
    for (let k = 0; k < 32; k++) c = c & 0x80000000 ? ((c << 1) ^ 0x04c11db7) >>> 0 : (c << 1) >>> 0
  }
  return c >>> 0
}

const u16 = (v) => [v & 0xff, (v >> 8) & 0xff]
const rd16 = (b, o) => b[o] | (b[o + 1] << 8)
const rd32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Frame-level link: removes the echo of what we send and cuts the rest of
// the byte stream into 64-byte frames.
export class Link {
  constructor(transport, { log } = {}) {
    this.t = transport
    this.log = log || (() => {})
    this.echo = []
    this.buf = []
    this.waiters = []
    this.onFrame = null // unsolicited frames
    transport.onData = (d) => this._data(d)
  }

  _data(d) {
    let i = 0
    while (i < d.length && this.echo.length) {
      const want = this.echo.shift()
      if (d[i] !== want) {
        this.log(`echo mismatch: got ${d[i].toString(16)} want ${want.toString(16)}; dropping echo`)
        this.echo = []
        break
      }
      i++
    }
    for (; i < d.length; i++) this.buf.push(d[i])
    while (this.buf.length >= FRAME_LEN) {
      const f = parseFrame(Uint8Array.from(this.buf.splice(0, FRAME_LEN)))
      if (f.cmd !== (CMD.KEEPALIVE | 0x80) || !f.ok) {
        this.log(`<- ${f.cmd.toString(16)} [${f.len}] ${hex(f.payload)}${f.ok ? '' : ' BAD CHECKSUM'}`)
      }
      const w = this.waiters.findIndex((x) => x.match(f))
      if (w >= 0) this.waiters.splice(w, 1)[0].resolve(f)
      else this.onFrame?.(f)
    }
  }

  async send(cmd, payload = []) {
    const f = buildFrame(cmd, payload)
    if (cmd !== CMD.KEEPALIVE) this.log(`-> ${cmd.toString(16)} [${payload.length}] ${hex(payload)}`)
    this.echo.push(...f)
    await this.t.write(f)
  }

  waitFor(match, timeoutMs = 1000) {
    return new Promise((resolve, reject) => {
      const w = { match, resolve }
      this.waiters.push(w)
      setTimeout(() => {
        const i = this.waiters.indexOf(w)
        if (i >= 0) { this.waiters.splice(i, 1); reject(new Error('timeout waiting for receiver')) }
      }, timeoutMs)
    })
  }

  async request(cmd, payload = [], { timeoutMs = 1000, retries = 2, reply } = {}) {
    const want = reply ?? REPLY[cmd] ?? (cmd | 0x80)
    for (let attempt = 0; ; attempt++) {
      const p = this.waitFor((f) => f.cmd === want, timeoutMs)
      await this.send(cmd, payload)
      try {
        const f = await p
        if (!f.ok) throw new Error('bad checksum in reply')
        return f.payload
      } catch (e) {
        if (attempt >= retries) throw new Error(`cmd 0x${cmd.toString(16)}: ${e.message}`)
        this.log(`retry cmd 0x${cmd.toString(16)} (${e.message})`)
        this.echo = []
        this.buf = []
      }
    }
  }
}

export function hex(a) {
  return Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ')
}

// Receiver session on top of a transport (HelperTransport / WebUsbTransport).
export class SpmReceiver {
  constructor(transport, opts = {}) {
    this.t = transport
    this.link = new Link(transport, opts)
    this.log = this.link.log
    this.powered = false
    this.keepAliveTimer = null
    this.queue = Promise.resolve()
    this.pending = 0
    this.link.onFrame = (f) => this._unsolicited(f)
  }

  _unsolicited(f) {
    if (f.cmd === CMD.BOOT) {
      this.log('receiver boot announcement, acknowledging')
      this.link.send(CMD.BOOT_ACK)
      this._booted?.()
    }
  }

  async openCable() {
    await this.t.open()
    await this.t.setBaud(115200)
    await this.t.setLine(8, 0, 0)
    await this.t.setFlowNone()
    await this.t.setBitMode(POWER_OFF.mask, POWER_OFF.mode)
    await this.t.setLatency(8)
    await this.t.onDisconnectBitMode?.(POWER_OFF.mask, POWER_OFF.mode)
  }

  // Power the receiver from the cable and wait until it has booted.
  async powerOn(timeoutMs = 3000) {
    let timer
    const booted = new Promise((resolve, reject) => {
      this._booted = resolve
      timer = setTimeout(() => reject(new Error('receiver did not announce itself after power-on')), timeoutMs)
    })
    try {
      this.powered = true // set first, so close() powers off even if the next call fails
      await this.t.setBitMode(POWER_ON.mask, POWER_ON.mode)
      await booted
    } finally {
      clearTimeout(timer)
      this._booted = null
    }
    await sleep(200)
    this.startKeepAlive()
  }

  async powerOff() {
    this.stopKeepAlive()
    await this.t.setBitMode(POWER_OFF.mask, POWER_OFF.mode)
    this.powered = false
  }

  startKeepAlive(ms = 2000) {
    this.stopKeepAlive()
    this.keepAliveTimer = setInterval(() => {
      if (this.pending) return // other traffic keeps the receiver awake
      this.run(() => this.link.request(CMD.KEEPALIVE, [], { retries: 0 }))
        .catch((e) => this.log('keep-alive: ' + e.message))
    }, ms)
  }

  stopKeepAlive() {
    if (this.keepAliveTimer) clearInterval(this.keepAliveTimer)
    this.keepAliveTimer = null
  }

  // The line is half duplex: requests must never overlap, so all of them go
  // through one queue.
  run(fn) {
    this.pending++
    const p = this.queue.then(fn, fn).finally(() => { this.pending-- })
    this.queue = p.catch(() => {})
    return p
  }

  identify() { return this.run(() => this.link.request(CMD.IDENTIFY)) }

  async guid() {
    const p = await this.run(() => this.link.request(CMD.GUID, new Array(32).fill(0)))
    return { head: Array.from(p.slice(0, 2)), guid: String.fromCharCode(...p.slice(2)).replace(/\0+$/, '') }
  }

  async sections() {
    const out = []
    let start = 0
    for (;;) {
      const p = await this.run(() => this.link.request(CMD.SECTIONS, [0, start]))
      const n = p[0]
      if (!n) break
      for (let i = 0; i < n; i++) {
        const o = 1 + i * 4
        out.push({ tag: p[o], index: p[o + 1], size: rd16(p, o + 2) })
      }
      start += n
    }
    return out
  }

  async crcs(indices) {
    const p = await this.run(() => this.link.request(CMD.CRCS, [0, ...indices]))
    return indices.map((_, i) => rd32(p, i * 4))
  }

  async writeSection(index, data, onProgress) {
    const id = (index + 1) * 2
    // the app writes from the end of the section towards the start
    const offs = []
    for (let o = 0; o < data.length; o += MAX_CHUNK) offs.push(o)
    offs.reverse()
    let done = 0
    for (const o of offs) {
      const chunk = Array.from(data.slice(o, o + MAX_CHUNK))
      await this.run(() => this.link.request(CMD.WRITE, [...u16(id), ...u16(o), ...chunk]))
      done += chunk.length
      onProgress?.(done, data.length)
    }
  }

  // 0x19 payload (from SpmProgrammer.exe's serializer at 0x428770):
  //   [id = (section+1)*2] [0] [offset u16] [length u16]
  // reply 0x99: [offset u16] [data...]
  async readSection(index, size, onProgress) {
    const id = (index + 1) * 2
    const out = new Uint8Array(size)
    for (let o = 0; o < size; o += MAX_CHUNK) {
      const n = Math.min(MAX_CHUNK, size - o)
      const p = await this.run(() => this.link.request(CMD.READ, [id, 0, ...u16(o), ...u16(n)]))
      if (rd16(p, 0) !== o) throw new Error(`read section ${index}: reply for offset ${rd16(p, 0)}, expected ${o}`)
      if (p.length - 2 !== n) throw new Error(`read section ${index}: got ${p.length - 2} bytes, expected ${n}`)
      out.set(p.slice(2), o)
      onProgress?.(o + n, size)
    }
    return out
  }

  save() { return this.run(() => this.link.request(CMD.SAVE, [], { timeoutMs: 3000, retries: 0 })) }

  // Raw request, for experiments.
  raw(cmd, payload = [], opts) { return this.run(() => this.link.request(cmd, payload, opts)) }

  async close() {
    this.stopKeepAlive()
    try { if (this.powered) await this.powerOff() } catch { /* cable gone */ }
    await this.t.close()
  }
}
