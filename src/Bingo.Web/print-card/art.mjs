// The illustrations on the printed card, one for each space, drawn in a 120 by 84 box.
//
// Each is a list of pieces, back to front, and a piece has two layers. "wash" is flat color, which
// build.mjs turns into watercolor with an SVG filter; "ink" is the thin brown line work over it. A goal placed on the card needs an entry in
// `art` under its id, and the build stops with a message if one is missing.

const c = {
  sage: '#b3bf9f', leaf: '#8c9b78', olive: '#6d7c5a',
  sky: '#c3d3dd', blue: '#8fabbf', deep: '#567892', slate: '#5f7a86',
  peach: '#edbf8e', gold: '#e9b952', glow: '#f6dc97', orange: '#d99a5b',
  blush: '#ecc0b6', rose: '#cf8c80', lavender: '#b7a6c2', plum: '#8d7a9c',
  cream: '#f8efdd', paper: '#fffaf0', tan: '#d3bd9d', wood: '#ad8a6a', brown: '#7d6250',
  stone: '#d9d5cb', gray: '#a9aeac',
}

const P = (d, fill) => `<path d="${d}" fill="${fill}"/>`
const O = (x, y, r, fill, ry = r) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}" fill="${fill}"/>`
const R = (x, y, w, h, fill, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`
/** Ink line. Shapes in ink are outlines unless given a fill. */
const L = (d, extra = '') => `<path d="${d}" ${extra}/>`
const LO = (x, y, r, ry = r) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}"/>`
const LR = (x, y, w, h, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`
const words = (x, y, size, text, style = 'serif', fill = '#5b4a3e', extra = '') =>
  `<text x="${x}" y="${y}" font-size="${size}" class="${style}" fill="${fill}" text-anchor="middle" stroke="none" ${extra}>${text}</text>`
const dot = (x, y, r = 0.9) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#5b4a3e" stroke="none"/>`
const heart = (x, y, s) =>
  `M${x} ${y + s * 0.9}C${x - s * 1.5} ${y - s * 0.1} ${x - s * 0.8} ${y - s * 1.1} ${x} ${y - s * 0.3}C${x + s * 0.8} ${y - s * 1.1} ${x + s * 1.5} ${y - s * 0.1} ${x} ${y + s * 0.9}z`

/** A leafy stem from (x, y), pointing along `angle` degrees and bending by `bend`, as both layers. */
export function sprig(x, y, angle, length, { pairs = 4, leaf = 9, bend = 25, colors = [c.sage, c.leaf, c.olive], veins = false } = {}) {
  const steps = pairs + 1
  const n = (v) => v.toFixed(2)
  let [px, py] = [x, y]
  let wash = ''
  let ink = `M${n(px)} ${n(py)}`
  const oneLeaf = (degrees, size, color) => {
    const a = (degrees * Math.PI) / 180
    const at = (along, across) =>
      `${n(px + size * (along * Math.cos(a) - across * Math.sin(a)))} ${n(py + size * (along * Math.sin(a) + across * Math.cos(a)))}`
    const shape = `M${at(0, 0)}C${at(0.25, -0.3)} ${at(0.7, -0.25)} ${at(1, 0)}C${at(0.7, 0.2)} ${at(0.3, 0.25)} ${at(0, 0)}z`
    wash += P(shape, color)
    return `${veins ? shape : ''}M${at(0, 0)}L${at(veins ? 0.8 : 0.5, 0)}`
  }
  let leaves = ''
  for (let i = 1; i <= steps; i++) {
    const heading = angle + bend * (i / steps - 0.5)
    const a = (heading * Math.PI) / 180
    px += (length / steps) * Math.cos(a)
    py += (length / steps) * Math.sin(a)
    ink += `L${n(px)} ${n(py)}`
    const size = leaf * (1.1 - 0.45 * (i / steps))
    if (i === steps) leaves += oneLeaf(heading, size, colors[i % colors.length])
    else leaves += oneLeaf(heading - 48, size, colors[i % colors.length]) + oneLeaf(heading + 44, size, colors[(i + 1) % colors.length])
  }
  return { wash, ink: L(ink + leaves) }
}

/** Pieces (each { wash, ink }) stacked back to front. */
const stack = (...pieces) => pieces
const faded = ({ wash, ink }, opacity) => ({ wash: `<g opacity="${opacity}">${wash}</g>`, ink: `<g opacity="${opacity}">${ink}</g>` })
const ground = (y = 76, rx = 50) => ({ wash: O(60, y, rx, '#c9d0b6', 4.5) })
const bush = (x, y, s = 1) => ({
  wash: O(x - 5 * s, y - 3 * s, 5 * s, c.sage) + O(x + 5 * s, y - 3 * s, 5 * s, c.leaf) + O(x, y - 6 * s, 6 * s, c.sage),
  ink: L(`M${x - 9 * s} ${y - 2 * s}q0 -5 5 -5q1 -6 6 -5q5 0 5 5q4 1 3 5`),
})
export const pine = (x, y, h) => ({
  wash: [0, 1, 2, 3].map((i) => {
    const top = y - h + i * h * 0.2
    const w = h * (0.13 + i * 0.065)
    return P(`M${x} ${top}L${x + w} ${top + h * 0.33}L${x} ${top + h * 0.27}L${x - w} ${top + h * 0.33}z`, i % 2 ? c.olive : c.leaf)
  }).join('') + R(x - h * 0.025, y - h * 0.1, h * 0.05, h * 0.1, c.brown),
})

/** A book standing at a slight angle, front cover toward us. */
const book = (x, y, color) => ({
  wash: P(`M${x} ${y}l34 -4l0 48l-34 5z`, color) + P(`M${x} ${y}l-7 -4l0 48l7 5z`, c.slate) + P(`M${x - 7} ${y - 4}l34 -4l7 4l-34 4z`, c.paper),
  ink: L(`M${x} ${y}l34 -4v48l-34 5zM${x} ${y}l-7 -4v48l7 5M${x - 7} ${y - 4}l34 -4l7 4M${x - 4} ${y - 3.6}l33 -4`),
})
const openBook = (x, y, w, h) => ({
  wash:
    P(`M${x - w - 3} ${y + 3}L${x - w - 3} ${y + h + 4}L${x} ${y + h + 7}L${x + w + 3} ${y + h + 4}L${x + w + 3} ${y + 3}z`, c.wood) +
    P(`M${x} ${y + 4}C${x - w * 0.4} ${y - 5} ${x - w * 0.8} ${y - 2} ${x - w} ${y}L${x - w} ${y + h}C${x - w * 0.7} ${y + h - 3} ${x - w * 0.3} ${y + h - 3} ${x} ${y + h + 4}C${x + w * 0.3} ${y + h - 3} ${x + w * 0.7} ${y + h - 3} ${x + w} ${y + h}L${x + w} ${y}C${x + w * 0.8} ${y - 2} ${x + w * 0.4} ${y - 5} ${x} ${y + 4}z`, c.paper),
  ink:
    L(`M${x} ${y + 4}C${x - w * 0.4} ${y - 5} ${x - w * 0.8} ${y - 2} ${x - w} ${y}V${y + h}C${x - w * 0.7} ${y + h - 3} ${x - w * 0.3} ${y + h - 3} ${x} ${y + h + 4}C${x + w * 0.3} ${y + h - 3} ${x + w * 0.7} ${y + h - 3} ${x + w} ${y + h}V${y}C${x + w * 0.8} ${y - 2} ${x + w * 0.4} ${y - 5} ${x} ${y + 4}V${y + h + 4}M${x - w} ${y + 3}h-3v${h + 1}l${w + 3} 3l${w + 3} -3v${-h - 1}h-3`) +
    L([0.25, 0.42, 0.59, 0.76].map((t) => `M${x - w + 4} ${y + h * t}q${w * 0.4} -3 ${w - 8} 2M${x + w - 4} ${y + h * t}q${-w * 0.4} -3 ${-w + 8} 2`).join(''), 'stroke-width=".55" opacity=".7"'),
})
const rays = (x, y, from, to, start, end, count) =>
  L(Array.from({ length: count }, (_, i) => {
    const a = ((start + ((end - start) * i) / (count - 1)) * Math.PI) / 180
    const far = i % 2 ? to * 0.86 : to
    return `M${(x + from * Math.cos(a)).toFixed(1)} ${(y + from * Math.sin(a)).toFixed(1)}L${(x + far * Math.cos(a)).toFixed(1)} ${(y + far * Math.sin(a)).toFixed(1)}`
  }).join(''), 'stroke="#c9953a" stroke-width="1.1"')

/** The Smithfield Temple's outline, simply: a long hall with one tall tower. */
const spireTemple = (x, y, s = 1) => {
  const t = (inner) => `<g transform="translate(${x} ${y}) scale(${s})">${inner}</g>`
  const windows = [-26, -19, 15, 22]
  return {
    wash: t(
      R(-32, -24, 64, 24, c.cream) + R(-32, -26.5, 64, 3, c.stone) + R(-10, -33, 20, 33, c.paper) + P('M-10 -33L0 -38L10 -33z', c.stone) +
      R(-5, -48, 10, 12, c.cream) + P('M-5 -48L0 -70L5 -48z', c.slate) +
      windows.map((w) => P(`M${w} -5v-11q2 -3 4 0v11z`, c.sky)).join('') + P('M-4 0v-13q4 -5 8 0v13z', c.glow)),
    ink: t(
      L('M-32 0V-26.5H-10M10 -26.5H32V0M-32 -23.5H-10M10 -23.5H32M-10 0V-33L0 -38L10 -33V0M-5 -35.5V-48H5V-35.5M-5 -48L0 -70L5 -48M0 -70v-4M-10 -33H10M-34 0H34') +
      L(windows.map((w) => `M${w} -5v-11q2 -3 4 0v11z`).join('') + 'M-4 0v-13q4 -5 8 0v13M0 0v-15M-2 -39v-5q2 -2 4 0v5', 'stroke-width=".7"')),
  }
}

/** The Logan Utah Temple's outline: a castle-like hall between two domed towers. */
const loganTemple = (x, y, s = 1) => {
  const t = (inner) => `<g transform="translate(${x} ${y}) scale(${s})">${inner}</g>`
  const tower = (at) => R(at - 8, -45, 16, 45, c.tan) + R(at - 5, -54, 10, 9, c.cream) + P(`M${at - 5} -54q0 -7 5 -9q5 2 5 9z`, c.paper)
  const towerInk = (at) =>
    `M${at - 8} 0V-45h2v-2.5h3v2.5h1.5v-2.5h3v2.5h1.5v-2.5h3v2.5h2V0M${at - 8} -41h16M${at - 5} -45V-54h10v9M${at - 5} -54q0 -7 5 -9q5 2 5 9M${at} -63v-6`
  const small = [-14, -5.5, 3, 11.5]
  return {
    wash: t(R(-22, -31, 44, 31, c.cream) + tower(-28) + tower(28) + small.map((w) => P(`M${w - 0.5} -17v-7q2 -3 4 0v7zM${w - 0.5} -3v-8q2 -3 4 0v8z`, c.blue)).join('') +
      [-28, 28].map((w) => P(`M${w - 2} -26v-8q2 -3 4 0v8zM${w - 2} -8v-9q2 -3 4 0v9z`, c.blue)).join('')),
    ink: t(L('M-20 -31' + 'h3v-2.5h3v2.5'.repeat(6) + 'h4M-20 -27.5H20M-40 0H40' + towerInk(-28) + towerInk(28)) +
      L(small.map((w) => `M${w - 0.5} -17v-7q2 -3 4 0v7zM${w - 0.5} -3v-8q2 -3 4 0v8z`).join('') + [-28, 28].map((w) => `M${w - 2} -26v-8q2 -3 4 0v8zM${w - 2} -8v-9q2 -3 4 0v9z`).join(''), 'stroke-width=".7"')),
  }
}

const lantern = (x, y, s, color) => {
  const t = (inner) => `<g transform="translate(${x} ${y}) scale(${s})">${inner}</g>`
  return {
    wash: t(O(0, 2, 20, '#fbeecb', 23) + P('M-10 14L-13 -8C-13 -17 -6 -20 0 -20S13 -17 13 -8L10 14z', color) + P('M-6 13L-7 -4C-6 -11 6 -11 7 -4L6 13z', c.glow) + O(0, 14, 10, c.orange, 2)),
    ink: t(L('M-10 14L-13 -8C-13 -17 -6 -20 0 -20S13 -17 13 -8L10 14M-10 14a10 2.2 0 0 0 20 0a10 2.2 0 0 0 -20 0') + L('M-4 12L-5.5 -9Q-4 -17 0 -20Q4 -17 5.5 -9L4 12', 'stroke-width=".55"')),
  }
}

/** Someone from the waist up, without a face, as in a loose watercolor sketch. */
const person = (x, y, s, shirt, hair, skin, long = false) => {
  const t = (inner) => `<g transform="translate(${x} ${y}) scale(${s})">${inner}</g>`
  return {
    wash: t(
      (long ? P('M-6.5 -20C-8 -31 8 -31 6.5 -20L7.5 -9H-7.5z', hair) : '') +
      P('M-10 4V-4C-10 -11 -5 -12 0 -12S10 -11 10 -4V4z', shirt) + R(-2, -15, 4, 5, skin) + O(0, -20, 5.4, skin, 6) +
      P('M-5.8 -20C-7 -29 7 -29 5.8 -20C4 -24 -1 -24 -5.8 -20z', hair)),
    ink: t(L('M-10 4V-4C-10 -11 -5 -12 -2 -12.5M2 -12.5C5 -12 10 -11 10 -4V4M-5.4 -20a5.4 6 0 0 0 10.8 0' + (long ? 'M-6.5 -20C-8 -31 8 -31 6.5 -20L7.5 -10M-6.5 -20L-7.5 -10' : 'M-5.8 -20C-7 -29 7 -29 5.8 -20') + (long ? 'M5.8 -20' : '') + 'C4 -24 -1 -24 -5.8 -20')),
  }
}

const bow = (x, y, color) => ({
  wash: P(`M${x} ${y}C${x - 4} ${y - 9} ${x - 14} ${y - 9} ${x - 12} ${y - 2}C${x - 11} ${y + 3} ${x - 4} ${y + 2} ${x} ${y}C${x + 4} ${y - 9} ${x + 14} ${y - 9} ${x + 12} ${y - 2}C${x + 11} ${y + 3} ${x + 4} ${y + 2} ${x} ${y}z`, color) + P(`M${x} ${y}l-8 12l4 0l5 -11l5 11l3 -1z`, color),
  ink: L(`M${x} ${y}C${x - 4} ${y - 9} ${x - 14} ${y - 9} ${x - 12} ${y - 2}C${x - 11} ${y + 3} ${x - 4} ${y + 2} ${x} ${y}C${x + 4} ${y - 9} ${x + 14} ${y - 9} ${x + 12} ${y - 2}C${x + 11} ${y + 3} ${x + 4} ${y + 2} ${x} ${y}M${x} ${y}l-8 12M${x} ${y}l-4 12M${x} ${y}l6 11M${x} ${y}l9 9`) + LO(x, y, 1.8),
})

const flower = (x, y, r, color) => ({
  wash: [0, 72, 144, 216, 288].map((a) => O(x + r * 0.75 * Math.cos((a * Math.PI) / 180), y + r * 0.75 * Math.sin((a * Math.PI) / 180), r * 0.6, color)).join('') + O(x, y, r * 0.4, c.gold),
  ink: LO(x, y, r * 0.4),
})

export const art = {
  bom: stack(
    ground(75, 42),
    sprig(40, 73, 205, 30, { pairs: 3, leaf: 11 }),
    sprig(84, 73, -28, 30, { pairs: 3, leaf: 11 }),
    book(46, 22, c.deep),
    { ink: words(63, 38, 4.4, 'THE', 'caps', '#f7e2a8', 'transform="rotate(-6.5 63 38)"') + words(63, 46, 5.2, 'BOOK OF', 'caps', '#f7e2a8', 'transform="rotate(-6.5 63 46)"') + words(63, 54, 5.2, 'MORMON', 'caps', '#f7e2a8', 'transform="rotate(-6.5 63 54)"') +
      L('M50 27.5l26 -3v36l-26 3.4z', 'stroke="#f1d58f" stroke-width=".7"') },
  ),
  openhouse: stack(
    ground(77, 54), pine(16, 76, 30), pine(104, 76, 34), pine(94, 77, 22), spireTemple(60, 74, 0.94),
    { wash: P('M56 74h8l9 8h-26z', c.tan) }, bush(33, 78, 0.8), bush(87, 78, 0.8),
  ),
  aof: stack(
    sprig(28, 76, -150, 20, { pairs: 2, leaf: 9 }), sprig(92, 76, -30, 20, { pairs: 2, leaf: 9 }),
    {
      wash: P('M32 14H88V68H32z', c.cream) + R(26, 8, 68, 9, c.tan, 4.5) + R(26, 66, 68, 9, c.tan, 4.5) + O(26, 12.5, 3, c.wood, 4.5) + O(94, 12.5, 3, c.wood, 4.5) + O(26, 70.5, 3, c.wood, 4.5) + O(94, 70.5, 3, c.wood, 4.5),
      ink: L('M32 17V66M88 17V66') + LR(26, 8, 68, 9, 4.5) + LR(26, 66, 68, 9, 4.5) + words(60, 34, 14.5, 'We believe', 'script') +
        L('M40 43H80M40 48.5H80M40 54H80M40 59.5H66', 'stroke-width=".6" opacity=".7"'),
    },
  ),
  min: stack(
    ground(77, 50), bush(24, 77, 1.2), bush(97, 77, 1.2),
    {
      wash: R(34, 10, 52, 64, c.cream) + R(40, 14, 40, 60, c.paper) + R(44, 18, 32, 56, c.slate) + R(48, 23, 10, 14, c.blue) + R(62, 23, 10, 14, c.blue) + R(48, 52, 10, 17, c.deep) + R(62, 52, 10, 17, c.deep) + P('M30 11L60 1L90 11z', c.rose) + R(36, 73, 48, 5, c.stone),
      ink: L('M34 11V74M86 11V74M30 11L60 1L90 11zM40 74V14H80V74M44 74V18H76V74') + LR(36, 73, 48, 5) + L('M48 23h10v14h-10zM62 23h10v14h-10zM48 52h10v17h-10zM62 52h10v17h-10z', 'stroke-width=".6"') + dot(73, 48, 1.4),
    },
    { wash: [...Array(12)].map((_, i) => O(60 + 7 * Math.cos(i * 0.524), 40 + 7 * Math.sin(i * 0.524), 2.9, i % 2 ? c.sage : c.leaf)).join('') + O(60, 47.5, 2.4, c.rose) + O(57, 47, 1.8, c.rose) + O(63, 47, 1.8, c.rose), ink: LO(60, 40, 4.4) + LO(60, 40, 9.6) },
    { wash: P('M82 66h18l-3 12h-12z', c.wood) + O(86, 64, 3.4, c.rose) + O(91, 62, 3.8, c.peach) + O(96, 64, 3.4, c.blush), ink: L('M82 66h18l-3 12h-12zM83 70h16M84 74h14M82 66C82 50 100 50 100 66') },
  ),
  fhe: stack(
    ground(77, 54),
    {
      wash: R(20, 32, 80, 44, '#fbeccb') + P('M12 34L60 4L108 34L103 38L60 11L17 38z', c.slate) + P('M60 11L20 36V38H100V36z', c.cream) + R(82, 8, 8, 14, c.rose),
      ink: L('M20 37V76H100V37M12 34L60 4L108 34L103 38L60 11L17 38zM82 17.5V8H90V22.5') + L(heart(60, 25, 4.5)),
    },
    { wash: P(heart(60, 25, 4.5), c.rose) },
    person(35, 72, 1.02, c.deep, c.brown, '#ecc9a8'), person(85, 72, 0.98, c.rose, c.wood, '#e3b48f', true),
    person(52, 73, 0.72, c.gold, c.brown, '#e3b48f', true), person(68, 73, 0.64, c.leaf, c.wood, '#ecc9a8'),
    { wash: R(24, 73, 72, 4, c.wood), ink: LR(24, 73, 72, 4, 1.5) },
  ),
  host: stack(
    ground(80, 48),
    {
      wash: P('M12 52H108L102 62H18z', c.cream) + P('M18 62H102L98 72Q90 66 82 72Q74 66 66 72Q58 66 50 72Q42 66 34 72Q28 66 22 72z', c.blue) + R(26, 68, 5, 13, c.wood) + R(89, 68, 5, 13, c.wood),
      ink: L('M12 52H108L102 62H18zM18 62L22 72Q28 66 34 72Q42 66 50 72Q58 66 66 72Q74 66 82 72Q90 66 98 72L102 62M26 70V81h5V69M89 69V81h5V70'),
    },
    {
      wash: P('M43 35H77L74 53Q60 57 46 53z', c.rose) + O(60, 35, 17, c.orange, 4) + P('M44 34Q60 20 76 34z', c.blush) + O(60, 25, 2.6, c.brown) + O(41, 39, 4, c.rose, 2.4) + O(79, 39, 4, c.rose, 2.4),
      ink: L('M43 35L46 53Q60 57 74 53L77 35M43 35Q60 41 77 35M44 34Q60 20 76 34M43 37q-7 0 -5 3q2 2 6 1M77 37q7 0 5 3q-2 2 -6 1') + LO(60, 25, 2.6) + L('M52 19q-4 -4 0 -8t0 -8M60 18q-4 -4 0 -8t0 -8M68 19q-4 -4 0 -8t0 -8', 'opacity=".55"'),
    },
    { wash: O(27, 55, 10, c.paper, 3.2) + O(93, 55, 10, c.paper, 3.2), ink: LO(27, 55, 10, 3.2) + LO(27, 55, 6, 1.7) + LO(93, 55, 10, 3.2) + LO(93, 55, 6, 1.7) },
    { wash: P('M20 38h8l-1 12h-6z', c.sky) + P('M91 38h8l-1 12h-6z', c.sky), ink: L('M20 38h8l-1 12h-6zM91 38h8l-1 12h-6zM20.5 42h7M91.5 42h7') },
  ),
  gospel: stack(
    { wash: O(60, 34, 34, '#fbeecb', 26) }, { ink: rays(60, 40, 26, 40, -160, -20, 13) },
    sprig(26, 74, -165, 18, { pairs: 2, leaf: 8 }), sprig(94, 74, -15, 18, { pairs: 2, leaf: 8 }),
    openBook(60, 38, 36, 28),
    { wash: P('M58 41h4v36l-2 -3l-2 3z', c.rose), ink: L('M58 42v35l2 -3l2 3V42') },
    { wash: O(60, 24, 6.5, c.gold), ink: LO(60, 24, 6.5) },
  ),
  activity: stack(
    ground(77, 54), bush(14, 77, 1), bush(106, 77, 1),
    {
      wash: P('M60 14L100 40H20z', c.cream) + P('M60 14L36 40H20zM60 14L68 40H52zM60 14L100 40H84z', c.rose) + P('M20 40H36Q36 48 28 48T20 40zM52 40H68Q68 48 60 48T52 40zM84 40H100Q100 48 92 48T84 40z', c.rose) + P('M36 40H52Q52 48 44 48T36 40zM68 40H84Q84 48 76 48T68 40z', c.cream) + R(23, 44, 3, 33, c.wood) + R(94, 44, 3, 33, c.wood) + P('M60 14V4L70 7L60 10z', c.gold),
      ink: L('M60 14L100 40H20zM60 14L36 40M60 14L52 40M60 14L68 40M60 14L84 40M20 40q0 8 8 8t8 -8q0 8 8 8t8 -8q0 8 8 8t8 -8q0 8 8 8t8 -8q0 8 8 8t8 -8M23 47V77h3V48M94 48V77h3V47M60 14V4L70 7L60 10'),
    },
    {
      wash: R(36, 60, 48, 4, c.wood) + P('M42 64h4l-4 13h-4zM74 64h4l4 13h-4z', c.wood) + R(52, 50, 16, 10, c.paper, 2) + R(50, 58, 20, 2, c.stone) + R(52, 50, 16, 4, c.blush, 2) + R(40, 53, 6, 7, c.sky) + R(75, 53, 6, 7, c.leaf),
      ink: LR(36, 60, 48, 4) + L('M42 64l-4 13M46 64l-4 13M74 64l4 13M78 64l4 13M50 60h20M52 60V51h16v9M52 54q2 3 4 0t4 0t4 0t4 0M56 51v-4M60 51v-4M64 51v-4') + LR(40, 53, 6, 7) + LR(75, 53, 6, 7),
    },
    { wash: P('M56 46q-1 2 0 3q1 -1 0 -3zM60 46q-1 2 0 3q1 -1 0 -3zM64 46q-1 2 0 3q1 -1 0 -3z', c.gold) },
  ),
  name: stack(
    faded(spireTemple(82, 56, 0.76), 0.8),
    ground(77, 48),
    {
      wash: `<g transform="rotate(-7 50 54)">${R(14, 34, 66, 40, c.paper, 2)}${R(14, 34, 66, 9, c.blush, 2)}</g>`,
      ink: `<g transform="rotate(-7 50 54)">${LR(14, 34, 66, 40, 2)}${L('M14 43H80')}${words(46, 54, 11, 'Family name', 'script')}${L('M21 57H72M21 63.5H60M21 69H52', 'stroke-width=".6" opacity=".7"')}</g>`,
    },
    sprig(68, 76, -22, 30, { pairs: 3, leaf: 10 }), flower(74, 70, 5.5, c.blush), flower(84, 73, 4.2, c.lavender),
  ),
  project: stack(
    { wash: O(60, 76, 52, c.wood, 5) + O(60, 74, 30, c.brown, 4) },
    {
      wash: `<g transform="rotate(14 30 40)">${R(28, 14, 4, 40, c.wood)}${P('M23 8h14v4q-7 5 -14 0z', c.wood)}${P('M21 52h18v14q-9 14 -18 0z', c.gray)}</g>`,
      ink: `<g transform="rotate(14 30 40)">${L('M28 13V54M32 13V54M23 8h14v3q-7 5 -14 0zM21 52h18v14q-9 14 -18 0zM30 55v12')}</g>`,
    },
    {
      wash: P('M74 40H100L103 70H71z', c.deep) + O(87, 40, 13, c.slate, 3) + P('M72 62L56 46L53 48L70 69z', c.deep) + P('M50 44l8 -5l2 8l-6 4z', c.blue),
      ink: L('M74 40L71 70H103L100 40') + LO(87, 40, 13, 3) + L('M72 60L58 46M70 68L54 50M50 44l8 -5l1 8l-6 4zM80 38C80 22 104 24 103 44Q104 54 102 58M73 47H101'),
    },
    sprig(50, 76, -92, 14, { pairs: 1, leaf: 12, bend: 0 }),
    { ink: L('M49 53l-1 4M45 51l-2 5M53 55l0 3', 'stroke="#567892"') },
  ),
  acts: stack(
    lantern(60, 36, 1.45, c.peach), lantern(23, 50, 0.92, c.blush), lantern(97, 46, 0.98, c.gold), lantern(88, 14, 0.5, c.peach), lantern(33, 14, 0.52, c.gold),
    { wash: P(heart(60, 38, 6), c.rose) + P(heart(23, 52, 3.4), c.rose) + P(heart(97, 48, 3.6), c.rose), ink: L(heart(60, 38, 6) + heart(23, 52, 3.4) + heart(97, 48, 3.6), 'stroke-width=".7"') },
    { wash: P('M6 82Q30 70 60 77T114 74V84H6z', c.sage) },
  ),
  temple: stack(
    { wash: P('M8 60Q30 36 50 50Q74 24 112 58V76H8z', c.sky) }, ground(77, 54), pine(10, 77, 26), pine(110, 77, 28), loganTemple(60, 74, 1.02), bush(38, 79, 0.75), bush(60, 80, 0.7), bush(82, 79, 0.75),
  ),
  familysearch: stack(
    ground(79, 40),
    {
      wash: O(38, 32, 19, c.sage, 15) + O(82, 32, 19, c.sage, 15) + O(60, 20, 25, c.sage, 17) + O(48, 34, 14, c.leaf, 9) + O(74, 36, 14, c.leaf, 9) + P('M56 80Q58 60 55 46L40 36L42 34L57 42L59 28H62L63 42L78 33L80 36L65 47Q62 62 66 80z', c.wood),
      ink: L('M56 79Q58 60 55 47L42 38M66 79Q62 62 65 47L78 37M57 43L59 32M63 43L62 32M56 79q-6 1 -10 3M66 79q6 1 10 3M61 80v3') + L('M20 36q-3 -10 6 -14q1 -10 12 -10q4 -9 16 -8q12 -4 20 4q12 -1 14 10q12 4 12 14q-2 10 -12 11q-6 6 -14 2M20 36q2 10 12 11q6 6 14 1'),
    },
    ...[[34, 32], [60, 17], [86, 32], [46, 50], [76, 51]].map(([x, y], i) => ({
      wash: O(x, y, 8.6, c.paper) + O(x, y - 2, 2.7, ['#ecc9a8', '#e3b48f'][i % 2], 3) + P(`M${x - 5} ${y + 6}q0 -5.5 5 -5.5t5 5.5q-5 2.5 -10 0z`, [c.deep, c.rose, c.plum, c.gold, c.slate][i]) + P(`M${x - 3} ${y - 2}q0 -5 3 -5t3 5q-3 -2.5 -6 0z`, [c.brown, c.gray, c.wood, c.brown, c.wood][i]),
      ink: LO(x, y, 8.6),
    })),
  ),
  bear: stack(
    { wash: O(60, 32, 38, '#fbeecb', 30) },
    {
      wash: P('M46 44V16Q60 -4 74 16V44z', c.sky) + P('M60 5V44H46V16Q50 8 60 5z', c.glow) + P('M60 22H74V44H60z', c.blush),
      ink: L('M46 44V16Q60 -4 74 16V44M43 44V15Q60 -8 77 15V44M60 4V44M46 22H74M46 34H74'),
    },
    ground(79, 44),
    {
      wash: P('M32 44H88L84 52H36z', c.tan) + P('M38 52H82V79H38z', c.wood) + R(43, 56, 34, 19, c.tan) + R(34, 76, 52, 4, c.brown),
      ink: L('M32 44H88L84 52H36zM38 52V76M82 52V76') + LR(43, 56, 34, 19) + LR(34, 76, 52, 4) + L('M66 44Q67 34 61 31') + `<ellipse cx="59.5" cy="29.5" rx="2.4" ry="3.4" transform="rotate(-40 59.5 29.5)" fill="#6b5a4e"/>`,
    },
    { wash: P(heart(60, 65, 6), c.rose) + P('M42 44l4 -3l12 1l0 2z', c.paper), ink: L(heart(60, 65, 6)) + L('M40 44l5 -4l14 1l0 3') },
    sprig(26, 79, -98, 26, { pairs: 3, leaf: 9 }), sprig(94, 79, -82, 26, { pairs: 3, leaf: 9 }),
  ),
  mem: stack(
    ground(78, 48),
    { wash: O(32, 26, 23, '#fbe9bb', 23), ink: rays(32, 25, 14, 23, 0, 330, 12) },
    {
      wash: R(25, 38, 14, 34, c.paper, 1) + P('M32 15C24 25 27 33 32 33S40 25 32 15z', c.gold) + P('M32 23C29 28 30 32 32 32S35 28 32 23z', c.paper) + O(32, 74, 18, c.gold, 4) + O(32, 72, 11, c.orange, 2.6),
      ink: LR(25, 38, 14, 34, 1) + L('M32 38V31M32 15C24 25 27 33 32 33S40 25 32 15zM27 38v6q1.5 3 3 0v-4') + LO(32, 74, 18, 4),
    },
    {
      wash: `<g transform="rotate(5 80 50)">${R(56, 24, 50, 50, c.paper, 2)}</g>`,
      ink: `<g transform="rotate(5 80 50)">${LR(56, 24, 50, 50, 2)}${words(81, 41, 14.5, 'I am the', 'script')}${words(81, 54, 14.5, 'light', 'script')}${words(81, 67, 6.4, 'John 8:12')}</g>`,
    },
  ),
  babysit: stack(
    ground(78, 48),
    {
      wash: O(38, 22, 6, c.wood) + O(60, 22, 6, c.wood) + O(38, 22, 3, c.blush) + O(60, 22, 3, c.blush) + O(49, 58, 16, c.wood, 18) + O(49, 60, 10, c.tan, 12) + O(33, 53, 5, c.wood, 10) + O(65, 53, 5, c.wood, 10) + O(36, 74, 9, c.wood, 6.5) + O(62, 74, 9, c.wood, 6.5) + O(35, 74, 5, c.tan, 3.8) + O(63, 74, 5, c.tan, 3.8) + O(49, 30, 15, c.wood, 13.5) + O(49, 35, 6.5, c.cream, 5),
      ink: L('M35 27a6 6 0 1 1 8 -8M55 19a6 6 0 1 1 8 8') + LO(49, 30, 15, 13.5) + LO(49, 35, 6.5, 5) + L('M36 46Q28 48 29 57Q31 63 34 61M62 46Q70 48 69 57Q67 63 64 61') + LO(36, 74, 9, 6.5) + LO(62, 74, 9, 6.5) + L('M45 73h8M49 34v2.5q-2 2 -3.5 .5M49 36.5q2 2 3.5 .5') + dot(43.5, 28, 1.4) + dot(54.5, 28, 1.4) + `<ellipse cx="49" cy="33" rx="2" ry="1.4" fill="#5b4a3e"/>`,
    },
    bow(49, 45, c.deep),
    {
      wash: R(78, 60, 18, 18, c.sage, 1.5) + R(97, 62, 16, 16, c.peach, 1.5) + R(85, 43, 17, 17, c.blue, 1.5),
      ink: LR(78, 60, 18, 18, 1.5) + LR(97, 62, 16, 16, 1.5) + LR(85, 43, 17, 17, 1.5) + words(93.5, 56, 13, 'A') + words(87, 74, 13, 'B') + words(105, 75, 12, 'C'),
    },
  ),
  write: stack(
    ground(77, 50),
    {
      wash: `<g transform="rotate(-5 56 48)">${R(24, 19, 62, 56, c.wood, 3)}${R(28, 16, 58, 55, c.paper, 2)}${R(24, 16, 7, 59, c.rose, 2)}</g>`,
      ink: `<g transform="rotate(-5 56 48)">${LR(28, 16, 58, 55, 2)}${L('M28 71q-4 0 -4 3h62v-3M24 74V19q0 -3 4 -3M32 16V71')}${words(50, 33, 14, 'I know', 'script')}${L('M38 42q4 -3 7 0t7 0t7 0t7 0t7 0M38 50q4 -3 7 0t7 0t7 0t7 0M38 58q4 -3 7 0t7 0', 'stroke-width=".75" opacity=".75"')}</g>`,
    },
    {
      wash: P('M66 60C72 34 88 14 110 4C112 22 98 46 74 56z', c.blue) + P('M66 60C78 40 94 20 110 4C112 22 98 46 74 56z', c.sky),
      ink: L('M62 66L68 56C78 38 94 20 110 4C88 14 72 34 68 54M110 4C112 22 98 46 72 56M76 42l-1 -6M84 32l-1 -7M92 23l0 -7M80 45l8 0M88 35l10 -1M96 25l9 -2'),
    },
    { wash: P('M92 62h18l3 14q-12 4 -24 0z', c.deep) + R(95, 57, 12, 6, c.slate, 1), ink: L('M92 63h18l3 13q-12 4 -24 0z') + LR(95, 57, 12, 6, 1) },
  ),
  conference: stack(
    ground(80, 50),
    {
      wash: R(26, 8, 68, 46, c.brown, 4) + R(30, 12, 60, 38, c.sky, 2) + P('M30 40Q44 28 56 38Q72 24 90 38V50H30z', c.sage) + P('M42 37a18 18 0 0 1 36 0z', c.gold) + P('M30 42Q46 32 60 40Q76 30 90 41V50H30z', c.leaf),
      ink: LR(26, 8, 68, 46, 4) + LR(30, 12, 60, 38, 2) + rays(60, 37, 20, 25, -165, -15, 9) + L('M30 42Q46 32 60 40Q76 30 90 41'),
    },
    {
      wash: R(56, 54, 8, 5, c.brown) + R(18, 59, 84, 5, c.wood, 1) + R(22, 64, 76, 12, c.tan) + R(25, 76, 4, 5, c.wood) + R(91, 76, 4, 5, c.wood),
      ink: L('M56 54v5M64 54v5M22 64V76H98V64M60 64V76M25 76v5h4v-5M91 76v5h4v-5') + LR(18, 59, 84, 5, 1) + dot(56, 70) + dot(64, 70),
    },
    { wash: P('M101 50h10l-2 9h-6z', c.rose), ink: L('M101 50h10l-2 9h-6z') }, sprig(106, 50, -95, 17, { pairs: 2, leaf: 9, bend: 10 }),
  ),
  music: stack(
    { wash: P('M4 36Q34 10 62 26T116 14V40Q90 50 62 44T4 56z', c.lavender + '88') },
    { ink: L([0, 4.5, 9, 13.5, 18].map((d) => `M4 ${36 + d}Q34 ${10 + d} 62 ${26 + d}T116 ${14 + d}`).join(''), 'stroke-width=".7"') },
    ...[[34, 34, 0], [52, 27, 1], [73, 37, 0], [93, 29, 1]].map(([x, y, two]) => ({
      wash: O(x, y, 4, c.plum, 3),
      ink: `<ellipse cx="${x}" cy="${y}" rx="3.7" ry="2.7" transform="rotate(-20 ${x} ${y})" fill="#5b4a3e"/>` + L(`M${x + 3.4} ${y - 1}v-19`, 'stroke-width="1.3"') + (two ? L(`M${x + 3.4} ${y - 20}q1 6 6 8q2 3 0 7q0 -6 -6 -8z`, 'fill="#5b4a3e" stroke-width=".5"') : ''),
    })),
    {
      wash: P('M20 58H100L106 78H14z', c.paper) + P('M18 54H102V59H18z', c.wood),
      ink: L('M20 59L14 78H106L100 59') + LR(18, 54, 84, 5, 1) + L([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `M${20 + 8 * i} 59L${14 + 9.2 * i} 78`).join('')) +
        [1, 2, 4, 5, 6, 8, 9].map((i) => L(`M${17.7 + 8 * i} 59h4.6l${(9.2 * i - 8 * i - 6) * 0.55} 10.5h-4.8z`, 'fill="#5b4a3e"')).join(''),
    },
  ),
  gift: stack(
    ground(76, 46), sprig(44, 73, 200, 28, { pairs: 3, leaf: 10 }), sprig(82, 72, -25, 24, { pairs: 3, leaf: 9 }),
    book(46, 24, c.deep),
    {
      wash: P('M60 22.2l6 -.7v48.2l-6 .8z', c.rose) + P('M46 43l34 -4v6l-34 4z', c.rose) + P('M39 39l7 4v6l-7 -4z', c.rose),
      ink: L('M60 22.3v48.2M66 21.6v48.2M46 43l34 -4M46 49l34 -4M39 39l7 4M39 45l7 4'),
    },
    bow(63, 44, c.blush),
    { wash: P('M84 44l14 5l-4 12l-14 -5z', c.cream), ink: L('M84 44l14 5l-4 12l-14 -5zM83 48Q74 48 66 46') + L(heart(89, 52.5, 2.8)) + dot(83.5, 47.5, 0.8) },
  ),
  hunt: stack(
    {
      wash: P('M10 22L36 14L62 22L88 14L110 21V74L88 67L62 75L36 67L10 75z', c.cream) + P('M36 14L62 22V75L36 67z', c.tan) + P('M88 14L110 21V74L88 67z', c.tan) + P('M10 56Q22 48 36 56V67L10 75z', c.sage) + P('M62 30Q70 24 88 30V14L62 22z', c.sky),
      ink: L('M10 22L36 14L62 22L88 14L110 21V74L88 67L62 75L36 67L10 75zM36 14V67M62 22V75M88 14V67') + L('M18 64Q26 46 38 54T54 40', 'stroke-dasharray="3 2.6" stroke-width="1.3" stroke="#b5695c"') + L('M15 61l6 6M21 61l-6 6', 'stroke-width="1.8" stroke="#b5695c"'),
    },
    { wash: P('M88 60l5 -5l17 17q1 5 -5 5z', c.wood) + O(74, 42, 23, c.gold) + O(74, 42, 19.5, '#f4f7f5') },
    spireTemple(74, 56, 0.43), bush(62, 58, 0.45), bush(86, 58, 0.45),
    { ink: LO(74, 42, 23) + LO(74, 42, 19.5) + L('M89 60l5 -5l16 17q1 5 -5 5zM60 36q3 -8 10 -10') },
  ),
  clean: stack(
    ground(78, 46),
    {
      wash: `<g transform="rotate(12 90 40)">${R(88, 2, 4, 52, c.wood)}${P('M82 53h16l4 24q-12 4 -24 0z', c.gold)}${R(82, 51, 16, 5, c.rose)}</g>`,
      ink: `<g transform="rotate(12 90 40)">${L('M88 51V2h4V51M82 56L78 77q12 4 24 0L98 56M86 58l-2 19M90 58v20M94 58l2 19')}${LR(82, 51, 16, 5)}</g>`,
    },
    {
      wash: O(34, 36, 7, c.sky) + O(45, 32, 9, '#e4edf1') + O(57, 35, 7.5, c.sky) + O(30, 24, 3.4, c.sky) + O(62, 20, 4.2, c.sky) + O(50, 14, 2.6, c.sky) + P('M24 40H68L63 77Q46 81 29 77z', c.blue) + O(46, 40, 22, c.deep, 4) + O(38, 38, 6, '#eef4f6') + O(50, 38, 7, '#eef4f6'),
      ink: L('M24 40L29 77Q46 81 63 77L68 40M24 40Q46 49 68 40M27 60Q46 66 65 60M27 38a7 7 0 0 1 9 -8a9.5 9.5 0 0 1 17 0a7.5 7.5 0 0 1 11 8M24 42Q18 66 30 67') + LO(30, 24, 3.4) + LO(62, 20, 4.2) + LO(50, 14, 2.6),
    },
    { wash: P('M56 39q10 -4 14 2l2 16q-5 -3 -8 1q-4 -4 -9 -1z', c.blush), ink: L('M56 42q10 -6 14 0l2 15q-5 -3 -8 1q-4 -4 -9 -1z') },
  ),
  invite: stack(
    ground(78, 48), sprig(28, 74, -140, 26, { pairs: 3, leaf: 10 }), sprig(92, 74, -40, 26, { pairs: 3, leaf: 10, colors: [c.olive, c.leaf] }),
    {
      wash: P('M26 38L60 14L94 38V76H26z', c.tan) + R(33, 12, 54, 46, c.paper, 1.5),
      ink: L('M33 34L26 38V76H94V38L87 34') + L('M33 47V13.5q0 -1.5 1.5 -1.5H85.5q1.5 0 1.5 1.5V47') + words(60, 29, 14, "You're", 'script') + words(60, 41, 14, 'invited', 'script'),
    },
    { wash: P('M26 38L60 62L94 38V76H26z', c.cream), ink: L('M26 38L60 62L94 38M26 76L52 57M94 76L68 57') },
    { wash: O(60, 61, 5, c.rose), ink: LO(60, 61, 5) + L(heart(60, 61, 2.4), 'stroke-width=".7"') },
    flower(26, 72, 6, '#fff3ec'), flower(34, 77, 4.6, c.blush),
    { wash: O(90, 75, 2.6, c.rose) + O(94, 73, 2.6, c.rose) + O(94.5, 77.5, 2.6, c.rose), ink: LO(90, 75, 2.6) + LO(94, 73, 2.6) + LO(94.5, 77.5, 2.6) },
  ),
}

/** A space with no goal yet: a blank note, with lines big enough to write a goal on, and a pencil. */
export const ownGoal = stack(
  ground(79, 52),
  {
    wash: R(10, 10, 88, 68, c.paper, 2.5) + R(10, 10, 88, 9, c.gold, 2.5),
    ink: LR(10, 10, 88, 68, 2.5) + L('M10 19H98') + L('M17 36H91M17 52H91M17 68H91', 'stroke-width=".7" opacity=".7"'),
  },
  {
    wash: `<g transform="rotate(14 107 44)">${R(103, 14, 8, 48, c.deep)}${R(103, 8, 8, 6, c.rose, 2)}${P('M103 62h8l-4 11z', c.cream)}</g>`,
    ink: `<g transform="rotate(14 107 44)">${L('M103 62V10q0 -2 2 -2h4q2 0 2 2V62l-4 11zM103 62h8M103 14h8M107 14V62')}${L('M105.8 70h2.4l-1.2 3z', 'fill="#5b4a3e"')}</g>`,
  },
)

/** The middle square: sunrise over the mountains, filling the space behind the theme. 140 by 140. */
export const sunrise = {
  wash:
    R(0, 0, 140, 140, '#f9e3b4') + O(70, 98, 74, '#f8d795', 70) + O(70, 98, 50, '#f5c968', 48) + O(70, 98, 25, '#fff3cf') +
    P('M0 100L18 84L32 94L52 76L70 92L90 72L108 92L124 82L140 96V140H0z', '#9db3c0') +
    P('M0 112Q30 94 62 108T140 102V140H0z', '#8c9b78') + P('M0 122Q40 110 78 120T140 116V140H0z', '#6d7c5a'),
  ink: '',
}

export const mountains = {
  // 816 by 110: three ranges, the nearest darkest.
  wash:
    P('M90 110L200 62L245 78L330 34L372 52L420 14L470 44L505 36L560 66L610 50L730 110z', '#c3ccd0') +
    P('M420 14L470 44L452 52L436 40L424 56L410 38L392 46zM330 34L352 44L338 54L328 46L312 54z', '#f3f5f5') +
    P('M50 110Q160 66 270 88Q360 58 450 84Q560 60 640 84Q710 78 780 110z', '#a9b8b4') +
    P('M20 110Q150 84 300 100Q420 86 540 100Q680 84 800 110z', '#a8b594'),
  ink: '',
}
