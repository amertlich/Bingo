/**
 * Whether to draw the temple. It is the heaviest thing in the sky, so a device that would stutter goes
 * without. What a person picks with the button always wins; otherwise the device is timed.
 */

const KEY = 'bingo.temple'
/** A device is timed again after this long, in case a slow day or an old browser was to blame. */
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000

interface Saved {
  show: boolean
  /** True when someone chose it, false when it was measured. */
  chosen: boolean
  at: number
}

/** What was settled on this device before, or null if it has yet to be timed. */
export function savedTemple(): boolean | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    if (typeof saved?.show !== 'boolean') return null
    return saved.chosen || Date.now() - saved.at < REMEMBER_MS ? saved.show : null
  } catch {
    return null
  }
}

export function saveTemple(show: boolean, chosen: boolean) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ show, chosen, at: Date.now() } satisfies Saved))
  } catch {
    // Private browsing can refuse storage. The device is simply timed again next time.
  }
}

/** Slower than this with no temple at all, in milliseconds a frame, and there is no room for one. */
const TOO_SLOW_ALONE = 37
/** With the temple, frames may take this long, about 40 a second, before anyone minds. */
const FAST_ENOUGH = 25
/** Past that, the temple is to blame only if frames got this many times longer when it came. */
const BLAME = 1.3

/** A gap this long, in milliseconds, is a page that was in the background. Several in a row are not. */
const GAP_MS = 1000
const HOPELESS_FRAMES = 3

const SETTLE_FRAMES = 25
const WINDOW_FRAMES = 45
/** On a very slow device that many frames would take ages, so a window also ends after this long. */
const WINDOW_MS = 2500
/** How many good windows in a row settle it. */
const GOOD_WINDOWS = 3

/** The average frame, leaving out the slowest tenth: one hiccup is not a slow device. */
function typical(frames: number[]) {
  const kept = [...frames].sort((a, b) => a - b).slice(0, Math.max(1, Math.floor(frames.length * 0.9)))
  return kept.reduce((sum, ms) => sum + ms, 0) / kept.length
}

/**
 * Times the sky without the temple, then with it. Comparing the two matters: a phone saving its
 * battery draws 30 frames a second whatever is on screen, and hiding the temple would not help it.
 *
 * Give it the length of every frame. It answers "show" when the temple should be brought in, then
 * "keep" or "hide" once that has been judged, and null the rest of the time.
 */
export function createTrial() {
  let alone: number | null = null
  let settling = SETTLE_FRAMES
  let settledMs = 0
  let good = 0
  let frames: number[] = []
  let spent = 0
  let gaps = 0

  return (ms: number): 'show' | 'keep' | 'hide' | null => {
    gaps = ms > GAP_MS ? gaps + 1 : 0
    if (gaps > 0) return gaps >= HOPELESS_FRAMES ? 'hide' : null
    if (settling > 0) {
      // The first frames are spent drawing words and preparing the graphics card.
      settling -= 1
      settledMs += ms
      if (settledMs > WINDOW_MS) settling = 0
      return null
    }
    frames.push(ms)
    spent += ms
    if (frames.length < WINDOW_FRAMES && spent < WINDOW_MS) return null
    const pace = typical(frames)
    frames = []
    spent = 0

    if (alone === null) {
      if (pace > TOO_SLOW_ALONE) return 'hide'
      alone = pace
      settling = SETTLE_FRAMES
      settledMs = 0
      return 'show'
    }
    if (pace > FAST_ENOUGH && pace > alone * BLAME) return 'hide'
    good += 1
    return good >= GOOD_WINDOWS ? 'keep' : null
  }
}
