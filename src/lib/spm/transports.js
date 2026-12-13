// Byte transports for the Spektrum programmer cable (FTDI 0403:7C48).
//
// Every transport offers the same small FTDI-level interface, so the
// Spektrum protocol code above it does not care how the cable is reached:
//
//   await t.open()                       claim the cable
//   await t.setBaud(115200)
//   await t.setLine(8, 0, 0)             data bits, stop (0 = 1 bit), parity (0 = none)
//   await t.setFlowNone()
//   await t.setLatency(ms)
//   await t.setBitMode(mask, mode)       FT_SetBitMode semantics (mode 0x20 = CBUS bit-bang)
//   await t.purge(rx, tx)
//   await t.write(Uint8Array)
//   t.onData = (Uint8Array) => {}        received bytes, FTDI status bytes already removed
//   t.onClose = (reason) => {}
//   await t.close()
//
// HelperTransport  - Windows: talks to spm-helper.exe (FTDI's D2XX driver) over a localhost WebSocket.
// WebUsbTransport  - Linux / macOS / Android Chrome: drives the FTDI chip directly over WebUSB.

export const SPEKTRUM_VID = 0x0403
export const SPEKTRUM_PID = 0x7c48
export const HELPER_URL = 'ws://127.0.0.1:37637/ws'
export const HELPER_HTTP = 'http://127.0.0.1:37637/'
export const HELPER_RELEASES = 'https://github.com/jforsten/srm-editor/releases'
// GitHub redirects this to the exe of the newest release.
export const HELPER_DOWNLOAD = `${HELPER_RELEASES}/latest/download/spm-helper.exe`

const b64encode = (u8) => {
  let s = ''
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i])
  return btoa(s)
}
const b64decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export class HelperTransport {
  constructor(url = HELPER_URL) {
    this.url = url
    this.kind = 'helper'
    this.ws = null
    this.nextId = 1
    this.pending = new Map()
    this.onData = null
    this.onClose = null
    this.info = null
  }

  connect(timeoutMs = 2000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url)
      const timer = setTimeout(() => {
        ws.close()
        reject(new Error('spm-helper is not running (no answer on ' + this.url + ')'))
      }, timeoutMs)
      ws.onopen = async () => {
        clearTimeout(timer)
        this.ws = ws
        try {
          this.info = await this.call('hello')
          resolve(this.info)
        } catch (e) {
          reject(e)
        }
      }
      ws.onerror = () => {
        clearTimeout(timer)
        reject(new Error('cannot connect to spm-helper at ' + this.url))
      }
      ws.onclose = () => {
        for (const { reject: rj } of this.pending.values()) rj(new Error('spm-helper connection closed'))
        this.pending.clear()
        if (this.ws) this.onClose?.('helper disconnected')
        this.ws = null
      }
      ws.onmessage = (ev) => this._message(ev.data)
    })
  }

  _message(text) {
    const m = JSON.parse(text)
    if (m.ev === 'data') this.onData?.(b64decode(m.data))
    else if (m.ev === 'closed') this.onClose?.(m.reason)
    else if (m.ev === 'error') console.warn('spm-helper:', m.message)
    else if (m.id && this.pending.has(m.id)) {
      const p = this.pending.get(m.id)
      this.pending.delete(m.id)
      m.ok ? p.resolve(m.result) : p.reject(new Error(m.error))
    }
  }

  call(op, args = {}) {
    if (!this.ws) return Promise.reject(new Error('not connected to spm-helper'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, op, ...args }))
    })
  }

  async open(serial) {
    if (!this.ws) await this.connect()
    return this.call('open', serial ? { serial } : {})
  }
  list() { return this.call('list') }
  setBaud(baud) { return this.call('setBaud', { baud }) }
  setLine(bits = 8, stop = 0, parity = 0) { return this.call('setLine', { bits, stop, parity }) }
  setFlowNone() { return this.call('setFlowNone') }
  setLatency(ms) { return this.call('setLatency', { ms }) }
  setBitMode(mask, mode) { return this.call('setBitMode', { mask, mode }) }
  onDisconnectBitMode(mask, mode) { return this.call('onDisconnectBitMode', { mask, mode }) }
  setDtr(on) { return this.call('setDtr', { on }) }
  setRts(on) { return this.call('setRts', { on }) }
  purge(rx = true, tx = true) { return this.call('purge', { rx, tx }) }
  write(u8) { return this.call('write', { data: b64encode(u8) }) }
  async close() {
    if (!this.ws) return
    try { await this.call('close') } catch { /* already gone */ }
    const ws = this.ws
    this.ws = null
    ws.close()
  }
}

