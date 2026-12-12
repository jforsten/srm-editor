<script setup>
// Receiver mounting as one of the receiver's 24 orientation positions; sets
// xSource / ySource / zSource together. Other combinations are kept as-is.
import { computed } from 'vue'
import OrientationIcon from './OrientationIcon.vue'
import { ORIENTATIONS, findOrientation } from '../lib/labels.js'

const props = defineProps({
  value: { type: Object, required: true }, // orientation block, edited in place
  orig: { type: Object, default: undefined },
})

const cur = computed(() => findOrientation(props.value))
const was = computed(() => findOrientation(props.orig))
const raw = (v) => `x ${v.xSource}, y ${v.ySource}, z ${v.zSource}`
const changed = computed(
  () => props.orig !== undefined && ['xSource', 'ySource', 'zSource'].some((k) => props.value[k] !== props.orig[k]),
)

function set(o) {
  props.value.xSource = o.x
  props.value.ySource = o.y
  props.value.zSource = o.z
}
function pick(ev) {
  const o = ORIENTATIONS[Number(ev.target.value)]
  if (o) set(o)
}
function revert() {
  if (!props.orig) return
  for (const k of ['xSource', 'ySource', 'zSource']) props.value[k] = props.orig[k]
}
</script>

<template>
  <div class="orientation">
    <div class="orientation-current">
      <OrientationIcon v-if="cur" :pos="cur.pos" class="big" />
      <div>
        <label
          class="num named" :class="{ changed }" :title="changed ? 'Double-click to revert' : ''" @dblclick="revert"
        >
          <span class="num-label">Mounting</span>
          <select :value="cur ? cur.pos - 1 : -1" aria-label="Receiver mounting" @change="pick">
            <option v-if="!cur" :value="-1" disabled>Not a standard position ({{ raw(value) }})</option>
            <option v-for="(o, i) in ORIENTATIONS" :key="o.pos" :value="i">
              {{ o.label }}{{ o.unconfirmed ? ' (?)' : '' }}
            </option>
          </select>
        </label>
        <div v-if="changed" class="muted orientation-was">was {{ was ? was.label : raw(orig) }}</div>
        <p class="muted orientation-note">
          Seen from behind and above, nose away from you. The light patch is the label; the coloured wires are
          the servo leads. Positions with left or right in them (?) could be mirrored; up, down, front and back
          are confirmed on an AR637T+.
        </p>
      </div>
    </div>
    <details class="orientation-all">
      <summary>All 24 positions</summary>
      <div class="orientation-grid">
        <button
          v-for="o in ORIENTATIONS" :key="o.pos" type="button"
          :class="{ active: cur && cur.pos === o.pos }" :title="o.label" :aria-pressed="cur && cur.pos === o.pos"
          @click="set(o)"
        >
          <OrientationIcon :pos="o.pos" />
          <span>Pos {{ o.pos }}{{ o.unconfirmed ? ' ?' : '' }}</span>
        </button>
      </div>
    </details>
  </div>
</template>
