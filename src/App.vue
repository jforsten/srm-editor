<script setup>
import { computed, markRaw, onBeforeUnmount, onMounted, provide, reactive, ref, shallowRef, toRaw, watch } from 'vue'
import FieldEditor from './components/FieldEditor.vue'
import GyroAdvisor from './components/GyroAdvisor.vue'
import HexView from './components/HexView.vue'
import ModelMeta from './components/ModelMeta.vue'
import ReceiverPanel from './components/ReceiverPanel.vue'
import logoUrl from './assets/logo.svg'
import { decodeSrmBytes, encodeSrmText, loadSrm, RESERVED, saveSrm, sectionBytes } from './lib/srm.js'
import { BLOB_INFO, GROUP_ORDER, SECTION_INFO, sectionTitle } from './lib/labels.js'
import { HELPER_DOWNLOAD, HELPER_RELEASES, WebUsbTransport, detectPlatform } from './lib/spm/transports.js'
import { DEFAULT_PROFILE, checkSetup, readSetup } from './lib/advisor.js'

// For the start page's "read from a receiver" steps.
const platform = detectPlatform()
const webUsb = WebUsbTransport.supported()

const model = shallowRef(null)

// Current values of the open file's sections by block name, for editors that
// show context from another section (the flight-mode table reads cpSettings).
const srmBlocks = computed(() => {
  const out = {}
  for (const s of model.value?.sections ?? []) if (s.block && s.value) out[s.block.name] = s.value
  return out
})
provide('srmBlocks', srmBlocks)
const page = ref('meta')
const showReserved = ref(false)
const showHex = ref(false)
const loadError = ref('')
const dragging = ref(false)
const saveNote = ref('')
const showReceiver = ref(false)
const receiverUsed = ref(false) // keep the panel mounted once opened, so the connection survives hiding it
function toggleReceiver() {
  showReceiver.value = !showReceiver.value
  receiverUsed.value = true
}

const META_KEYS = ['name', 'notes', 'image', 'serialNumber']

// ------------------------------------------------------------ gyro advisor

// The user's answers about the plane, kept in this browser per model name.
const advisorProfile = ref({ ...DEFAULT_PROFILE })
let profileKey = ''
function loadProfile(m) {
  profileKey = `srm-editor.advisor.${m.doc.name || m.fileName}`
  let saved = null
  try {
    saved = JSON.parse(localStorage.getItem(profileKey) || 'null')
  } catch {
    saved = null
  }
  advisorProfile.value = { ...DEFAULT_PROFILE, ...saved }
}
watch(advisorProfile, (p) => {
  if (!profileKey) return
  try {
    if (p.type) localStorage.setItem(profileKey, JSON.stringify(p))
  } catch {
    // storage full or blocked: answers just aren't remembered
  }
}, { deep: true })

const advisorSetup = computed(() => (model.value ? readSetup(srmBlocks.value) : null))

// Checks shown on the gain pages themselves, once a plane type is chosen.
const NOTE_PAGES = { as3xSettings: ['rate'], as6xSettings: ['att', 'env'] }
const pageNotes = computed(() => {
  const areas = NOTE_PAGES[current.value?.section?.block?.name]
  if (!areas || !advisorSetup.value || !advisorProfile.value.type) return []
  return checkSetup(advisorSetup.value, advisorProfile.value).filter((n) => areas.includes(n.area))
})
function gotoBlock(name) {
  const p = pages.value.find((x) => x.section?.block?.name === name)
  if (p) page.value = p.id
}

function open(text, fileName, encoding = 'utf-8') {
  loadError.value = ''
  saveNote.value = ''
  try {
    const m = loadSrm(text)
    model.value = reactive({
      fileName,
      encoding,
      text: markRaw({ value: text }),
      doc: m.doc,
      origDoc: markRaw(structuredClone(m.doc)),
      warnings: m.warnings,
      legacy: m.legacy,
      style: markRaw(m.style),
      source: m.source,
      sections: m.sections.map((s) => ({
        key: s.key,
        block: s.block ? markRaw(s.block) : null,
        original: markRaw(s.original),
        bytes: markRaw(s.bytes ?? s.original),
        value: s.value,
        origValue: s.value ? markRaw(structuredClone(s.value)) : null,
      })),
    })
    loadProfile(model.value)
    page.value = 'meta'
  } catch (e) {
    loadError.value = `${fileName}: ${e.message}`
  }
}

