<script setup>
// Gyro advisor page: describe the plane, compare with similar factory presets,
// apply suggested starting values as ordinary edits, and see checks on the
// current settings.
import { computed } from 'vue'
import { TYPES, TYPE_LABEL, TYPE_NOUN, applyChange, checkSetup, plannedChanges, readSetup, suggest } from '../lib/advisor.js'

const props = defineProps({
  blocks: { type: Object, required: true }, // decoded sections by block name (editable)
  profile: { type: Object, required: true }, // the user's answers, edited in place
})
const emit = defineEmits(['goto'])

const setup = computed(() => readSetup(props.blocks))
const suggestion = computed(() => (setup.value ? suggest(props.profile, setup.value.prescaler) : null))
const changes = computed(() => plannedChanges(setup.value, suggestion.value))
const pending = computed(() => changes.value.filter((c) => c.from !== c.to))
const notes = computed(() => checkSetup(setup.value, props.profile))

// Planned changes grouped by flight mode, for the table.
const byMode = computed(() => {
  const out = new Map()
  for (const c of changes.value) {
    if (!out.has(c.fm)) out.set(c.fm, [])
    out.get(c.fm).push(c)
  }
  return [...out].map(([fm, list]) => ({ fm, mode: setup.value.modes[fm], list }))
})

const modeText = (m) => [m.as3x && 'AS3X', m.safe && 'SAFE'].filter(Boolean).join(' + ') || 'gyro off'
const usedModes = computed(() => setup.value?.modes.filter((m) => m.as3x || m.safe) ?? [])
const noteTarget = { rate: 'as3xSettings', att: 'as6xSettings', env: 'as6xSettings', mode: 'cpSettings' }

function apply(list) {
  for (const c of list) applyChange(props.blocks, c)
}

const fmtSpan = (s) => (s ? `${s} m` : '–')
const fmtEnv = (e) => (e ? `${e[0] === e[2] ? e[0] : `${e[0]}/${e[2]}`}° bank, ${e[1]}° up, ${e[3]}° down` : '–')
</script>

