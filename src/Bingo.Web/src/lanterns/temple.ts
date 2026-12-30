import {
  BufferGeometry, CanvasTexture, Color, DirectionalLight, Float32BufferAttribute, HemisphereLight, Mesh,
  MeshStandardMaterial, Object3D, PerspectiveCamera, Quaternion, RepeatWrapping, Scene, SRGBColorSpace, Vector3,
} from 'three'
import type { WebGLRenderer } from 'three'

/**
 * A model of the Logan Utah Temple, in feet: x runs across it, y up from the ground, and z along it with
 * the taller east tower at the +z end, which puts north at +x. It is built from a few kinds of block below, so no model file
 * has to be downloaded.
 */

// ---------- Building blocks ----------

const KINDS = ['stone', 'trim', 'white', 'glass', 'louver', 'gold', 'roof', 'tree'] as const
type Kind = (typeof KINDS)[number]
type Point = [x: number, y: number, z: number]
/** A place on a wall: along it to the right as seen from outside, up, and out from it. */
type Wall = (along: number, up: number, out: number) => Point

function createBuilder() {
  const made = Object.fromEntries(KINDS.map((kind) => [kind, { positions: [], normals: [], uvs: [] }])) as unknown as
    Record<Kind, { positions: number[]; normals: number[]; uvs: number[] }>
  const a = new Vector3()
  const b = new Vector3()
  const normal = new Vector3()

  /** Four corners, counterclockwise from outside. Without "uvs" the texture is laid on in feet. */
  function quad(kind: Kind, corners: [Point, Point, Point, Point], uvs?: [number, number][]) {
    const [p, q, r, s] = corners
    a.set(r[0] - p[0], r[1] - p[1], r[2] - p[2])
    b.set(s[0] - q[0], s[1] - q[1], s[2] - q[2])
    normal.crossVectors(a, b).normalize()
    const flat = Math.abs(normal.y) > 0.8
    const across = Math.hypot(normal.x, normal.z) || 1
    const lay = ([x, y, z]: Point): [number, number] => (flat ? [x, z] : [(x * normal.z - z * normal.x) / across, y])
    const into = made[kind]
    for (const i of [0, 1, 2, 0, 2, 3]) {
      into.positions.push(...corners[i])
      into.normals.push(normal.x, normal.y, normal.z)
      into.uvs.push(...(uvs ? uvs[i] : lay(corners[i])))
    }
  }

  /** The wall through (x, z) that faces "angle" around from +z. */
  const wall = (x: number, z: number, angle: number): Wall => {
    const s = Math.sin(angle)
    const c = Math.cos(angle)
    return (along, up, out) => [x + along * c + out * s, up, z - along * s + out * c]
  }

  /** A block on a wall. With "slope" its top edge leans back by that much, as on a buttress. */
  function block(kind: Kind, on: Wall, [left, right]: number[], [low, high]: number[], [back, front]: number[], slope = 0) {
    const top = front - slope
    quad(kind, [on(left, low, front), on(right, low, front), on(right, high, top), on(left, high, top)])
    quad(kind, [on(right, low, front), on(right, low, back), on(right, high, back), on(right, high, top)])
    quad(kind, [on(left, low, back), on(left, low, front), on(left, high, top), on(left, high, back)])
    quad(kind, [on(left, high, top), on(right, high, top), on(right, high, back), on(left, high, back)])
    quad(kind, [on(left, low, back), on(right, low, back), on(right, low, front), on(left, low, front)])
  }

  /** An outline from the bottom up, carried around a center with this many sides. A side faces +z. */
  function turned(kind: Kind, x: number, z: number, outline: [radius: number, height: number][], sides: number, jitter = 0) {
    const at = (side: number, [radius, y]: [number, number], row: number): Point => {
      const angle = ((side % sides) - 0.5) * ((Math.PI * 2) / sides)
      const rough = 1 + jitter * Math.sin((side % sides) * 12.9 + row * 78.2 + x)
      const r = (radius / Math.cos(Math.PI / sides)) * rough
      return [x + Math.sin(angle) * r, y, z + Math.cos(angle) * r]
    }
    for (let j = 0; j < outline.length - 1; j++) {
      for (let i = 0; i < sides; i++) {
        quad(kind, [at(i, outline[j], j), at(i + 1, outline[j], j), at(i + 1, outline[j + 1], j + 1), at(i, outline[j + 1], j + 1)])
      }
    }
  }

  const arch = (width: number, low: number, high: number): [number, number][] => {
    const r = width / 2
    const points: [number, number][] = [[r, low]]
    for (let i = 0; i <= 10; i++) {
      const angle = (i / 10) * Math.PI
      points.push([Math.cos(angle) * r, high - r + Math.sin(angle) * r])
    }
    points.push([-r, low])
    return points
  }

  /** A round-topped opening: a raised surround with the pane set back inside it, or the bare wall for a blind arch. */
  function opening(on: Wall, along: number, width: number, low: number, high: number, frame: Kind, pane: Kind | null, border = 0.9, depth = 1) {
    const inner = arch(width, low, high)
    const outer = arch(width + border * 2, low - border, high + border)
    const at = ([u, y]: [number, number], out: number) => on(along + u, y, out)
    for (let i = 0; i < inner.length; i++) {
      const n = (i + 1) % inner.length
      quad(frame, [at(outer[i], depth), at(outer[n], depth), at(inner[n], depth), at(inner[i], depth)])
      quad(frame, [at(outer[i], 0), at(outer[n], 0), at(outer[n], depth), at(outer[i], depth)])
      quad(frame, [at(inner[i], depth), at(inner[n], depth), at(inner[n], 0), at(inner[i], 0)])
    }
    if (!pane) return
    const spot = ([u, y]: [number, number]): [number, number] => [u / width + 0.5, (y - low) / (high - low)]
    for (let i = 0; i < inner.length / 2 - 1; i++) {
      const j = inner.length - 1 - i
      const corners: [number, number][] = [inner[j], inner[i], inner[i + 1], inner[j - 1]]
      quad(pane, corners.map((p) => at(p, 0.12)) as [Point, Point, Point, Point], corners.map(spot))
    }
  }

  return {
    wall, block, turned, opening,
    finish: () => KINDS.map((kind) => {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new Float32BufferAttribute(made[kind].positions, 3))
      geometry.setAttribute('normal', new Float32BufferAttribute(made[kind].normals, 3))
      geometry.setAttribute('uv', new Float32BufferAttribute(made[kind].uvs, 2))
      return { kind, geometry }
    }),
  }
}

