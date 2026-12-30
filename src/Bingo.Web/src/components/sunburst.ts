import { playChoir } from './choir'

/**
 * The surprise behind the middle square: dusk falls over the page, sunlight bursts out of the square,
 * and the letters over the card turn from BINGO to a gold JESUS. A choir sings
 * "Hallelujah" as they turn. Then it all goes back as it was.
 *
 * It is drawn with plain WebGL on a canvas laid over the page, which exists only while it plays.
 */

const WORD = ['J', 'E', 'S', 'U', 'S']

// The running order, in seconds. The choir comes in with the light and
// sings for nearly nine seconds, so the gold word is held until its last "Hallelujah".
const SUNRISE = 0.3
const TURN = 1.0
const TURN_BACK = 8.6
const SUNSET = 8.9
const LENGTH = 10.5
/** When a glint crosses the gold word: once it has turned, and with the last "Hallelujah". */
const GLINTS = [2.9, 7.0]

/** Room around a ball for its glow, in ball widths from the middle. */
const REACH = 2.4
/** One letter's square in the texture, in pixels. The ball fills it. */
const GLYPH = 256
/** The most pixels to draw, so a large sharp screen is not asked for more than it can keep up with. */
const MAX_PIXELS = 5_000_000

const vertex = /* glsl */ `#version 300 es
  uniform vec2 size, middle, extent;
  in vec2 corner;
  out vec2 at;
  void main() {
    at = middle + corner * extent;
    gl_Position = vec4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0);
  }
`

// Everything is measured in CSS pixels from the canvas's top left. Colors come out premultiplied.
const lightFragment = /* glsl */ `#version 300 es
  precision highp float;
  uniform vec2 size, sun, tile, tileSpan, soften;
  uniform float corners, time, dusk, light, spread, fade;
  in vec2 at;
  out vec4 color;
  void main() {
    vec2 q = abs(at - tile) - tileSpan + corners;
    float outside = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corners;
    float beyond = smoothstep(-0.7, 0.7, outside);

    vec2 away = at - sun;
    float unit = tileSpan.y * 2.0;
    float r = length(away) / unit;
    float a = atan(away.y, away.x);
    // Whole numbers of beams, so they meet where the angle wraps around.
    float beams = 0.5 + 0.2 * sin(a * 9.0 + time * 0.5) + 0.18 * sin(a * 14.0 - time * 0.65) + 0.14 * sin(a * 23.0 + time * 0.9);
    beams = smoothstep(0.3, 0.95, beams);
    float front = 1.0 - smoothstep(spread * 0.65, spread, r);
    float rays = (0.12 + 0.88 * beams) * exp(-r * 0.24) * front;
    float halo = exp(-max(outside, 0.0) / unit * 5.0);
    float lit = light * clamp(rays * 0.95 + halo * 0.85, 0.0, 1.0);

    vec3 gold = mix(vec3(0.96, 0.66, 0.12), vec3(1.0, 0.93, 0.7), clamp(halo * 0.8 + rays * rays * 0.7, 0.0, 1.0));
    float shade = dusk * 0.86;
    // The square itself stays clear, with only a warm bloom around its sun.
    float bloom = light * 0.45 * exp(-r * r * 22.0);
    vec4 around = vec4(mix(vec3(0.035, 0.085, 0.15) * shade, gold, lit), shade + lit * (1.0 - shade));
    vec4 within = vec4(vec3(1.0, 0.76, 0.3) * bloom, bloom * 0.4);

    float edge = min(at.y + (1.0 - soften.x) * 1e5, size.y - at.y + (1.0 - soften.y) * 1e5);
    color = mix(within, around, beyond) * smoothstep(0.0, fade, edge);
  }
`

