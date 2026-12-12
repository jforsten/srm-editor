<script setup>
// Picture of one receiver mounting position: an airplane outline seen from
// behind and above (the pilot's view, nose away from the viewer), with the
// receiver box in the middle, its label face and its servo leads. The box is
// placed from the stored xSource / ySource / zSource codes, not from the
// position's name, so the picture also shows what the codes mean.
import { computed } from 'vue'
import { ORIENTATIONS } from '../lib/labels.js'

const props = defineProps({
  pos: { type: Number, required: true }, // 1..24
})

// Aircraft axes: X forward, Y right, Z down. Oblique projection: right is
// screen-right, up is screen-up, forward recedes up and to the right.
const FWD = [0.42, -0.62]
const project = ([x, y, z]) => [y + x * FWD[0], z + x * FWD[1]]
// Faces whose normal points at the viewer (behind, right, above) are visible.
const VIEW = [-1, FWD[0], FWD[1]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const add = (...vs) => vs.reduce((s, v) => s.map((x, i) => x + v[i]))
const mul = (v, k) => v.map((x) => x * k)
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const pts = (list) => list.map((p) => project(p).map((v) => v.toFixed(2)).join(',')).join(' ')

// Airplane outline in the Z = 0 plane (right half, mirrored).
const HALF = [
  [5.6, 0], [4.6, 0.5], [2.3, 0.55], [1.5, 5.4], [0.5, 5.4], [0.1, 0.55],
  [-3.5, 0.4], [-4.0, 2.1], [-4.7, 2.1], [-4.8, 0.3], [-5.1, 0],
]
const PLANE = [...HALF, ...HALF.slice(1, -1).reverse().map(([x, y]) => [x, -y])].map(([x, y]) => [x * 1.35, y * 1.35, 0])

// Receiver box: length along the pins, width, thickness (not to scale).
const LEN = 3.6, WID = 2.4, THK = 1.1

function scene(pos) {
  const o = ORIENTATIONS[pos - 1]
  // Each code says which sensor axis (and sign) reads aircraft X, Y, Z; turn
  // that around into where the sensor's axes point in the aircraft.
  const sensor = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  ;[o.x, o.y, o.z].forEach((code, a) => { sensor[code >> 1][a] = code & 1 ? -1 : 1 })
  // The pins point along the sensor's −X and the label along its −Z.
  const P = mul(sensor[0], -1), L = mul(sensor[2], -1)
  const W = cross(L, P) // the third box axis
  const h = (v, k) => mul(v, k / 2)
  // Box corners: ±length along P, ±width along W, ±thickness along L.
  const corner = (a, b, c) => add(h(P, a * LEN), h(W, b * WID), h(L, c * THK))
  const face = (n, size, u, uSize, v, vSize) => {
    const c = h(n, size)
    const quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => add(c, h(u, a * uSize), h(v, b * vSize)))
    return { n, c, u, v, uSize, vSize, quad, visible: dot(n, VIEW) > 0 }
  }
  const faces = {
    label: face(L, THK, P, LEN, W, WID),
    bottom: face(mul(L, -1), THK, P, LEN, W, WID),
    pins: face(P, LEN, W, WID, L, THK),
    back: face(mul(P, -1), LEN, W, WID, L, THK),
    side1: face(W, WID, P, LEN, L, THK),
    side2: face(mul(W, -1), WID, P, LEN, L, THK),
  }
  // Shade by how much the face points up (lighter) or at the viewer.
  const shade = (n) => (n[2] < -0.5 ? 'top' : dot(n, [-1, 0, 0]) > 0.5 ? 'end' : 'side')
  const drawn = Object.entries(faces)
    .filter(([, f]) => f.visible)
    .map(([key, f]) => ({ key, points: pts(f.quad), cls: shade(f.n) }))

  // Label sticker: inset rectangle with a stripe, on the label face.
  const lf = faces.label
  const inset = (fu, fv) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
    add(lf.c, h(lf.u, a * lf.uSize * fu), h(lf.v, b * lf.vSize * fv)))
  const sticker = pts(inset(0.75, 0.7))
  const stripe = pts([[-1, 0.25], [1, 0.25], [1, 0.55], [-1, 0.55]].map(([a, b]) =>
    add(lf.c, h(lf.u, a * lf.uSize * 0.75), h(lf.v, b * lf.vSize * 0.7))))

  // Servo leads: three wires leaving the pin end along P.
  const pf = faces.pins
  const wires = [-0.5, 0, 0.5].map((t, i) => {
    const start = add(pf.c, h(W, t * WID))
    const end = add(start, mul(P, 2.0))
    return { cls: ['w1', 'w2', 'w3'][i], d: `M${pts([start])} L${pts([end])}` }
  })
  // Pin header dots on the pin end, when it faces the viewer.
  const pinDots = pf.visible
    ? [-0.6, -0.3, 0, 0.3, 0.6].flatMap((a) => [-0.35, 0.35].map((b) =>
        project(add(pf.c, h(W, a * WID), h(L, b * THK)))))
    : []
  return { drawn, labelVisible: lf.visible, sticker, stripe, wires, wiresInFront: pf.visible, pinDots }
}

const s = computed(() => scene(props.pos))
const plane = pts(PLANE)
</script>

<template>
  <svg class="orient-icon" viewBox="-7.4 -5.0 15.8 9.6" role="img" :aria-label="`Receiver position ${pos}`">
    <polygon class="plane" :points="plane" />
    <template v-if="!s.wiresInFront">
      <path v-for="w in s.wires" :key="w.cls" :class="['wire', w.cls]" :d="w.d" />
    </template>
    <polygon v-for="f in s.drawn" :key="f.key" :class="['box', f.cls]" :points="f.points" />
    <template v-if="s.labelVisible">
      <polygon class="sticker" :points="s.sticker" />
      <polygon class="stripe" :points="s.stripe" />
    </template>
    <polygon v-else class="sticker hidden" :points="s.sticker" />
    <circle v-for="(p, i) in s.pinDots" :key="i" class="pin" :cx="p[0]" :cy="p[1]" r="0.13" />
    <template v-if="s.wiresInFront">
      <path v-for="w in s.wires" :key="w.cls" :class="['wire', w.cls]" :d="w.d" />
    </template>
  </svg>
</template>