// ---------- The temple ----------

/** Heights of the ochre bands that run around the whole building. */
const BANDS = [12, 46, 80]

function buildTemple() {
  const { wall, block, turned, opening, finish } = createBuilder()
  const RIGHT = Math.PI / 2

  /** The four walls of a box. */
  const box = (kind: Kind, x: number, z: number, half: [number, number], heights: [number, number]) => {
    block(kind, wall(x, z, 0), [-half[0], half[0]], heights, [-half[1], half[1]])
    // Blocks on a wall leave out the side no one sees; a box has to have all of them.
    block(kind, wall(x, z, Math.PI), [-half[0], half[0]], heights, [half[1] - 0.01, half[1]])
  }
  /** The rounded stone knob on top of a buttress. */
  const cap = ([x, , z]: Point, y: number, r: number) => {
    turned('trim', x, z, [[r * 1.12, y], [r * 1.12, y + r * 0.45], [r, y + r * 0.5], [r * 0.86, y + r * 1.05], [r * 0.5, y + r * 1.45], [0, y + r * 1.6]], 8)
  }
  /** A buttress in stages, each set back from the one below under a sloping ochre stone. */
  const buttress = (on: Wall, along: number, width: number, top: number, reach: number, bands = BANDS) => {
    const stops = [0, ...bands.filter((y) => y < top - 6), top]
    for (let i = 0; i < stops.length - 1; i++) {
      const out = reach * (1 - (0.55 * i) / (stops.length - 1))
      block('stone', on, [along - width / 2, along + width / 2], [stops[i], stops[i + 1]], [-1, out])
      if (i < stops.length - 2) block('trim', on, [along - width / 2 - 0.35, along + width / 2 + 0.35], [stops[i + 1] - 1.4, stops[i + 1] + 2.6], [-1, out + 0.5], reach * 0.5)
    }
    cap(on(along, 0, reach * 0.12), top, width * 0.5)
  }
  const battlements = (on: Wall, left: number, right: number, y: number, count: number, height = 4.2) => {
    const step = (right - left) / (count * 2 - 1)
    for (let i = 0; i < count; i++) {
      const from = left + i * step * 2
      block('stone', on, [from, from + step], [y, y + height], [-2, 0.2])
      block('trim', on, [from - 0.2, from + step + 0.2], [y + height, y + height + 0.7], [-2.2, 0.4])
    }
  }

  // The hall, with a row of buttressed bays down each side.
  box('stone', 0, 0, [44, 66], [0, 91])
  box('roof', 0, 0, [42, 64], [91, 91.6])
  for (const y of BANDS) box('trim', 0, 0, [44.8, 66.8], [y, y + 1.5])
  const BAYS = 9
  const bay = 132 / BAYS
  /** Where the north addition is centered: between two bays, half a bay east of the middle. */
  const ADDITION = bay / 2
  for (const side of [1, -1]) {
    const on = wall(44 * side, 0, RIGHT * side)
    for (let i = 0; i <= BAYS; i++) buttress(on, -66 + i * bay, 4.6, 97, 4)
    for (let i = 0; i < BAYS; i++) {
      const middle = -66 + (i + 0.5) * bay
      battlements(on, middle - bay / 2 + 2.6, middle + bay / 2 - 2.6, 91, 3, 3)
      // The addition covers two bays on the north.
      if (side > 0 && Math.abs(middle + ADDITION) < bay) continue
      opening(on, middle, 5.4, 52, 74, 'trim', 'glass')
      opening(on, middle, 5.4, 17, 38, 'trim', 'glass')
      opening(on, middle, 4.4, 3, 8, 'trim', 'glass', 0.6)
    }
    for (const end of [1, -1]) {
      const face = wall(0, 66 * end, end > 0 ? 0 : Math.PI)
      buttress(face, 41.5 * side, 5, 97, 3)
      battlements(face, side > 0 ? 24 : -39, side > 0 ? 39 : -24, 91, 3, 3)
    }

    // The lower addition stands on the north side only, almost midway between the towers.
    if (side < 0) continue
    const x = 54
    box('stone', x, ADDITION, [11, 17], [0, 72])
    box('roof', x, ADDITION, [10, 16], [72, 72.5])
    for (const y of [12, 40, 65]) box('trim', x, ADDITION, [11.7, 17.7], [y, y + 1.4])
    for (const [face, reach] of [[wall(65, ADDITION, RIGHT), 17], [wall(x, ADDITION + 17, 0), 11], [wall(x, ADDITION - 17, Math.PI), 11]] as const) {
      for (const along of [-reach + 2, reach - 2]) buttress(face, along, 4, 77, 2.4, [12, 40, 65])
      if (reach > 11) buttress(face, 0, 3.6, 77, 2.4, [12, 40, 65])
      for (const along of reach > 11 ? [-7.5, 7.5] : [0]) {
        opening(face, along, 4.6, 45, 60, 'trim', 'glass')
        opening(face, along, 4.6, 17, 33, 'trim', 'glass')
      }
      battlements(face, -reach + 4.4, reach - 4.4, 72, reach > 11 ? 5 : 3, 2.8)
    }
  }

  for (const end of [1, -1]) {
    const facing = end > 0 ? 0 : Math.PI
    const top = end > 0 ? 126 : 120
    const z = 69 * end

    // Eight-sided turrets to either side of the tower.
    for (const side of [1, -1]) {
      const x = 27.5 * side
      const tz = 67 * end
      turned('stone', x, tz, [[10.5, 0], [10.5, 104]], 8)
      turned('roof', x, tz, [[9.5, 102], [0, 102.4]], 8)
      for (const y of [...BANDS, 101]) turned('trim', x, tz, [[10.4, y], [11.2, y], [11.2, y + 1], [10.4, y + 1.8]], 8)
      for (let k = 0; k < 8; k++) {
        const angle = (k * Math.PI) / 4
        const face = wall(x + Math.sin(angle) * 10.5, tz + Math.cos(angle) * 10.5, angle)
        battlements(face, -4.1, 4.1, 104, 2, 4)
        // Windows on the sides that look outward, not back at the hall or the tower.
        if (Math.cos(angle) * end < -0.1 || Math.sin(angle) * side < -0.1) continue
        opening(face, 0, 3.8, 85, 98, 'trim', 'glass', 0.7)
        opening(face, 0, 3.8, 52, 73, 'trim', 'glass', 0.7)
        opening(face, 0, 3.8, 17, 38, 'trim', 'glass', 0.7)
      }
    }

    // The tower: stone to the battlements, then the white cupola.
    box('stone', 0, z, [16.5, 16.5], [0, top])
    box('roof', 0, z, [15, 15], [top, top + 0.4])
    for (const y of [...BANDS, top - 9]) box('trim', 0, z, [17.4, 17.4], [y, y + 1.6])
    for (let k = 0; k < 4; k++) {
      const angle = facing + k * RIGHT
      const face = wall(Math.sin(angle) * 16.5, z + Math.cos(angle) * 16.5, angle)
      for (const along of [-14.4, 14.4]) buttress(face, along, 4.8, top + 6, 2.6, [...BANDS, top - 9])
      battlements(face, -11.4, 11.4, top, 4, 3.6)
      cap(face(0, 0, -0.6), top + 3.6, 2)
    }
    const front = wall(0, z + 16.5 * end, facing)
    // A tall blind arch frames each of the windows over the door.
    opening(front, 0, 12.5, 14.5, 43.5, 'stone', null, 1.6, 1.3)
    opening(front, 0, 12.5, 49, 78, 'stone', null, 1.6, 1.3)
    opening(front, 0, 10, 84, top - 11, 'stone', null, 1.6, 1.3)
    opening(front, 0, 8, 17, 39, 'trim', 'glass')
    opening(front, 0, 8.4, 52, 74.5, 'trim', 'glass')
    opening(front, 0, 5.4, 88, top - 14, 'trim', 'glass')
    for (const along of [-5, 5]) opening(front, along, 4.4, 3, 8, 'trim', 'glass', 0.6)

    box('white', 0, z, [12.6, 12.6], [top, top + 14])
    box('white', 0, z, [14, 14], [top + 14, top + 15])
    box('white', 0, z, [15.4, 15.4], [top + 15, top + 16.4])
    turned('white', 0, z, [[15, top + 16.4], [9.6, top + 18.6]], 4)
    box('white', 0, z, [8.4, 8.4], [top + 18, top + 36])
    box('white', 0, z, [9.6, 9.6], [top + 18, top + 20])
    box('white', 0, z, [10, 10], [top + 34.6, top + 36])
    box('white', 0, z, [11.6, 11.6], [top + 36, top + 37.6])
    box('white', 0, z, [9.4, 9.4], [top + 37.6, top + 39.4])
    for (let k = 0; k < 4; k++) {
      const angle = k * RIGHT
      const lower = wall(Math.sin(angle) * 12.6, z + Math.cos(angle) * 12.6, angle)
      for (const along of [-7.6, 0, 7.6]) opening(lower, along, 4, top + 5, top + 12, 'white', 'white', 0.5, 0.6)
      const upper = wall(Math.sin(angle) * 8.4, z + Math.cos(angle) * 8.4, angle)
      for (const along of [-7.3, 0, 7.3]) block('white', upper, [along - 1.1, along + 1.1], [top + 20, top + 34.6], [0, 0.9])
      for (const along of [-3.7, 3.7]) opening(upper, along, 3, top + 21.6, top + 33, 'white', 'louver', 0.4, 0.5)
    }
    const dome: [number, number][] = Array.from({ length: 13 }, (_, i) => {
      const angle = (i / 12) * (Math.PI / 2)
      return [8.8 * Math.cos(angle) ** 0.9 + 0.5, top + 39.4 + 8.6 * Math.sin(angle)]
    })
    turned('white', 0, z, [...dome, [0.5, top + 50]], 24)
    turned('gold', 0, z, [[0, top + 49.4], [1.1, top + 49.9], [1.5, top + 51], [1.1, top + 52.1], [0, top + 52.6]], 10)
    // The weather vane: an arrow turning on the very top of its rod.
    box('gold', 0, z, [0.2, 0.2], [top + 52, top + 58])
    const vane = wall(0, z, 0.9)
    block('gold', vane, [-3.6, 3.2], [top + 57.8, top + 58.3], [-0.15, 0.15])
    block('gold', vane, [-4.2, -2.2], [top + 57.1, top + 59], [-0.12, 0.12])
    block('gold', vane, [2.6, 3.6], [top + 57.4, top + 58.7], [-0.15, 0.15])
  }

  // Spruces beside each end and shrubs along the walls, as on the temple grounds.
  const spruce = (x: number, z: number, height: number) => {
    const layers = 17
    for (let i = 0; i < layers; i++) {
      const low = 2 + (height - 2) * (i / layers)
      const r = height * 0.21 * (1 - i / layers) ** 0.85 + 0.6
      turned('tree', x, z, [[r, low - height * 0.02], [r * 0.5, low + height * 0.05], [0, low + height * 0.13]], 13, 0.26)
    }
  }
  for (const [x, z, height] of [
    [56, 92, 52], [-58, 88, 60], [-74, 62, 38], [74, 46, 46], [-70, 8, 34], [76, -30, 36],
    [-60, -96, 54], [54, -98, 44], [88, -60, 40], [-92, -34, 44],
  ]) spruce(x, z, height)
  for (let i = 0; i < 64; i++) {
    const angle = (i / 64) * Math.PI * 2
    const size = 4 + 3 * Math.abs(Math.sin(i * 7.3))
    const x = Math.sin(angle) * (74 + 8 * Math.sin(i * 3.1))
    const z = Math.cos(angle) * (100 + 7 * Math.sin(i * 5.7))
    turned('tree', x, z, [[size * 1.4, -size * 0.35], [size * 1.45, size * 0.25], [size * 1.15, size * 0.75], [size * 0.6, size * 1.05], [0, size * 1.15]], 12, 0.09)
  }
  return finish()
}

