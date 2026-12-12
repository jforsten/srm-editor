<script setup>
// Picture of an airplane's control-surface layout (from detectLayout in
// surfaces.js), in the same view as the receiver orientation pictures: seen
// from behind and above, nose away from the viewer. Each surface driven by a
// receiver port is coloured by its gyro axis and labelled with the port.
import { computed } from 'vue'
import { FLYING_WING, PLANE_BODY, PLANE_SCALE as S, STAB, add, project, pts } from '../lib/view3d.js'

const props = defineProps({
  layout: { type: Object, required: true },
  labels: { type: Boolean, default: true },
})

const sc = (p) => p.map((v) => v * S)
const strip = (teAt, y1, y2, chord, side) =>
  [[teAt(y1), y1], [teAt(y2), y2], [teAt(y2) + chord, y2], [teAt(y1) + chord, y1]].map(([x, y]) => sc([x, side * y, 0]))

// Trailing edges (x at span y) of the classic wing, the flying wing and the stab.
const WING_TE = (y) => 0.1 + (y - 0.55) * (0.4 / 4.85)
const DELTA_TE = (y) => -1.2 + (y - 0.7) * (-0.7 / 4.5)
const STAB_TE = (y) => -4.85 + (y - 0.3) * (0.15 / 1.8)

// Vertical surfaces: x along, height up (−Z), at span y.
const vquad = (y, pts4) => pts4.map(([x, h]) => sc([x, y, -h]))
const FIN = vquad(0, [[-3.3, 0], [-4.95, 0], [-5.0, 2.2], [-4.45, 2.2]])
const FIN_RUDDER = vquad(0, [[-4.58, 0.05], [-4.95, 0.05], [-5.0, 2.15], [-4.63, 2.15]])
const DELTA_FIN = vquad(0, [[-0.4, 0], [-2.1, 0], [-2.25, 1.9], [-1.7, 1.9]])
const DELTA_RUDDER = vquad(0, [[-1.75, 0.05], [-2.1, 0.05], [-2.24, 1.85], [-1.88, 1.85]])
const twinFin = (side) => vquad(side * 2.05, [[-4.0, 0], [-4.75, 0], [-4.85, 1.4], [-4.5, 1.4]])
const twinRudder = (side) => vquad(side * 2.05, [[-4.45, 0.05], [-4.75, 0.05], [-4.84, 1.35], [-4.55, 1.35]])
// V-tail half: t = 0 at the root, 1 at the tip.
const vPoint = (side, t, back) => sc([-4.85 + 0.1 * t + back, side * (0.3 + 2.0 * t), -1.15 * t])
const vHalf = (side) => [vPoint(side, 0, 1.4), vPoint(side, 1, 0.75), vPoint(side, 1, 0), vPoint(side, 0, 0)]
const vSurface = (side) => [vPoint(side, 0.08, 0), vPoint(side, 0.92, 0), vPoint(side, 0.92, 0.45), vPoint(side, 0.08, 0.45)]

const centroid = (q) => q.reduce((s, p) => add(s, p), [0, 0, 0]).map((v) => v / q.length)

const scene = computed(() => {
  const { wing, tail, surfaces, motor } = props.layout
  const flat = [] // surfaces lying in the wing / stab plane
  const upright = [] // rudders, ruddervators
  const fins = []
  const sidesOf = (side) => (side === 'both' ? [1, -1] : [side === 'R' ? 1 : -1])
  const roleCls = (s) => `r-${s.role}`

  for (const s of surfaces) {
    for (const side of sidesOf(s.side)) {
      let quad, labelOff, list = flat
      if (s.part === 'aileron') { quad = strip(WING_TE, 2.9, 5.1, 0.75, side); labelOff = [-1.4, 0, 0] }
      else if (s.part === 'elevon') { quad = strip(DELTA_TE, 1.5, 4.9, 0.8, side); labelOff = [-1.4, 0, 0] }
      else if (s.part === 'elevator') { quad = strip(STAB_TE, 0.45, 2.0, 0.38, side); labelOff = [-1.2, side * 0.6, 0] }
      else if (s.part === 'rudder') { quad = wing.kind === 'delta' ? DELTA_RUDDER : FIN_RUDDER; labelOff = [0, 0, -1.1]; list = upright }
      else if (s.part === 'twin-rudder') { quad = twinRudder(side); labelOff = [0, side * 0.3, -1.0]; list = upright }
      else if (s.part === 'ruddervator') { quad = vSurface(side); labelOff = [-0.6, side * 0.5, -0.8]; list = upright }
      else continue
      // A single port on both sides is labelled once, on the right.
      const label = s.side !== 'both' || side === 1 ? `P${s.port}` : null
      list.push({ key: `${s.part}${side}`, points: pts(quad), cls: roleCls(s), label, at: project(add(centroid(quad), labelOff)) })
    }
  }

  // Vertical structure that carries the upright surfaces.
  const twin = surfaces.some((s) => s.part === 'twin-rudder')
  if (tail.kind === 'vtail') fins.push(pts(vHalf(-1)), pts(vHalf(1)))
  else if (wing.kind === 'delta') { if (tail.kind === 'fin') fins.push(pts(DELTA_FIN)) }
  else if (twin) fins.push(pts(twinFin(-1)), pts(twinFin(1)))
  else fins.push(pts(FIN))

  const base = wing.kind === 'delta' ? [pts(FLYING_WING)]
    : tail.kind === 'vtail' ? [pts(PLANE_BODY)] : [pts(PLANE_BODY), pts(STAB)]

  // Propeller disc at the nose when a port drives the motor.
  const noseX = (wing.kind === 'delta' ? 4.75 : 5.75) * S
  const disc = Array.from({ length: 20 }, (_, i) => {
    const a = (i / 20) * Math.PI * 2
    return [noseX, Math.cos(a) * 1.3, Math.sin(a) * 1.3]
  })
  const prop = motor.length
    ? { disc: pts(disc), blade: pts([[noseX, -1.25, 0.2], [noseX, 1.25, -0.2]]), label: motor.map((m) => `P${m.port}`).join(', '), at: project([noseX, 0, -1.95]) }
    : null

  return { base, flat, upright, fins, prop }
})
</script>

<template>
  <svg class="layout-icon" viewBox="-8.2 -7.6 16.9 12.9" role="img" :aria-label="`${layout.wing.label}, ${layout.tail.label}`">
    <polygon v-for="(b, i) in scene.base" :key="`b${i}`" class="plane" :points="b" />
    <polygon v-for="s in scene.flat" :key="s.key" :class="['surf', s.cls]" :points="s.points" />
    <template v-if="scene.prop">
      <polygon class="prop-disc" :points="scene.prop.disc" />
      <polyline class="prop-blade" :points="scene.prop.blade" />
    </template>
    <polygon v-for="(f, i) in scene.fins" :key="`f${i}`" class="plane fin" :points="f" />
    <polygon v-for="s in scene.upright" :key="s.key" :class="['surf', s.cls]" :points="s.points" />
    <template v-if="labels">
      <text v-if="scene.prop" class="port-label" :x="scene.prop.at[0]" :y="scene.prop.at[1]">{{ scene.prop.label }}</text>
      <template v-for="s in [...scene.flat, ...scene.upright]" :key="`t${s.key}`">
        <text v-if="s.label" class="port-label" :x="s.at[0]" :y="s.at[1]">{{ s.label }}</text>
      </template>
    </template>
  </svg>
</template>
