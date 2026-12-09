import type { Preset, Range, Song, Speed } from './chart'

export type Mode = 'Listen' | 'Play' | 'Practice'
type Voice = { source: AudioBufferSourceNode; gain: GainNode }
type Tracks = { mix: AudioBuffer; backing: AudioBuffer }
type SampleIndex = { samples: Array<{ pitch: number; file: string }>; mute: string }
export type LoadedSong = { song: Song; tracks: Map<Speed, Tracks> }
type ReadFile = (name: string) => Promise<ArrayBuffer>

export async function fetchAsset(path: string) {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`Could not load ${path}.`)
  return response
}

function smooth(param: AudioParam, value: number, now: number) {
  param.cancelScheduledValues(now)
  param.setTargetAtTime(value, now, 0.012)
}

const AMP = {
  Clean: { gain: 0.85, cabinet: 4700, level: 0.63 },
  Crunch: { gain: 3.1, cabinet: 3350, level: 0.38 },
  Heavy: { gain: 7.2, cabinet: 2550, level: 0.31 },
}

function makeCabinet(context: AudioContext) {
  const length = Math.round(context.sampleRate * 0.032)
  const impulse = context.createBuffer(1, length, context.sampleRate)
  const data = impulse.getChannelData(0)
  for (let i = 0; i < length; i++) {
    const t = i / context.sampleRate
    data[i] = (
      Math.sin(t * 2 * Math.PI * 190) * 0.35 +
      Math.sin(t * 2 * Math.PI * 870) * 0.31 +
      Math.sin(t * 2 * Math.PI * 2050) * 0.23
    ) * Math.exp(-t * 380) * (1 + Math.sin(t * 2 * Math.PI * 330))
  }
  data[0] = 0.65
  return impulse
}

export class GuitarAudio {
  readonly context = new AudioContext({ latencyHint: 'interactive' })
  private readonly master = this.context.createGain()
  private readonly guitar = this.context.createGain()
  private readonly original = this.context.createGain()
  private readonly backing = this.context.createGain()
  private readonly drive = this.context.createGain()
  private readonly cabinetFilter = this.context.createBiquadFilter()
  private readonly ampLevel = this.context.createGain()
  private readonly voices = new Map<string, Voice>()
  private readonly scheduled = new Set<AudioScheduledSourceNode>()
  private readonly muted = new Set<AudioBufferSourceNode>()
  private samples: Array<{ pitch: number; buffer: AudioBuffer }> = []
  private mute?: AudioBuffer

  constructor() {
    const highpass = this.context.createBiquadFilter()
    highpass.type = 'highpass'
    highpass.frequency.value = 75
    const shape = this.context.createWaveShaper()
    shape.curve = Float32Array.from({ length: 2048 }, (_, i) => Math.tanh(i / 1023.5 - 1))
    shape.oversample = '2x'
    this.cabinetFilter.type = 'lowpass'
    this.cabinetFilter.Q.value = 0.65
    const cabinet = this.context.createConvolver()
    cabinet.buffer = makeCabinet(this.context)
    const safety = this.context.createDynamicsCompressor()
    safety.threshold.value = -8
    safety.knee.value = 4
    safety.ratio.value = 6
    safety.attack.value = 0.003
    safety.release.value = 0.12
    this.guitar.connect(highpass).connect(this.drive).connect(shape).connect(this.cabinetFilter)
    this.cabinetFilter.connect(cabinet).connect(this.ampLevel).connect(this.master)
    this.original.connect(this.master)
    this.backing.connect(this.master)
    this.master.connect(safety).connect(this.context.destination)
    this.master.gain.value = 0.75
    this.guitar.gain.value = 0.85
    this.original.gain.value = 0
    this.backing.gain.value = 1
    this.tone('Crunch', 0.55, 0.85, 0.75)
  }

  async loadGuitar() {
    if (this.samples.length) return
    const index: SampleIndex = await (await fetchAsset('/guitar/samples.json')).json()
    const decode = async (file: string) => this.context.decodeAudioData(
      await (await fetchAsset(`/guitar/${file}`)).arrayBuffer(),
    )
    const [samples, mute] = await Promise.all([
      Promise.all(index.samples.map(async sample => ({ pitch: sample.pitch, buffer: await decode(sample.file) }))),
      decode(index.mute),
    ])
    if (!samples.length) throw new Error('No guitar samples were found.')
    this.samples = samples
    this.mute = mute
  }

  async loadSong(song: Song, read: ReadFile): Promise<LoadedSong> {
    const tracks = new Map<Speed, Tracks>()
    for (const speed of [1, 0.5] as const) {
      const files = speed === 1 ? song.audio['1'] : song.audio['0.5']
      if (!files) continue
      const [mix, backing] = await Promise.all([
        read(files.mix).then(data => this.context.decodeAudioData(data)),
        read(files.backing).then(data => this.context.decodeAudioData(data)),
      ])
      const expected = song.duration / speed
      if ([mix, backing].some(track => Math.abs(track.duration - expected) > 0.024)) {
        throw new Error('The mix and backing WAVs need to match the chart duration.')
      }
      tracks.set(speed, {
        mix: this.alignLength(mix, expected),
        backing: this.alignLength(backing, expected),
      })
    }
    return { song, tracks }
  }

