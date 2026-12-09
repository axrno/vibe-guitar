#!/usr/bin/env python3
"""Render the original Circuit Breaker demo with the bundled guitar samples."""

import argparse
import json
import math
from pathlib import Path
import random
import subprocess
import sys
import wave
from array import array


PUBLIC = Path(__file__).resolve().parents[1] / 'public'
DEMO = PUBLIC / 'demo'
GUITAR = PUBLIC / 'guitar'
RATE = 32000
BPM = 112
BEAT = 60 / BPM
BARS = 8
FRAMES = round(BARS * 4 * BEAT * RATE)
SAMPLE_PITCHES = (36, 40, 45, 48, 52, 55, 59, 64, 67, 72, 77, 82, 85)
KEYMAP = {'a': 40, 's': 43, 'd': 45, 'f': 47, 'g': 50, 'h': 52}
TAU = math.tau

# Each entry gives the beat within a bar, pitch, hold in beats, and muted strokes.
PHRASES = (
    ((0, 40, .3, (.4,)), (.75, 40, .21, ()), (1.25, 43, .48, ()),
     (2, 45, .7, ()), (3.25, 47, .28, (.325,))),
    ((0, 50, .48, ()), (.75, 47, .3, (.43,)), (1.5, 45, .3, ()),
     (2.25, 43, .29, (.42,)), (3, 40, .82, ())),
    ((0, 40, .24, (.36,)), (.75, 43, .28, ()), (1.5, 45, .29, ()),
     (2, 47, .58, ()), (3, 50, .25, (.36,)), (3.75, 47, .20, ())),
    ((.5, 45, .28, (.4,)), (1.25, 43, .28, ()), (2, 40, 1.66, ())),
    ((0, 40, .27, (.43,)), (.75, 40, .21, ()), (1.25, 43, .3, ()),
     (2, 45, .3, (.47,)), (3, 47, .29, ()), (3.5, 50, .3, ())),
    ((0, 52, .75, ()), (1.25, 50, .28, (.43,)), (2, 47, .43, ()),
     (2.75, 45, .23, ()), (3.25, 43, .38, ())),
    ((0, 40, .24, (.38,)), (.75, 43, .27, ()), (1.5, 45, .24, (.35,)),
     (2.25, 47, .33, ()), (3, 50, .24, (.34,)), (3.75, 52, .21, ())),
    ((.5, 50, .25, (.40,)), (1.25, 47, .3, ()), (2, 40, 1.65, ()), (2, 47, 1.65, ())),
)


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', *map(str, args)], check=True)


def read_mono(path):
    with wave.open(str(path), 'rb') as source:
        if (source.getnchannels(), source.getsampwidth(), source.getframerate()) != (1, 2, RATE):
            raise ValueError(f'{path} is not mono 16-bit PCM at {RATE} Hz')
        pcm = array('h')
        pcm.frombytes(source.readframes(source.getnframes()))
    if sys.byteorder != 'little':
        pcm.byteswap()
    return [sample / 32768 for sample in pcm]


def write_wave(path, channels):
    pcm = array('h', (round(max(-1, min(1, sample)) * 32767)
                      for frame in zip(*channels) for sample in frame))
    if sys.byteorder != 'little':
        pcm.byteswap()
    with wave.open(str(path), 'wb') as target:
        target.setparams((len(channels), 2, RATE, 0, 'NONE', 'not compressed'))
        target.writeframes(pcm.tobytes())


def prepare_samples(directory):
    for pitch in SAMPLE_PITCHES:
        ffmpeg('-i', directory / f'{pitch}.wav', '-ac', 1, '-ar', RATE, '-af',
               'highpass=f=35,silenceremove=start_periods=1:start_duration=0.001:start_threshold=-45dB:'
               'start_silence=0.003,afade=t=out:st=3.28:d=0.12', '-t', 3.4, '-c:a', 'pcm_s16le',
               GUITAR / f'{pitch}.wav')


def beat_time(beat):
    return round(beat * BEAT, 6)


