import {
  AdditiveBlending, BackSide, BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group,
  LinearFilter, LinearMipmapLinearFilter, MathUtils, Mesh, PerspectiveCamera, PlaneGeometry, Points, Raycaster, Scene,
  ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three'
import type { PublicMessage } from '../api'
import { createDesigns } from './designs'
import type { Design } from './designs'
import { createTemple, TEMPLE_GROUND, templeAround } from './temple'
import { createTrial } from './templeChoice'

export interface LanternScene {
  /** Flies to one lantern, or back out among them with null. */
  focus: (index: number | null) => void
  /** Drifts forward (positive) or back by a number of lanterns. */
  travel: (by: number) => void
  /** The lantern the view has reached, which is where reading picks up. */
  nearest: () => number
  /** Shows or hides the temple because someone asked, which also ends any timing of the device. */
  setTemple: (show: boolean) => void
  dispose: () => void
}

interface Options {
  canvas: HTMLCanvasElement
  messages: PublicMessage[]
  /** Whether to say who wrote each one, which includes saying "Anonymous". */
  showNames: boolean
  /** The lantern to begin beside. */
  start: number
  /** With reduced motion nothing bobs or flickers, and the view moves without gliding. */
  still: boolean
  /** A tap on a lantern, or on the sky, and when it happened. */
  onPick: (index: number | null, at: number) => void
  /** A sideways swipe while reading: 1 for the next lantern, -1 for the one before. */
  onStep: (by: 1 | -1) => void
  /**
   * Called once the page is in view again after the browser has dropped the drawing, with the lantern
   * the view had reached. "blamed" is true when the temple had only just been brought in.
   */
  onLost: (at: number, blamed: boolean) => void
  /** Whether to draw the temple, or null to time this device and see. */
  temple: boolean | null
  /** Called when timing the device has settled it, or when the temple could not be drawn. */
  onTemple: (show: boolean) => void
}

// Lanterns hang in a line going away from the viewer, newest nearest, scattered to either side.
const SPACING = 2.7
/** How far in front of the camera the lantern it has reached hangs. */
const LEAD = 8
/** A lantern this close to the view has faded out completely. */
const GONE = 5.6
/** Only this many lanterns exist at once; they are reused along the way, however many messages there are. */
const POOL = 26
/** A drawing dropped this soon after the temple came, in milliseconds, was most likely too much for the device. */
const BLAME_MS = 20000
/** The space a lantern of any design needs when it is being read. */
const HEIGHT = 2.75
const WIDTH = 2.35
const FOV = 50
/** How the temple is turned at the first lantern: its east front, with the long side running away behind. */
const TEMPLE_ANGLE = -0.62

/** The same scatter every visit: a number from 0 to 1 for each lantern and purpose. */
function scatter(index: number, salt: number) {
  const x = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453
  return x - Math.floor(x)
}

const paperVertex = /* glsl */ `
  attribute float part;
  varying float vPart;
  varying vec3 vAt;
  varying vec3 vNormalView;
  varying vec3 vToEye;
  void main() {
    vAt = position;
    vPart = part;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vToEye = normalize(-view.xyz);
    gl_Position = projectionMatrix * view;
  }
`

// The paper is lit from inside by the flame: brightest low down, deepening toward the top and edges.
const paperFragment = /* glsl */ `
  uniform sampler2D words;
  uniform vec3 hot, warm, deep, ink, trim, accent, haze;
  uniform vec3 page;
  uniform vec2 span;
  uniform float rise, seams, ribs, far, glow, opacity;
  varying vec3 vAt;
  varying vec3 vNormalView;
  varying vec3 vToEye;
  varying float vPart;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    float facing = abs(dot(normalize(vNormalView), normalize(vToEye)));
    float angle = atan(vAt.x, vAt.z);
    vec3 color;
    if (vPart > 1.5) {
      // Petals and tassels, darker at the root and catching the light toward the tip.
      color = accent * mix(0.5, 1.12, clamp(vPart - 2.0, 0.0, 1.0)) * (0.72 + 0.28 * facing);
    } else if (vPart > 0.5) {
      color = trim * (0.5 + 0.6 * facing) + hot * 0.05;
    } else {
      float h = clamp((vAt.y - span.x) / (span.y - span.x), 0.0, 1.0);
      color = mix(hot, warm, smoothstep(0.0, rise, h));
      color = mix(color, deep, smoothstep(0.55, 1.0, h) * 0.75);
      color = mix(deep * 0.85, color, smoothstep(0.0, 0.75, facing));

      float fibers = noise(vec2(angle * 26.0, vAt.y * 5.0)) * 0.6 + noise(vec2(angle * 7.0, vAt.y * 22.0)) * 0.4;
      color *= 0.94 + 0.1 * fibers;
      if (seams > 0.0) {
        float seam = abs(fract(angle * seams / 6.28318) - 0.5) / seams;
        color *= 1.0 - 0.2 * smoothstep(0.0055, 0.0, seam);
      }
      if (ribs > 0.0) color *= 1.0 - 0.13 * smoothstep(0.1, 0.0, abs(fract(vAt.y * ribs) - 0.5));
      color *= glow;

      if (!gl_FrontFacing) color = hot * glow * mix(1.0, 0.75, h);
      else if (vAt.z > 0.0) {
        // Laid straight on from the front, so the words do not bend around the sides.
        vec2 at = vec2(vAt.x / page.x, (vAt.y - page.z) / page.y) * 0.5 + 0.5;
        if (at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0)
          color = mix(color, ink, texture2D(words, at).a * 0.95);
      }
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
  uniform vec3 color;
  varying vec2 vUv;
  void main() {
    float d = max(0.0, 1.0 - length(vUv));
    gl_FragColor = vec4(color * d * d * strength, 1.0);
  }
`

const skyVertex = /* glsl */ `
  varying vec3 vWay;
  void main() { vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`
// Deep blue overhead, a last band of dusk low down, and two ranges of mountains around the valley.
const skyFragment = /* glsl */ `
  uniform float around, lit, veil;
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
    // The near range rises to a level hilltop for the temple.
    float hill = smoothstep(0.32, 0.11, abs(a - around));
    front = mix(front, ${TEMPLE_GROUND.toFixed(3)}, hill);
    color = mix(color, vec3(0.050, 0.085, 0.145), smoothstep(0.003, -0.003, way.y - back));
    color = mix(color, vec3(0.020, 0.038, 0.072), smoothstep(0.003, -0.003, way.y - front));
    // The floodlights spill onto the lawn and into the air around the walls.
    vec2 off = vec2((a - around) * 0.8, way.y - (${TEMPLE_GROUND.toFixed(3)}) - 0.045);
    color += vec3(0.34, 0.20, 0.09) * exp(-dot(off, off) * 95.0) * lit;
    // As a veil, the same sky is drawn over the temple alone, thinning as it fades in.
    float cover = veil * smoothstep(0.30, 0.20, length(off));
    gl_FragColor = vec4(color, veil < 0.0 ? 1.0 : cover);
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

/** Draws a message as large as will fit, with who wrote it underneath, if that is shown. */
function drawWords(canvas: HTMLCanvasElement, text: string, by: string | null, named: boolean, width: number, shape: number) {
  canvas.width = width
  canvas.height = Math.round(width * shape)
  const context = canvas.getContext('2d')
  if (!context) return
  const nameSize = width * 0.068
  const foot = by ? nameSize * 2.2 : 0
  const room = canvas.height - foot - nameSize * 0.2
  let size = width * 0.15
  let lines: string[] = []
  for (; size > width * 0.04; size *= 0.94) {
    context.font = `700 ${size}px Lato, Arial, sans-serif`
    lines = wrap(context, text, width * 0.96)
    if (lines.length * size * 1.24 <= room) break
  }
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const block = lines.length * size * 1.24
  const top = (canvas.height - block - foot) / 2
  lines.forEach((line, i) => context.fillText(line, width / 2, top + (i + 0.5) * size * 1.24))
  if (!by) return
  context.font = `${named ? 700 : 400} ${nameSize}px Lato, Arial, sans-serif`
  context.fillText(by, width / 2, top + block + nameSize * 1.5, width * 0.96)
}

const HAZE = new Color(0.07, 0.115, 0.2)

function createLantern(designs: Design[], plane: BufferGeometry) {
  const canvas = document.createElement('canvas')
  const color = () => ({ value: HAZE })
  const uniforms = {
    words: { value: null as CanvasTexture | null },
    hot: color(), warm: color(), deep: color(), ink: color(), trim: color(), accent: color(), haze: color(),
    page: { value: new Vector3() }, span: { value: new Vector2() },
    rise: { value: 1 }, seams: { value: 0 }, ribs: { value: 0 },
    far: { value: 0 }, glow: { value: 1 }, opacity: { value: 1 },
  }
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: paperVertex,
    fragmentShader: paperFragment,
    side: DoubleSide,
    // Drawn inside first, then outside, so a fading lantern does not show its layers out of order.
    forceSinglePass: false,
  })
  const halo = new Mesh(plane, new ShaderMaterial({
    uniforms: { strength: { value: 0.5 }, color: { value: HAZE } },
    vertexShader: haloVertex,
    fragmentShader: haloFragment,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  }))
  halo.scale.setScalar(6.4)
  const body = new Mesh(designs[0].geometry, material)
  const group = new Group()
  group.add(halo, body)
  let texture: CanvasTexture | null = null
  let design = designs[0]
  return {
    group, body, halo, material,
    index: -1,
    sharp: false,
    fade: 1,
    /** 1 while it is being read: it stops swaying and turns to face the reader. */
    settle: 0,
    /** Turns this into the lantern for one message. The message decides the design, so it is the same every visit. */
    become(message: PublicMessage) {
      design = designs[message.id % designs.length]
      const palette = design.palettes[Math.floor(scatter(message.id, 7) * design.palettes.length)]
      body.geometry = design.geometry
      for (const key of ['hot', 'warm', 'deep', 'ink', 'trim', 'accent'] as const) uniforms[key].value = palette[key]
      halo.material.uniforms.color.value = palette.halo
      uniforms.page.value.set(design.page.w, design.page.h, design.page.y)
      uniforms.span.value.set(...design.span)
      uniforms.rise.value = design.rise
      uniforms.seams.value = design.seams
      uniforms.ribs.value = design.ribs
    },
    write(message: PublicMessage, showNames: boolean, sharp: boolean, anisotropy: number) {
      const by = showNames ? (message.name ?? 'Anonymous') : null
      drawWords(canvas, message.text, by, message.name !== null, sharp ? 1024 : 384, design.page.h / design.page.w)
      // A texture cannot change size once it is on the graphics card, so each drawing gets its own.
      texture?.dispose()
      texture = new CanvasTexture(canvas)
      texture.minFilter = LinearMipmapLinearFilter
      texture.magFilter = LinearFilter
      texture.anisotropy = anisotropy
      uniforms.words.value = texture
    },
    dispose() {
      texture?.dispose()
      material.dispose()
      halo.material.dispose()
    },
  }
}

/** Throws when the browser cannot give a WebGL context; the page then shows the messages as a list. */
export function createLanternScene({ canvas, messages, showNames, start: startAt, still, onPick, onStep, onLost, temple: templeAtFirst, onTemple }: Options): LanternScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' })
  // Three layers, drawn in turn: the sky, the temple in front of it, then the lanterns over both.
  renderer.autoClear = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  const farScene = new Scene()
  const scene = new Scene()
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 200)
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  const designs = createDesigns()
  const plane = new PlaneGeometry(1, 1)
  const skyGeometry = new SphereGeometry(100, 48, 32)
  // How far the temple has faded in, from 0 to 1, shared by the sky and the veil over the temple.
  const lit = { value: 0 }
  const around = { value: 0 }
  const skyMaterial = new ShaderMaterial({
    uniforms: { around, lit, veil: { value: -1 } }, vertexShader: skyVertex, fragmentShader: skyFragment, side: BackSide, depthWrite: false,
  })
  const veilMaterial = new ShaderMaterial({
    uniforms: { around, lit, veil: { value: 1 } }, vertexShader: skyVertex, fragmentShader: skyFragment, side: BackSide,
    depthWrite: false, depthTest: false, transparent: true,
  })
  const starsGeometry = starGeometry()
  const starMaterial = new ShaderMaterial({
    uniforms: { dpr: { value: 1 } }, vertexShader: starVertex, fragmentShader: starFragment,
    blending: AdditiveBlending, transparent: true, depthWrite: false,
  })
  const backdrop = new Group()
  const sky = new Mesh(skyGeometry, skyMaterial)
  const stars = new Points(starsGeometry, starMaterial)
  sky.renderOrder = -1
  const veil = new Mesh(skyGeometry, veilMaterial)
  const veilScene = new Scene()
  veilScene.add(veil)
  backdrop.add(sky, stars)
  farScene.add(backdrop)

  const last = messages.length - 1
  const pool = Array.from({ length: Math.min(POOL, messages.length) }, () => createLantern(designs, plane))
  for (const lantern of pool) scene.add(lantern.group)

  let temple: ReturnType<typeof createTemple> | null = null
  let templeSince = 0
  let templeWanted = templeAtFirst === true
  let trial = templeAtFirst === null ? createTrial() : null

  /** Builds the temple the first time it is wanted, and lets go of it once it has faded out. */
  function readyTemple() {
    if (templeWanted && !temple) {
      try {
        temple = createTemple(anisotropy)
        renderer.shadowMap.needsUpdate = true
        templeSince = performance.now()
      } catch (e) {
        console.error('The temple could not be drawn.', e)
        templeWanted = false
        trial = null
        onTemple(false)
      }
    } else if (!templeWanted && temple && lit.value < 0.01) {
      temple.dispose()
      temple = null
    }
  }

  /** Listens to how long frames take until the device has shown whether it can manage the temple. */
  function judge(ms: number) {
    const verdict = trial?.(ms)
    if (!verdict) return
    templeWanted = verdict !== 'hide'
    if (verdict === 'show') return
    trial = null
    onTemple(templeWanted)
  }

  let aspect = 1
  /** Where the view is headed along the line, in lanterns. */
  let goal = MathUtils.clamp(startAt, 0, Math.max(0, last))
  let speed = 0
  let look = 0
  let lookGoal = 0
  let tilt = 0.03
  const aim = new Vector3()
  let focused: number | null = null
  let frame = 0
  let dropped: { blamed: boolean } | null = null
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
    return Math.max(HEIGHT / 0.68 / (2 * half), WIDTH / 0.98 / (2 * half * aspect)) + 0.95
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
    around.value = templeAround(aspect)
    camera.updateProjectionMatrix()
  }

  function draw(now: number) {
    // Phones drop drawings of pages in the background. Frames only come when someone is looking, so it is
    // time to start over.
    if (dropped) return onLost(focused ?? Math.round(goal), dropped.blamed)
    frame = requestAnimationFrame(draw)
    judge(now - before)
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

    // However many messages there are, only a pool of lanterns exists. They run from the last one that has
    // faded out as the view passed it into the distance, and always take in the one being read. Each
    // keeps its place in the pool.
    const passed = Math.floor((GONE - camera.position.z) / SPACING)
    const first = MathUtils.clamp(Math.min(passed, focused ?? passed), 0, Math.max(0, messages.length - pool.length))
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
        if (lantern.index !== index) {
          lantern.fade = 0
          lantern.become(messages[index])
        }
        lantern.index = index
        lantern.sharp = reading
        lantern.write(messages[index], showNames, reading, anisotropy)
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
      const passing = MathUtils.smoothstep(distance, GONE, 7.4)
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
    renderer.clear()
    renderer.render(farScene, camera)
    // Every move shows more of one side of the temple: floating onward walks slowly around it, and
    // stepping or looking to the side turns it a little.
    readyTemple()
    lit.value += ((templeWanted ? 1 : 0) - lit.value) * ease(2.2)
    if (temple) {
      const onward = (LEAD - camera.position.z) / SPACING
      temple.render(renderer, camera, around.value, TEMPLE_ANGLE + onward * 0.06 - camera.position.x * 0.12 + look * 1.1)
      if (lit.value < 0.995) {
        veil.position.copy(camera.position)
        veilMaterial.uniforms.veil.value = 1 - lit.value
        renderer.render(veilScene, camera)
      }
      renderer.clearDepth()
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
      onPick(index, event.timeStamp)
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
    dropped = { blamed: temple !== null && performance.now() - templeSince < BLAME_MS }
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
  // Start a little way back and drift in, or right beside a lantern further along.
  camera.position.set(0, 0.1, LEAD - goal * SPACING + (goal > 0 ? 0 : 7))
  frame = requestAnimationFrame(draw)

  return {
    focus,
    nearest: () => Math.round(goal),
    setTemple: (show) => {
      trial = null
      templeWanted = show
    },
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
      for (const thing of [...designs.map((d) => d.geometry), plane, skyGeometry, skyMaterial, veilMaterial, starsGeometry, starMaterial]) thing.dispose()
      temple?.dispose()
      renderer.dispose()
    },
  }
}
