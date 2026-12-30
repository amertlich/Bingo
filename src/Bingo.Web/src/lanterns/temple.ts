import { AdditiveBlending, CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three'

/** Where the temple stands, as directions from the viewer: how far around from straight ahead, and how low. */
export const TEMPLE_AROUND = -0.115
export const TEMPLE_GROUND = -0.228

/** The picture is square and this many feet across, so everything below can be drawn in feet. */
const FEET = 230
const SIZE = 1024
/** Feet from the bottom of the picture to the ground the walls stand on. */
const GROUND = 26

/**
 * Draws the Logan Utah Temple from its long side, floodlit at night: a battlemented stone hall with
 * buttresses, a square tower at each end under a white cupola (the east one a little taller), and
 * slim eight-sided turrets at the corners.
 */
function drawTemple() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const context = canvas.getContext('2d')
  if (!context) return canvas
  const c = context
  const scale = SIZE / FEET
  // From here on x runs from the middle of the temple and y runs up from the ground.
  c.setTransform(scale, 0, 0, -scale, SIZE / 2, SIZE - GROUND * scale)

  /** Stone lit by lamps at its foot, brightest low down. */
  const stone = (x: number, w: number, top: number, dim = 1) => {
    const up = c.createLinearGradient(0, 0, 0, top)
    const tone = (r: number, g: number, b: number) => `rgb(${r * dim}, ${g * dim}, ${b * dim})`
    up.addColorStop(0, tone(255, 226, 168))
    up.addColorStop(0.45, tone(232, 186, 126))
    up.addColorStop(1, tone(186, 140, 98))
    c.fillStyle = up
    c.fillRect(x - w / 2, 0, w, top)
  }
  const shade = (x: number, w: number, bottom: number, top: number, strength: number) => {
    const across = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0)
    across.addColorStop(0, `rgba(50, 26, 24, ${strength})`)
    across.addColorStop(0.35, 'rgba(50, 26, 24, 0)')
    across.addColorStop(0.6, 'rgba(50, 26, 24, 0)')
    across.addColorStop(1, `rgba(50, 26, 24, ${strength * 1.2})`)
    c.fillStyle = across
    c.fillRect(x - w / 2, bottom, w, top - bottom)
  }
  const band = (x: number, w: number, y: number, h = 1.4) => {
    c.fillStyle = 'rgba(255, 236, 196, 0.75)'
    c.fillRect(x - w / 2, y, w, h)
    c.fillStyle = 'rgba(60, 30, 22, 0.4)'
    c.fillRect(x - w / 2, y - 0.9, w, 0.9)
  }
  const battlements = (x: number, w: number, y: number, count: number, h = 4) => {
    c.fillStyle = 'rgb(214, 168, 118)'
    const step = w / (count * 2 - 1)
    for (let i = 0; i < count; i++) c.fillRect(x - w / 2 + i * step * 2, y - 0.2, step, h)
  }
  const arch = (x: number, w: number, y: number, h: number) => {
    c.beginPath()
    c.moveTo(x - w / 2, y)
    c.lineTo(x - w / 2, y + h - w / 2)
    c.arc(x, y + h - w / 2, w / 2, Math.PI, 0, true)
    c.lineTo(x + w / 2, y)
    c.closePath()
  }
  const window = (x: number, w: number, y: number, h: number) => {
    arch(x, w + 1.6, y - 0.8, h + 1.6)
    c.fillStyle = 'rgba(92, 50, 30, 0.85)'
    c.fill()
    arch(x, w, y, h)
    c.fillStyle = 'rgb(255, 214, 112)'
    c.fill()
    c.fillStyle = 'rgba(120, 66, 26, 0.7)'
    c.fillRect(x - 0.25, y, 0.5, h)
    c.fillRect(x - w / 2, y + h * 0.48, w, 0.5)
  }
  /** White woodwork: a lantern room with louvers, a flared roof and a spire. */
  const cupola = (x: number, w: number, y: number, room: number, roof: number, spire: number) => {
    c.fillStyle = 'rgb(255, 249, 232)'
    c.fillRect(x - w / 2 - 1.2, y, w + 2.4, 2)
    c.fillRect(x - w / 2, y, w, room)
    c.fillRect(x - w / 2 - 1.4, y + room - 1, w + 2.8, 1.8)
    for (const at of [-0.27, 0.27]) {
      arch(x + at * w, w * 0.27, y + 3.4, room - 6.2)
      c.fillStyle = 'rgb(232, 176, 92)'
      c.fill()
    }
    const eaves = y + room + 0.8
    c.beginPath()
    c.moveTo(x - w / 2 - 1, eaves)
    c.bezierCurveTo(x - w * 0.42, eaves + roof * 0.55, x - w * 0.16, eaves + roof * 0.6, x - 0.8, eaves + roof)
    c.lineTo(x + 0.8, eaves + roof)
    c.bezierCurveTo(x + w * 0.16, eaves + roof * 0.6, x + w * 0.42, eaves + roof * 0.55, x + w / 2 + 1, eaves)
    c.closePath()
    c.fillStyle = 'rgb(246, 236, 214)'
    c.fill()
    c.fillRect(x - 0.45, eaves + roof - 0.5, 0.9, spire)
    shade(x, w + 2, y, eaves + roof * 0.35, 0.28)
  }

  // The hall between the towers.
  stone(0, 122, 82)
  battlements(0, 122, 82, 24)
  band(0, 122, 78)
  band(0, 122, 31)
  const bays = 6
  const bay = 92 / bays
  for (let i = 0; i < bays; i++) {
    const x = -46 + bay * (i + 0.5)
    window(x, 5.4, 9, 17)
    window(x, 5.4, 38, 20)
    c.beginPath()
    c.arc(x, 68.5, 2.6, 0, Math.PI * 2)
    c.fillStyle = 'rgb(255, 208, 108)'
    c.fill()
  }
  for (let i = 0; i <= bays; i++) {
    const x = -46 + bay * i
    stone(x, 4.4, 88, 1.04)
    shade(x, 4.4, 0, 88, 0.4)
    battlements(x, 5, 88, 2, 2.6)
  }

  // The end towers, then the turrets in front of their inner corners.
  for (const { x, top } of [{ x: -72, top: 113 }, { x: 72, top: 118 }]) {
    stone(x, 31, top, 1.02)
    shade(x, 31, 0, top, 0.3)
    for (const edge of [-14, 14]) {
      stone(x + edge, 5, top + 3, 1.05)
      shade(x + edge, 5, 0, top + 3, 0.4)
      battlements(x + edge, 5.6, top + 3, 2, 3)
    }
    for (const y of [31, 62, 92, top - 4]) band(x, 32, y)
    for (const at of [-4.6, 4.6]) {
      window(x + at, 4.8, 9, 17)
      window(x + at, 4.8, 38, 19)
      window(x + at, 4.8, 67, 20)
    }
    window(x, 6, 96, 12)
    battlements(x, 24, top, 5)
    cupola(x, 19, top + 2, 17, 23, 11)
  }
  for (const x of [-52, 52]) {
    stone(x, 10, 96, 1.06)
    shade(x, 10, 0, 96, 0.5)
    for (const y of [31, 62, 90]) band(x, 10.6, y)
    for (const y of [12, 42, 70]) window(x, 2.6, y, 11)
    cupola(x, 8.5, 96, 6.5, 9, 4)
  }

  // Trees around the foot of the walls, thinning out to either side along the hilltop.
  c.fillStyle = 'rgb(9, 13, 21)'
  for (let i = 0; i < 60; i++) {
    const x = -106 + i * 3.6
    const wobble = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1
    const beside = Math.abs(x) > 90
    const tall = beside ? (114 - Math.abs(x)) * (0.3 + wobble * 0.45) : 3 + wobble * 5
    c.beginPath()
    c.ellipse(x, -3, 2.6 + wobble * 1.6, tall + 3, 0, 0, Math.PI)
    c.fill()
  }
  return canvas
}

