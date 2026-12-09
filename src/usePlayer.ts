import { useEffect, useRef, useState } from 'react'
import { fetchAsset, GuitarAudio } from './audio'
import type { LoadedSong, Mode } from './audio'
import { Attempt, parseSong, songPosition } from './chart'
import type { Preset, Range, Result, Song, Speed } from './chart'

type Run = {
  origin: number
  mode: Mode
  range: Range
  speed: Speed
  loop: boolean
  pass: number
  attempt: Attempt
  upcoming?: Attempt
  holds: Map<string, { attempt: Attempt; pass: number }>
}

export function usePlayer() {
  const [song, setSong] = useState<Song>()
  const [mode, setMode] = useState<Mode>('Play')
  const [assisted, setAssisted] = useState(false)
  const [preset, setPreset] = useState<Preset>('Crunch')
  const [drive, setDrive] = useState(0.55)
  const [guitar, setGuitar] = useState(0.85)
  const [master, setMaster] = useState(0.75)
  const [timingOffset, setTimingOffset] = useState(0)
  const [speed, setSpeed] = useState<Speed>(1)
  const [loop, setLoop] = useState(false)
  const [focus, setFocus] = useState<Range>()
  const [position, setPosition] = useState(0)
  const [countdown, setCountdown] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [results, setResults] = useState<Result[]>()
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set())
  const outputDb = song?.rig?.outputDb ?? 0
  const engine = useRef<GuitarAudio>()
  const instrument = useRef<Promise<void>>()
  const loaded = useRef<Promise<LoadedSong>>()
  const run = useRef<Run>()
  const pressed = useRef(new Set<string>())
  const frame = useRef(0)
  const operation = useRef(false)
  const offset = useRef(0)

  useEffect(() => {
    let mounted = true
    fetchAsset('/demo/song.json').then(response => response.json()).then(parseSong)
      .then(demo => { if (mounted) setSong(demo) })
      .catch(cause => { if (mounted) report(cause) })
    return () => {
      mounted = false
      cancelAnimationFrame(frame.current)
      if (engine.current) {
        engine.current.stop()
        void engine.current.context.close()
      }
    }
  }, [])

  useEffect(() => engine.current?.tone(preset, drive, guitar, master, outputDb), [preset, drive, guitar, master, outputDb])

  function report(cause: unknown) {
    setError(cause instanceof Error ? cause.message : 'Could not start the guitar.')
  }

  function clock(audio: GuitarAudio, timestamp?: number) {
    return audio.outputTime(timestamp) - offset.current / 1000
  }

  function calibrate(milliseconds: number) {
    offset.current = milliseconds
    setTimingOffset(milliseconds)
  }

  async function activate() {
    if (!engine.current) {
      engine.current = new GuitarAudio()
      engine.current.tone(preset, drive, guitar, master, outputDb)
    }
    const audio = engine.current
    await audio.context.resume()
    instrument.current ??= audio.loadGuitar().catch(cause => {
      instrument.current = undefined
      throw cause
    })
    await instrument.current
    return audio
  }

  function stop(time?: number) {
    const active = run.current
    const audio = engine.current
    if (active && audio) {
      const at = time ?? songPosition(clock(audio), active.origin, active.speed, active.range, active.loop).time
      if (active.mode !== 'Listen' && at >= active.range.start) {
        setResults(active.attempt.finish(at))
      }
      setPosition(Math.max(active.range.start, at))
    }
    audio?.stop()
    run.current = undefined
    cancelAnimationFrame(frame.current)
    if (pressed.current.size) {
      pressed.current.clear()
      setKeys(new Set())
    }
    setPlaying(false)
    setCountdown(0)
  }

  function advance(active: Run, pass: number, chart: Song) {
    if (active.pass >= pass) return
    if (active.mode !== 'Listen') setResults(active.attempt.finish(active.range.end))
    active.attempt = pass === active.pass + 1 && active.upcoming
      ? active.upcoming
      : new Attempt(chart.notes, active.range, active.speed)
    active.pass = pass
    active.upcoming = undefined
    for (const [key, hold] of active.holds) {
      if (hold.pass < pass) active.holds.delete(key)
    }
  }

  async function start(nextMode = mode, selection?: Range, repeat = loop, from?: number) {
    if (!song || operation.current) return
    if (run.current) stop()
    operation.current = true
    setBusy(true)
    setError('')
    try {
      const audio = await activate()
      loaded.current ??= audio.loadSong(song, async file => {
        return (await fetchAsset(`/demo/${file}`)).arrayBuffer()
      }).catch(cause => {
        loaded.current = undefined
        throw cause
      })
      const current = await loaded.current
      const selected = selection ?? focus ?? { start: 0, end: song.duration }
      const effectiveSpeed = nextMode === 'Practice' ? speed : 1
      const resumePoint = from ?? (repeat ? selected.start : position)
      const startPoint = resumePoint >= selected.start && resumePoint < selected.end - 0.04 ? resumePoint : selected.start
      const range = { start: startPoint, end: selected.end }
      const count = nextMode === 'Listen' ? 0 : 4
      const origin = audio.start(current, nextMode, effectiveSpeed, range, repeat, count)
      pressed.current.clear()
      setKeys(new Set())
      const active: Run = {
        origin, mode: nextMode, range, speed: effectiveSpeed, loop: repeat, pass: 0,
        attempt: new Attempt(song.notes, range, effectiveSpeed),
        holds: new Map(),
      }
      run.current = active
      setMode(nextMode)
      setResults(undefined)
      setPosition(count ? startPoint - count * 60 / song.bpm : startPoint)
      setCountdown(count)
      setPlaying(true)

      const tick = () => {
        if (run.current !== active) return
        const next = songPosition(clock(audio), origin, effectiveSpeed, range, repeat)
        advance(active, next.pass, song)
        if (next.done) {
          stop(range.end)
          return
        }
        setPosition(next.time)
        setCountdown(Math.min(count, Math.max(0, Math.ceil((startPoint - next.time) / (60 / song.bpm)))))
        frame.current = requestAnimationFrame(tick)
      }
      frame.current = requestAnimationFrame(tick)
    } catch (cause) {
      report(cause)
    } finally {
      operation.current = false
      setBusy(false)
    }
  }

  function selectMode(next: Mode) {
    if (next === mode || operation.current) return
    if (run.current && next !== 'Practice' && mode !== 'Practice') {
      const active = run.current
      const audio = engine.current
      if (!audio || !song) return
      audio.releaseAll()
      pressed.current.clear()
      setKeys(new Set())
      active.mode = next
      const position = songPosition(clock(audio), active.origin, active.speed, active.range, active.loop).time
      const remaining = { start: Math.max(position, active.range.start), end: active.range.end }
      active.attempt = new Attempt(song.notes, remaining, active.speed)
      active.holds.clear()
      active.upcoming = undefined
      setResults(undefined)
      audio.mode(next)
    } else if (run.current) {
      stop()
    }
    setMode(next)
  }

  const press = (key: string, timestamp = performance.now()) => {
    const pitch = song?.keymap[key]
    if (pitch === undefined || pressed.current.has(key) || (run.current && mode === 'Listen')) return
    pressed.current.add(key)
    setKeys(new Set(pressed.current))
    const play = (audio: GuitarAudio) => {
      if (!pressed.current.has(key) || !song) return
      audio.strike(key, pitch)
      const active = run.current
      if (!active || active.mode === 'Listen') return
      const next = songPosition(clock(audio, timestamp), active.origin, active.speed, active.range, active.loop)
      advance(active, next.pass, song)
      if (next.pass < active.pass) return
      let attempt = active.attempt
      let pass = next.pass
      let time = next.time
      if (active.loop && active.range.end - time <= 0.145 * active.speed) {
        const current = attempt.nearest(pitch, time)
        const afterWrap = time - (active.range.end - active.range.start)
        const upcoming = active.upcoming ??= new Attempt(song.notes, active.range, active.speed)
        const nextCue = upcoming.nearest(pitch, afterWrap)
        if (nextCue && (!current || Math.abs(nextCue.start - afterWrap) < Math.abs(current.start - time))) {
          time = afterWrap
          attempt = upcoming
          pass++
        }
      }
      const cue = attempt.press(key, pitch, time)
      if (cue) active.holds.set(key, { attempt, pass })
      if (assisted && cue?.assists) audio.assist(cue.assists, active.speed, active.range.end - time)
    }
    if (engine.current && instrument.current && run.current) {
      play(engine.current)
    } else {
      void activate().then(play).catch(report)
    }
  }

  const release = (key: string, timestamp = performance.now()) => {
    if (!pressed.current.delete(key)) return
    setKeys(new Set(pressed.current))
    const audio = engine.current
    audio?.release(key)
    const active = run.current
    const hold = active?.holds.get(key)
    if (audio && active && hold) {
      const at = songPosition(clock(audio, timestamp), active.origin, active.speed, active.range, active.loop)
      const duration = active.range.end - active.range.start
      hold.attempt.release(key, at.time + (at.pass - hold.pass) * duration)
      active.holds.delete(key)
    }
  }

  const toggle = () => { if (run.current) stop(); else void start() }

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const element = event.target instanceof HTMLElement ? event.target : undefined
      if (event.metaKey || event.ctrlKey || event.altKey || element?.matches('input, textarea, select, [contenteditable=true]')) return
      if (event.code === 'Space' && !element?.closest('button, a')) {
        event.preventDefault()
        if (!event.repeat) toggle()
        return
      }
      const key = event.key.toLowerCase()
      if (song?.keymap[key] !== undefined) {
        event.preventDefault()
        if (!event.repeat) press(key, event.timeStamp)
      }
    }
    const keyup = (event: KeyboardEvent) => release(event.key.toLowerCase(), event.timeStamp)
    const blur = () => {
      for (const key of pressed.current) release(key)
      engine.current?.releaseAll()
    }
    const hide = () => { if (document.hidden) blur() }
    window.addEventListener('keydown', keydown)
    window.addEventListener('keyup', keyup)
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('keyup', keyup)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hide)
    }
  })

  const importSong = async (list: FileList) => {
    if (operation.current) return
    stop()
    operation.current = true
    setBusy(true)
    setError('')
    try {
      const files = [...list]
      const json = files.find(file => file.name === 'song.json')
      if (!json) throw new Error('Choose a prepared song folder containing song.json and WAV files.')
      const folder = json.webkitRelativePath.slice(0, -json.name.length)
      const imported = parseSong(JSON.parse(await json.text()))
      const audio = await activate()
      const next = await audio.loadSong(imported, file => {
        const source = files.find(candidate => folder ? candidate.webkitRelativePath === folder + file : candidate.name === file)
        if (!source) throw new Error(`The song folder is missing ${file}.`)
        return source.arrayBuffer()
      })
      loaded.current = Promise.resolve(next)
      setSong(imported)
      if (imported.rig) {
        setPreset(imported.rig.preset)
        setDrive(imported.rig.drive)
        setGuitar(imported.rig.guitar)
      }
      setPosition(0)
      setFocus(undefined)
      setResults(undefined)
      setSpeed(1)
    } catch (cause) {
      report(cause)
    } finally {
      setBusy(false)
      operation.current = false
    }
  }

  const rehearse = (result: Result) => {
    if (!song) return
    const phrase = {
      start: Math.max(0, result.cue.start - 1.1),
      end: Math.min(song.duration, Math.max(result.cue.end + 1, result.cue.start + 1.7)),
    }
    setFocus(phrase)
    setLoop(true)
    void start('Practice', phrase, true, phrase.start)
  }

  function clearFocus() {
    if (run.current) stop()
    setPosition(0)
    setFocus(undefined)
  }

  function chooseSpeed(next: Speed) {
    if (run.current) stop()
    setSpeed(next)
  }

  function toggleLoop() {
    if (run.current) stop()
    setLoop(!loop)
  }

  return {
    song, mode, selectMode, assisted, setAssisted, preset, setPreset, drive, setDrive, guitar, setGuitar,
    master, setMaster, speed, chooseSpeed, loop, toggleLoop, focus, clearFocus, position, setPosition,
    countdown, playing, busy, error, results, keys, range: run.current?.range ?? focus,
    timingOffset, calibrate, toggle, press, release, rehearse, importSong,
  }
}