// ---------- Surfaces ----------

/** Repeatable "random" numbers, so the stonework is the same on every visit. */
function sequence(seed: number) {
  let state = seed
  return () => {
    state = (state * 16807) % 2147483647
    return state / 2147483647
  }
}

/** How many feet of wall one copy of the stonework covers. */
const STONE_FEET = 44

/** Rough coursed quartzite: uneven rows of long, thin, dark stones. One picture is its color, the other its relief. */
function drawStone() {
  const size = 1024
  const [face, relief] = [0, 1].map(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    return canvas
  })
  const c = face.getContext('2d')
  const d = relief.getContext('2d')
  if (!c || !d) return { face, relief }
  const random = sequence(1884)
  c.fillStyle = 'rgb(150, 132, 112)'
  d.fillStyle = 'rgb(40, 40, 40)'
  c.fillRect(0, 0, size, size)
  d.fillRect(0, 0, size, size)
  const colors = [[122, 104, 90], [104, 86, 78], [138, 118, 98], [88, 74, 70], [116, 98, 92], [152, 130, 104], [98, 84, 74]]
  let y = 0
  while (y < size) {
    let height = 13 + random() * 20
    if (size - y - height < 13) height = size - y
    let x = 0
    const shift = random() * size
    while (x < size) {
      let width = 26 + random() * 96
      if (size - x - width < 26) width = size - x
      const [r, g, b] = colors[Math.floor(random() * colors.length)]
      const light = 1.02 + random() * 0.36
      const level = 120 + random() * 110
      // Stones that run off the right edge carry on at the left, so copies meet without a seam.
      for (const at of [(x + shift) % size, ((x + shift) % size) - size]) {
        c.fillStyle = `rgb(${r * light}, ${g * light}, ${b * light})`
        c.beginPath()
        c.roundRect(at + 1, y + 1, width - 2.5, height - 2.5, 4)
        c.fill()
        d.fillStyle = `rgb(${level}, ${level}, ${level})`
        d.beginPath()
        d.roundRect(at + 1, y + 1, width - 2.5, height - 2.5, 5)
        d.fill()
      }
      x += width
    }
    y += height
  }
  // Grain and weathering over the top.
  for (let i = 0; i < 16000; i++) {
    const [x, at, w, h] = [random() * size, random() * size, 2 + random() * 16, 1 + random() * 3]
    const dark = random() < 0.5
    const style = dark ? `rgba(30, 20, 18, ${0.06 + random() * 0.16})` : `rgba(230, 205, 170, ${0.04 + random() * 0.13})`
    for (const context of [c, d]) {
      context.fillStyle = style
      context.fillRect(x, at, w, h)
    }
  }
  return { face, relief }
}

