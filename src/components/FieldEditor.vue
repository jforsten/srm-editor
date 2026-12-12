<script setup>
// Renders any schema field generically:
//   scalar           -> one input
//   u8[n]            -> a row of inputs
//   u8[a][b]         -> a grid (rows a, columns b)
//   { ... }          -> a group of its members
//   { scalars }[n]   -> a table, one row per element (2-D: column groups)
//   { complex }[n]   -> tabs, one element at a time
import { computed, ref } from 'vue'
import NumInput from './NumInput.vue'
import FeatureTable from './FeatureTable.vue'
import OrientationPicker from './OrientationPicker.vue'
import ModelLayout from './ModelLayout.vue'
import { RESERVED } from '../lib/srm.js'
import { dimLabels, humanize, isFeatureFlags, isModelSetup, isOrientation, isTextField } from '../lib/labels.js'

defineOptions({ name: 'FieldEditor' })

const props = defineProps({
  field: { type: Object, required: true },
  parent: { type: [Object, Array], required: true },
  k: { type: [String, Number], required: true },
  orig: { default: undefined },
  showReserved: { type: Boolean, default: false },
  root: { type: Boolean, default: false },
  // "<block>.<member>…" without array indices; picks named values (labels.js).
  path: { type: String, default: '' },
})

const sub = (name) => (props.path ? `${props.path}.${name}` : name)

const f = computed(() => props.field)
const value = computed(() => props.parent[props.k])
const label = computed(() => humanize(f.value.name))

const isScalarPrim = (c) => !c.isBlock && c.dims.length === 0
const visible = (block) => block.children.filter((c) => props.showReserved || !RESERVED.test(c.name))

const kind = computed(() => {
  const fld = f.value
  if (!fld.isBlock) {
    if (isFeatureFlags(props.path) && (fld.dims.length === 1 || fld.dims.length === 2)) return 'features'
    if (isTextField(fld)) return 'text'
    if (fld.dims.length === 0) return 'scalar'
    if (fld.dims.length === 1) return 'row'
    if (fld.dims.length === 2) return 'grid'
    return 'unsupported'
  }
  if (fld.dims.length === 0) return 'block'
  const kids = visible(fld)
  if (kids.length && kids.every(isScalarPrim) && fld.dims.length <= 2) return 'table'
  if (fld.dims.length === 1) return 'tabs'
  return 'unsupported'
})

const changed = computed(
  () => props.orig !== undefined && JSON.stringify(value.value) !== JSON.stringify(props.orig),
)

// Consecutive scalar members are laid out together in one compact grid.
const segments = computed(() => {
  if (kind.value !== 'block') return []
  const out = []
  for (const c of visible(f.value)) {
    if (isScalarPrim(c)) {
      const last = out[out.length - 1]
      if (last && last.scalars) last.items.push(c)
      else out.push({ scalars: true, items: [c] })
    } else {
      out.push({ scalars: false, items: [c] })
    }
  }
  return out
})

const rowLabels = computed(() => (f.value.dims.length ? dimLabels(f.value.name, f.value.dims, 0) : []))
const colLabels = computed(() => (f.value.dims.length > 1 ? dimLabels(f.value.name, f.value.dims, 1) : []))
const kids = computed(() => (f.value.isBlock ? visible(f.value) : []))

const tab = ref(0)
const tabChanged = (i) =>
  props.orig !== undefined && JSON.stringify(value.value[i]) !== JSON.stringify(props.orig[i])
const o = (...path) => path.reduce((acc, p) => (acc === undefined ? undefined : acc[p]), props.orig)

// Text stored as zero-padded ASCII bytes.
const text = computed(() => {
  const bytes = value.value
  const end = bytes.findIndex((b) => b === 0 || b === 0xff)
  return String.fromCharCode(...bytes.slice(0, end < 0 ? bytes.length : end))
})
function setText(ev) {
  const s = ev.target.value.replace(/[^\x20-\x7e]/g, '').slice(0, f.value.dims[0])
  const arr = value.value
  for (let i = 0; i < arr.length; i++) arr[i] = i < s.length ? s.charCodeAt(i) : 0
  ev.target.value = s
}
</script>

