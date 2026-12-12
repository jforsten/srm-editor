<script setup>
// Model setup: the control-surface layout read from cpSettings.surfaceSettings,
// drawn as an airplane with each surface labelled by its receiver port, plus a
// gallery of the layouts the editor recognises. Read-only; it follows edits to
// the surface table below.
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

const examples = EXAMPLE_LAYOUTS.map((e) => ({ name: e.name, layout: detectLayout(e.surfaces) }))
const same = (a, b) => a.wing.label === b.wing.label && a.tail.label === b.tail.label
</script>

<template>
  <div class="model-layout">
    <div class="model-layout-main">
      <AircraftLayout :layout="layout" class="big" />
      <div>
        <div class="model-layout-title">
          {{ layout.wing.label }} · {{ layout.tail.label }}
        </div>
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
    <details class="model-layout-all">
      <summary>Layouts the editor recognises</summary>
      <div class="model-layout-grid">
        <div v-for="e in examples" :key="e.name" :class="['tile', { active: same(e.layout, layout) }]">
          <AircraftLayout :layout="e.layout" />
          <span>{{ e.name }}</span>
        </div>
      </div>
    </details>
  </div>
</template>
