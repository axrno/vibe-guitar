import { useEffect, useRef } from 'react'
import type { Mode } from './audio'
import { AMP_PRESETS, clockLabel, pitchName } from './chart'
import { NoteBoard } from './NoteBoard'
import { usePlayer } from './usePlayer'

function Meter({ label, value, change }: { label: string; value: number; change: (value: number) => void }) {
  return (
    <label className="meter">
      <span>{label}<output>{Math.round(value * 100)}%</output></span>
      <input type="range" min="0" max="1" step="0.01" value={value} onChange={event => change(Number(event.target.value))} />
    </label>
  )
}

const modes: Mode[] = ['Listen', 'Play', 'Practice']

export function App() {
  const player = usePlayer()
  const { song, mode, busy, playing, results, position, focus } = player
  const folder = useRef<HTMLInputElement>(null)

  useEffect(() => { folder.current?.setAttribute('webkitdirectory', '') }, [])

  const near = song && Math.max(0, Math.min(song.duration, position))
  const misses = results?.filter(result => result.status === 'Missed').length ?? 0
  const holdErrors = results?.filter(result => result.status === 'Released early' || result.status === 'Held too long').length ?? 0
  const hits = results?.filter(result => result.status === 'Hit').length ?? 0

  return (
    <div className="app">
      <header className="topbar">
        <div className="wordmark"><span className="glyph" aria-hidden="true"><i/><i/><i/><i/><i/></span>Vibe Guitar</div>
        <button type="button" className="secondary open-folder" disabled={busy} onClick={() => folder.current?.click()}>Open song folder <span aria-hidden="true">↗</span></button>
        <input ref={folder} hidden type="file" multiple aria-label="Prepared song folder" onChange={event => {
          if (event.target.files?.length) void player.importSong(event.target.files)
          event.target.value = ''
        }} />
      </header>

      <main className="workspace">
        <section className="song-heading" aria-label="Current song">
          <div className="song-title">
            <p className="eyebrow">{song?.artist ?? 'Vibe Guitar'}</p>
            <h1>{song?.title ?? 'Loading session'}</h1>
            {song && <p className="song-meta"><span>{song.section}</span><span>{song.bpm} BPM</span><span>{clockLabel(song.duration)}</span></p>}
          </div>
          <div className="switch mode-switch" role="group" aria-label="Playback mode">
            {modes.map(option => <button key={option} type="button" aria-pressed={mode === option} disabled={busy} onClick={() => player.selectMode(option)}>{option}</button>)}
          </div>
        </section>
        {player.error && <p className="notice" role="alert">{player.error}</p>}

        {song && (
          <div className="layout">
            <section className="stage" aria-label="Riff player">
              <div className="stage-heading">
                <h2>Note highway</h2>
                <span className={playing ? 'transport-status live' : 'transport-status'} role="status">
                  <span className="status-dot" />
                  {busy ? 'Preparing audio' : playing ? player.countdown ? 'Count-in' : mode === 'Listen' ? 'Listening' : 'Playing' : 'Ready'}
                </span>
              </div>
              <div className="board-wrap">
                <NoteBoard song={song} position={position} countdown={player.countdown} keys={player.keys}
                  range={player.range} loop={player.loop} press={player.press} release={player.release} />
              </div>
              <div className="transport">
                <div className="timebar">
                  <span>{clockLabel(position)}</span>
                  <input type="range" min="0" max={song.duration} step="0.01" value={near ?? 0}
                    disabled={playing || busy || !!focus} aria-label="Song position" onChange={event => player.setPosition(Number(event.target.value))} />
                  <span>{clockLabel(song.duration)}</span>
                </div>
                <div className="transport-actions">
                  <div className="transport-left">
                    <button className="primary" type="button" onClick={player.toggle} disabled={busy}>
                      <span aria-hidden="true">{playing ? '■' : '▶'}</span>
                      {playing ? 'Stop' : mode === 'Listen' ? 'Listen to riff' : mode === 'Practice' ? 'Start practice' : 'Play riff'}
                    </button>
                    <button className="secondary loop" type="button" aria-pressed={player.loop} disabled={busy} onClick={player.toggleLoop}>
                      <span aria-hidden="true">↻</span> Loop
                    </button>
                  </div>
                  {mode === 'Practice' && <div className="switch speed" role="group" aria-label="Practice speed">
                    {([0.5, 1] as const).map(rate => (
                      <button key={rate} type="button" aria-pressed={player.speed === rate} disabled={busy || (rate === 0.5 && !song.audio['0.5'])}
                        onClick={() => player.chooseSpeed(rate)}>{rate === 1 ? '100%' : '50%'}</button>
                    ))}
                  </div>}
                  {mode === 'Play' && <span className="key-hint"><kbd>Space</kbd> Play / stop</span>}
                </div>
                {focus && <div className="phrase"><span>Phrase loop · {clockLabel(focus.start)}–{clockLabel(focus.end)}</span>
                  <button type="button" className="text-button" onClick={player.clearFocus}>Full section</button></div>}
              </div>
            </section>

            <aside className="side">
              <section className="rig" aria-labelledby="rig-heading">
                <div className="section-heading">
                  <h2 id="rig-heading">Guitar rig</h2>
                  <span className="amp-indicator" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/></span>
                </div>
                <div className="amp-face">
                  <div className="amp-label"><span className="amp-led" aria-hidden="true" /> AMP TONE</div>
                  <div className="switch presets" role="group" aria-label="Amp tone">
                    {AMP_PRESETS.map(tone => <button type="button" key={tone} aria-pressed={player.preset === tone} onClick={() => player.setPreset(tone)}>{tone}</button>)}
                  </div>
                  <Meter label="Drive" value={player.drive} change={player.setDrive} />
                  <Meter label="Guitar level" value={player.guitar} change={player.setGuitar} />
                </div>
                <Meter label="Master volume" value={player.master} change={player.setMaster} />
                <div className="part">
                  <p className="control-label">Guitar part</p>
                  <div className="switch part-switch" role="group" aria-label="Guitar part">
                    <button type="button" aria-pressed={!player.assisted} onClick={() => player.setAssisted(false)}>Main notes</button>
                    <button type="button" aria-pressed={player.assisted} onClick={() => player.setAssisted(true)}>Assisted</button>
                  </div>
                  <p className="part-detail">{player.assisted ? 'Adds muted strums when you hit a cue.' : 'Every guitar note comes from your keys.'}</p>
                </div>
                <details className="timing">
                  <summary>Timing calibration</summary>
                  <label className="meter"><span>Cue offset <output>{player.timingOffset} ms</output></span>
                    <input type="range" min="-200" max="200" step="5" value={player.timingOffset}
                      onChange={event => player.calibrate(Number(event.target.value))} />
                  </label>
                </details>
              </section>
              <section className="review" aria-labelledby="review-heading">
                <div className="section-heading"><h2 id="review-heading">Review</h2></div>
                {results?.length ? <>
                  <div className="review-totals"><div><strong>{hits}</strong><span> Hits</span></div><div><strong>{misses}</strong><span> Missed</span></div><div><strong>{holdErrors}</strong><span> Holds</span></div></div>
                  {misses + holdErrors > 0 ? <ul className="issues">
                    {results.filter(result => result.status !== 'Hit').map(result => (
                      <li key={result.cue.id}><button type="button" disabled={busy} onClick={() => player.rehearse(result)}>
                        <span className="issue-time">{clockLabel(result.cue.start)}</span>
                        <span>{pitchName(result.cue.pitch)} <span className="issue-detail">{result.status}</span></span>
                        <span aria-hidden="true">↻</span>
                      </button></li>
                    ))}
                  </ul> : <p className="empty-review">All cues hit in the right duration.</p>}
                </> : <p className="empty-review">{results ? 'No completed cues in this run.' : 'Missed notes and holds appear after a run.'}</p>}
              </section>
            </aside>
          </div>
        )}
      </main>
    </div>
  )
}
