// Shared 3D drawing for the editor's aircraft pictures (receiver orientation,
// model setup). Aircraft axes: X forward, Y right, Z down. Oblique projection
// seen from behind and above: right is screen-right, up is screen-up, forward
// recedes up and to the right.

export const FWD = [0.42, -0.62]
export const project = ([x, y, z]) => [y + x * FWD[0], z + x * FWD[1]]
// Faces whose normal points at the viewer (behind, right, above) are visible.
export const VIEW = [-1, FWD[0], FWD[1]]

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const add = (...vs) => vs.reduce((s, v) => s.map((x, i) => x + v[i]))
export const mul = (v, k) => v.map((x) => x * k)
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

// SVG "points" attribute for a list of 3D points.
export const pts = (list) => list.map((p) => project(p).map((v) => v.toFixed(2)).join(',')).join(' ')

// Scale of the airplane outlines relative to the coordinates written below.
export const PLANE_SCALE = 1.35
const S = PLANE_SCALE
const mirror = (half) => [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [x, -y])]
const flat = (list) => list.map(([x, y]) => [x * S, y * S, 0])

// Classic airplane (wing, horizontal tail) in the Z = 0 plane.
export const PLANE = flat(mirror([
  [5.6, 0], [4.6, 0.5], [2.3, 0.55], [1.5, 5.4], [0.5, 5.4], [0.1, 0.55],
  [-3.5, 0.4], [-4.0, 2.1], [-4.7, 2.1], [-4.8, 0.3], [-5.1, 0],
]))
// The same airplane without its horizontal tail (drawn separately).
export const PLANE_BODY = flat(mirror([
  [5.6, 0], [4.6, 0.5], [2.3, 0.55], [1.5, 5.4], [0.5, 5.4], [0.1, 0.55],
  [-3.5, 0.4], [-4.9, 0.25], [-5.1, 0],
]))
// Horizontal tail, both halves.
export const STAB = flat(mirror([
  [-3.6, 0], [-3.6, 0.38], [-4.0, 2.1], [-4.7, 2.1], [-4.85, 0.3], [-4.85, 0],
]))
// Swept flying wing (delta / elevon models).
export const FLYING_WING = flat(mirror([
  [4.6, 0], [3.8, 0.55], [2.9, 0.7], [-0.9, 5.2], [-1.9, 5.2], [-1.2, 0.7], [-2.0, 0.35], [-2.3, 0],
]))
