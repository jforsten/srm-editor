<script setup>
// Direct receiver access through the Spektrum USB programmer cable.
// Windows: through spm-helper.exe (FTDI's D2XX driver, Spektrum Programmer
// keeps working). Linux / macOS / Android Chrome: WebUSB.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import {
  HELPER_RELEASES, HelperTransport, WebUsbTransport, connectionChoices, detectPlatform, probeHelper,
} from '../lib/spm/transports.js'
import { SpmReceiver } from '../lib/spm/protocol.js'
import { planWrite, readReceiver, srmFromRead, writePlan } from '../lib/spm/session.js'
import { sectionTitle } from '../lib/labels.js'

const props = defineProps({
  model: { type: Object, default: null }, // the open file (App's model)
  stats: { type: Object, default: () => ({}) }, // section key -> { bytes } (current bytes)
  dirty: Boolean,
})
const emit = defineEmits(['open', 'close'])

const platform = detectPlatform()
const PLATFORM_NAMES = { windows: 'Windows', mac: 'macOS', linux: 'Linux', chromeos: 'ChromeOS', android: 'Android', ios: 'iOS' }
const platformName = PLATFORM_NAMES[platform] || 'this system'
const choices = connectionChoices(platform, WebUsbTransport.supported())
const kind = ref(choices[0] ?? null) // null: this browser cannot reach the cable at all
const origin = typeof location !== 'undefined' ? location.origin : ''
const batteryOff = ref(false)
const state = ref('idle') // idle | connecting | ready | busy
const status = ref('')
const error = ref('')
const progress = ref(null) // { label, done, total }
const rx = shallowRef(null)
const read = shallowRef(null) // last full read of the receiver
const plan = shallowRef(null) // pending write, waiting for confirmation
const logLines = ref([])
const showLog = ref(false)

function log(m) {
  logLines.value.push(m)
  if (logLines.value.length > 400) logLines.value.splice(0, logLines.value.length - 400)
}

// spm-helper status, checked while the panel waits to connect, so the user
// sees "not running" before pressing Connect rather than after.
const helper = ref(null) // probeHelper() result, null until the first answer
let probing = false
async function probe() {
  if (probing || kind.value !== 'helper' || state.value !== 'idle' || document.hidden) return
  probing = true
  try { helper.value = await probeHelper() } finally { probing = false }
}
let probeTimer = null
onMounted(() => {
  probe()
  probeTimer = setInterval(probe, 3000)
  window.addEventListener('focus', probe) // e.g. back from starting the helper
})
onBeforeUnmount(() => {
  clearInterval(probeTimer)
  window.removeEventListener('focus', probe)
})
const helperCable = computed(() => {
  const devs = helper.value?.info?.devices
  if (!devs) return null
  if (!devs.length) return 'none'
  return devs.some((d) => d.opened) ? 'busy' : 'free'
})
const connectBlocked = computed(() => {
  if (!kind.value) return 'This browser cannot reach the cable.'
  if (kind.value === 'helper') {
    if (helper.value?.state === 'absent') return 'Start spm-helper first.'
    if (helper.value?.state === 'refused') return 'spm-helper does not accept this page.'
    if (helper.value?.state === 'blocked') return 'The browser blocks local network access for this page.'
  }
  return ''
})

const canWrite = computed(() => !!props.model && !props.model.legacy && state.value === 'ready' && !!read.value)

function fail(e) {
  error.value = e?.message || String(e)
  log('ERROR ' + error.value)
}

async function connect() {
  error.value = ''
  plan.value = null
  state.value = 'connecting'
  status.value = 'Opening the cable…'
  try {
    const t = kind.value === 'helper' ? new HelperTransport() : new WebUsbTransport()
    if (kind.value === 'helper') await t.connect()
    const r = new SpmReceiver(t, { log })
    t.onClose = (reason) => {
      log('cable closed: ' + reason)
      if (rx.value === r) { rx.value = null; read.value = null; state.value = 'idle'; status.value = 'Disconnected: ' + reason }
    }
    await r.openCable()
    status.value = 'Powering the receiver…'
    await r.powerOn()
    rx.value = r
    await doRead()
  } catch (e) {
    fail(e)
    if (rx.value) await disconnect()
    state.value = 'idle'
    status.value = ''
    probe()
  }
}