function drawGlow() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const c = canvas.getContext('2d')
  if (!c) return canvas
  const light = c.createRadialGradient(128, 128, 0, 128, 128, 128)
  light.addColorStop(0, 'rgba(255, 196, 112, 0.62)')
  light.addColorStop(0.35, 'rgba(255, 170, 90, 0.27)')
  light.addColorStop(0.7, 'rgba(255, 150, 80, 0.06)')
  light.addColorStop(1, 'rgba(255, 150, 80, 0)')
  c.fillStyle = light
  c.fillRect(0, 0, 256, 256)
  return canvas
}

/** The temple and the light around it, to hang in the backdrop "distance" away from the viewer. */
export function createTemple(distance: number) {
  const plane = new PlaneGeometry(1, 1)
  const layer = (canvas: HTMLCanvasElement, glow: boolean) => {
    const map = new CanvasTexture(canvas)
    map.colorSpace = SRGBColorSpace
    map.anisotropy = 4
    return new MeshBasicMaterial({ map, transparent: true, depthWrite: false, ...(glow && { blending: AdditiveBlending }) })
  }
  const materials = [layer(drawGlow(), true), layer(drawTemple(), false)]
  const [glow, temple] = materials.map((material) => new Mesh(plane, material))
  const size = distance * 0.155
  temple.scale.setScalar(size)
  temple.position.y = size * (0.5 - GROUND / FEET)
  glow.scale.set(size * 2.5, size * 2.1, 1)
  glow.position.set(0, size * 0.3, -0.5)
  // Behind every lantern, including ones fading out, and in front of the stars.
  glow.renderOrder = -1.2
  temple.renderOrder = -1.1

  const group = new Group()
  group.add(glow, temple)
  group.position.set(Math.sin(TEMPLE_AROUND) * distance, TEMPLE_GROUND * 1.04 * distance, -Math.cos(TEMPLE_AROUND) * distance)
  group.rotation.y = -TEMPLE_AROUND
  return {
    group,
    dispose() {
      plane.dispose()
      for (const material of materials) {
        material.map?.dispose()
        material.dispose()
      }
    },
  }
}