/** A tall sash window with its lamps on: white bars over warm light. */
function drawWindow() {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 256
  const c = canvas.getContext('2d')
  if (!c) return canvas
  const light = c.createLinearGradient(0, 0, 0, 256)
  light.addColorStop(0, 'rgb(255, 196, 104)')
  light.addColorStop(0.55, 'rgb(255, 222, 148)')
  light.addColorStop(1, 'rgb(255, 178, 84)')
  c.fillStyle = light
  c.fillRect(0, 0, 128, 256)
  c.fillStyle = 'rgb(176, 128, 82)'
  for (const x of [0, 40, 81, 121]) c.fillRect(x, 0, x % 121 ? 5 : 8, 256)
  for (const y of [0, 48, 96, 180, 248]) c.fillRect(0, y, 128, y === 96 ? 10 : 6)
  return canvas
}

function drawLouvers() {
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 128
  const c = canvas.getContext('2d')
  if (!c) return canvas
  c.fillStyle = 'rgb(176, 150, 128)'
  c.fillRect(0, 0, 32, 128)
  c.fillStyle = 'rgb(92, 74, 66)'
  for (let y = 0; y < 128; y += 8) c.fillRect(0, y, 32, 4)
  return canvas
}

// ---------- Putting it in the sky ----------

/** How low the ground at the temple's foot lies, as a direction from the viewer. */
export const TEMPLE_GROUND = -0.232
/** How far off the hill is, and how big a foot looks there. */
const DISTANCE = 80
const FOOT = 0.076

