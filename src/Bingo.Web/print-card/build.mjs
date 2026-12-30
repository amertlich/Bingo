// Makes public/ward-bingo-card.pdf, the card the Print button downloads, from goals.json and the
// illustrations in art.mjs. See "The printed card" in the README.
//
// It is done in two passes. The watercolor is drawn once as a picture at 300 dots an inch,
// because filters come out blurry when printed straight to PDF; then the words are set over it
// as real text, so they stay sharp and can be searched.

import { readFile, writeFile, rm, mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { art, comingSoon, mountains, pine, sprig, sunrise } from './art.mjs'

const require = createRequire(import.meta.url)
let chromium
try {
  ;({ chromium } = require('playwright'))
} catch {
  console.error('This needs Playwright, which is not installed with the app. Run:\n  npm install --no-save playwright && npx playwright install chromium')
  process.exit(1)
}

const here = dirname(fileURLToPath(import.meta.url))
const card = JSON.parse(await readFile(join(here, '../../Bingo.Api/goals.json'), 'utf8'))
const goals = new Map(card.goals.map((g) => [g.id, g]))

const missing = card.grid.filter((id) => id && id !== 'free' && !art[id])
if (missing.length) {
  console.error(`No illustration for: ${missing.join(', ')}. Add each to print-card/art.mjs.`)
  process.exit(1)
}

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const shortDate = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const font = (name, file) => `url(${pathToFileURL(join(here, '../node_modules/@fontsource', name, 'files', file))}) format('woff2')`

// The soft colors of the building map, laid out so neighbors differ.
const tints = ['#e6ebdb', '#dde7ed', '#f9e6d2', '#ece4ef', '#f8e2dc']
const tint = (index) => tints[(index % 5 + 2 * Math.floor(index / 5)) % 5]

/** Each piece is painted whole, color then line, before the next, so nearer things cover farther ones. */
const layers = (pieces) => [pieces].flat().map(({ wash, ink }) =>
  (wash ? `<g filter="url(#watercolor)">${wash}</g>` : '') + (ink ? `<g class="ink">${ink}</g>` : '')).join('')

const cells = card.grid.map((id, index) => {
  if (id === 'free') {
    return `<div class="cell free"><svg class="fill" viewBox="0 0 140 140" preserveAspectRatio="xMidYMax slice">${layers(sunrise)}</svg>
      <div class="theme">${escape(card.theme ?? 'Free space')}</div></div>`
  }
  const goal = goals.get(id)
  const words = goal
    ? `<div class="label">${escape(goal.label)}</div>${goal.opens ? `<div class="opens">Opens ${shortDate(goal.opens)}</div>` : ''}`
    : '<div class="label soon">Coming soon</div>'
  return `<div class="cell"><i class="tint" style="background:${tint(index)}"></i>
    <svg class="picture" viewBox="0 0 120 84">${layers(goal ? art[id] : comingSoon)}</svg>
    <div class="words">${words}</div></div>`
})

const corner = [
  sprig(92, 176, -112, 150, { pairs: 6, leaf: 40, bend: 42, veins: true }),
  sprig(90, 178, -50, 78, { pairs: 4, leaf: 30, bend: -30, veins: true }),
]
const cornerArt = layers(corner)
const trees = [[196, 104, 62], [224, 106, 44], [170, 106, 40], [622, 104, 60], [594, 106, 42], [648, 106, 46]].map(([x, y, h]) => pine(x, y, h).wash).join('')
const titleSprig = sprig(8, 34, -8, 74, { pairs: 5, leaf: 19, bend: -26, veins: true })

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Spring Creek Ward Bingo ${card.year}</title><style>
@font-face { font-family: 'Card Script'; src: ${font('ms-madi', 'ms-madi-latin-400-normal.woff2')}; }
@font-face { font-family: 'Card Serif'; font-weight: 400; src: ${font('source-serif-4', 'source-serif-4-latin-400-normal.woff2')}; }
@font-face { font-family: 'Card Serif'; font-weight: 600; src: ${font('source-serif-4', 'source-serif-4-latin-600-normal.woff2')}; }
@page { size: 8.5in 11in; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; }
.page { position: relative; width: 816px; height: 1055px; overflow: hidden; color: #40352d; font-family: 'Card Serif'; }
#backdrop { position: absolute; inset: 0; width: 816px; height: 1056px; }
svg { overflow: visible; }
.serif { font-family: 'Card Serif'; font-weight: 600; } .caps { font-family: 'Card Serif'; font-weight: 600; letter-spacing: .04em; } .script { font-family: 'Card Script'; }
.ink { fill: none; stroke: #6b5a4e; stroke-width: .95; stroke-linecap: round; stroke-linejoin: round; }

.title { position: absolute; top: 26px; width: 100%; text-align: center; }
.title .ward { font-family: 'Card Script'; font-size: 58px; line-height: 70px; }
.title .name { font-weight: 600; font-size: 20px; line-height: 28px; letter-spacing: .36em; padding-left: .36em; }
.title-art { position: absolute; top: 24px; left: 0; width: 816px; height: 110px; }

.letters { position: absolute; top: 135px; left: 46px; width: 724px; display: grid; grid-template-columns: repeat(5, 1fr); text-align: center; font-weight: 600; font-size: 30px; line-height: 36px; color: #56707c; }
.grid { position: absolute; top: 174px; left: 46px; width: 724px; height: 748px; display: grid; grid-template-columns: repeat(5, 1fr); grid-template-rows: repeat(5, 1fr); border: 2.5px solid #5f5045; border-radius: 12px; overflow: hidden; background: #fff; }
.cell { position: relative; border: solid #5f5045; border-width: 0 1.8px 1.8px 0; }
.cell:nth-child(5n) { border-right: 0; } .cell:nth-child(n+21) { border-bottom: 0; }
.tint { position: absolute; inset: 4px; border-radius: 8px; filter: url(#paper); }
.picture { position: absolute; left: 10px; top: 8px; width: 124px; height: 87px; }
.words { position: absolute; left: 13px; right: 13px; bottom: 5px; height: 49px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.label { font-weight: 600; font-size: 14px; line-height: 16px; text-wrap: balance; }
.opens { font-size: 11.5px; line-height: 15px; }
.soon { font-weight: 400; }
.fill { position: absolute; inset: 4px; width: calc(100% - 8px); height: calc(100% - 8px); border-radius: 8px; overflow: hidden; }
.theme { position: absolute; left: 4px; right: 4px; top: 13px; text-align: center; font-family: 'Card Script'; font-size: 24px; line-height: 25px; text-wrap: balance; }
.landscape { position: absolute; left: 22px; bottom: 22px; width: 772px; height: 104px; }
.corner { position: absolute; bottom: 22px; width: 170px; height: 180px; }
.corner.right { right: 0; transform: scaleX(-1); } .corner.left { left: 0; }
.address { position: absolute; left: 0; right: 0; bottom: 29px; text-align: center; font-size: 13px; }

/* First pass: the picture alone. Second pass: the words alone, over that picture. */
body.picture-pass .title, body.picture-pass .letters, body.picture-pass .words, body.picture-pass .theme, body.picture-pass .address, body.picture-pass #backdrop { visibility: hidden; }
body.words-pass svg, body.words-pass .tint { display: none; }
body.words-pass .grid { background: none; } body.words-pass .grid, body.words-pass .cell { border-color: transparent; }
</style></head><body><div class="page">
<svg width="0" height="0" style="position:absolute"><defs>
  <filter id="watercolor" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency=".07" numOctaves="3" seed="4" result="wobble"/>
    <feDisplacementMap in="SourceGraphic" in2="wobble" scale="2.4" xChannelSelector="R" yChannelSelector="G" result="shape"/>
    <feTurbulence type="fractalNoise" baseFrequency=".035 .045" numOctaves="4" seed="11"/>
    <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.5 0 0 0 .1" result="pigment"/>
    <feComposite in="shape" in2="pigment" operator="in" result="mottled"/>
    <feMorphology in="shape" operator="erode" radius=".5"/><feGaussianBlur stdDeviation=".8" result="inside"/>
    <feComposite in="shape" in2="inside" operator="out"/><feColorMatrix values=".72 0 0 0 0  0 .72 0 0 0  0 0 .72 0 0  0 0 0 .75 0" result="edge"/>
    <feColorMatrix in="shape" values="0 0 0 0 1  0 0 0 0 .99  0 0 0 0 .96  0 0 0 1 0" result="cover"/>
    <feMerge><feMergeNode in="cover"/><feMergeNode in="mottled"/><feMergeNode in="edge"/></feMerge>
  </filter>
  <filter id="paper" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency=".018 .024" numOctaves="4" seed="7"/>
    <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.6 0 0 0 .15" result="pigment"/>
    <feComposite in="SourceGraphic" in2="pigment" operator="in"/>
  </filter>
</defs></svg>
<img id="backdrop" alt="">
<svg class="landscape" viewBox="0 0 816 110">${layers({ wash: mountains.wash + trees, ink: '' })}</svg>
<svg class="corner left" viewBox="0 0 170 180">${cornerArt}</svg>
<svg class="corner right" viewBox="0 0 170 180">${cornerArt}</svg>
<svg class="title-art" viewBox="0 0 816 110">
  <g filter="url(#watercolor)"><path d="M282 76Q320 70 408 73T534 75Q544 88 530 98Q470 104 400 100T288 99Q272 88 282 76z" fill="#e8e6d8"/></g>
  <g transform="translate(622 8)">${layers(titleSprig)}</g><g transform="translate(194 8) scale(-1 1)">${layers(titleSprig)}</g>
</svg>
<div class="title"><div class="ward">Spring Creek Ward</div><div class="name">BINGO ${card.year}</div></div>
<div class="letters">${[...'BINGO'].map((l) => `<span>${l}</span>`).join('')}</div>
<div class="grid">${cells.join('')}</div>
<div class="address">bingo.springcreekward.org</div>
</div></body></html>`

const work = await mkdtemp(join(tmpdir(), 'print-card-'))
const browser = await chromium.launch()
try {
  const source = join(work, 'card.html')
  await writeFile(source, html)
  const page = await browser.newPage({ viewport: { width: 816, height: 1056 }, deviceScaleFactor: 300 / 96 })
  await page.goto(pathToFileURL(source).href)
  await page.evaluate(() => document.fonts.ready)

  // Words that do not fit would print over the picture, so stop rather than make a bad card.
  const tooLong = await page.$$eval('.words', (all) => all.filter((w) => w.scrollHeight > w.clientHeight || w.scrollWidth > w.clientWidth).map((w) => w.textContent))
  if (tooLong.length) throw new Error(`These labels do not fit their space: ${tooLong.join(', ')}`)

  await page.evaluate(() => { document.body.className = 'picture-pass' })
  const picture = await page.screenshot({ type: 'jpeg', quality: 82 })
  await page.evaluate(async (data) => {
    document.body.className = 'words-pass'
    const backdrop = document.getElementById('backdrop')
    backdrop.src = data
    await backdrop.decode()
  }, `data:image/jpeg;base64,${picture.toString('base64')}`)
  const out = join(here, '../public/ward-bingo-card.pdf')
  await page.pdf({ path: out, preferCSSPageSize: true, printBackground: true })
  console.log(`Made ${out}`)
} finally {
  await browser.close()
  await rm(work, { recursive: true, force: true })
}