async function doRead(keepStatus = false) {
  state.value = 'busy'
  const before = status.value
  if (!keepStatus) status.value = 'Reading the receiver…'
  try {
    read.value = await readReceiver(rx.value, (done, total) => { progress.value = { label: 'Reading', done, total } })
    status.value = keepStatus ? before : `Connected: ${read.value.guid}`
  } finally {
    progress.value = null
    state.value = rx.value ? 'ready' : 'idle'
  }
}

async function readToEditor() {
  error.value = ''
  if (props.dirty && !confirm('Discard unsaved changes in the editor and open the receiver contents?')) return
  try {
    await doRead()
    const name = `Receiver ${read.value.guid.slice(0, 8)}`
    emit('open', srmFromRead(read.value, name), `${name}.srm`)
  } catch (e) { fail(e) }
}

async function reviewWrite() {
  error.value = ''
  try {
    await doRead() // compare against what is on the receiver right now
    const m = props.model
    plan.value = planWrite({
      parameterVersion: m.doc.parameterVersion,
      deviceProductCode: m.doc.deviceProductCode,
      sections: m.sections.map((s) => ({ key: s.key, name: s.block?.name, bytes: props.stats[s.key]?.bytes ?? s.original })),
    }, read.value)
  } catch (e) { fail(e) }
}

async function confirmWrite() {
  const p = plan.value
  plan.value = null
  state.value = 'busy'
  try {
    await writePlan(rx.value, p, (phase, done, total) => {
      progress.value = { label: { write: 'Writing', save: 'Saving', verify: 'Verifying' }[phase], done, total }
    })
    status.value = `Wrote and verified ${p.changes.length} section(s). The receiver now matches the editor (the .srm file itself is not saved).`
    await doRead(true)
  } catch (e) {
    fail(e)
  } finally {
    progress.value = null
    state.value = rx.value ? 'ready' : 'idle'
  }
}

async function disconnect() {
  const r = rx.value
  rx.value = null
  read.value = null
  plan.value = null
  state.value = 'idle'
  status.value = 'Receiver powered off, cable released.'
  try { await r?.close() } catch (e) { log('close: ' + e.message) }
  probe()
}

onBeforeUnmount(() => { if (rx.value) rx.value.close() })
window.addEventListener('beforeunload', () => { if (rx.value) rx.value.close() })

const pct = computed(() => progress.value ? Math.round((100 * progress.value.done) / Math.max(1, progress.value.total)) : 0)
const title = (c) => (c.name ? sectionTitle(c.name) : `Section ${c.index}`)
</script>