<template>
  <!-- scalar -->
  <NumInput
    v-if="kind === 'scalar'"
    :parent="parent" :k="k" :type="f.type" :name="f.name" :orig="orig" :label="label" :path="path"
  />

  <!-- per-flight-mode feature flags (receiver formats) -->
  <div v-else-if="kind === 'features'" class="field" :class="{ changed }">
    <div class="field-title">{{ label }} <code>{{ f.type }}[{{ f.dims.join('][') }}]</code></div>
    <FeatureTable
      :flags="f.dims.length === 2 ? value[0] : value" :orig="f.dims.length === 2 ? o(0) : orig" :type="f.type"
    />
    <details v-if="f.dims.length === 2" class="raw-rows">
      <summary>All {{ f.dims[0] }} rows as numbers (rows 2–{{ f.dims[0] }} are 0x1 in every Spektrum preset)</summary>
      <FieldEditor :field="f" :parent="parent" :k="k" :orig="orig" :path="`${path}#raw`" />
    </details>
  </div>

  <!-- text in a byte array -->
  <label v-else-if="kind === 'text'" class="field text-field" :class="{ changed }">
    <span class="field-title">{{ label }} <code>{{ f.type }}[{{ f.dims[0] }}], ASCII</code></span>
    <input :value="text" :maxlength="f.dims[0]" spellcheck="false" @change="setText" />
  </label>

  <!-- 1-D array of values -->
  <div v-else-if="kind === 'row'" class="field" :class="{ changed }">
    <div class="field-title">{{ label }} <code>{{ f.type }}[{{ f.dims[0] }}]</code></div>
    <div class="row-inputs">
      <NumInput
        v-for="(lbl, i) in rowLabels" :key="i"
        :parent="value" :k="i" :type="f.type" :name="f.name" :orig="o(i)" :label="lbl" :path="path"
      />
    </div>
  </div>

  <!-- 2-D array of values -->
  <div v-else-if="kind === 'grid'" class="field" :class="{ changed }">
    <div class="field-title">{{ label }} <code>{{ f.type }}[{{ f.dims[0] }}][{{ f.dims[1] }}]</code></div>
    <div class="table-wrap">
      <table class="grid">
        <thead>
          <tr><th></th><th v-for="c in colLabels" :key="c">{{ c }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in rowLabels" :key="i">
            <th>{{ r }}</th>
            <td v-for="(c, j) in colLabels" :key="j">
              <NumInput :parent="value[i]" :k="j" :type="f.type" :name="f.name" :orig="o(i, j)" :path="path" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- block -->
  <component :is="root ? 'div' : 'fieldset'" v-else-if="kind === 'block'" class="block" :class="{ changed, root }">
    <legend v-if="!root">{{ label }}</legend>
    <OrientationPicker v-if="isOrientation(path)" :value="value" :orig="orig" />
    <ModelLayout v-if="isModelSetup(path) && value.surfaceSettings" :cp="value" />
    <template v-for="(seg, si) in segments" :key="si">
      <div v-if="seg.scalars" class="kv">
        <NumInput
          v-for="c in seg.items" :key="c.key"
          :parent="value" :k="c.key" :type="c.type" :name="c.name" :orig="o(c.key)" :label="humanize(c.name)"
          :path="sub(c.name)"
        />
      </div>
      <FieldEditor
        v-else
        :field="seg.items[0]" :parent="value" :k="seg.items[0].key" :orig="o(seg.items[0].key)"
        :show-reserved="showReserved" :path="sub(seg.items[0].name)"
      />
    </template>
  </component>

  <!-- array of simple blocks -> table -->
  <div v-else-if="kind === 'table'" class="field" :class="{ changed }">
    <div class="field-title">{{ label }} <code>[{{ f.dims.join('][') }}]</code></div>
    <div class="table-wrap">
      <table class="grid">
        <thead v-if="f.dims.length === 2">
          <tr>
            <th></th>
            <th v-for="c in colLabels" :key="c" :colspan="kids.length" class="group">{{ c }}</th>
          </tr>
          <tr>
            <th></th>
            <template v-for="c in colLabels" :key="c">
              <th v-for="kid in kids" :key="kid.key" class="sub">{{ humanize(kid.name) }}</th>
            </template>
          </tr>
        </thead>
        <thead v-else>
          <tr><th></th><th v-for="kid in kids" :key="kid.key">{{ humanize(kid.name) }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in rowLabels" :key="i">
            <th>{{ r }}</th>
            <template v-if="f.dims.length === 2">
              <template v-for="(c, j) in colLabels" :key="j">
                <td v-for="kid in kids" :key="kid.key">
                  <NumInput :parent="value[i][j]" :k="kid.key" :type="kid.type" :name="kid.name" :orig="o(i, j, kid.key)" :path="sub(kid.name)" />
                </td>
              </template>
            </template>
            <template v-else>
              <td v-for="kid in kids" :key="kid.key">
                <NumInput :parent="value[i]" :k="kid.key" :type="kid.type" :name="kid.name" :orig="o(i, kid.key)" :path="sub(kid.name)" />
              </td>
            </template>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- array of complex blocks -> tabs -->
  <fieldset v-else-if="kind === 'tabs'" class="block" :class="{ changed }">
    <legend>{{ label }} <code>[{{ f.dims[0] }}]</code></legend>
    <div class="tabs" role="tablist">
      <button
        v-for="(r, i) in rowLabels" :key="i" role="tab"
        :class="{ active: tab === i, changed: tabChanged(i) }" :aria-selected="tab === i"
        @click="tab = i"
      >{{ r }}</button>
    </div>
    <div class="tab-body">
      <template v-for="seg in [{ items: kids }]" :key="tab">
        <div class="kv">
          <NumInput
            v-for="c in seg.items.filter(isScalarPrim)" :key="c.key"
            :parent="value[tab]" :k="c.key" :type="c.type" :name="c.name" :orig="o(tab, c.key)" :label="humanize(c.name)"
            :path="sub(c.name)"
          />
        </div>
        <FieldEditor
          v-for="c in seg.items.filter((x) => !isScalarPrim(x))" :key="c.key"
          :field="c" :parent="value[tab]" :k="c.key" :orig="o(tab, c.key)" :show-reserved="showReserved"
          :path="sub(c.name)"
        />
      </template>
    </div>
  </fieldset>

  <div v-else class="field">{{ label }}: layout not supported (edit in raw hex)</div>
</template>
