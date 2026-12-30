import { BufferGeometry, Color, Float32BufferAttribute, SplineCurve, Vector2 } from 'three'

/** The colors of one lantern. The paper runs from hot, by the flame, through warm to deep at the top and edges. */
export interface Palette {
  hot: Color
  warm: Color
  deep: Color
  /** The lettering. */
  ink: Color
  /** Hoops, caps and frames. */
  trim: Color
  /** Tassels and petals. */
  accent: Color
  halo: Color
}

/**
 * One kind of lantern. All of them face +z, are centered near the origin and fit in about 2 across
 * by 3 high, so the view needs to know nothing about which one it is looking at.
 */
export interface Design {
  name: string
  geometry: BufferGeometry
  /** Half the width and height of the area the words fill, and the height of its middle. */
  page: { w: number; h: number; y: number }
  /** The bottom and top of the paper, which the glow runs between. */
  span: [number, number]
  /** How far up the paper the bright part reaches, from 0 to 1. */
  rise: number
  /** Joins running top to bottom, spaced evenly around; 0 for none. */
  seams: number
  /** Hoops across the paper, for each unit of height; 0 for none. */
  ribs: number
  palettes: Palette[]
}

// Which material a piece of a lantern is made of. Anything from 2 up to 3 is accent, shaded along its length.
const PAPER = 0
const TRIM = 1
const ACCENT = 2

type Outline = [radius: number, height: number][]

const smooth = (outline: Outline, points = 30): Outline =>
  new SplineCurve(outline.map(([r, y]) => new Vector2(r, y))).getPoints(points).map((p) => [Math.max(0, p.x), p.y])

/** Puts a lantern together from sheets, into one geometry that is drawn in one go. */
function assemble() {
  const positions: number[] = []
  const parts: number[] = []
  const indexes: number[] = []

  /** A grid of points bent into shape. Seen from its front, columns run left to right and rows upward. */
  function sheet(columns: number, rows: number, at: (column: number, row: number) => [number, number, number], part: (row: number) => number) {
    const start = positions.length / 3
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= columns; i++) {
        positions.push(...at(i / columns, j / rows))
        parts.push(part(j / rows))
      }
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        const a = start + j * (columns + 1) + i
        const b = a + columns + 1
        indexes.push(a, a + 1, b, a + 1, b + 1, b)
      }
    }
  }

  /** An outline, listed from the bottom up, spun around the middle. "corner" above 2 squares it off softly. */
  function spin(outline: Outline, part: number, { corner = 2, around = 64 } = {}) {
    const rows = outline.length - 1
    sheet(around, rows, (column, row) => {
      // It starts at the back, which keeps the join out of sight.
      const angle = (column * 2 - 1) * Math.PI
      const s = Math.sin(angle)
      const c = Math.cos(angle)
      const [radius, y] = outline[Math.round(row * rows)]
      const r = radius / Math.pow(Math.abs(s) ** corner + Math.abs(c) ** corner, 1 / corner)
      return [s * r, y, c * r]
    }, () => part)
  }

  return {
    sheet,
    spin,
    /** An outline carried around a square instead, with "lift" raising the corners, as on a palace roof. */
    square(outline: Outline, part: number, { lift = 0, x = 0, z = 0 } = {}) {
      const rows = outline.length - 1
      const widest = Math.max(...outline.map(([r]) => r))
      for (let side = 0; side < 4; side++) {
        const s = Math.sin((side * Math.PI) / 2)
        const c = Math.cos((side * Math.PI) / 2)
        sheet(lift ? 12 : 1, rows, (column, row) => {
          const [r, y] = outline[Math.round(row * rows)]
          const across = (column * 2 - 1) * r
          return [x + across * c + r * s, y + lift * Math.abs(column * 2 - 1) ** 3 * (r / widest) ** 3, z + r * c - across * s]
        }, () => part)
      }
    },
    /** A cord with a knot and a fringe, hanging down from y. */
    tassel(y: number, length: number) {
      spin([[0.015, y - length * 0.3], [0.015, y]], TRIM, { around: 6 })
      spin([[0, y - length * 0.42], [0.06, y - length * 0.36], [0, y - length * 0.3]], TRIM, { around: 10 })
      const from = y - length
      sheet(14, 4, (column, row) => {
        const angle = column * Math.PI * 2
        const r = 0.1 - 0.06 * row ** 2
        return [Math.sin(angle) * r, from + row * length * 0.6, Math.cos(angle) * r]
      }, (row) => ACCENT + row * 0.9)
    },
    finish() {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
      geometry.setAttribute('part', new Float32BufferAttribute(parts, 1))
      geometry.setIndex(indexes)
      geometry.computeVertexNormals()
      return geometry
    },
  }
}

const rgb = (r: number, g: number, b: number) => new Color(r, g, b)
const GOLD = rgb(0.93, 0.68, 0.26)
const BROWN_INK = rgb(0.2, 0.07, 0.03)
const EMBER = rgb(1, 0.56, 0.2)