// FTDI vendor requests (same numbers as libftdi / the Linux ftdi_sio driver)
const SIO_RESET = 0x00
const SIO_MODEM_CTRL = 0x01
const SIO_SET_FLOW_CTRL = 0x02
const SIO_SET_BAUDRATE = 0x03
const SIO_SET_DATA = 0x04
const SIO_SET_LATENCY = 0x09
const SIO_SET_BITMODE = 0x0b

// FT232R / FT-X family: 3 MHz base clock with 1/8 fractional divisor steps.
const FRAC = [0, 3, 2, 4, 1, 5, 6, 7]
export function ftdiBaudDivisor(baud) {
  if (baud >= 3000000) return { value: 0, index: 0 }
  if (baud >= 2000000) return { value: 1, index: 0 }
  const div8 = Math.round((3000000 * 8) / baud) // divisor in 1/8 steps
  const enc = (div8 >> 3) | (FRAC[div8 & 7] << 14)
  return { value: enc & 0xffff, index: (enc >> 16) & 0xffff }
}

export class WebUsbTransport {
  constructor(device = null) {
    this.kind = 'webusb'
    this.device = device
    this.onData = null
    this.onClose = null
    this.reading = false
    this.port = 1 // wIndex for single-port FTDI chips (interface A)
    this.epIn = 1
    this.epOut = 2
    this.packet = 64
  }

  static supported() {
    return typeof navigator !== 'undefined' && !!navigator.usb
  }

  async open() {
    if (!this.device) {
      this.device = await navigator.usb.requestDevice({ filters: [{ vendorId: SPEKTRUM_VID, productId: SPEKTRUM_PID }] })
    }
    const d = this.device
    await d.open()
    if (!d.configuration) await d.selectConfiguration(1)
    await d.claimInterface(0)
    const alt = d.configuration.interfaces[0].alternate
    for (const ep of alt.endpoints) {
      if (ep.type !== 'bulk') continue
      if (ep.direction === 'in') { this.epIn = ep.endpointNumber; this.packet = ep.packetSize }
      else this.epOut = ep.endpointNumber
    }
    await this._ctl(SIO_RESET, 0, this.port)
    this.reading = true
    this._readLoop()
    return { serial: d.serialNumber }
  }

  _ctl(request, value, index) {
    return this.device.controlTransferOut({ requestType: 'vendor', recipient: 'device', request, value, index })
  }

