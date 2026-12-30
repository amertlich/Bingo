"""
Makes src/components/hallelujah.mp3, the choir heard with the sunburst.

It sings the one word, to the opening notes of Handel's "Hallelujah" chorus (1741, so long out of
copyright), simply arranged for four parts. No recording is involved: every singer is built here from
sine waves shaped like a voice. To change it, edit the notes below and run:

    pip install numpy lameenc
    python choir/make-choir.py
"""
from pathlib import Path

import lameenc
import numpy as np

RATE = 44100
EIGHTH = 60 / 80 / 2
#: As long as the sunburst, which starts at the same moment.
LENGTH = 6.6
#: The first beat, as the first letter turns to gold.
LEAD = 1.0
rng = np.random.default_rng(1741)

# Each syllable: when it starts and how long it lasts in eighth notes, then soprano, alto, tenor and
# bass as MIDI notes. A pair splits that part in two.
WORD = [
    (0, 3, "ha", 74, 66, 57, 50), (3, 1, "le", 69, 66, 62, 50),
    (4, 1, "lu", 71, 67, 62, (43, 55)), (5, 6.2, "ja", (69, 74), 66, 62, (38, 50)),
]

# Mouth shapes: the first five resonances in Hz, and how loud the voice is through them.
SHAPES = {
    "a": ((760, 1180, 2700, 3300, 4300), 1.0), "e": ((560, 1750, 2550, 3300, 4300), 0.95),
    "u": ((350, 800, 2400, 3200, 4200), 0.9), "i": ((310, 2150, 2900, 3400, 4300), 0.7),
    "l": ((350, 1150, 2800, 3300, 4300), 0.38), "h": ((760, 1180, 2700, 3300, 4300), 0.0),
}
#: What the mouth passes through on the way in to each vowel, with seconds spent on each.
SYLLABLES = {"ha": ([("h", 0.07)], "a"), "le": ([("l", 0.055)], "e"), "lu": ([("l", 0.06)], "u"), "ja": ([("i", 0.075)], "a")}
WIDTHS = np.array([90, 110, 150, 200, 260.0])
LEVELS = np.array([1.0, 0.65, 0.42, 0.34, 0.16])
#: Resonances sit higher in smaller voices: soprano, alto, tenor, bass.
SIZE = (1.14, 1.08, 1.0, 0.94)
SINGERS = 7
#: The voice's shape is worked out this many times a second and drawn smoothly between.
STEPS = 400

times = np.arange(int(LENGTH * RATE)) / RATE
coarse = np.arange(int(LENGTH * STEPS) + 1) / STEPS


def smooth(values, seconds):
    window = np.hanning(max(3, int(seconds * STEPS) | 1))
    window /= window.sum()
    half = len(window) // 2
    padded = np.pad(values, ((half, half),) + ((0, 0),) * (values.ndim - 1), mode="edge")
    if values.ndim == 1:
        return np.convolve(padded, window, "valid")
    return np.stack([np.convolve(c, window, "valid") for c in padded.T], 1)


