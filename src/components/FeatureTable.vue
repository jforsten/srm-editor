<script setup>
// Per-flight-mode features (generalStabilitySettings.stabilityFeatures) as a
// table: one row per flight mode, one column per feature bit. Bits the editor
// does not know are kept and shown in the raw value.
import { computed, inject } from 'vue'
import NumInput from './NumInput.vue'
import { FEATURE_FLAGS, KNOWN_FEATURE_BITS, SAFE_MODE_MASK, SAFE_MODES, channelName } from '../lib/labels.js'

const props = defineProps({
  flags: { type: Array, required: true }, // 10 values, edited in place
  orig: { type: Array, default: undefined },
  type: { type: String, required: true },
})

// Other sections of the open file, by block name (provided by App).
const blocks = inject('srmBlocks', computed(() => ({})))

const switchInfo = computed(() => {
  const cp = blocks.value.cpSettings
  if (!cp) return null
  const chs = [].concat(cp.flightModeCh).filter((c) => c !== 255)
  const max = cp.maxFlightModes
  return { channels: chs.map(channelName), enabled: Number.isInteger(max) ? max + 1 : 10 }
})

const enabled = (i) => !switchInfo.value || i < switchInfo.value.enabled
const has = (i, bit) => (props.flags[i] & bit) !== 0
const safeMode = (i) => props.flags[i] & SAFE_MODE_MASK
const safeOptions = (i) => {
  const v = safeMode(i)
  return SAFE_MODES.some((o) => o.value === v) ? SAFE_MODES : [...SAFE_MODES, { value: v, label: 'Both (0x6)' }]
}
const unknownBits = (i) => props.flags[i] & ~KNOWN_FEATURE_BITS

function setBit(i, bit, on) {
  props.flags[i] = ((props.flags[i] & ~bit) | (on ? bit : 0)) >>> 0
}
function setSafe(i, v) {
  props.flags[i] = ((props.flags[i] & ~SAFE_MODE_MASK) | Number(v)) >>> 0
}

const origHas = (i, bit) => props.orig && (props.orig[i] & bit) !== 0
const cellChanged = (i, mask) => props.orig !== undefined && ((props.flags[i] ^ props.orig[i]) & mask) !== 0
const rowChanged = (i) => props.orig !== undefined && props.flags[i] !== props.orig[i]
function revertRow(i) {
  if (props.orig) props.flags[i] = props.orig[i]
}
</script>

<template>
  <div class="features">
    <p v-if="switchInfo" class="muted features-switch">
      <template v-if="switchInfo.channels.length">
        Flight-mode switch: <strong>{{ switchInfo.channels.join(', ') }}</strong>
      </template>
      <template v-else>No flight-mode switch assigned (Model setup → Flight mode ch)</template>
      · enabled modes: <strong>FM1{{ switchInfo.enabled > 1 ? `–FM${switchInfo.enabled}` : ' only' }}</strong>
    </p>
    <div class="table-wrap">
      <table class="grid features-grid">
        <thead>
          <tr>
            <th></th>
            <th :title="FEATURE_FLAGS[0].note">AS3X</th>
            <th>SAFE</th>
            <th v-for="fl in FEATURE_FLAGS.slice(1)" :key="fl.key" :title="fl.note">
              {{ fl.label }}<sup v-if="fl.note">?</sup>
            </th>
            <th title="The whole value; unknown bits are kept">Raw</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(v, i) in flags" :key="i"
            :class="{ disabled: !enabled(i), changed: rowChanged(i) }"
            :title="enabled(i) ? '' : 'Not an enabled flight mode'"
          >
            <th @dblclick="revertRow(i)" :title="rowChanged(i) ? 'Double-click to revert this mode' : ''">FM{{ i + 1 }}</th>
            <td :class="{ changed: cellChanged(i, 0x01) }">
              <input
                type="checkbox" :checked="has(i, 0x01)" :aria-label="`FM${i + 1} AS3X`"
                :title="cellChanged(i, 0x01) ? `was ${origHas(i, 0x01) ? 'on' : 'off'}` : ''"
                @change="setBit(i, 0x01, $event.target.checked)"
              />
            </td>
            <td :class="{ changed: cellChanged(i, SAFE_MODE_MASK) }">
              <select :value="safeMode(i)" :aria-label="`FM${i + 1} SAFE mode`" @change="setSafe(i, $event.target.value)">
                <option v-for="o in safeOptions(i)" :key="o.value" :value="o.value">{{ o.label }}</option>
              </select>
            </td>
            <td v-for="fl in FEATURE_FLAGS.slice(1)" :key="fl.key" :class="{ changed: cellChanged(i, fl.bit) }">
              <input
                type="checkbox" :checked="has(i, fl.bit)" :aria-label="`FM${i + 1} ${fl.label}`"
                :title="cellChanged(i, fl.bit) ? `was ${origHas(i, fl.bit) ? 'on' : 'off'}` : ''"
                @change="setBit(i, fl.bit, $event.target.checked)"
              />
            </td>
            <td class="raw">
              <NumInput :parent="flags" :k="i" :type="type" name="stabilityFeatureFlags" :orig="orig?.[i]" />
              <span v-if="unknownBits(i)" class="hex-hint" title="Bits the editor has no name for">
                +0x{{ (unknownBits(i) >>> 0).toString(16).toUpperCase() }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="muted features-note">
      Columns follow the receiver's F-Mode Setup menu. Columns marked ? are inferred from Spektrum's presets.
      Rows after the last enabled mode are greyed out.
    </p>
  </div>
</template>
