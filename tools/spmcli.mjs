// Command-line client for the Spektrum receiver protocol, through spm-helper
// (Windows). Uses the same protocol code as the web app.
//
//   node tools/spmcli.mjs info              power on, identify, list sections + CRCs, power off
//   node tools/spmcli.mjs raw <cmd> [hex..]  send one raw request (powered), print the reply
//   node tools/spmcli.mjs read <out.json>   read all sections into a JSON file
//
// Spektrum Programmer must be closed (only one program can open the cable).
import { writeFileSync } from 'node:fs'
import { HelperTransport } from '../src/lib/spm/transports.js'
import { SpmReceiver, hex, sectionCrc } from '../src/lib/spm/protocol.js'

const [cmd, ...args] = process.argv.slice(2)
const verbose = process.env.SPM_VERBOSE === '1'
const t = new HelperTransport()
const rx = new SpmReceiver(t, { log: verbose ? (m) => console.log('  ' + m) : undefined })

async function main() {
  await t.connect()
  await rx.openCable()
  console.log('cable open, powering receiver')
  await rx.powerOn()
  try {
    if (cmd === 'info') {
      console.log('identify:', hex(await rx.identify()))
      console.log('guid:', await rx.guid())
      const secs = await rx.sections()
      console.log('sections:', secs.map((s) => `${s.index}:${s.size}`).join(' '))
      const crcs = await rx.crcs(secs.map((s) => s.index))
      console.log('crcs:', crcs.map((c) => c.toString(16).padStart(8, '0')).join(' '))
    } else if (cmd === 'raw') {
      const c = parseInt(args[0], 16)
      const payload = args.slice(1).join('').match(/../g)?.map((h) => parseInt(h, 16)) ?? []
      const r = await rx.raw(c, payload, { retries: 0, timeoutMs: 1500 })
      console.log(`reply [${r.length}]: ${hex(r)}`)
    } else if (cmd === 'read') {
      const secs = await rx.sections()
      const out = {}
      const crcs = await rx.crcs(secs.map((s) => s.index))
      for (const [i, s] of secs.entries()) {
        const data = await rx.readSection(s.index, s.size)
        out[s.index] = Buffer.from(data).toString('hex')
        console.log(`section ${s.index}: ${data.length} bytes, CRC ${sectionCrc(data) === crcs[i] ? 'matches receiver' : 'MISMATCH'}`)
      }
      writeFileSync(args[0], JSON.stringify({ guid: (await rx.guid()).guid, rawSectionData: out }, null, 2))
    } else if (cmd === 'writetest') {
      // flip servoFramerate (section 7) of port 6 between 1 (22 ms) and 2 (11 ms),
      // save, power-cycle, verify; then restore the original and verify again
      const sec = 7, port = 5
      const orig = await rx.readSection(sec, 32)
      console.log('servoFramerate before:', hex(orig.slice(0, 8)))
      if (orig[port] !== 1 && orig[port] !== 2) throw new Error(`unexpected frame-rate value ${orig[port]}`)
      const changed = orig.slice()
      changed[port] = orig[port] === 1 ? 2 : 1
      const cycle = async () => {
        await rx.powerOff()
        await new Promise((r) => setTimeout(r, 1500))
        await rx.powerOn()
      }
      for (const [label, data] of [['changed', changed], ['restored', orig]]) {
        await rx.writeSection(sec, data)
        await rx.save()
        await cycle()
        const back = await rx.readSection(sec, 32)
        const ok = Buffer.from(back).equals(Buffer.from(data))
        console.log(`${label}: wrote ${hex(data.slice(0, 8))}, read back after power cycle ${hex(back.slice(0, 8))} -> ${ok ? 'OK' : 'MISMATCH'}`)
        if (!ok) throw new Error('verify failed')
      }
    } else {
      console.log('unknown command')
    }
  } finally {
    await rx.close()
    console.log('receiver powered off, cable closed')
  }
}

main().then(() => process.exit(0), (e) => { console.error('ERROR:', e.message); rx.close().finally(() => process.exit(1)) })