async function openFile(file) {
  if (!file) return
  if (isDirty.value && !confirm('Discard unsaved changes and open another file?')) return
  const { text, encoding } = decodeSrmBytes(new Uint8Array(await file.arrayBuffer()))
  open(text, file.name, encoding)
}

function onPick(ev) {
  openFile(ev.target.files?.[0])
  ev.target.value = ''
}

function onDrop(ev) {
  dragging.value = false
  openFile(ev.dataTransfer?.files?.[0])
}

// ------------------------------------------------------------ change tracking

function curBytes(s) {
  try {
    return sectionBytes(s)
  } catch {
    return s.original
  }
}

const sectionStats = computed(() => {
  const m = model.value
  if (!m) return {}
  const out = {}
  for (const s of m.sections) {
    const b = curBytes(s)
    let n = 0
    for (let i = 0; i < b.length; i++) if (b[i] !== s.original[i]) n++
    out[s.key] = { bytes: b, changed: n }
  }
  return out
})

const metaChanged = computed(() => {
  const m = model.value
  return m ? META_KEYS.filter((k) => m.doc[k] !== m.origDoc[k]) : []
})

const isDirty = computed(
  () => !!model.value && (metaChanged.value.length > 0 || Object.values(sectionStats.value).some((s) => s.changed)),
)

function diffPaths(a, b, path, out) {
  if (a !== null && typeof a === 'object') {
    for (const k of Object.keys(a)) {
      diffPaths(a[k], b?.[k], Array.isArray(a) ? `${path}[${k}]` : path ? `${path}.${k}` : k, out)
    }
  } else if (a !== b) {
    out.push({ path, from: b, to: a })
  }
}

const changes = computed(() => {
  const m = model.value
  if (!m) return []
  const out = metaChanged.value.map((k) => ({
    path: k,
    from: k === 'image' ? '(picture)' : m.origDoc[k],
    to: k === 'image' ? '(new picture)' : m.doc[k],
  }))
  for (const s of m.sections) {
    if (s.block) diffPaths(s.value, s.origValue, s.block.name === 'root' ? '' : s.block.name, out)
    else if (sectionStats.value[s.key]?.changed) out.push({ path: `section ${s.key}`, from: 'hex', to: 'edited hex' })
  }
  return out
})

// One page per editable unit. A sectioned file gives one page per section; a
// single-blob file (AR636 layout, one "root" block) gives one page per member
// of that root, all editing the same section.
const pages = computed(() => {
  const m = model.value
  if (!m) return []
  const out = []
  for (const s of m.sections) {
    if (s.block?.name === 'root') {
      out.push(...blobPages(s))
    } else if (s.block) {
      const info = SECTION_INFO[s.block.name] ?? {}
      out.push({
        id: s.key, section: s, field: s.block, parent: s, k: 'value', orig: s.origValue, path: s.block.name,
        title: sectionTitle(s.block.name), internal: `${s.block.name} · section ${s.key}`,
        note: info.note, group: info.group ?? 'Other', changed: !!sectionStats.value[s.key]?.changed,
      })
    } else {
      out.push({
        id: s.key, section: s, field: null, title: `Section ${s.key}`, internal: `unmapped · section ${s.key}`,
        group: 'Other', changed: !!sectionStats.value[s.key]?.changed,
      })
    }
  }
  return out
})

