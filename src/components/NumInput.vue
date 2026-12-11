<script setup>
import { computed, ref, watch } from 'vue'
import { TYPE_RANGE } from '../lib/srm.js'
import { isChannelLike, showsHex } from '../lib/labels.js'

// Edits parent[k] in place; `orig` is the value when the file was opened.
const props = defineProps({
  parent: { type: [Object, Array], required: true },
  k: { type: [String, Number], required: true },
  type: { type: String, required: true },
  name: { type: String, default: '' },
  orig: { type: Number, default: undefined },
  label: { type: String, default: '' },
})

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
  if (showsHex(props.name)) parts.push(`hex 0x${(value.value >>> 0).toString(16).toUpperCase()}`)
  if (isChannelLike(props.name)) parts.push('255 = not assigned')
  if (changed.value) parts.push(`was ${props.orig} (double-click to revert)`)
  if (invalid.value) parts.push('invalid: press Esc to cancel')
  return parts.join(' · ')
})
</script>

<template>
  <label class="num" :class="{ changed, invalid }" :title="title">
    <span v-if="label" class="num-label">{{ label }}</span>
    <input
      v-model="text"
      inputmode="numeric"
      spellcheck="false"
      :aria-label="label || name"
      @change="commit"
      @keydown.enter="commit"
      @keydown.esc="text = String(value); invalid = false"
      @dblclick="revert"
    />
    <span v-if="showsHex(name)" class="hex-hint">0x{{ (value >>> 0).toString(16).toUpperCase() }}</span>
    <span v-else-if="isChannelLike(name) && value === 255" class="hex-hint">off</span>
  </label>
</template>
