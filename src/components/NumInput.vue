<script setup>
import { computed, ref, watch } from 'vue'
import { TYPE_RANGE } from '../lib/srm.js'
import { fieldEnum, fieldNote, isChannelLike, showsHex } from '../lib/labels.js'

// Edits parent[k] in place; `orig` is the value when the file was opened.
// Fields with named values (see fieldEnum) are shown as a drop-down.
const props = defineProps({
  parent: { type: [Object, Array], required: true },
  k: { type: [String, Number], required: true },
  type: { type: String, required: true },
  name: { type: String, default: '' },
  orig: { type: Number, default: undefined },
  label: { type: String, default: '' },
  path: { type: String, default: '' },
})

const named = computed(() => fieldEnum(props.path))
// The listed values, plus the current and original values if they are not
// listed, so that an unknown value is shown as-is and never changed silently.
const options = computed(() => {
  if (!named.value) return []
  const opts = named.value.options.slice()
  for (const v of [value.value, props.orig]) {
    if (v !== undefined && !opts.some((o) => o.value === v)) opts.push({ value: v, label: `${v} (unknown)` })
  }
  return opts
})
const nameOf = (v) => options.value.find((o) => o.value === v)?.label ?? String(v)
function pick(ev) {
  props.parent[props.k] = Number(ev.target.value)
}

const range = computed(() => TYPE_RANGE[props.type] ?? [-Infinity, Infinity])
const value = computed(() => props.parent[props.k])
const changed = computed(() => props.orig !== undefined && value.value !== props.orig)
const text = ref(String(value.value))
const invalid = ref(false)

watch(value, (v) => {
  if (Number(text.value) !== v) text.value = String(v)
  invalid.value = false
})

function commit() {
  const t = text.value.trim()
  const n = /^-?0x[0-9a-f]+$/i.test(t) ? parseInt(t, 16) : Number(t)
  const [lo, hi] = range.value
  if (t === '' || !Number.isInteger(n) || n < lo || n > hi) {
    invalid.value = true
    return
  }
  invalid.value = false
  props.parent[props.k] = n
  text.value = String(n)
}

function revert() {
  if (props.orig !== undefined) props.parent[props.k] = props.orig
}

const title = computed(() => {
  const parts = [`${props.type}, ${range.value[0]}..${range.value[1]}`]
  if (named.value) parts.push(`stored value ${value.value}`)
  if (named.value?.note) parts.push(named.value.note)
  const note = fieldNote(props.path)
  if (note) parts.push(note)
  if (showsHex(props.name)) parts.push(`hex 0x${(value.value >>> 0).toString(16).toUpperCase()}`)
  if (!named.value && isChannelLike(props.name)) parts.push('255 = not assigned')
  if (changed.value) {
    const was = named.value ? `${nameOf(props.orig)} (${props.orig})` : props.orig
    parts.push(`was ${was} (double-click to revert)`)
  }
  if (invalid.value) parts.push('invalid: press Esc to cancel')
  return parts.join(' · ')
})
</script>

<template>
  <label class="num" :class="{ changed, invalid, named: !!named }" :title="title" @dblclick="revert">
    <span v-if="label" class="num-label">{{ label }}</span>
    <select v-if="named" :value="value" :aria-label="label || name" @change="pick">
      <option v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</option>
    </select>
    <input
      v-else
      v-model="text"
      inputmode="numeric"
      spellcheck="false"
      :aria-label="label || name"
      @change="commit"
      @keydown.enter="commit"
      @keydown.esc="text = String(value); invalid = false"
    />
    <span v-if="!named && showsHex(name)" class="hex-hint">0x{{ (value >>> 0).toString(16).toUpperCase() }}</span>
    <span v-else-if="!named && isChannelLike(name) && value === 255" class="hex-hint">off</span>
  </label>
</template>
