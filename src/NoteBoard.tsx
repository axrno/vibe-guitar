import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { pitchName, visibleCues } from './chart'
import type { Range, Song } from './chart'

const colors = ['#f7b176', '#ed8ca6', '#b7a2f6', '#76c8ea', '#7cd9c7', '#d4db8c']

type Props = {
  song: Song
  position: number
  countdown: number
  keys: ReadonlySet<string>
  range?: Range
  loop: boolean
  press: (key: string) => void
  release: (key: string) => void
}

export function NoteBoard({ song, position, countdown, keys, range, loop, press, release }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const lanes = Object.entries(song.keymap)
  const crowded = lanes.length > 8

  useLayoutEffect(() => {
    const element = canvas.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = canvas.current
    if (!element || !size.width) return
    const { width, height } = size
    const scale = window.devicePixelRatio || 1
    const pxWidth = Math.round(width * scale)
    const pxHeight = Math.round(height * scale)
    if (element.width !== pxWidth || element.height !== pxHeight) {
      element.width = pxWidth
      element.height = pxHeight
    }
    const ctx = element.getContext('2d')
    if (!ctx) return
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const hit = height - 23
    const laneWidth = width / lanes.length
    const ahead = 2.7
    const pixels = hit / ahead
    const beat = Math.max(60 / song.bpm, 0.12)
    const yAt = (time: number) => hit - (time - position) * pixels

    ctx.lineWidth = 1
    lanes.forEach(([key], lane) => {
      const x = lane * laneWidth
      if (keys.has(key)) {
        ctx.fillStyle = colors[lane % colors.length] + '26'
        ctx.fillRect(x, 0, laneWidth, height)
      } else if (lane % 2 === 0) {
        ctx.fillStyle = '#ffffff05'
        ctx.fillRect(x, 0, laneWidth, height)
      }
      ctx.strokeStyle = '#ffffff16'
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, height)
      ctx.stroke()
    })
    for (let step = Math.ceil(position / (beat / 2)); step <= (position + ahead) / (beat / 2); step++) {
      const y = yAt(step * beat / 2)
      ctx.strokeStyle = step % 8 === 0 ? '#ffffff26' : step % 2 === 0 ? '#ffffff13' : '#ffffff08'
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(width, y)
      ctx.stroke()
    }

    const activeNoteWidth = Math.min(65, laneWidth * 0.66)
    const bounds = range ?? { start: 0, end: song.duration }
    for (const { cue, offset } of visibleCues(song.notes, position, ahead + 0.25, bounds, loop)) {
      const lane = lanes.findIndex(([, pitch]) => pitch === cue.pitch)
      if (lane < 0) continue
      const center = (lane + 0.5) * laneWidth
      const y = yAt(cue.start + offset)
      const top = yAt(Math.min(cue.end, bounds.end) + offset)
      const paint = colors[lane % colors.length]
      const isHold = cue.end - cue.start >= 0.28
      ctx.fillStyle = paint + '65'
      if (isHold) ctx.fillRect(center - 3, top, 6, y - top)
      const noteHeight = crowded ? 16 : 25
      ctx.fillStyle = paint
      ctx.beginPath()
      ctx.roundRect(center - activeNoteWidth / 2, y - noteHeight / 2, activeNoteWidth, noteHeight, Math.min(5, activeNoteWidth / 3))
      ctx.fill()
      if (activeNoteWidth >= 15) {
        ctx.fillStyle = '#17131b'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.font = `700 ${crowded ? 9 : 12}px ui-monospace, monospace`
        ctx.fillText(lanes[lane][0].toUpperCase(), center, y + 0.5)
      }
    }

    ctx.fillStyle = '#efb6921a'
    ctx.fillRect(0, hit - 10, width, 20)
    ctx.fillStyle = '#f4aa72'
    ctx.fillRect(0, hit - 1, width, 2)
  }, [song, position, size, keys, crowded, range, loop])

  return (
    <div className="board-shell" style={{ minWidth: lanes.length * 36 }}>
      <div className="note-board">
        <canvas ref={canvas} role="img" aria-label="Lettered note cues move down to the hit line." />
        {countdown > 0 && <div className="count-in" aria-live="off">{countdown}</div>}
      </div>
      <div className={crowded ? 'lane-keys crowded' : 'lane-keys'} style={{ gridTemplateColumns: `repeat(${lanes.length}, minmax(0, 1fr))` }}>
        {lanes.map(([key, pitch], index) => (
          <button
            type="button"
            className={keys.has(key) ? 'lane-key held' : 'lane-key'}
            key={key}
            style={{ '--lane': colors[index % colors.length] } as React.CSSProperties}
            aria-label={`Play ${pitchName(pitch)} with ${key.toUpperCase()}`}
            onPointerDown={event => {
              event.currentTarget.setPointerCapture(event.pointerId)
              press(key)
            }}
            onPointerUp={() => release(key)}
            onLostPointerCapture={() => release(key)}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                if (!event.repeat) press(key)
              }
            }}
            onKeyUp={event => { if (event.key === 'Enter' || event.key === ' ') release(key) }}
            onBlur={() => release(key)}
          >
            <kbd>{key.toUpperCase()}</kbd>
            {!crowded && <span>{pitchName(pitch)}</span>}
          </button>
        ))}
      </div>
    </div>
  )
}
