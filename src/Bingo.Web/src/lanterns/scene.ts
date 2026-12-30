import {
  AdditiveBlending, BackSide, BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group,
  LinearFilter, LinearMipmapLinearFilter, MathUtils, Mesh, PerspectiveCamera, PlaneGeometry, Points, Raycaster, Scene,
  ShaderMaterial, SphereGeometry, SplineCurve, Vector2, Vector3, WebGLRenderer,
} from 'three'
import type { PublicMessage } from '../api'

export interface LanternScene {
  /** Flies to one lantern, or back out among them with null. */
  focus: (index: number | null) => void
  /** Drifts forward (positive) or back by a number of lanterns. */
  travel: (by: number) => void
  /** The lantern the view has reached, which is where reading picks up. */
  nearest: () => number
  dispose: () => void
}

interface Options {
  canvas: HTMLCanvasElement
  messages: PublicMessage[]
  /** With reduced motion nothing bobs or flickers, and the view moves without gliding. */
  still: boolean
  onPick: (index: number | null) => void
  /** A sideways swipe while reading: 1 for the next lantern, -1 for the one before. */
  onStep: (by: 1 | -1) => void
  onLost: () => void
}

// Lanterns hang in a line going away from the viewer, newest nearest, scattered to either side.
const SPACING = 2.7
/** How far in front of the camera the lantern it has reached hangs. */
const LEAD = 8
/** Only this many lanterns exist at once; they are reused along the way, however many messages there are. */
const POOL = 26
const HEIGHT = 2.7
/** The half-width and half-height of the paper the words are drawn on, in the same units as the lantern. */
const TEXT_W = 0.74
const TEXT_H = 0.88
const TEXT_Y = 0.12
const FOV = 50