// Pages for a single-blob file. Its root block is split into its members; a
// large member that itself contains blocks (the DXe "model" and "cp") is split
// further, with its plain values gathered on one "general" page.
const SPLIT_ABOVE = 600 // bytes
function blobPages(s) {
  const infos = BLOB_INFO[s.block.layout] ?? {}
  const out = []
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const page = (path, field, parent, k, orig, extra = {}) => {
    const name = path.join('.')
    const info = infos[name] ?? {}
    out.push({
      id: `${s.key}/${name}${extra.general ? '#' : ''}`, section: s, field, parent, k, orig,
      path: `${s.block.layout}:${path.filter((p) => p !== 'general').join('.')}`,
      title: info.title ?? field.name, note: info.note, group: info.group ?? 'Model',
      internal: `${name || 'root'}${extra.general ? ' (plain values)' : ''} · offset ${field.offset}, ${field.size} bytes`,
      changed: extra.keys
        ? extra.keys.some((key) => !same(parent[k][key], orig[key]))
        : !same(parent[k], orig),
      keys: extra.keys,
    })
  }
  const walk = (field, parent, k, orig, path) => {
    const kids = field.children.filter((c) => !RESERVED.test(c.name))
    const plain = kids.filter((c) => !c.isBlock)
    if (plain.length && path.length) {
      // A block-shaped view of just the plain members, editing the same object.
      const view = { name: field.name, key: field.key, isBlock: true, type: null, dims: [], children: plain, offset: field.offset, size: field.size }
      page([...path, 'general'], view, parent, k, orig, { general: true, keys: plain.map((c) => c.key) })
    }
    for (const c of kids.filter((x) => x.isBlock)) {
      const value = parent[k]
      if (!c.dims.length && c.size > SPLIT_ABOVE && c.children.some((x) => x.isBlock)) {
        walk(c, value, c.key, orig[c.key], [...path, c.name])
      } else {
        page([...path, c.name], c, value, c.key, orig[c.key])
      }
    }
  }
  walk(s.block, s, 'value', s.origValue, [])
  return out
}

const current = computed(() => pages.value.find((p) => p.id === page.value) ?? null)

const nav = computed(() => {
  const groups = new Map(GROUP_ORDER.map((g) => [g, []]))
  for (const p of pages.value) {
    if (!groups.has(p.group)) groups.set(p.group, [])
    groups.get(p.group).push(p)
  }
  return [...groups].filter(([, list]) => list.length)
})

function resetPage(p) {
  if (p.keys) {
    for (const key of p.keys) p.parent[p.k][key] = structuredClone(toRaw(p.orig[key]))
  } else if (p.field && p.section.block?.name === 'root') {
    p.parent[p.k] = structuredClone(toRaw(p.orig))
  } else {
    resetSection(p.section)
  }
}

function resetSection(s) {
  if (s.block) s.value = structuredClone(toRaw(s.origValue))
  s.bytes = s.original
}

function resetAll() {
  if (!confirm('Revert every change since the file was opened?')) return
  open(model.value.text.value, model.value.fileName, model.value.encoding)
}

function setHex(s, bytes) {
  s.bytes = markRaw(bytes)
}

// ---------------------------------------------------------------------- save

function fileNameFor(m) {
  const base = (m.doc.name || 'model').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'model'
  return `${base}.srm`
}

async function save() {
  const m = model.value
  let text
  try {
    text = saveSrm(m)
  } catch (e) {
    saveNote.value = `Not saved: ${e.message}`
    return
  }
  const name = fileNameFor(m)
  const blob = new Blob([encodeSrmText(text, m.encoding)], { type: 'application/json' })
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'Spektrum model', accept: { 'application/json': ['.srm'] } }],
      })
      const w = await handle.createWritable()
      await w.write(blob)
      await w.close()
      saveNote.value = `Saved ${handle.name}`
      return
    } catch (e) {
      if (e.name === 'AbortError') return
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  saveNote.value = `Downloaded ${name}`
}

function onBeforeUnload(e) {
  if (isDirty.value) {
    e.preventDefault()
    e.returnValue = ''
  }
}
function onKey(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && model.value) {
    e.preventDefault()
    save()
  }
}
onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('keydown', onKey)
})

const fmt = (v) => (typeof v === 'string' ? JSON.stringify(v.length > 40 ? v.slice(0, 40) + '…' : v) : v)
</script>