def sing(part, singer):
    """One singer's whole line, a little early or late and a little sharp or flat like anyone's."""
    pitch = np.full(len(coarse), 60.0)
    loud = np.zeros(len(coarse))
    breath = np.zeros(len(coarse))
    mouth = np.tile(np.array(SHAPES["a"][0], float), (len(coarse), 1))
    late = rng.normal(0, 0.012)
    for start, long, word, *notes in WORD:
        note = notes[part]
        if isinstance(note, tuple):
            note = note[singer % 2]
        on = LEAD + start * EIGHTH + late + rng.normal(0, 0.006)
        off = on + long * EIGHTH
        before, vowel = SYLLABLES[word]
        at = on - sum(seconds for _, seconds in before)
        pitch[coarse >= at] = note
        for sound, seconds in [*before, (vowel, off - on)]:
            span = (coarse >= at) & (coarse < at + seconds)
            shape, level = SHAPES[sound]
            mouth[coarse >= at] = shape
            loud[span] = level
            if sound == "h":
                breath[span] = 1
            at += seconds
        # The held notes swell a little and then ease.
        if long >= 3:
            span = (coarse >= on) & (coarse < off)
            through_note = (coarse[span] - on) / (off - on)
            loud[span] *= 0.9 + 0.25 * np.sin(np.pi * np.sqrt(through_note)) - 0.15 * through_note
    pitch, loud = smooth(pitch, 0.05), smooth(loud, 0.055)
    mouth, breath = smooth(mouth, 0.06), smooth(breath, 0.05)

    wander = smooth(rng.normal(0, 1, len(coarse)), 0.4) * 0.35
    vibrato = 0.22 * np.sin(2 * np.pi * rng.uniform(5.0, 5.9) * coarse + rng.uniform(0, 6.28) + wander * 2)
    hz = 440 * 2 ** ((pitch - 69 + rng.normal(0, 0.05) + wander * 0.25 + vibrato) / 12)
    size = SIZE[part] * rng.normal(1, 0.03)

    fine_hz = np.interp(times, coarse, hz)
    phase = 2 * np.pi * np.cumsum(fine_hz) / RATE
    voice = np.zeros(len(times))

    def through(f):
        gain = LEVELS / (1 + ((f[:, None] - mouth * size) / (WIDTHS * 1.1)) ** 2)
        return gain.sum(1) + 0.012

    for k in range(1, int(7500 / hz.min()) + 1):
        f = hz * k
        # A singer's own tone falls away with height; the mouth then shapes it.
        gain = through(f) * loud * k ** -0.75 / (1 + (f / 5200) ** 4)
        voice += np.interp(times, coarse, gain) * np.sin(k * phase + rng.uniform(0, 6.28))

    air = np.fft.irfft(np.fft.rfft(rng.normal(0, 1, len(times))) * bump(1500, 1500), len(times))
    return voice + air / air.std() * np.interp(times, coarse, breath * 0.16 + loud * 0.012)


def bump(center, width):
    f = np.fft.rfftfreq(len(times), 1 / RATE)
    return np.exp(-(((f - center) / width) ** 2))


def hall(sound, seconds=2.1):
    """The ring of a big room, different in each ear."""
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    tail = rng.normal(0, 1, n) * np.exp(-6.9 * t / seconds) * np.clip(t / 0.02, 0, 1)
    size = len(sound) + n
    f = np.fft.rfftfreq(size, 1 / RATE)
    wet = np.fft.irfft(np.fft.rfft(sound, size) * np.fft.rfft(tail, size) / (1 + (f / 3800) ** 2), size)
    return wet[: len(sound)]


def main():
    left, right = np.zeros(len(times)), np.zeros(len(times))
    for part, (place, level) in enumerate([(-0.45, 0.85), (0.4, 0.95), (-0.15, 1.0), (0.2, 1.15)]):
        for singer in range(SINGERS):
            voice = sing(part, singer) * level
            pan = (np.clip(place + rng.uniform(-0.3, 0.3), -1, 1) + 1) * np.pi / 4
            left += voice * np.cos(pan)
            right += voice * np.sin(pan)
    level = left.std()
    mix = np.stack([ear + 0.42 * (wet := hall(left * 0.6 + right * 0.6)) * level / wet.std() for ear in (left, right)], 1)
    mix *= np.clip((LENGTH - times) / 1.0, 0, 1)[:, None] ** 1.5
    mix = np.tanh(mix / np.abs(mix).max() * 1.5) / np.tanh(1.5) * 0.85

    encoder = lameenc.Encoder()
    encoder.set_bit_rate(112)
    encoder.set_in_sample_rate(RATE)
    encoder.set_channels(2)
    encoder.set_quality(2)
    encoder.silence()
    data = encoder.encode((mix * 32767).astype("<i2").tobytes()) + encoder.flush()
    out = Path(__file__).parent.parent / "src" / "components" / "hallelujah.mp3"
    out.write_bytes(data)
    print(f"{out.name}: {len(data) // 1024} KB")
    return mix


if __name__ == "__main__":
    main()