const ballFragment = /* glsl */ `#version 300 es
  precision highp float;
  uniform sampler2D glyphs;
  uniform vec2 middle;
  uniform vec3 plain;
  uniform float radius, column, squash, golden, glow, shine;
  in vec2 at;
  out vec4 color;
  float glyph(vec2 p, float row, float blur) {
    vec2 uv = clamp(p * 0.5 + 0.5, 0.01, 0.99);
    return textureLod(glyphs, (vec2(column, row) + uv) / vec2(5.0, 2.0), blur).a;
  }
  void main() {
    vec2 p = (at - middle) / radius;
    // Turning on its upright axis, the ball narrows and widens again.
    vec2 face = vec2(p.x / squash, p.y);
    float r = length(face);
    // The glow follows the edge of the disc as it narrows.
    float gap = length(p) * (1.0 - 1.0 / max(r, 1.0));
    float halo = glow * 0.55 * exp(-gap * 4.2) * (1.0 - smoothstep(1.6, ${REACH.toFixed(1)}, length(p)));
    float soft = max(fwidth(r), 0.001);
    float disc = 1.0 - smoothstep(1.0 - soft, 1.0, r);

    float detail = max(0.0, log2(${GLYPH.toFixed(1)} / (2.0 * radius) * max(fwidth(at.x), 0.001)));
    vec3 front = mix(plain, vec3(1.0), glyph(face, 0.0, detail));

    // The gold is rounded by reading the slope of a blurred copy of the letter.
    float d = 0.035;
    vec2 slope = vec2(
      glyph(face + vec2(d, 0.0), 1.0, 3.2) - glyph(face - vec2(d, 0.0), 1.0, 3.2),
      glyph(face + vec2(0.0, d), 1.0, 3.2) - glyph(face - vec2(0.0, d), 1.0, 3.2));
    float raised = clamp(0.62 + dot(slope, vec2(0.45, 0.75)) - face.y * 0.22, 0.0, 1.0);
    vec3 metal = mix(vec3(0.76, 0.46, 0.06), vec3(1.0, 0.78, 0.25), smoothstep(0.1, 0.6, raised));
    metal = mix(metal, vec3(1.0, 0.96, 0.78), smoothstep(0.65, 1.0, raised));
    float glint = (face.x + face.y * 0.5 - shine) * 5.0;
    metal += vec3(0.5, 0.45, 0.3) * exp(-glint * glint);
    float rim = smoothstep(0.88 - soft, 0.88 + soft, r);
    vec3 back = mix(vec3(0.063, 0.141, 0.227), metal, max(rim, glyph(face, 1.0, detail)));

    vec3 ball = mix(front, back, golden) * mix(0.65, 1.0, squash);
    color = vec4(mix(vec3(1.0, 0.75, 0.28) * halo, ball, disc), mix(halo * 0.6, 1.0, disc));
  }
`

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
/** From 0 to 1 over "length" seconds from "start", easing at both ends. */
function ease(time: number, start: number, length: number) {
  const x = clamp01((time - start) / length)
  return x * x * (3 - 2 * x)
}

function createProgram(gl: WebGL2RenderingContext, fragment: string) {
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.bindAttribLocation(program, 0, 'corner')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null

  const places = new Map<string, WebGLUniformLocation | null>()
  return {
    use: () => gl.useProgram(program),
    set: (name: string, ...v: number[]) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name))
      const place = places.get(name) ?? null
      if (v.length === 1) gl.uniform1f(place, v[0])
      else if (v.length === 2) gl.uniform2f(place, v[0], v[1])
      else gl.uniform3f(place, v[0], v[1], v[2])
    },
  }
}

/** The card's own letters on the top row and the gold word below, set in the page's own type. */
function drawGlyphs(balls: HTMLElement[]) {
  const sheet = document.createElement('canvas')
  sheet.width = GLYPH * WORD.length
  sheet.height = GLYPH * 2
  const pen = sheet.getContext('2d')
  if (!pen) return null
  const style = getComputedStyle(balls[0])
  const scale = GLYPH / balls[0].offsetWidth
  pen.font = `${style.fontWeight} ${parseFloat(style.fontSize) * scale}px ${style.fontFamily}`
  pen.textAlign = 'center'
  pen.fillStyle = '#fff'
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText('B')
  WORD.forEach((letter, i) => {
    const x = (i + 0.5) * GLYPH
    pen.fillText(balls[i].textContent ?? '', x, GLYPH * 0.5 + (up - down) / 2)
    pen.fillText(letter, x, GLYPH * 1.5 + (up - down) / 2)
  })
  return sheet
}

/**
 * Plays it once. "square" is the middle square and "letters" the row of balls above the card. Calls
 * onEnd when the page is back as it was, and returns a way to stop early. Without WebGL nothing shows.
 */