def chart_notes():
    notes = []
    for bar, phrase in enumerate(PHRASES):
        for offset, pitch, hold, assists in phrase:
            start = bar * 4 + offset
            note = {'id': f'n{len(notes) + 1}', 'pitch': pitch,
                    'start': beat_time(start), 'end': beat_time(start + hold)}
            if assists:
                note['assists'] = [beat_time(beat) for beat in assists]
            notes.append(note)
    return notes


def guitar_voice(samples, pitch, duration, *, bass=False):
    nearest = min(samples, key=lambda root: abs(root - (pitch + 12 if bass else pitch)))
    step = 2 ** ((pitch - nearest) / 12)
    source = samples[nearest]
    frequency = 440 * 2 ** ((pitch - 69) / 12)
    low = 0.0
    high = 0.0
    hold = round(duration * RATE)
    release = round((.026 if bass else .04) * RATE)
    attack = round(.003 * RATE)
    for i in range(min(hold + release, int((len(source) - 1) / step))):
        position = i * step
        at = int(position)
        sample = source[at] + (source[at + 1] - source[at]) * (position - at)
        envelope = min(1, i / attack, (hold + release - i) / release)
        if bass:
            low += .045 * (sample - low)
            tone = math.tanh(low * 2.2) * .62 + math.sin(TAU * frequency * i / RATE) * .13
            yield tone * envelope * (.63 + .37 * math.exp(-i / (RATE * .18)))
        else:
            high += .023 * (sample - high)
            flat = sample - high * .18
            driven = math.tanh(flat * 3.1)
            low += .36 * (driven - low)
            yield (low * .77 + driven * .23) * envelope


def kick():
    phase = 0.0
    for frame in range(round(.27 * RATE)):
        t = frame / RATE
        phase += TAU * (48 + 101 * math.exp(-t * 58)) / RATE
        thump = math.sin(phase) * math.exp(-t * 24)
        click = math.sin(TAU * 1520 * t) * math.exp(-t * 335)
        yield min(t * 1200, 1) * (thump * .90 + click * .12)


def snare(seed):
    randomizer = random.Random(seed)
    low = 0.0
    mid = 0.0
    for frame in range(round(.24 * RATE)):
        t = frame / RATE
        noise = randomizer.uniform(-1, 1)
        low += .09 * (noise - low)
        mid += .58 * ((noise - low) - mid)
        body = math.sin(TAU * 178 * t) + .48 * math.sin(TAU * 287 * t)
        buzz = mid * math.exp(-t * 27) * (.81 + .19 * math.cos(TAU * 39 * t))
        yield min(t * 1500, 1) * (buzz * .88 + body * math.exp(-t * 45) * .28)


def hat(seed, opened=False):
    randomizer = random.Random(seed)
    low = 0.0
    for frame in range(round((.28 if opened else .078) * RATE)):
        t = frame / RATE
        noise = randomizer.uniform(-1, 1)
        low += .32 * (noise - low)
        metal = sum(math.sin(TAU * frequency * t) for frequency in (3991, 5693, 7681))
        yield min(t * 2200, 1) * ((noise - low) * .69 + metal * .09) * math.exp(-t * (21 if opened else 78))


def muted_stroke(electric):
    randomizer = random.Random(84)
    low = 0.0
    for frame in range(round(.10 * RATE)):
        t = frame / RATE
        noise = randomizer.uniform(-1, 1)
        low += .22 * (noise - low)
        string = electric[frame] * math.exp(-t * 78)
        yield min(t * 1250, 1) * (string * .39 + low * .66 * math.exp(-t * 54))


def stereo_buffer():
    return [array('f', [0.0]) * FRAMES for _ in range(2)]


def add_track(target, signal, start, volume, pan=0):
    index = round(start * RATE)
    left = volume * math.sqrt((1 - pan) / 2)
    right = volume * math.sqrt((1 + pan) / 2)
    for sample in signal:
        if index >= FRAMES:
            break
        target[0][index] += sample * left
        target[1][index] += sample * right
        index += 1


