# First playable version

**Goal** Build the keyboard guitar player, exercise the complete practice flow with an original riff, and make the same player accept a manually prepared song.

**Architecture** Use a React canvas view, Web Audio transport and sampler, and a pure TypeScript chart module. Prepare song assets locally and load them through a versioned manifest. The [system design](../specs/2026-12-04-vibe-guitar-design.md) records the user experience and scope.

- [x] Create the Vite app and lock the dependencies. Verify type checking, production build, and tests.
- [x] Implement manifest validation and attempt scoring in `src/chart.ts`. Test repeated notes, holds, loop boundaries, and invalid imports.
- [x] Build the audio engine in `src/audio.ts`. Decode the guitar samples up front, schedule both mix tracks on a shared clock, and support variable tempo via prepared audio, live playing, and gated muted sounds.
- [x] Build the transport and interface, including live cues, two guitar modes, replays, practice speed and loops, amp controls, keyboard and on-screen input, and a local song picker.
- [x] Prepare an original demo and reusable guitar assets. Add a local Demucs and FFmpeg preparation path for the user's own recording and chart.
- [x] Playwright-check the workflow in desktop Chromium. Validate the demo's audio assets. Record what requires the user's exact recording.

The Chromium check used the bundled demo and synthetic song folders. The Demucs inference run, chart alignment, and tone match for “Can’t Stop” require the user's audio file.
