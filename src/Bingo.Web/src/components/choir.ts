import song from './hallelujah.mp3'

/**
 * The choir that sings "Hallelujah" with the sunburst: the opening of Handel's chorus. The recording is
 * "Hallelujah" by Magixmusic, in the public domain (CC0): https://creazilla.com/media/audio/15407207/hallelujah
 *
 * It plays through Web Audio, which a phone's silent switch also silences, as people would expect of
 * a phone in church.
 */

let file: Promise<ArrayBuffer> | null = null

/** Fetches the song ahead of time, so it can begin with the light. */
export function fetchChoir() {
  file ??= fetch(song).then((response) => {
    if (!response.ok) throw new Error(`The song answered ${response.status}`)
    return response.arrayBuffer()
  })
  // A failure is forgotten, so the next tap tries again. Without the song the light plays in silence.
  file.catch(() => {
    file = null
  })
  return file
}

/**
 * Starts the song after "wait" seconds, and returns a way to stop it. Call it straight from a tap, or
 * browsers keep it silent.
 */
export function playChoir(wait: number): () => void {
  if (!('AudioContext' in window)) return () => {}
  const began = performance.now()
  const audio = new AudioContext()
  const volume = audio.createGain()
  volume.gain.value = 0.8
  volume.connect(audio.destination)
  let stopped = false

  const start = async () => {
    // Decoding empties the buffer it is given, so it gets a copy.
    const [bytes] = await Promise.all([fetchChoir(), audio.resume()])
    const sound = await audio.decodeAudioData(bytes.slice(0))
    if (stopped) return
    const source = audio.createBufferSource()
    source.buffer = sound
    source.connect(volume)
    // If it took a moment to arrive, it joins in where it would have got to.
    const late = (performance.now() - began) / 1000 - wait
    source.start(audio.currentTime + Math.max(0, -late), Math.max(0, late))
  }
  start().catch(() => undefined)

  return () => {
    if (stopped) return
    stopped = true
    // A quick fade, because cutting a sound off clicks.
    volume.gain.setTargetAtTime(0, audio.currentTime, 0.03)
    setTimeout(() => void audio.close().catch(() => undefined), 200)
  }
}