  private alignLength(buffer: AudioBuffer, duration: number) {
    const frames = Math.ceil(duration * buffer.sampleRate)
    if (frames === buffer.length) return buffer
    const aligned = this.context.createBuffer(buffer.numberOfChannels, frames, buffer.sampleRate)
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      aligned.copyToChannel(buffer.getChannelData(channel).subarray(0, frames), channel)
    }
    return aligned
  }

  tone(preset: Preset, drive: number, guitar: number, master: number, outputDb = 0) {
    const now = this.context.currentTime
    const amp = AMP[preset]
    smooth(this.drive.gain, amp.gain * (0.45 + drive), now)
    smooth(this.cabinetFilter.frequency, amp.cabinet, now)
    smooth(this.ampLevel.gain, amp.level * 10 ** (outputDb / 20), now)
    smooth(this.guitar.gain, guitar, now)
    smooth(this.master.gain, master, now)
  }

  mode(mode: Mode) {
    const now = this.context.currentTime
    smooth(this.original.gain, mode === 'Listen' ? 1 : 0, now)
    smooth(this.backing.gain, mode === 'Listen' ? 0 : 1, now)
  }

  outputTime(timestamp = performance.now()) {
    const stamp = this.context.getOutputTimestamp()
    if (stamp.contextTime && stamp.performanceTime) {
      return stamp.contextTime + (timestamp - stamp.performanceTime) / 1000
    }
    return this.context.currentTime - this.context.baseLatency + (timestamp - performance.now()) / 1000
  }

  start(loaded: LoadedSong, mode: Mode, speed: Speed, range: Range, loop: boolean, count: number) {
    this.stop()
    this.mode(mode)
    const tracks = loaded.tracks.get(speed)
    if (!tracks) throw new Error('This section does not have audio at that speed.')
    const beat = 60 / (loaded.song.bpm * speed)
    const countStart = this.context.currentTime + 0.045
    const origin = countStart + count * beat
    for (let i = 0; i < count; i++) this.click(countStart + i * beat, i === 0)
    const from = range.start / speed
    const to = range.end / speed
    this.track(tracks.mix, this.original, origin, from, to, loop)
    this.track(tracks.backing, this.backing, origin, from, to, loop)
    return origin
  }

  private track(buffer: AudioBuffer, output: AudioNode, when: number, from: number, to: number, loop: boolean) {
    const source = this.context.createBufferSource()
    source.buffer = buffer
    source.connect(output)
    source.onended = () => {
      this.scheduled.delete(source)
      source.disconnect()
    }
    this.scheduled.add(source)
    source.loop = loop
    if (loop) {
      source.loopStart = from
      source.loopEnd = to
      source.start(when, from)
    } else {
      source.start(when, from, to - from)
    }
  }

  private click(time: number, first: boolean) {
    const oscillator = this.context.createOscillator()
    const gain = this.context.createGain()
    oscillator.frequency.value = first ? 1200 : 800
    gain.gain.setValueAtTime(0.12, time)
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.055)
    oscillator.connect(gain).connect(this.master)
    this.scheduled.add(oscillator)
    oscillator.onended = () => {
      this.scheduled.delete(oscillator)
      gain.disconnect()
    }
    oscillator.start(time)
    oscillator.stop(time + 0.07)
  }

  strike(key: string, pitch: number) {
    if (!this.samples.length || this.voices.has(key)) return
    const sample = this.samples.reduce((a, b) => Math.abs(a.pitch - pitch) <= Math.abs(b.pitch - pitch) ? a : b)
    const source = this.context.createBufferSource()
    const gain = this.context.createGain()
    const now = this.context.currentTime
    source.buffer = sample.buffer
    source.playbackRate.value = 2 ** ((pitch - sample.pitch) / 12)
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(0.95, now + 0.003)
    source.connect(gain).connect(this.guitar)
    const voice: Voice = { source, gain }
    this.voices.set(key, voice)
    source.onended = () => {
      if (this.voices.get(key) === voice) this.voices.delete(key)
      gain.disconnect()
    }
    source.start(now)
  }

  release(key: string) {
    const voice = this.voices.get(key)
    if (!voice) return
    const now = this.context.currentTime
    voice.gain.gain.cancelAndHoldAtTime(now)
    voice.gain.gain.linearRampToValueAtTime(0, now + 0.04)
    voice.source.stop(now + 0.045)
    this.voices.delete(key)
  }

  assist(offsets: number[], speed: Speed, available: number) {
    if (!this.mute) return
    for (const offset of offsets) {
      if (offset >= available) continue
      const hit = this.context.createBufferSource()
      const volume = this.context.createGain()
      volume.gain.value = 0.73
      hit.buffer = this.mute
      hit.connect(volume).connect(this.guitar)
      this.muted.add(hit)
      hit.onended = () => {
        this.muted.delete(hit)
        volume.disconnect()
      }
      const at = this.context.currentTime + offset / speed
      hit.start(at, 0, Math.min(this.mute.duration, (available - offset) / speed))
    }
  }

  releaseAll() {
    for (const key of this.voices.keys()) this.release(key)
    for (const hit of this.muted) hit.stop()
    this.muted.clear()
  }

  stop() {
    for (const source of this.scheduled) source.stop()
    this.scheduled.clear()
    this.releaseAll()
  }
}
