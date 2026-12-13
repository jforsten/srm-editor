<script setup>
// Model setup: the control-surface layout read from cpSettings.surfaceSettings,
// named with the transmitter's Wing type / Tail type and drawn as an airplane
// with each surface labelled by its receiver port, plus the layouts the editor
// recognises with this model's one marked. Read-only; it follows edits to the
// surface table below.
import { computed } from 'vue'
import AircraftLayout from './AircraftLayout.vue'
import { EXAMPLE_LAYOUTS, PART_LABEL, ROLE_LABEL, detectLayout } from '../lib/surfaces.js'
import { channelName } from '../lib/labels.js'

const props = defineProps({
  cp: { type: Object, required: true }, // cpSettings value
})

const layout = computed(() => detectLayout(props.cp.surfaceSettings))
const sideName = { L: 'left', R: 'right' }

const rows = computed(() => {
  const L = layout.value
  const out = L.motor.map((m) => ({ port: m.port, what: 'Throttle', role: 'motor', src: m.sourceCh, w: '' }))
  for (const s of L.surfaces) {
    const p = L.ports.find((x) => x.port === s.port)
    const side = s.side === 'both' ? '' : ` (${sideName[s.side]})`
    const w = ['roll', 'pitch', 'yaw'].map((a, i) => (p.weights[i] ? `${a} ${p.weights[i]}%` : '')).filter(Boolean).join(', ')
    out.push({ port: s.port, what: `${PART_LABEL[s.part]}${side}`, role: s.role, src: p.sourceCh, w })
  }
  for (const p of L.odd) {
    const w = ['roll', 'pitch', 'yaw'].map((a, i) => (p.weights[i] ? `${a} ${p.weights[i]}%` : '')).filter(Boolean)
    out.push({ port: p.port, what: 'Unusual mix', role: 'odd', src: p.sourceCh, w: [...(p.throttle ? ['throttle'] : []), ...w].join(', ') })
  }
  return out.sort((a, b) => a.port - b.port)
})
const hasPairs = computed(() => layout.value.surfaces.some((s) => s.side !== 'both'))

const matched = computed(() => EXAMPLE_LAYOUTS.some((e) => e.layout.type === layout.value.type))
const hasSurfaces = computed(() => layout.value.surfaces.length > 0)
const abVariant = computed(() => {
  const k = [layout.value.wing.kind === 'delta' && 'Elevon', layout.value.tail.kind === 'vtail' && 'V-Tail',
    layout.value.tail.kind === 'taileron' && 'Taileron'].filter(Boolean)
  return k.join(' and ')
})
</script>

<template>
  <div class="model-layout">
    <div class="model-layout-main">
      <AircraftLayout :layout="layout" class="big" />
      <div>
        <div class="model-type">
          <div><span class="muted">Wing type</span><b>{{ layout.wing.label }}</b></div>
          <div><span class="muted">Tail type</span><b>{{ layout.tail.label }}</b></div>
        </div>
        <p class="muted model-layout-note">
          <template v-if="!hasSurfaces">No port has a gyro axis weight, so the layout cannot be told from this file.</template>
          <template v-else>
            These are the transmitter's Aircraft Type choices this layout corresponds to.
            <template v-if="abVariant">On the transmitter {{ abVariant }} comes as A or B (the mixing direction); the file does not say which.</template>
            <template v-if="layout.wing.kind === 'dual'">Flaperon and aileron + flap wings look the same here: flaps have no gyro axis.</template>
            <template v-if="!matched">This combination is not one of the layouts below.</template>
          </template>
        </p>
        <table class="model-layout-ports">
          <tbody>
            <tr v-for="r in rows" :key="`${r.port}${r.what}`">
              <th>P{{ r.port }}</th>
              <td><span :class="['swatch', `r-${r.role}`]"></span>{{ r.what }}</td>
              <td class="muted">{{ r.src === 255 || r.src === undefined ? '' : `← ${channelName(r.src)}` }}</td>
              <td class="muted">{{ r.w }}</td>
            </tr>
            <tr v-if="!rows.length"><td class="muted">No output port has a throttle or gyro weight.</td></tr>
          </tbody>
        </table>
        <p class="muted model-layout-note">
          Read from the surface table below (Surface settings: throttle weight and axis weights roll / pitch /
          yaw); it updates as you edit it. Colours: <span class="swatch r-roll"></span>roll
          <span class="swatch r-pitch"></span>pitch <span class="swatch r-yaw"></span>yaw
          <span class="swatch r-mix"></span>mixed.
          <template v-if="hasPairs">
            The file does not say which port of a pair is left or right; the usual Spektrum port order is shown.
          </template>
          Flaps have no gyro axis and do not appear here.
        </p>
      </div>
    </div>
    <div class="model-layout-all">
      <div class="muted model-layout-caption">
        Layouts the editor recognises, named by Wing type and Tail type<template v-if="matched">; this model's is marked</template>.
        The <code>modelType</code> byte further down does not hold this: it is 0 in all of Spektrum's receiver files,
        whatever the layout. The receiver keeps only the per-port weights.
      </div>
      <div class="model-layout-grid">
        <div v-for="e in EXAMPLE_LAYOUTS" :key="e.layout.type" :class="['tile', { active: e.layout.type === layout.type }]">
          <span v-if="e.layout.type === layout.type" class="tile-badge">This model</span>
          <AircraftLayout :layout="e.layout" />
          <span><span class="muted">Wing</span> {{ e.layout.wing.label }}</span>
          <span><span class="muted">Tail</span> {{ e.layout.tail.label }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