/** The same scatter every visit: a number from 0 to 1 for each lantern and purpose. */
function scatter(index: number, salt: number) {
  const x = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** A sky lantern: a soft-cornered paper bag, open at the bottom, widest near the shoulders, with a domed top. */
function lanternGeometry() {
  const around = 64
  const profile = new SplineCurve([
    [0.66, -1.35], [0.7, -1.2], [0.77, -0.85], [0.84, -0.45], [0.91, 0], [0.96, 0.4], [0.97, 0.68],
    [0.93, 0.92], [0.83, 1.1], [0.66, 1.23], [0.42, 1.31], [0.18, 1.345], [0, 1.35],
  ].map(([radius, height]) => new Vector2(radius, height))).getPoints(36)
  const positions: number[] = []
  const indexes: number[] = []
  for (const { x: radius, y } of profile) {
    for (let i = 0; i <= around; i++) {
      const angle = (i / around) * Math.PI * 2
      const s = Math.sin(angle)
      const c = Math.cos(angle)
      // Between a circle and a square, so the front is flat enough to read.
      const r = radius / Math.pow(Math.abs(s) ** 3 + Math.abs(c) ** 3, 1 / 3)
      positions.push(s * r, y, c * r)
    }
  }
  const row = around + 1
  for (let j = 0; j < profile.length - 1; j++) {
    for (let i = 0; i < around; i++) {
      const a = j * row + i
      indexes.push(a, a + 1, a + row, a + 1, a + row + 1, a + row)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(indexes)
  geometry.computeVertexNormals()
  return geometry
}

const paperVertex = /* glsl */ `
  varying vec3 vAt;
  varying vec3 vNormalView;
  varying vec3 vToEye;
  void main() {
    vAt = position;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vToEye = normalize(-view.xyz);
    gl_Position = projectionMatrix * view;
  }
`

// The paper is lit from inside by the flame: brightest low down, deepening to orange at the top and edges.
const paperFragment = /* glsl */ `
  uniform sampler2D words;
  uniform vec3 tint;
  uniform vec3 haze;
  uniform float far;
  uniform float glow;
  uniform float opacity;
  varying vec3 vAt;
  varying vec3 vNormalView;
  varying vec3 vToEye;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    float h = (vAt.y + 1.35) / 2.7;
    float facing = abs(dot(normalize(vNormalView), normalize(vToEye)));
    vec3 hot = vec3(1.0, 0.89, 0.60);
    vec3 warm = mix(vec3(1.0, 0.70, 0.31), tint, 0.35);
    vec3 deep = tint * vec3(0.80, 0.55, 0.45);
    vec3 color = mix(hot, warm, smoothstep(0.0, 0.62, h));
    color = mix(color, deep, smoothstep(0.55, 1.0, h) * 0.75);
    color = mix(deep * 0.85, color, smoothstep(0.0, 0.75, facing));

    float angle = atan(vAt.x, vAt.z);
    float fibers = noise(vec2(angle * 26.0, vAt.y * 5.0)) * 0.6 + noise(vec2(angle * 7.0, vAt.y * 22.0)) * 0.4;
    color *= 0.94 + 0.1 * fibers;
    // Four seams where the sheets of paper meet, and the hoop around the opening.
    float seam = abs(fract(angle / 1.5708) - 0.5);
    color *= 1.0 - 0.2 * smoothstep(0.022, 0.0, seam);
    color *= 1.0 - 0.6 * smoothstep(0.05, 0.02, abs(vAt.y + 1.33));
    color *= glow;

    if (!gl_FrontFacing) color = hot * glow * mix(1.0, 0.75, h);
    else if (vAt.z > 0.0) {
      // Laid straight on from the front, so the words do not bend around the sides.
      vec2 at = vec2(vAt.x / ${TEXT_W.toFixed(3)}, (vAt.y - ${TEXT_Y.toFixed(3)}) / ${TEXT_H.toFixed(3)}) * 0.5 + 0.5;
      if (at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0)
        color = mix(color, vec3(0.20, 0.07, 0.03), texture2D(words, at).a * 0.94);
    }
    gl_FragColor = vec4(mix(color, haze, far), opacity);
  }
`

const haloVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
const haloFragment = /* glsl */ `
  uniform float strength;
  varying vec2 vUv;
  void main() {
    float d = max(0.0, 1.0 - length(vUv));
    gl_FragColor = vec4(vec3(1.0, 0.56, 0.20) * d * d * strength, 1.0);
  }
`

const skyVertex = /* glsl */ `
  varying vec3 vWay;
  void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
// Deep blue overhead, a last band of dusk low down, and two ranges of mountains around the valley.
const skyFragment = /* glsl */ `
  varying vec3 vWay;
  float ridge(float a, float seed) {
    return sin(a * 3.0 + seed) * 0.5 + sin(a * 7.0 + seed * 2.3) * 0.27 + sin(a * 17.0 + seed * 4.1) * 0.12
      + abs(sin(a * 31.0 + seed)) * 0.09 + abs(sin(a * 67.0 + seed)) * 0.035;
  }
  void main() {
    vec3 way = normalize(vWay);
    float a = atan(way.x, -way.z);
    vec3 color = mix(vec3(0.150, 0.215, 0.335), vec3(0.040, 0.085, 0.165), smoothstep(-0.20, 0.22, way.y));
    color = mix(color, vec3(0.016, 0.034, 0.080), smoothstep(0.15, 0.8, way.y));
    color += vec3(0.20, 0.090, 0.035) * exp(-pow((way.y + 0.17) * 9.0, 2.0));
    float back = -0.17 + 0.060 * ridge(a, 1.7);
    float front = -0.27 + 0.055 * ridge(a * 1.3, 5.2);
    color = mix(color, vec3(0.050, 0.085, 0.145), smoothstep(0.003, -0.003, way.y - back));
    color = mix(color, vec3(0.020, 0.038, 0.072), smoothstep(0.003, -0.003, way.y - front));
    gl_FragColor = vec4(color, 1.0);
  }
`

const starVertex = /* glsl */ `
  attribute float size;
  attribute vec3 tone;
  uniform float dpr;
  varying vec3 vTone;
  void main() {
    vTone = tone;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * dpr;
  }
`
const starFragment = /* glsl */ `
  varying vec3 vTone;
  void main() {
    float d = max(0.0, 1.0 - length(gl_PointCoord * 2.0 - 1.0));
    gl_FragColor = vec4(vTone * d * d, 1.0);
  }
`

/** Stars, and the glow of lanterns too far off to make out. */
function starGeometry() {
  const positions: number[] = []
  const sizes: number[] = []
  const tones: number[] = []
  for (let i = 0; i < 620; i++) {
    const glow = i >= 520
    const around = glow ? (scatter(i, 1) - 0.5) * 2.4 : scatter(i, 1) * Math.PI * 2
    const up = glow ? -0.04 + scatter(i, 2) ** 2 * 0.5 : 0.02 + scatter(i, 2) * 0.95
    const flat = Math.sqrt(1 - up * up)
    positions.push(Math.sin(around) * flat * 80, up * 80, -Math.cos(around) * flat * 80)
    sizes.push(glow ? 4 + scatter(i, 3) * 6 : 1.6 + scatter(i, 3) ** 4 * 3.4)
    const light = 0.35 + scatter(i, 4) * 0.65
    tones.push(...(glow ? [light, light * 0.55, light * 0.2] : [light * 0.82, light * 0.9, light]))
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('size', new Float32BufferAttribute(sizes, 1))
  geometry.setAttribute('tone', new Float32BufferAttribute(tones, 3))
  return geometry
}

function wrap(context: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word
    if (context.measureText(longer).width <= width) {
      line = longer
      continue
    }
    if (line) lines.push(line)
    line = ''
    // A single word too long for the lantern is broken where it has to be.
    for (const letter of word) {
      if (line && context.measureText(line + letter).width > width) {
        lines.push(line)
        line = ''
      }
      line += letter
    }
  }
  if (line) lines.push(line)
  return lines
}

/** Draws a message as large as will fit, with the name (or "Anonymous") under it. */
function drawWords(canvas: HTMLCanvasElement, message: PublicMessage, width: number) {
  canvas.width = width
  canvas.height = Math.round((width * TEXT_H) / TEXT_W)
  const context = canvas.getContext('2d')
  if (!context) return
  const nameSize = width * 0.068
  const room = canvas.height - nameSize * 2.4
  let size = width * 0.15
  let lines: string[] = []
  for (; size > width * 0.04; size *= 0.94) {
    context.font = `700 ${size}px Lato, Arial, sans-serif`
    lines = wrap(context, message.text, width * 0.96)
    if (lines.length * size * 1.24 <= room) break
  }
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const block = lines.length * size * 1.24
  const top = (canvas.height - block - nameSize * 2.2) / 2
  lines.forEach((line, i) => context.fillText(line, width / 2, top + (i + 0.5) * size * 1.24))
  context.font = `${message.name ? 700 : 400} ${nameSize}px Lato, Arial, sans-serif`
  context.fillText(message.name ?? 'Anonymous', width / 2, top + block + nameSize * 1.5, width * 0.96)
}

const HAZE = new Color(0.07, 0.115, 0.2)
const TINTS = [new Color(1, 0.55, 0.2), new Color(1, 0.42, 0.2), new Color(1, 0.63, 0.26), new Color(0.98, 0.36, 0.22)]

function createLantern(paper: BufferGeometry, plane: BufferGeometry) {
  const canvas = document.createElement('canvas')
  const material = new ShaderMaterial({
    uniforms: {
      words: { value: null as CanvasTexture | null }, tint: { value: TINTS[0] }, haze: { value: HAZE },
      far: { value: 0 }, glow: { value: 1 }, opacity: { value: 1 },
    },
    vertexShader: paperVertex,
    fragmentShader: paperFragment,
    side: DoubleSide,
    // Drawn inside first, then outside, so a fading lantern does not show its layers out of order.
    forceSinglePass: false,
  })
  const halo = new Mesh(plane, new ShaderMaterial({
    uniforms: { strength: { value: 0.5 } },
    vertexShader: haloVertex,
    fragmentShader: haloFragment,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  }))
  halo.scale.setScalar(6.4)
  const body = new Mesh(paper, material)
  const group = new Group()
  group.add(halo, body)
  let texture: CanvasTexture | null = null
  return {
    group, body, halo, material,
    index: -1,
    sharp: false,
    fade: 1,
    /** 1 while it is being read: it stops swaying and turns to face the reader. */
    settle: 0,
    write(message: PublicMessage, sharp: boolean, anisotropy: number) {
      drawWords(canvas, message, sharp ? 1024 : 384)
      // A texture cannot change size once it is on the graphics card, so each drawing gets its own.
      texture?.dispose()
      texture = new CanvasTexture(canvas)
      texture.minFilter = LinearMipmapLinearFilter
      texture.magFilter = LinearFilter
      texture.anisotropy = anisotropy
      material.uniforms.words.value = texture
    },
    dispose() {
      texture?.dispose()
      material.dispose()
      halo.material.dispose()
    },
  }
}

/** Throws when the browser cannot give a WebGL context; the page then shows the messages as a list. */
export function createLanternScene({ canvas, messages, still, onPick, onStep, onLost }: Options): LanternScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' })
  const scene = new Scene()
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 200)
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  const paper = lanternGeometry()
  const plane = new PlaneGeometry(1, 1)
  const skyGeometry = new SphereGeometry(100, 48, 32)
  const skyMaterial = new ShaderMaterial({ vertexShader: skyVertex, fragmentShader: skyFragment, side: BackSide, depthWrite: false })
  const starsGeometry = starGeometry()
  const starMaterial = new ShaderMaterial({
    uniforms: { dpr: { value: 1 } }, vertexShader: starVertex, fragmentShader: starFragment,
    blending: AdditiveBlending, transparent: true, depthWrite: false,
  })
  const backdrop = new Group()
  const sky = new Mesh(skyGeometry, skyMaterial)
  const stars = new Points(starsGeometry, starMaterial)
  sky.renderOrder = -2
  stars.renderOrder = -1
  backdrop.add(sky, stars)
  scene.add(backdrop)

  const last = messages.length - 1
  const pool = Array.from({ length: Math.min(POOL, messages.length) }, () => createLantern(paper, plane))
  for (const lantern of pool) scene.add(lantern.group)

  let aspect = 1
  /** Where the view is headed along the line, in lanterns. */
  let goal = 0
  let speed = 0
  let look = 0
  let lookGoal = 0
  let tilt = 0.03
  const aim = new Vector3()
  let focused: number | null = null
  let frame = 0
  let pointer: number | null = null
  /** When the view was last moved by hand. */
  let touched = 0
  let before = performance.now()
  let time = 0

  const place = (index: number) => {
    // A phone held upright sees a narrow slice, so the lanterns keep closer to the middle.
    const spread = MathUtils.clamp(aspect * 2.7, 1.25, 4.6)
    // The very first hangs near the middle, and the rest alternate sides so neighbors rarely overlap.
    const side = index === 0 ? 0.12 : (index % 2 ? 1 : -1) * (0.3 + 0.7 * scatter(index, 5))
    return { x: side * spread, y: (scatter(index, 6) - 0.45) * 3.4, z: -index * SPACING }
  }
  /** Far enough back that the whole lantern fits between the buttons, whatever the screen's shape. */
  const readingDistance = () => {
    const half = Math.tan(MathUtils.degToRad(FOV / 2))
    return Math.max(HEIGHT / 0.68 / (2 * half), 2.1 / 0.94 / (2 * half * aspect)) + 0.95
  }

  function resize() {
    const { clientWidth, clientHeight } = canvas
    if (!clientWidth || !clientHeight) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    renderer.setPixelRatio(dpr)
    renderer.setSize(clientWidth, clientHeight, false)
    starMaterial.uniforms.dpr.value = dpr
    aspect = clientWidth / clientHeight
    camera.aspect = aspect
    camera.updateProjectionMatrix()
  }

  function draw(now: number) {
    frame = requestAnimationFrame(draw)
    const dt = Math.min(0.05, (now - before) / 1000)
    before = now
    if (!still) time += dt
    const ease = (rate: number) => (still ? 1 : 1 - Math.exp(-rate * dt))

    if (focused === null) {
      goal = MathUtils.clamp(goal + speed * dt, 0, Math.max(0, last))
      speed *= Math.exp(-3 * dt)
      // Left alone, the view comes to rest at a lantern, never halfway past one.
      if (pointer === null && now - touched > 250 && Math.abs(speed) < 0.6) {
        speed = 0
        goal += (Math.round(goal) - goal) * ease(4)
      }
    }
    look += ((focused === null ? lookGoal : 0) - look) * ease(5)

    // The camera always glides toward where it should be: along the line, or in front of one lantern.
    const bob = (index: number) => (still ? 0 : Math.sin(time * 0.6 + index * 1.9) * 0.14)
    if (focused === null) {
      aim.set(still ? 0 : Math.sin(time * 0.13) * 0.25, 0.1, -goal * SPACING + LEAD)
    } else {
      const { x, y, z } = place(focused)
      aim.set(x, y + bob(focused), z + readingDistance())
    }
    camera.position.lerp(aim, ease(2.8))
    tilt += ((focused === null ? 0.03 : 0) - tilt) * ease(2.8)
    camera.rotation.set(tilt, look, 0, 'YXZ')
    backdrop.position.copy(camera.position)

    // The lanterns on show run from just behind the view into the distance; each keeps its place in the pool.
    const first = MathUtils.clamp(Math.floor((LEAD - camera.position.z) / SPACING) + 1, 0, Math.max(0, messages.length - pool.length))
    let drawn = 0
    for (let i = 0; i < pool.length; i++) {
      const index = first + ((((i - first) % pool.length) + pool.length) % pool.length)
      const lantern = pool[i]
      const reading = index === focused
      if (lantern.index !== index || (reading && !lantern.sharp) || (!reading && lantern.sharp && lantern.settle < 0.05)) {
        // Drawing words takes a moment, so after the first frame only a couple are done at a time.
        if (lantern.index !== -1 && !reading && ++drawn > 2) {
          if (lantern.index !== index) lantern.group.visible = false
          continue
        }
        if (lantern.index !== index) lantern.fade = 0
        lantern.index = index
        lantern.sharp = reading
        lantern.write(messages[index], reading, anisotropy)
        lantern.material.uniforms.tint.value = TINTS[Math.floor(scatter(index, 7) * TINTS.length)]
      }

      const { x, y, z } = place(index)
      lantern.group.position.set(x, y + bob(index), z)
      const sway = still ? 0 : Math.sin(time * 0.35 + index * 2.4) * 0.16
      const turn = (scatter(index, 8) - 0.5) * 0.35
      lantern.settle += ((reading ? 1 : 0) - lantern.settle) * ease(4)
      const loose = 1 - lantern.settle
      lantern.body.rotation.set(0, (sway + turn - x * 0.06) * loose, (still ? 0 : Math.sin(time * 0.5 + index) * 0.03) * loose)

      const distance = camera.position.z - z
      // Lanterns fade out as the view passes them, and while one is read, those in front of it.
      const passing = MathUtils.smoothstep(distance, 5.6, 7.4)
      const hidden = focused !== null && index !== focused && index <= focused + 1 ? 0 : 1
      lantern.fade += (hidden - lantern.fade) * ease(6)
      const opacity = index === focused ? lantern.fade : lantern.fade * passing
      const uniforms = lantern.material.uniforms
      uniforms.opacity.value = opacity
      uniforms.far.value = MathUtils.smoothstep(distance, 9, 62) * 0.86
      uniforms.glow.value = still ? 1 : 1 + 0.03 * Math.sin(time * 5.1 + index * 3) + 0.025 * Math.sin(time * 8.7 + index)
      lantern.halo.material.uniforms.strength.value = 0.5 * opacity * (1 - uniforms.far.value * 0.6)
      if (lantern.material.transparent !== opacity < 0.99) {
        lantern.material.transparent = opacity < 0.99
        lantern.material.needsUpdate = true
      }
      lantern.group.visible = opacity > 0.01
    }
    renderer.render(scene, camera)
  }

  function focus(index: number | null) {
    // Coming back out, the view is beside the lantern that was just read.
    if (index !== null) goal = index
    focused = index
    speed = 0
  }

  // ---------- Touch, mouse and wheel ----------

  const raycaster = new Raycaster()
  let start = { x: 0, y: 0 }
  let previous = { x: 0, y: 0, at: 0 }
  let moved = false

  function pick(event: PointerEvent) {
    const box = canvas.getBoundingClientRect()
    raycaster.setFromCamera(
      new Vector2(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1),
      camera,
    )
    const showing = pool.filter((l) => l.group.visible && l.material.uniforms.opacity.value > 0.4)
    const hit = raycaster.intersectObjects(showing.map((l) => l.body), false)[0]
    return showing.find((l) => l.body === hit?.object)?.index ?? null
  }

  function down(event: PointerEvent) {
    if (pointer !== null || event.button !== 0) return
    pointer = event.pointerId
    canvas.setPointerCapture(pointer)
    start = { x: event.clientX, y: event.clientY }
    previous = { ...start, at: event.timeStamp }
    moved = false
    speed = 0
  }

  function move(event: PointerEvent) {
    if (event.pointerId !== pointer) return
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) moved = true
    if (!moved || focused !== null) return
    const dx = event.clientX - previous.x
    // Pulling down draws the lanterns closer; pushing up sends them away. Sideways looks around.
    const by = ((event.clientY - previous.y) / canvas.clientHeight) * 9
    goal = MathUtils.clamp(goal + by, 0, Math.max(0, last))
    speed = (by / Math.max(0.008, (event.timeStamp - previous.at) / 1000)) * 0.6
    lookGoal = MathUtils.clamp(lookGoal + (dx / canvas.clientWidth) * 0.9, -0.55, 0.55)
    previous = { x: event.clientX, y: event.clientY, at: event.timeStamp }
  }

  function up(event: PointerEvent) {
    if (event.pointerId !== pointer) return
    pointer = null
    touched = performance.now()
    if (event.type === 'pointercancel') return
    if (!moved) {
      const index = pick(event)
      onPick(index === focused ? null : index)
      return
    }
    // A finger that stopped before lifting should leave the view where it is.
    if (event.timeStamp - previous.at > 90) speed = 0
    const dx = event.clientX - start.x
    if (focused !== null && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(event.clientY - start.y)) onStep(dx < 0 ? 1 : -1)
  }

  function wheel(event: WheelEvent) {
    event.preventDefault()
    if (focused !== null) return
    touched = performance.now()
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : 1)
    goal = MathUtils.clamp(goal - pixels * 0.006, 0, Math.max(0, last))
  }

  function lost(event: Event) {
    event.preventDefault()
    onLost()
  }

  const watcher = new ResizeObserver(resize)
  watcher.observe(canvas)
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('webglcontextlost', lost)
  resize()
  // Start a little way back and drift in.
  camera.position.set(0, 0.1, LEAD + 7)
  frame = requestAnimationFrame(draw)

  return {
    focus,
    nearest: () => Math.round(goal),
    travel: (by) => {
      goal = MathUtils.clamp(Math.round(goal) + by, 0, Math.max(0, last))
    },
    dispose() {
      cancelAnimationFrame(frame)
      watcher.disconnect()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('webglcontextlost', lost)
      for (const lantern of pool) lantern.dispose()
      for (const thing of [paper, plane, skyGeometry, skyMaterial, starsGeometry, starMaterial]) thing.dispose()
      renderer.dispose()
    },
  }
}