  async _readLoop() {
    while (this.reading) {
      let r
      try {
        r = await this.device.transferIn(this.epIn, this.packet * 8)
      } catch (e) {
        if (this.reading) { this.reading = false; this.onClose?.(String(e.message || e)) }
        return
      }
      if (r.status !== 'ok' || !r.data) continue
      const raw = new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength)
      const out = []
      for (let i = 0; i < raw.length; i += this.packet) {
        for (let j = i + 2; j < Math.min(i + this.packet, raw.length); j++) out.push(raw[j])
      }
      if (out.length) this.onData?.(Uint8Array.from(out))
    }
  }

  async setBaud(baud) {
    const { value, index } = ftdiBaudDivisor(baud)
    await this._ctl(SIO_SET_BAUDRATE, value, (index << 8) | this.port)
  }
  setLine(bits = 8, stop = 0, parity = 0) {
    return this._ctl(SIO_SET_DATA, (bits & 0x0f) | ((parity & 7) << 8) | ((stop & 3) << 11), this.port)
  }
  setFlowNone() { return this._ctl(SIO_SET_FLOW_CTRL, 0, this.port) }
  setLatency(ms) { return this._ctl(SIO_SET_LATENCY, ms, this.port) }
  setBitMode(mask, mode) { return this._ctl(SIO_SET_BITMODE, (mode << 8) | mask, this.port) }
  onDisconnectBitMode() { return Promise.resolve() } // the page itself must power down
  setDtr(on) { return this._ctl(SIO_MODEM_CTRL, 0x0100 | (on ? 1 : 0), this.port) }
  setRts(on) { return this._ctl(SIO_MODEM_CTRL, 0x0200 | (on ? 2 : 0), this.port) }
  async purge(rx = true, tx = true) {
    if (rx) await this._ctl(SIO_RESET, 1, this.port)
    if (tx) await this._ctl(SIO_RESET, 2, this.port)
  }
  async write(u8) {
    const r = await this.device.transferOut(this.epOut, u8)
    return r.bytesWritten
  }
  async close() {
    this.reading = false
    try { await this.device.releaseInterface(0) } catch { /* ignore */ }
    try { await this.device.close() } catch { /* ignore */ }
  }
}

// ------------------------------------------------- choosing a transport

// The system the browser runs on, as far as a page can tell:
// windows | mac | linux | chromeos | android | ios | other.
export function detectPlatform(nav = globalThis.navigator) {
  if (!nav) return 'other'
  const hint = (nav.userAgentData?.platform || '').toLowerCase()
  const ua = nav.userAgent || ''
  if (hint === 'windows' || /Windows/i.test(ua)) return 'windows'
  if (hint === 'android' || /Android/i.test(ua)) return 'android'
  // iPadOS asks for the desktop site and says "Macintosh"; only touch gives it away.
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && nav.maxTouchPoints > 1)) return 'ios'
  if (hint === 'macos' || /Macintosh|Mac OS X/i.test(ua)) return 'mac'
  if (hint === 'chrome os' || hint === 'chromeos' || /CrOS/i.test(ua)) return 'chromeos'
  if (hint === 'linux' || /Linux/i.test(ua)) return 'linux'
  return 'other'
}

// Connection types this browser can use, best first. spm-helper exists only
// for Windows. WebUSB on Windows needs the cable's driver swapped for WinUSB
// (which hides it from Spektrum Programmer), so there it is only the fallback.
export function connectionChoices(platform = detectPlatform(), webUsb = WebUsbTransport.supported()) {
  if (platform === 'windows') return webUsb ? ['helper', 'webusb'] : ['helper']
  return webUsb ? ['webusb'] : []
}

// Chrome 142+ asks before a public website may reach programs on this
// computer (127.0.0.1). 'granted' | 'prompt' | 'denied', or null where the
// browser has no such permission (older browsers, pages served from localhost
// are never restricted).
export async function localAccessPermission() {
  if (typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return null
  for (const name of ['loopback-network', 'local-network-access']) {
    try { return (await navigator.permissions.query({ name })).state } catch { /* unknown name here */ }
  }
  return null
}

// Ask spm-helper for its status (GET /) without opening the cable.
//   { state: 'running', info }  info = { version, cable, autostart, devices: [{ serial, description, opened }] }
//   { state: 'refused' }        it answers, but not to this page's origin (see -allow-origin)
//   { state: 'blocked' }        the browser does not let this page reach local programs
//                               (Chrome's "local network access" permission is denied)
//   { state: 'absent' }         nothing listening
export async function probeHelper(url = HELPER_HTTP, timeoutMs = 1500) {
  if ((await localAccessPermission()) === 'denied') return { state: 'blocked' }
  const get = (opts = {}) => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs), ...opts })
  try {
    const r = await get()
    if (r.ok) return { state: 'running', info: await r.json() }
  } catch { /* not running, or no CORS answer for this origin */ }
  try {
    await get({ mode: 'no-cors' }) // resolves on any answer, rejects when nothing listens
    return { state: 'refused' }
  } catch {
    return { state: 'absent' }
  }
}