/** The paper sky lantern: a soft-cornered bag, open at the bottom over its flame. */
function sky(): Design {
  const { spin, finish } = assemble()
  const body = smooth([
    [0.66, -1.35], [0.7, -1.2], [0.77, -0.85], [0.84, -0.45], [0.91, 0], [0.96, 0.4], [0.97, 0.68],
    [0.93, 0.92], [0.83, 1.1], [0.66, 1.23], [0.42, 1.31], [0.18, 1.345], [0, 1.35],
  ], 36)
  spin(body, PAPER, { corner: 3 })
  spin([[0.675, -1.37], [0.69, -1.29]], TRIM, { corner: 3 })
  const paper = (r: number, g: number, b: number): Palette => ({
    hot: rgb(1, 0.89, 0.6),
    warm: rgb(0.65 + r * 0.35, 0.455 + g * 0.35, 0.2 + b * 0.35),
    deep: rgb(r * 0.8, g * 0.55, b * 0.45),
    ink: BROWN_INK, trim: rgb(0.42, 0.24, 0.12), accent: GOLD, halo: EMBER,
  })
  return {
    name: 'sky', geometry: finish(), page: { w: 0.74, h: 0.88, y: 0.12 }, span: [-1.35, 1.35], rise: 0.62, seams: 4, ribs: 0,
    palettes: [paper(1, 0.55, 0.2), paper(1, 0.42, 0.2), paper(1, 0.63, 0.26)],
  }
}

/** The round silk lantern of New Year streets: ribbed, capped in gold, with a tassel. */
function round(): Design {
  const { spin, tassel, finish } = assemble()
  const body: Outline = Array.from({ length: 29 }, (_, i) => {
    const angle = -1.22 + (2.44 * i) / 28
    return [1.13 * Math.cos(angle) ** 0.86, 0.98 * Math.sin(angle) / Math.sin(1.22) + 0.1]
  })
  spin(body, PAPER, { around: 96 })
  spin([[0, -1.06], [0.4, -1.06], [0.46, -1.02], [0.46, -0.88], [0.4, -0.84]], TRIM)
  spin([[0.4, 1.04], [0.46, 1.08], [0.46, 1.22], [0.4, 1.26], [0, 1.26]], TRIM)
  tassel(-1.05, 0.75)
  return {
    name: 'round', geometry: finish(), page: { w: 0.8, h: 0.64, y: 0.1 }, span: [-0.88, 1.08], rise: 0.3, seams: 20, ribs: 0,
    palettes: [
      { hot: rgb(1, 0.42, 0.16), warm: rgb(0.8, 0.12, 0.07), deep: rgb(0.5, 0.03, 0.05), ink: rgb(1, 0.93, 0.72), trim: GOLD, accent: rgb(0.95, 0.68, 0.24), halo: rgb(1, 0.3, 0.14) },
      { hot: rgb(0.98, 0.42, 0.4), warm: rgb(0.62, 0.11, 0.32), deep: rgb(0.34, 0.04, 0.24), ink: rgb(1, 0.93, 0.8), trim: GOLD, accent: rgb(0.95, 0.68, 0.24), halo: rgb(0.95, 0.28, 0.42) },
    ],
  }
}

/** A tall lantern of thin paper over hoops, between two dark lids. */
function column(): Design {
  const { spin, tassel, finish } = assemble()
  spin(smooth([[0.68, -1.18], [0.82, -1.02], [0.86, -0.6], [0.87, 0], [0.86, 0.6], [0.82, 1.02], [0.68, 1.18]], 36), PAPER)
  spin([[0, -1.32], [0.62, -1.32], [0.7, -1.28], [0.7, -1.16], [0.64, -1.13]], TRIM)
  spin([[0.64, 1.13], [0.7, 1.16], [0.7, 1.28], [0.62, 1.32], [0, 1.32]], TRIM)
  tassel(-1.3, 0.5)
  return {
    name: 'column', geometry: finish(), page: { w: 0.67, h: 0.88, y: 0.02 }, span: [-1.18, 1.18], rise: 0.75, seams: 0, ribs: 5.5,
    palettes: [
      { hot: rgb(1, 0.95, 0.7), warm: rgb(0.64, 0.83, 0.56), deep: rgb(0.2, 0.46, 0.36), ink: rgb(0.04, 0.15, 0.12), trim: rgb(0.3, 0.17, 0.1), accent: rgb(0.32, 0.66, 0.5), halo: rgb(0.62, 0.8, 0.4) },
      { hot: rgb(1, 0.95, 0.76), warm: rgb(0.97, 0.85, 0.62), deep: rgb(0.72, 0.5, 0.3), ink: rgb(0.16, 0.08, 0.05), trim: rgb(0.2, 0.12, 0.1), accent: rgb(0.8, 0.16, 0.1), halo: rgb(1, 0.68, 0.34) },
    ],
  }
}