<template>
  <div class="receiver-panel">
    <div class="rp-head">
      <h2>Receiver (USB programmer)</h2>
      <button class="link" @click="emit('close')">Hide</button>
    </div>

    <template v-if="state === 'idle'">
      <p v-if="status" class="rp-status">{{ status }}</p>
      <p class="muted">
        Read and write the receiver directly through the Spektrum USB programmer cable (SPMA3065), powered from
        the cable.<template v-if="platform === 'windows'"> Close Spektrum Programmer first: only one program can
        use the cable at a time.</template>
      </p>

      <template v-if="!kind">
        <p v-if="platform === 'ios'" class="rp-note warn">
          Browsers on iPhone and iPad cannot use USB devices, so the receiver cannot be reached from here.
          Use a computer, or Chrome on an Android phone or tablet.
        </p>
        <p v-else class="rp-note warn">
          This browser has no WebUSB, so it cannot reach the cable. Open the editor in Chrome or Edge
          on {{ platformName }}.
        </p>
      </template>

      <template v-else>
        <div class="rp-row">
          <label v-if="choices.length > 1">Connection
            <select v-model="kind">
              <option value="helper">spm-helper (recommended)</option>
              <option value="webusb">WebUSB (needs the WinUSB driver)</option>
            </select>
          </label>
          <span v-else>Connection: <strong>{{ kind === 'helper' ? 'spm-helper' : 'WebUSB' }}</strong> <span
            class="muted">(chosen for {{ platformName }})</span></span>
        </div>

        <template v-if="kind === 'helper'">
          <p v-if="!helper" class="rp-note">Looking for spm-helper…</p>
          <p v-else-if="helper.state === 'running'" class="rp-note ok">
            spm-helper {{ helper.info.version }} is running.
            <template v-if="helperCable === 'none'">No programmer cable found: plug it in.</template>
            <template v-else-if="helperCable === 'busy'">The cable is open in another program (Spektrum Programmer, or
              the editor in another tab): close it first.</template>
            <template v-else-if="helperCable === 'free'">Cable found.</template>
          </p>
          <p v-else-if="helper.state === 'refused'" class="rp-note warn">
            spm-helper is running but does not accept this page ({{ origin }}). Update spm-helper, or start
            it with <code>-allow-origin {{ origin }}</code>.
          </p>
          <p v-else-if="helper.state === 'blocked'" class="rp-note warn">
            The browser blocks this page from reaching spm-helper on this computer. Allow
            <strong>local network access</strong> for this site (click the icon left of the address, then
            Site settings) and reload the page.
          </p>
          <p v-else class="rp-note warn">
            spm-helper is not running. Start <code>spm-helper.exe</code>
            (<a :href="HELPER_RELEASES" target="_blank" rel="noopener">download</a>, no installer); its icon
            appears next to the clock. Tick <strong>Start with Windows</strong> in its menu to have it always ready.
          </p>
          <p class="muted small">
            spm-helper uses the FTDI driver that Spektrum Programmer installed, so nothing else needs installing.
          </p>
        </template>
        <template v-else>
          <p class="muted small">
            The browser asks which device to use: pick “USB Interface AS3X Programmer”.
            <template v-if="platform === 'windows'">On Windows this only works after replacing the cable's driver
              with WinUSB, and then Spektrum Programmer and spm-helper no longer see it.</template>
            <template v-else-if="platform === 'linux'">Linux needs a udev rule that gives you access to USB device
              0403:7C48.</template>
          </p>
        </template>

        <label class="rp-check">
          <input v-model="batteryOff" type="checkbox" />
          No battery or other power is connected to the receiver (the cable powers it).
        </label>
        <button class="primary" :disabled="!batteryOff || !!connectBlocked" :title="connectBlocked" @click="connect">
          Connect and power receiver
        </button>
      </template>
    </template>

    <template v-else>
      <p class="rp-status">{{ status }}</p>
      <div v-if="progress" class="rp-progress">
        <div class="rp-bar"><div :style="{ width: pct + '%' }" /></div>
        <span>{{ progress.label }} {{ pct }}%</span>
      </div>

      <dl v-if="read" class="rp-info">
        <dt>Receiver ID</dt><dd><code>{{ read.guid }}</code></dd>
        <dt>Product</dt><dd>0x{{ read.productCode.toString(16) }}, parameter version {{ read.parameterVersion != null ? '0x0' + read.parameterVersion.toString(16) : 'unknown' }}</dd>
        <dt>Memory</dt><dd>{{ read.table.length }} sections, {{ read.table.reduce((s, x) => s + x.size, 0) }} bytes</dd>
      </dl>

      <div class="rp-actions">
        <button :disabled="state !== 'ready'" @click="readToEditor">Read into editor</button>
        <button
          :disabled="!canWrite"
          :title="!model ? 'Open or read a model first' : model.legacy ? 'Only sectioned (AR637T-type) files can be written' : ''"
          @click="reviewWrite"
        >Write editor to receiver…</button>
        <button :disabled="state === 'busy'" @click="disconnect">Disconnect</button>
      </div>

      <div v-if="plan" class="rp-plan">
        <template v-if="plan.problems.length">
          <p><strong>Cannot write this file to this receiver:</strong></p>
          <ul><li v-for="p in plan.problems" :key="p">{{ p }}</li></ul>
          <button @click="plan = null">OK</button>
        </template>
        <template v-else-if="!plan.changes.length">
          <p>The receiver already holds exactly what the editor shows. Nothing to write.</p>
          <button @click="plan = null">OK</button>
        </template>
        <template v-else>
          <p><strong>Write {{ plan.changes.length }} section(s) to receiver {{ read.guid }}?</strong></p>
          <ul>
            <li v-for="c in plan.changes" :key="c.index">{{ title(c) }} <span class="muted">(section {{ c.index }}, {{ c.differing }} byte(s) differ)</span></li>
          </ul>
          <p class="muted small">The sections are written, saved to the receiver's flash and read back to verify.
            Check every control direction on the bench, props off, before flying.</p>
          <button class="primary" @click="confirmWrite">Write and save</button>
          <button @click="plan = null">Cancel</button>
        </template>
      </div>
    </template>

    <div v-if="error" class="banner error rp-error" @click="error = ''">{{ error }}</div>

    <details class="rp-log" :open="showLog" @toggle="showLog = $event.target.open">
      <summary>Protocol log ({{ logLines.length }})</summary>
      <pre>{{ logLines.slice(-150).join('\n') }}</pre>
    </details>
  </div>
</template>