<template>
  <div
    class="app"
    :class="{ dragging }"
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="onDrop"
  >
    <header class="topbar">
      <div class="brand">
        <img class="brand-logo" :src="logoUrl" alt="" width="30" height="30" />
        <div>
          <strong>SRM Editor</strong>
          <span class="sub">Spektrum receiver model files</span>
        </div>
      </div>
      <div v-if="model" class="file-info">
        <span class="file-name">{{ model.fileName }}</span>
        <span v-if="isDirty" class="dirty">{{ changes.length }} change{{ changes.length === 1 ? '' : 's' }}</span>
      </div>
      <div class="actions">
        <label class="button">
          Open .srm…
          <input type="file" accept=".srm,application/json" hidden @change="onPick" />
        </label>
        <button :class="{ active: showReceiver }" @click="toggleReceiver">Receiver…</button>
        <button v-if="model" :disabled="!isDirty" @click="resetAll">Revert all</button>
        <button v-if="model" class="primary" @click="save">Save .srm</button>
      </div>
    </header>

    <div v-if="loadError" class="banner error">{{ loadError }}</div>
    <div v-if="saveNote" class="banner info" @click="saveNote = ''">{{ saveNote }}</div>

    <main v-if="!model" class="empty">
      <div class="drop">
        <h1>Open a Spektrum <code>.srm</code> model file</h1>
        <p>Drop it here or use <em>Open .srm…</em>. The file stays in your browser and is not uploaded anywhere.</p>
        <p class="muted">
          Decoded field by field: Smart/AS3X+ receiver files (parameter version 0x04 and 0x05: AR637T, AR630,
          AR631, AR8360T and similar) and AR636-family files (product 0xD9/0xDB). Other .srm files open with
          metadata and raw hex editing.
        </p>
        <p class="muted">
          For AR637T-family files, the <strong>Gyro advisor</strong> (under Stability) suggests starting gains from
          Spektrum's factory presets for similar planes and checks the current settings.
        </p>
      </div>

      <section class="start-card">
        <h2>Or read straight from the receiver</h2>
        <p class="muted">
          With the Spektrum USB programmer cable (SPMA3065) the editor reads and writes an AR637T-family receiver
          directly, without Spektrum Programmer. The cable powers the receiver: leave the flight battery
          disconnected.
        </p>

        <ol v-if="platform === 'windows'">
          <li>
            <a class="button primary" :href="HELPER_DOWNLOAD">Download spm-helper.exe</a>
            <span class="muted"> (Windows, no installer;
              <a :href="HELPER_RELEASES" target="_blank" rel="noopener">all versions and checksums</a>)</span>
          </li>
          <li>
            Run it. Windows may warn about an unknown publisher the first time: <em>More info</em> →
            <em>Run anyway</em>. It sits as a tray icon next to the clock; its menu has
            <em>Start with Windows</em> and <em>Quit</em>.
          </li>
          <li>Close Spektrum Programmer (only one program can use the cable at a time) and plug in the cable and
            receiver.</li>
          <li>Click <button class="link" @click="toggleReceiver">Receiver…</button> and <em>Connect</em>.</li>
        </ol>
        <template v-else-if="platform === 'ios'">
          <p class="warn-text">
            Browsers on iPhone and iPad cannot use USB devices. Use a computer, or Chrome on an Android device.
          </p>
        </template>
        <template v-else>
          <ol>
            <li v-if="!webUsb" class="warn-text">This browser cannot reach USB devices: open the editor in Chrome or
              Edge.</li>
            <li v-if="platform === 'linux'">Allow your user to access the cable (a udev rule for USB ID
              <code>0403:7c48</code>).</li>
            <li>Plug in the cable and receiver.</li>
            <li>Click <button class="link" @click="toggleReceiver">Receiver…</button>, then <em>Connect</em> and pick the
              cable. No helper program is needed here.</li>
          </ol>
          <p class="muted small">This way (WebUSB) has not been tested with a real receiver yet.</p>
        </template>
      </section>
    </main>

    <div v-else class="layout">
      <nav class="sidebar">
        <button class="nav-item" :class="{ active: page === 'meta', changed: metaChanged.length }" @click="page = 'meta'">
          Model info
        </button>
        <template v-for="[group, list] in nav" :key="group">
          <div class="nav-group">{{ group }}</div>
          <button
            v-if="group === 'Stability' && advisorSetup"
            class="nav-item advisor-link" :class="{ active: page === 'advisor' }" @click="page = 'advisor'"
          >
            Gyro advisor
          </button>
          <button
            v-for="p in list" :key="p.id"
            class="nav-item"
            :class="{ active: page === p.id, changed: p.changed }"
            @click="page = p.id"
          >
            {{ p.title }}
          </button>
        </template>
        <div class="nav-group">Review</div>
        <button class="nav-item" :class="{ active: page === 'changes' }" @click="page = 'changes'">
          Changes ({{ changes.length }})
        </button>
        <div class="sidebar-opts">
          <label><input v-model="showReserved" type="checkbox" /> Show reserved (rfu) fields</label>
          <label><input v-model="showHex" type="checkbox" /> Show raw hex</label>
        </div>
      </nav>

      <main class="content">
        <div v-for="w in model.warnings" :key="w" class="banner warn">{{ w }}</div>

        <template v-if="page === 'meta'">
          <h2>Model info</h2>
          <ModelMeta :doc="model.doc" :orig-doc="model.origDoc" />
        </template>

        <template v-else-if="page === 'advisor'">
          <GyroAdvisor :blocks="srmBlocks" :profile="advisorProfile" @goto="gotoBlock" />
        </template>

        <template v-else-if="page === 'changes'">
          <h2>Changes since opening</h2>
          <p v-if="!changes.length" class="muted">No changes yet.</p>
          <table v-else class="changes">
            <thead><tr><th>Field</th><th>Was</th><th>Now</th></tr></thead>
            <tbody>
              <tr v-for="c in changes" :key="c.path">
                <td><code>{{ c.path }}</code></td><td>{{ fmt(c.from) }}</td><td>{{ fmt(c.to) }}</td>
              </tr>
            </tbody>
          </table>
        </template>

        <template v-else-if="current">
          <div class="section-head">
            <div>
              <h2>{{ current.title }}</h2>
              <div class="muted">
                <code>{{ current.internal }}</code>
                <template v-if="!current.field || current.field === current.section.block">
                  · {{ current.section.original.length }} bytes
                </template>
                <template
                  v-if="current.field === current.section.block && current.section.original.length > current.field.size"
                >
                  · last {{ current.section.original.length - current.field.size }} bytes not in schema (kept as-is)
                </template>
              </div>
              <p v-if="current.note" class="muted">{{ current.note }}</p>
            </div>
            <button :disabled="!current.changed" @click="resetPage(current)">Revert page</button>
          </div>

          <div v-if="pageNotes.length" class="page-notes">
            <p v-for="(n, i) in pageNotes" :key="i" class="rp-note" :class="{ warn: n.level === 'warn' }">{{ n.text }}</p>
            <button class="link" @click="page = 'advisor'">Open the Gyro advisor</button>
          </div>

          <FieldEditor
            v-if="current.field"
            :key="current.id"
            :field="current.field" :parent="current.parent" :k="current.k" :orig="current.orig"
            :show-reserved="showReserved" :path="current.path" root
          />
          <p v-if="current.field" class="hint">
            Changed values are highlighted. Hover a field for its type and range; double-click a changed field to
            revert it. Values may be typed in hex (0x…).
          </p>

          <details v-if="current.field" class="hex-details" :open="showHex">
            <summary>Raw bytes</summary>
            <HexView
              :bytes="sectionStats[current.section.key].bytes" :original="current.section.original"
              :from="current.field === current.section.block ? 0 : current.field.offset"
              :to="current.field === current.section.block ? undefined : current.field.offset + current.field.size"
            />
          </details>
          <HexView
            v-else
            :bytes="sectionStats[current.section.key].bytes" :original="current.section.original" editable
            @update="(b) => setHex(current.section, b)"
          />
        </template>
      </main>
    </div>

    <aside v-if="receiverUsed" v-show="showReceiver" class="receiver-drawer">
      <ReceiverPanel
        :model="model" :stats="sectionStats" :dirty="isDirty"
        @open="(text, name) => open(text, name)" @close="showReceiver = false"
      />
    </aside>

    <footer class="footer">
      Codec based on the schema embedded in Spektrum Programmer; schema parser ported from
      <a href="https://github.com/pefman/REA-Spektrum-PC-Programmer" target="_blank" rel="noopener">REA-Spektrum-PC-Programmer</a>
      (GPL-3.0). Not affiliated with Horizon Hobby. Check every setting on the bench with props off before flying.
    </footer>
  </div>
</template>
