<script setup>
import { computed, ref, watch } from 'vue'
import { bytesToHex, hexToBytes } from '../lib/srm.js'

const props = defineProps({
  bytes: { type: Uint8Array, required: true },
  original: { type: Uint8Array, required: true },
  editable: { type: Boolean, default: false },
  // Optional byte range to show (e.g. one block of a larger section).
  from: { type: Number, default: 0 },
  to: { type: Number, default: undefined },
})
const emit = defineEmits(['update'])

const end = computed(() => Math.min(props.to ?? props.bytes.length, props.bytes.length))

const rows = computed(() => {
  const out = []
  for (let off = props.from; off < end.value; off += 16) {
    const cells = []
    for (let i = off; i < Math.min(off + 16, end.value); i++) {
      cells.push({
        i,
        hex: props.bytes[i].toString(16).toUpperCase().padStart(2, '0'),
        changed: props.bytes[i] !== props.original[i],
      })
    }
    out.push({ off, cells })
  }
  return out
})
const changedCount = computed(() => rows.value.reduce((n, r) => n + r.cells.filter((c) => c.changed).length, 0))

// Free-form hex editing, used for sections the schema does not describe.
const draft = ref('')
const error = ref('')
watch(() => props.bytes, (b) => { draft.value = bytesToHex(b).replace(/(.{32})/g, '$1\n').trim() }, { immediate: true })

function apply() {
  try {
    const next = hexToBytes(draft.value.replace(/\s+/g, ''))
    if (next.length !== props.original.length) {
      throw new Error(`length must stay ${props.original.length} bytes (got ${next.length})`)
    }
    error.value = ''
    emit('update', next)
  } catch (e) {
    error.value = e.message
  }
}
</script>

<template>
  <div class="hexview">
    <div class="hex-meta">
      <template v-if="from || to !== undefined">bytes {{ from }}–{{ end - 1 }} of {{ bytes.length }}</template>
      <template v-else>{{ bytes.length }} bytes</template> · <span :class="{ 'changed-text': changedCount }">{{ changedCount }} changed</span>
    </div>
    <template v-if="editable">
      <textarea v-model="draft" class="hex-edit" spellcheck="false" rows="12" aria-label="Section hex"></textarea>
      <div class="hex-actions">
        <button @click="apply">Apply hex</button>
        <span v-if="error" class="error-text">{{ error }}</span>
      </div>
    </template>
    <pre class="hex-dump"><template v-for="r in rows" :key="r.off"><span class="hex-off">{{ r.off.toString(16).toUpperCase().padStart(4, '0') }}</span>  <template v-for="c in r.cells" :key="c.i"><span :class="{ 'hex-changed': c.changed }" :title="`offset ${c.i}, was ${original[c.i]}`">{{ c.hex }}</span>{{ ' ' }}</template>
</template></pre>
  </div>
</template>
