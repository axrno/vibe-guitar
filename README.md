# Vibe Guitar

Play electric guitar with your computer keyboard. The included **Circuit Breaker** session is a short original riff with bass, drums, and a reference guitar track.

## Run locally

```sh
npm ci
npm run dev
```

Open the local address printed by Vite in a desktop Chromium browser.

- Choose **Listen** and start the riff to hear the whole mix.
- Choose **Play** to supply the guitar yourself. Press each letter when it reaches the orange line. Hold the key for the length of the note’s tail.
- Use **Practice** for half speed. Turn on **Loop** to repeat the section, or select a cue in **Review** to rehearse the surrounding phrase.
- **Main notes** uses your key presses. **Assisted** adds muted strums when you hit a cue that has them. The guitar rig controls the tone independently of the backing.

## Bring your own song

The player opens prepared local song folders with timed cues and aligned WAVs. Use the [preparation guide](docs/prepare-song.md) to create a folder from an audio file and a manually authored chart. The browser reads these files locally. Matching the cue chart and virtual guitar tone to “Can’t Stop” requires the specific recording you want to play.

## Project checks

```sh
npm test
npm run build
```

The [system design](docs/superpowers/specs/2026-12-04-vibe-guitar-design.md) covers timing, song preparation, and future automatic transcription. The [sample credits](public/guitar/CREDITS.md) list the guitar sample source.
