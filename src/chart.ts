export type Cue = {
  id: string
  pitch: number
  start: number
  end: number
  assists?: number[]
}

export type Range = { start: number; end: number }
export type Speed = 1 | 0.5
export type TrackPair = { mix: string; backing: string }
export const AMP_PRESETS = ['Clean', 'Crunch', 'Heavy'] as const
export type Preset = typeof AMP_PRESETS[number]
type Rig = { preset: Preset; drive: number; guitar: number; outputDb?: number }
export type Song = {
  version: 1
  title: string
  artist: string
  section: string
  bpm: number
  duration: number
  keymap: Record<string, number>
  notes: Cue[]
  audio: { '1': TrackPair; '0.5'?: TrackPair }
  rig?: Rig
}

export type Result = { cue: Cue; status: 'Hit' | 'Missed' | 'Released early' | 'Held too long' }

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function number(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function level(value: unknown): boolean {
  return number(value) && value >= 0 && value <= 1
}

function label(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

function audioFile(value: unknown): boolean {
  return typeof value === 'string' && /^[\w.-]+\.wav$/i.test(value)
}

export function parseSong(value: unknown): Song {
  if (!object(value) || value.version !== 1 || !label(value.title) || !label(value.artist) ||
      !label(value.section) || !number(value.bpm) || value.bpm <= 0 ||
      !number(value.duration) || value.duration <= 0) {
    throw new Error('The song manifest needs a title, artist, section, BPM, and duration.')
  }
  if (!object(value.keymap) || !Object.keys(value.keymap).length) throw new Error('The song needs a keyboard map.')
  const pitches = new Set<number>()
  for (const [key, pitch] of Object.entries(value.keymap)) {
    if (!/^[a-z]$/.test(key) || !number(pitch) || !Number.isInteger(pitch) ||
        pitch < 0 || pitch > 127 || pitches.has(pitch)) {
      throw new Error('Map each pitch to a unique letter key.')
    }
    pitches.add(pitch)
  }
  if (!Array.isArray(value.notes) || !value.notes.length) throw new Error('The song needs at least one cue.')
  const ids = new Set<string>()
  for (const cue of value.notes as unknown[]) {
    if (!object(cue) || !label(cue.id) || ids.has(cue.id) ||
        !number(cue.start) || !number(cue.end) || cue.start < 0 || cue.end <= cue.start || cue.end > value.duration) {
      throw new Error('Cue IDs and times must be valid and unique within the song section.')
    }
    if (!number(cue.pitch) || !pitches.has(cue.pitch)) throw new Error('Every cue pitch needs a mapped key.')
    const duration = value.duration
    if (cue.assists !== undefined && (!Array.isArray(cue.assists) ||
        !cue.assists.every((offset: unknown) => number(offset) && offset >= 0 && offset < duration))) {
      throw new Error('Assisted sounds need valid, nonnegative timing offsets.')
    }
    ids.add(cue.id)
  }
  if (!object(value.audio) || !object(value.audio['1'])) throw new Error('The song needs mix and backing WAVs.')
  for (const pair of Object.values(value.audio)) {
    if (!object(pair) || !audioFile(pair.mix) || !audioFile(pair.backing)) {
      throw new Error('Audio files must be WAVs in the same folder as song.json.')
    }
  }
  const rig = value.rig
  if (rig !== undefined && (!object(rig) || !AMP_PRESETS.some(preset => preset === rig.preset) ||
      !level(rig.drive) || !level(rig.guitar) ||
      (rig.outputDb !== undefined && (!number(rig.outputDb) || Math.abs(rig.outputDb) > 12)))) {
    throw new Error('The song rig needs valid preset, level, and output settings.')
  }
  const song = value as Song
  return { ...song, notes: [...song.notes].sort((a, b) => a.start - b.start) }
}

export function songPosition(clock: number, origin: number, speed: Speed, range: Range, loop: boolean) {
  const elapsed = (clock - origin) * speed
  const length = range.end - range.start
  if (elapsed < 0) return { time: range.start + elapsed, pass: 0, done: false }
  if (!loop) return { time: Math.min(range.start + elapsed, range.end), pass: 0, done: elapsed >= length }
  const pass = Math.floor(elapsed / length)
  return { time: range.start + elapsed - pass * length, pass, done: false }
}

export function visibleCues(notes: Cue[], position: number, ahead: number, range: Range, loop: boolean) {
  const visible: { cue: Cue; offset: number }[] = []
  const span = range.end - range.start
  const offsets = loop && position + ahead >= range.end ? [0, span] : [0]
  for (const offset of offsets) {
    for (const cue of notes) {
      if (cue.start >= range.end || cue.start + offset > position + ahead) break
      if (cue.start >= range.start && Math.min(cue.end, range.end) + offset >= position - 0.2) {
        visible.push({ cue, offset })
      }
    }
  }
  return visible
}

export class Attempt {
  private readonly notes: Cue[]
  private readonly window: number
  private readonly holdTolerance: number
  private readonly played = new Map<string, { cue: Cue; start: number; end?: number }>()
  private readonly held = new Map<string, string>()

  constructor(notes: Cue[], private readonly range: Range, speed: Speed) {
    this.notes = notes.filter(cue => cue.start >= range.start && cue.start < range.end)
    this.window = 0.145 * speed
    this.holdTolerance = 0.09 * speed
  }

  nearest(pitch: number, time: number) {
    let match: Cue | undefined
    let best = this.window
    for (const cue of this.notes) {
      if (cue.start > time + this.window) break
      const error = Math.abs(cue.start - time)
      if (cue.pitch === pitch && !this.played.has(cue.id) && error <= best) {
        match = cue
        best = error
      }
    }
    return match
  }

  press(key: string, pitch: number, time: number) {
    if (this.held.has(key)) return
    const match = this.nearest(pitch, time)
    if (match) {
      this.played.set(match.id, { cue: match, start: time })
      this.held.set(key, match.id)
    }
    return match
  }

  release(key: string, time: number) {
    const id = this.held.get(key)
    const press = id === undefined ? undefined : this.played.get(id)
    if (press) press.end = Math.max(press.start, time)
    this.held.delete(key)
  }

  finish(time: number): Result[] {
    const results: Result[] = []
    for (const cue of this.notes) {
      const press = this.played.get(cue.id)
      if (!press) {
        if (time >= Math.min(cue.start + this.window, this.range.end)) results.push({ cue, status: 'Missed' })
        continue
      }
      const expected = Math.min(cue.end, this.range.end) - cue.start
      if (press.end === undefined && time < this.range.end && time - press.start < expected + this.holdTolerance) continue
      const actual = (press.end ?? time) - press.start
      const delta = actual - expected
      const status = delta < -this.holdTolerance ? 'Released early' :
        delta > this.holdTolerance ? 'Held too long' : 'Hit'
      results.push({ cue, status })
    }
    return results
  }
}

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const pitchName = (pitch: number) => NOTE_NAMES[pitch % 12] + (Math.floor(pitch / 12) - 1)
export const clockLabel = (time: number) => {
  const whole = Math.max(0, Math.floor(time))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