/** A palace lantern: four painted panels in a red wooden frame, under a roof with upturned corners. */
function palace(): Design {
  const { spin, square, tassel, finish } = assemble()
  square([[0.84, -1], [0.84, 0.86]], PAPER)
  for (const x of [-0.85, 0.85]) {
    for (const z of [-0.85, 0.85]) square([[0.055, -1.04], [0.055, 0.9]], TRIM, { x, z })
  }
  square([[0, -1.2], [0.72, -1.2], [0.93, -1.1], [0.93, -0.97], [0.84, -0.97]], TRIM)
  square([[0.84, 0.82], [0.93, 0.82], [0.93, 0.94], [0.8, 0.94]], TRIM)
  square(smooth([[1.07, 0.94], [0.88, 1], [0.6, 1.12], [0.36, 1.3], [0.2, 1.42]], 14), TRIM, { lift: 0.2 })
  spin(smooth([[0.2, 1.4], [0.1, 1.44], [0.13, 1.52], [0, 1.62]], 10), TRIM, { around: 16 })
  tassel(-1.18, 0.6)
  return {
    name: 'palace', geometry: finish(), page: { w: 0.72, h: 0.8, y: -0.06 }, span: [-1, 0.86], rise: 0.8, seams: 0, ribs: 0,
    palettes: [
      { hot: rgb(1, 0.92, 0.66), warm: rgb(1, 0.79, 0.46), deep: rgb(0.86, 0.5, 0.24), ink: BROWN_INK, trim: rgb(0.66, 0.11, 0.08), accent: rgb(0.86, 0.14, 0.09), halo: rgb(1, 0.6, 0.26) },
      { hot: rgb(1, 0.95, 0.78), warm: rgb(0.8, 0.88, 0.92), deep: rgb(0.42, 0.56, 0.72), ink: rgb(0.05, 0.1, 0.22), trim: rgb(0.13, 0.27, 0.5), accent: rgb(0.93, 0.68, 0.26), halo: rgb(0.5, 0.66, 0.95) },
    ],
  }
}

/** A lotus lantern, the kind set on water: a glowing bud in two rings of petals. */
function lotus(): Design {
  const { spin, sheet, finish } = assemble()
  spin(smooth([[0.4, -1.12], [0.66, -0.95], [0.82, -0.55], [0.89, 0], [0.88, 0.5], [0.78, 0.9], [0.55, 1.14], [0.25, 1.25], [0, 1.28]], 34), PAPER)
  const ring = (petals: number, offset: number, reach: number, top: number, width: number) => {
    for (let k = 0; k < petals; k++) {
      const around = ((k + offset) / petals) * Math.PI * 2
      const s = Math.sin(around)
      const c = Math.cos(around)
      sheet(8, 12, (column, row) => {
        const across = (column * 2 - 1) * width * Math.sin(Math.PI * Math.min(1, 0.16 + row * 0.84) ** 1.25)
        // Each petal leans out, curls at the tip, and is cupped from side to side.
        const out = 0.36 + reach * Math.sin(row * 1.75) + (across * across) / -1.1
        return [across * c + out * s, -1.24 + top * row ** 1.35, out * c - across * s]
      }, (row) => ACCENT + row * 0.98)
    }
  }
  ring(9, 0, 0.62, 0.62, 0.33)
  ring(9, 0.5, 0.8, 0.36, 0.36)
  return {
    name: 'lotus', geometry: finish(), page: { w: 0.68, h: 0.72, y: 0.26 }, span: [-1.12, 1.28], rise: 0.7, seams: 0, ribs: 0,
    palettes: [
      { hot: rgb(1, 0.93, 0.72), warm: rgb(1, 0.76, 0.66), deep: rgb(0.88, 0.4, 0.46), ink: rgb(0.27, 0.04, 0.12), trim: GOLD, accent: rgb(0.98, 0.48, 0.6), halo: rgb(1, 0.46, 0.46) },
      { hot: rgb(1, 0.94, 0.8), warm: rgb(0.85, 0.76, 0.96), deep: rgb(0.5, 0.4, 0.78), ink: rgb(0.14, 0.06, 0.28), trim: GOLD, accent: rgb(0.72, 0.56, 0.96), halo: rgb(0.68, 0.5, 1) },
    ],
  }
}

/** The same lantern at another size, for one whose roof or petals make it wider than the rest. */
function sized(design: Design, size: number): Design {
  design.geometry.scale(size, size, size)
  const { page: { w, h, y }, span: [bottom, top] } = design
  return { ...design, page: { w: w * size, h: h * size, y: y * size }, span: [bottom * size, top * size], ribs: design.ribs / size }
}

/**
 * Every design in the sky, handed out in turn so that neighbors differ. To drop one, take it off this
 * list; to add one, write a function like those above.
 */
export const createDesigns = (): Design[] => [sky(), sized(round(), 0.88), sized(palace(), 0.86), sized(lotus(), 0.84), column()]
