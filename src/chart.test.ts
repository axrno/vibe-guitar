import { describe, expect, it } from 'vitest'
import { Attempt, parseSong, songPosition, visibleCues } from './chart'

const testNotes = [
  { id: 'first', pitch: 40, start: 0.2, end: 0.35 },
  { id: 'second', pitch: 40, start: 0.5, end: 1.1 },
  { id: 'high', pitch: 47, start: 1.3, end: 1.6 },
]

describe('attempt review', () => {
  it('assigns each press to at most one cue and reports a skipped repeated pitch', () => {
    const attempt = new Attempt(testNotes, { start: 0, end: 2 }, 1)
    expect(attempt.press('a', 40, 0.48)?.id).toBe('second')
    expect(attempt.press('a', 40, 0.49)).toBeUndefined()
    attempt.release('a', 1.08)
    expect(attempt.finish(2).map(({ status }) => status)).toEqual(['Missed', 'Hit', 'Missed'])
  })

  it('distinguishes short and long holds and ignores notes past the stop point', () => {
    const attempt = new Attempt(testNotes, { start: 0, end: 2 }, 1)
    attempt.press('a', 40, 0.2)
    attempt.release('a', 0.53)
    attempt.press('a', 40, 0.54)
    attempt.release('a', 0.77)
    expect(attempt.finish(1.15).map(({ status }) => status)).toEqual(['Held too long', 'Released early'])
  })

  it('does not mark an incomplete hold as a miss when play stops', () => {
    const attempt = new Attempt(testNotes, { start: 0, end: 2 }, 1)
    attempt.press('a', 40, 0.5)
    expect(attempt.finish(0.75).map(({ status }) => status)).toEqual(['Missed'])
  })

  it('scores holds in song time at half speed', () => {
    const attempt = new Attempt(testNotes, { start: 0.4, end: 1.2 }, 0.5)
    attempt.press('a', 40, 0.51)
    attempt.release('a', 1.09)
    expect(attempt.finish(1.2).map(({ status }) => status)).toEqual(['Hit'])
  })

  it('offers the upcoming pass’s first note for a press slightly before the boundary', () => {
    const nextPass = new Attempt(testNotes, { start: 0.2, end: 2 }, 1)
    expect(nextPass.nearest(40, 0.16)?.id).toBe('first')
    expect(nextPass.nearest(40, 0.16)?.id).toBe('first')
    nextPass.press('a', 40, 0.16)
    nextPass.release('a', 0.31)
    expect(nextPass.finish(0.37)[0]?.status).toBe('Hit')
  })
})

describe('transport time', () => {
  it('wraps based on the absolute audio clock even if a frame skips multiple loops', () => {
    expect(songPosition(22, 10, 0.5, { start: 2, end: 4 }, true)).toEqual({ time: 2, pass: 3, done: false })
    expect(songPosition(14, 10, 0.5, { start: 2, end: 4 }, false)).toEqual({ time: 4, pass: 0, done: true })
  })

  it('shows the next pass before a phrase loop wraps and omits cues outside the phrase', () => {
    const range = { start: 0.4, end: 1.2 }
    const cues = visibleCues(testNotes, 1.1, 0.6, range, true)
    expect(cues.map(({ cue }) => cue.id)).toEqual(['second', 'second'])
    expect(cues[0].offset).toBe(0)
    expect(cues[1].offset).toBeCloseTo(0.8)
  })
})

describe('prepared songs', () => {
  const demo = {
    version: 1, title: 'Example', artist: 'Test', section: 'Riff', bpm: 120, duration: 2,
    keymap: { a: 40, s: 47 }, notes: testNotes,
    audio: { '1': { mix: 'mix.wav', backing: 'backing.wav' } },
  }

  it('accepts a valid chart and returns notes in chronological order', () => {
    expect(parseSong({ ...demo, notes: [...testNotes].reverse() }).notes).toEqual(testNotes)
  })

  it('rejects unmapped pitches, duplicate cue IDs, and relative file traversal', () => {
    expect(() => parseSong({ ...demo, keymap: { a: 40 } })).toThrow(/pitch/i)
    expect(() => parseSong({ ...demo, notes: [...testNotes, ...testNotes] })).toThrow(/cue/i)
    expect(() => parseSong({ ...demo, audio: { '1': { mix: '../mix.wav', backing: 'backing.wav' } } })).toThrow(/audio/i)
  })

  it('accepts a song rig preset and rejects values outside the player controls', () => {
    const rig = { preset: 'Clean', drive: 0.42, guitar: 0.8, outputDb: 10 }
    expect(parseSong({ ...demo, rig }).rig).toEqual(rig)
    expect(() => parseSong({ ...demo, rig: { ...rig, drive: 1.1 } })).toThrow(/rig/i)
    expect(() => parseSong({ ...demo, rig: { ...rig, preset: 'Unknown' } })).toThrow(/rig/i)
    expect(() => parseSong({ ...demo, rig: { ...rig, outputDb: 13 } })).toThrow(/rig/i)
  })
})