/** How far around from straight ahead the temple stands: further aside when a wide screen has the room. */
export const templeAround = (aspect: number) => -0.105 - Math.min(0.2, Math.max(0, aspect - 0.6) * 0.2)

/**
 * The temple in a small world of its own, which is drawn between the sky and the lanterns. There the
 * building and its lamps stay still and the viewer moves around them, so the shadows are worked out
 * once and not on every frame.
 */
export function createTemple(anisotropy: number) {
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, 1, 100, 4000)
  const textures: CanvasTexture[] = []
  const texture = (canvas: HTMLCanvasElement, { color = true, feet = 0 } = {}) => {
    const made = new CanvasTexture(canvas)
    if (color) made.colorSpace = SRGBColorSpace
    if (feet) {
      made.wrapS = made.wrapT = RepeatWrapping
      made.repeat.setScalar(1 / feet)
    }
    made.anisotropy = anisotropy
    textures.push(made)
    return made
  }
  const stone = drawStone()
  const face = texture(stone.face, { feet: STONE_FEET })
  const relief = texture(stone.relief, { color: false, feet: STONE_FEET })
  const panes = texture(drawWindow())
  const louvers = texture(drawLouvers())
  const materials: Record<Kind, MeshStandardMaterial> = {
    stone: new MeshStandardMaterial({ map: face, bumpMap: relief, bumpScale: 2.2, roughness: 0.95 }),
    trim: new MeshStandardMaterial({ color: 0xc79a62, bumpMap: relief, bumpScale: 1.5, roughness: 0.9 }),
    white: new MeshStandardMaterial({ color: 0xb4b8ba, emissive: 0xbfd6e6, emissiveIntensity: 0.13, roughness: 0.6 }),
    glass: new MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: panes, emissiveIntensity: 1.05 }),
    louver: new MeshStandardMaterial({ map: louvers, roughness: 0.8 }),
    gold: new MeshStandardMaterial({ color: 0xe0a63c, emissive: 0x7a4a10, emissiveIntensity: 0.6, roughness: 0.4 }),
    roof: new MeshStandardMaterial({ color: 0x2a2c33, roughness: 1 }),
    tree: new MeshStandardMaterial({ color: 0x121c1a, roughness: 1 }),
  }
  const pieces = buildTemple().map(({ kind, geometry }) => {
    const mesh = new Mesh(geometry, materials[kind])
    mesh.castShadow = kind !== 'tree' && kind !== 'glass'
    mesh.receiveShadow = kind !== 'glass'
    scene.add(mesh)
    return mesh
  })

  // Dusk from above, and warm floodlights on the lawn that throw their shadows upward.
  scene.add(new HemisphereLight(0x7f94c4, 0x9a6a3e, 2))
  const lamps = [[-0.62, -0.4, 0.8], [0.62, -0.4, -0.8]].map(([x, y, z]) => {
    const lamp = new DirectionalLight(new Color(1, 0.8, 0.56), 5)
    lamp.position.set(x * 300, 70 + y * 300, z * 300)
    lamp.target.position.set(0, 70, 0)
    lamp.castShadow = true
    lamp.shadow.mapSize.set(2048, 2048)
    lamp.shadow.normalBias = 0.5
    lamp.shadow.bias = -0.0006
    Object.assign(lamp.shadow.camera, { left: -135, right: 135, top: 135, bottom: -135, near: 50, far: 650 })
    scene.add(lamp, lamp.target)
    return lamp
  })

  const stand = new Object3D()
  const turn = new Quaternion()
  const UP = new Vector3(0, 1, 0)
  const CENTER = new Vector3()

  return {
    /** Draws it as "viewer" sees it from the middle of the sky, turned to show "angle" of its side. */
    render(renderer: WebGLRenderer, viewer: PerspectiveCamera, around: number, angle: number) {
      stand.position.set(Math.sin(around) * DISTANCE, TEMPLE_GROUND * 1.035 * DISTANCE, -Math.cos(around) * DISTANCE)
      stand.lookAt(CENTER)
      stand.quaternion.multiply(turn.setFromAxisAngle(UP, angle)).invert()
      camera.position.copy(stand.position).multiplyScalar(-1 / FOOT).applyQuaternion(stand.quaternion)
      camera.quaternion.copy(stand.quaternion).multiply(viewer.quaternion)
      if (camera.aspect !== viewer.aspect || camera.fov !== viewer.fov) {
        camera.aspect = viewer.aspect
        camera.fov = viewer.fov
        camera.updateProjectionMatrix()
      }
      renderer.render(scene, camera)
    },
    dispose() {
      for (const piece of pieces) piece.geometry.dispose()
      for (const thing of [...Object.values(materials), ...textures, ...lamps]) thing.dispose()
    },
  }
}