def render_backing(samples):
    backing = stereo_buffer()
    kick_samples = list(kick())
    roots = (28, 28, 31, 26, 28, 24, 31, 28)
    for bar, root in enumerate(roots):
        offset = bar * 4
        for i, beat in enumerate((0, 1.5, 2, 2.7, 3.5) if bar % 2 == 0 else (0, .75, 2.25, 3.47)):
            add_track(backing, kick_samples, (offset + beat) * BEAT, .51 if i == 0 else .38)
        for beat in (1.012, 3.01):
            add_track(backing, snare(bar * 10 + int(beat)), (offset + beat) * BEAT, .46, -.08)
        for i in range(8):
            beat = i * .5 + (.035 if i % 2 else 0)
            add_track(backing, hat(bar * 8 + i, opened=(i == 7 and bar % 2 == 1)),
                      (offset + beat) * BEAT, .13 if i % 2 else .09, .36)
        for beat, transpose, hold in ((0, 0, .68), (.75, 0, .20), (1.25, 7, .24), (2, 0, .57),
                                     (2.75, 12, .25), (3.25, 7, .38)):
            if bar == BARS - 1 and beat >= 2:
                if beat == 2:
                    add_track(backing, guitar_voice(samples, root, BEAT * 1.6, bass=True),
                              (offset + beat) * BEAT, .52)
                continue
            add_track(backing, guitar_voice(samples, root + transpose, BEAT * hold, bass=True),
                      (offset + beat) * BEAT, .47)
    return backing


def render_mix(backing, samples, mute, notes):
    lead = stereo_buffer()
    for note in notes:
        add_track(lead, guitar_voice(samples, note['pitch'], note['end'] - note['start']),
                  note['start'], .42, -.12)
        for offset in note.get('assists', []):
            add_track(lead, mute, note['start'] + offset, .25, -.1)
    for channel in range(2):
        for frame in range(FRAMES):
            # Use the same backing level in Listen and Play.
            backing[channel][frame] *= 1.08
            lead[channel][frame] = lead[channel][frame] * .78 + backing[channel][frame]
    return lead


def render_half_speed():
    # Stretch both stereo tracks together, so mute and listen can share a playhead.
    count = FRAMES * 2
    graph = ('[0:a][1:a]join=inputs=2:channel_layout=quad:map=0.0-FL|0.1-FR|1.0-BL|1.1-BR,'
             f'atempo=0.5,apad=whole_len={count},atrim=end_sample={count},asplit=2[full][base];'
             '[full]pan=stereo|c0=c0|c1=c1[mix];[base]pan=stereo|c0=c2|c1=c3[backing]')
    ffmpeg('-i', DEMO / 'mix.wav', '-i', DEMO / 'backing.wav', '-filter_complex', graph,
           '-map', '[mix]', '-c:a', 'pcm_s16le', DEMO / 'mix-half.wav',
           '-map', '[backing]', '-c:a', 'pcm_s16le', DEMO / 'backing-half.wav')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-wavs', type=Path, help='Optional folder of original FreePats WAVs by MIDI number')
    args = parser.parse_args()
    DEMO.mkdir(parents=True, exist_ok=True)
    GUITAR.mkdir(parents=True, exist_ok=True)
    if args.source_wavs:
        prepare_samples(args.source_wavs)
    samples = {pitch: read_mono(GUITAR / f'{pitch}.wav') for pitch in SAMPLE_PITCHES}
    mute = list(muted_stroke(samples[40]))
    write_wave(GUITAR / 'mute.wav', [mute])
    (GUITAR / 'samples.json').write_text(json.dumps({
        'samples': [{'pitch': pitch, 'file': f'{pitch}.wav'} for pitch in samples], 'mute': 'mute.wav',
    }, indent=2) + '\n')
    notes = chart_notes()
    backing = render_backing(samples)
    mix = render_mix(backing, samples, mute, notes)
    write_wave(DEMO / 'mix.wav', mix)
    write_wave(DEMO / 'backing.wav', backing)
    render_half_speed()
    (DEMO / 'song.json').write_text(json.dumps({
        'version': 1, 'title': 'Circuit Breaker', 'artist': 'Original demo', 'section': 'Main riff',
        'bpm': BPM, 'duration': FRAMES / RATE, 'keymap': KEYMAP, 'notes': notes,
        'audio': {'1': {'mix': 'mix.wav', 'backing': 'backing.wav'},
                  '0.5': {'mix': 'mix-half.wav', 'backing': 'backing-half.wav'}},
    }, indent=2) + '\n')


if __name__ == '__main__':
    main()