export function playSunburst(square: HTMLElement, letters: HTMLElement, onEnd: () => void): () => void {
  // With reduced motion nothing turns or sweeps outward; the light and the gold only fade in and out.
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false })
  const pageWidth = document.documentElement.clientWidth
  let frame = 0
  let ended = false
  let hush: (() => void) | null = null

  // Phones also report a resize when the address bar slides away, which changes nothing here.
  const onResize = () => {
    if (document.documentElement.clientWidth !== pageWidth) end()
  }
  // Nobody wants a choir coming from a page they have left.
  const onHidden = () => {
    if (document.hidden) end()
  }
  const end = () => {
    if (ended) return
    ended = true
    cancelAnimationFrame(frame)
    window.removeEventListener('resize', onResize)
    document.removeEventListener('visibilitychange', onHidden)
    hush?.()
    letters.style.visibility = ''
    canvas.remove()
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    onEnd()
  }

  const balls = [...letters.children] as HTMLElement[]
  const light = gl && createProgram(gl, lightFragment)
  const ball = gl && createProgram(gl, ballFragment)
  const glyphs = drawGlyphs(balls)
  if (!gl || !light || !ball || !glyphs) {
    end()
    return end
  }

  // The canvas is part of the page and scrolls with it. It covers the screen and a little above and
  // below, without going past the ends of the page and making it longer. Letters above the top of the
  // screen are about to be scrolled to, so it reaches a little above those too.
  const view = window.innerHeight
  const pageHeight = document.documentElement.scrollHeight
  const highest = Math.min(window.scrollY, window.scrollY + letters.getBoundingClientRect().top)
  const top = Math.max(0, highest - view * 0.25)
  const bottom = Math.min(pageHeight, window.scrollY + view * 1.25)
  const width = pageWidth
  const height = bottom - top
  const sharpness = Math.min(window.devicePixelRatio, 3, Math.sqrt(MAX_PIXELS / (width * height)))
  canvas.width = Math.round(width * sharpness)
  canvas.height = Math.round(height * sharpness)
  canvas.className = 'sunburst'
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText = `top:${top}px;width:${width}px;height:${height}px`
  document.body.append(canvas)
  canvas.addEventListener('webglcontextlost', end)
  window.addEventListener('resize', onResize)
  document.addEventListener('visibilitychange', onHidden)
  hush = playChoir(SUNRISE)

  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, glyphs)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)

  const [red = 0, green = 0, blue = 0] = (getComputedStyle(balls[0]).backgroundColor.match(/[\d.]+/g) ?? []).map((c) => Number(c) / 255)
  const corners = parseFloat(getComputedStyle(square).borderRadius) || 0
  const sun = square.querySelector('svg') ?? square

  // On a short screen the letters can be above the top edge, and they are half of the surprise.
  letters.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })

  const draw = (time: number) => {
    const glint = time < GLINTS[1] ? GLINTS[0] : GLINTS[1]
    // Measured each time, because the page can still move under it as figures load.
    const origin = canvas.getBoundingClientRect()
    const place = (element: Element) => {
      const r = element.getBoundingClientRect()
      return { x: r.left + r.width / 2 - origin.left, y: r.top + r.height / 2 - origin.top, w: r.width / 2, h: r.height / 2 }
    }
    const tile = place(square)
    const source = place(sun)
    const leaving = ease(time, SUNSET, 1.3)
    const farthest = Math.hypot(width, height) / (tile.h * 2)

    gl.clear(gl.COLOR_BUFFER_BIT)
    light.use()
    light.set('size', width, height)
    light.set('middle', width / 2, height / 2)
    light.set('extent', width / 2, height / 2)
    light.set('sun', source.x, source.y)
    light.set('tile', tile.x, tile.y)
    light.set('tileSpan', tile.w, tile.h)
    light.set('corners', corners)
    light.set('fade', view * 0.18)
    light.set('soften', top > 0 ? 1 : 0, bottom < pageHeight ? 1 : 0)
    light.set('time', still ? 0 : time)
    light.set('dusk', ease(time, 0, 0.8) * (1 - ease(time, SUNSET + 0.3, 1.2)))
    light.set('light', ease(time, SUNRISE, 0.7) * (1 - leaving))
    // The light runs out to the far corner, and is drawn back in at the end.
    const out = clamp01((time - SUNRISE) / 1.5)
    light.set('spread', still ? farthest * 2 : 0.4 + farthest * 1.6 * out * out * (1 - leaving))
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

    ball.use()
    ball.set('size', width, height)
    ball.set('plain', red, green, blue)
    balls.forEach((element, i) => {
      const at = place(element)
      const turned = ease(time, TURN + i * 0.17, 0.85)
      const back = ease(time, TURN_BACK + i * 0.12, 0.85)
      const gold = turned - back
      const facing = Math.cos((turned + back) * Math.PI)
      const radius = at.w * (still ? 1 : 1 + 0.16 * gold)
      ball.set('middle', at.x, at.y)
      ball.set('extent', radius * REACH, radius * REACH)
      ball.set('radius', radius)
      ball.set('column', i)
      ball.set('squash', still ? 1 : Math.max(0.03, Math.abs(facing)))
      ball.set('golden', still ? gold : facing < 0 ? 1 : 0)
      ball.set('glow', gold)
      // A glint crosses the word, one letter after another, while it is held.
      ball.set('shine', still ? 9 : (time - glint - i * 0.16) * 3.2 - 1.6)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    })
  }

  let time = 0
  let last: number | null = null
  const step = (now: number) => {
    // Kept to the clock, so a slow device drops frames and stays with the choir.
    if (last !== null) time += (now - last) / 1000
    last = now
    if (time >= LENGTH) {
      end()
      return
    }
    draw(time)
    letters.style.visibility = 'hidden'
    frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return end
}