<template>
  <div class="advisor">
    <h2>Gyro advisor</h2>
    <p class="muted">
      Starting values for the AS3X and SAFE gains, taken from Spektrum's factory presets for similar planes, plus a
      check of the current settings. Applied values become normal edits: highlighted, listed under Changes and
      revertable. They are a place to start tuning from, not "correct" values: each factory preset was tuned for
      that plane's own servos, throws and firmware.
    </p>

    <p v-if="!setup" class="rp-note warn">
      This file has no AS3X/SAFE settings the advisor knows. It works with AR637T-family receiver files (AR630,
      AR631, AR637T, AR8360T and similar).
    </p>

    <template v-else>
      <section class="adv-card">
        <h3>Your plane</h3>
        <div class="adv-form">
          <label>Type
            <select v-model="profile.type">
              <option value="">Choose…</option>
              <option v-for="t in TYPES" :key="t.id" :value="t.id">{{ t.label }}</option>
            </select>
          </label>
          <label>Wingspan (m)
            <input v-model.number="profile.span" type="number" min="0.3" max="4" step="0.05" placeholder="e.g. 1.2" />
          </label>
          <label>Flying speed
            <select v-model="profile.speed">
              <option value="slow">Slow (cub, trainer, glider)</option>
              <option value="medium">Medium</option>
              <option value="fast">Fast (racer, jet, fast warbird)</option>
            </select>
          </label>
          <label>Control throws
            <select v-model="profile.throws">
              <option value="normal">Normal / sport</option>
              <option value="3d">3D (very large)</option>
            </select>
          </label>
          <label>Servos
            <select v-model="profile.servos">
              <option value="digital">Digital (fast)</option>
              <option value="analog">Analog (slower)</option>
            </select>
          </label>
          <label class="adv-check"><input v-model="profile.beginner" type="checkbox" /> Beginner setup</label>
        </div>
        <p class="muted small">
          Saved in this browser for this model, not in the .srm file.
          Flight modes in this file:
          <template v-for="(m, i) in setup.modes" :key="m.fm">{{ i ? ', ' : '' }}FM{{ m.fm + 1 }} {{ modeText(m) }}</template>.
        </p>
      </section>

      <section v-if="notes.length" class="adv-card">
        <h3>Checks</h3>
        <p v-for="(n, i) in notes" :key="i" class="rp-note" :class="{ warn: n.level === 'warn' }">
          {{ n.text }}
          <button class="link" @click="emit('goto', noteTarget[n.area])">Show</button>
        </p>
      </section>
      <p v-else-if="profile.type" class="rp-note ok">Nothing unusual found for this {{ TYPE_NOUN[profile.type] }}.</p>

      <template v-if="suggestion">
        <section class="adv-card">
          <h3>Similar factory presets</h3>
          <table class="adv-table">
            <thead>
              <tr><th>Preset</th><th>Span</th><th>Rate gain R/P/Y</th><th>SAFE gain R/P</th><th>SAFE limits</th></tr>
            </thead>
            <tbody>
              <tr v-for="n in suggestion.near" :key="n.preset.name" :class="{ other: n.preset.type !== profile.type }">
                <td>{{ n.preset.name }}<span v-if="n.preset.type !== profile.type" class="muted"> ({{ TYPE_LABEL[n.preset.type] }})</span></td>
                <td>{{ fmtSpan(n.preset.span) }}</td>
                <td>{{ n.preset.rate.join(' / ') }}</td>
                <td>{{ n.preset.att?.join(' / ') ?? '–' }}</td>
                <td>{{ fmtEnv(n.preset.env) }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="adv-card">
          <div class="adv-head">
            <h3>Suggested starting point</h3>
            <button class="primary" :disabled="!pending.length" @click="apply(pending)">
              Apply all ({{ pending.length }})
            </button>
          </div>
          <p class="muted small">
            The middle of the similar presets<template v-if="suggestion.reasons.length">, adjusted:</template><template v-else>.</template>
          </p>
          <ul v-if="suggestion.reasons.length" class="adv-reasons">
            <li v-for="r in suggestion.reasons" :key="r">{{ r }}</li>
          </ul>
          <p v-if="!usedModes.length" class="rp-note warn">No flight mode in this file has AS3X or SAFE switched on.</p>
          <table v-for="g in byMode" :key="g.fm" class="adv-table">
            <thead>
              <tr><th>FM{{ g.fm + 1 }} · {{ modeText(g.mode) }}</th><th>Now</th><th>Suggested</th><th></th></tr>
            </thead>
            <tbody>
              <tr v-for="c in g.list" :key="c.area + c.index" :class="{ same: c.from === c.to }">
                <td>{{ c.label }}</td>
                <td>{{ c.from }}<template v-if="c.area === 'env'">°</template></td>
                <td>{{ c.to }}<template v-if="c.area === 'env'">°</template></td>
                <td>
                  <button v-if="c.from !== c.to" class="link" @click="apply([c])">Apply</button>
                  <span v-else class="muted small">same</span>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </template>
      <p v-else class="muted">Choose the plane type to see similar presets and suggested values.</p>

      <section class="adv-card">
        <h3>Tuning from the starting point</h3>
        <ol class="adv-steps">
          <li>On the bench, props off: move the plane and check every surface corrects in the right direction, in
            each flight mode. A surface moving the wrong way usually means a wrong receiver orientation or surface setting: fix that before flying.</li>
          <li>Put the gain on a knob or slider (Model setup → advanced gain channel) so you can change it in the air.</li>
          <li>In the air, in an AS3X mode, raise the gain until the plane starts to oscillate (fast wobble), usually
            first at full speed or in a dive. Then turn it back until the oscillation is gone, and a little more.</li>
          <li>If one axis oscillates and the others don't, lower only that axis's rate gain: roll, pitch and yaw each
            have their own value.</li>
          <li>In SAFE modes, a slow wobble while levelling means the SAFE gain is too high; slow, lazy levelling means
            it is too low.</li>
          <li>Once you know what works, set those gains here and write them to the receiver.</li>
        </ol>
      </section>
    </template>
  </div>
</template>
