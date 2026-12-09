# Vibe Guitar system design

## What the first version should feel like

Play a short section of “Can’t Stop” by Red Hot Chili Peppers with the vocals and band audible. Letter cues scroll toward a hit line in both Play and Practice. Press the matching key when the cue reaches the line. Hold it for the length of its bar. The guitar responds to your timing, and the backing keeps going through mistakes.

- **Listen** plays the original mix so you can hear the part and compare tones.
- **Play** uses the backing track and the keyboard-controlled guitar. The cues remain visible.
- **Practice** offers the same performance with pitch-preserving slower playback and looping.
- **Main Notes** sounds the notes you press. **Assisted Guitar** adds authored muted strums and string sounds while you play the same cues.
- **Review** marks missed notes and holds that ended early or late. Select a marked cue to rehearse the surrounding phrase.

The first chart covers one short section where guitar, vocals, and the band overlap. Author and validate the chart against the exact recording the user provides, since another edition or performance can have different timing. Automatic transcription, library management, and single-click song import belong to later releases. The player accepts generic song data from the start.

## Choices and tradeoffs

The user chose a **virtual guitar**. Triggering fragments of the recorded guitar could preserve more of the original tone, with playability tied to how cleanly those fragments can be isolated. A virtual instrument gives each key a real pitch and lets timing, duration, and tone respond to the player. Matching the recording becomes a matter of choosing suitable guitar samples, shaping their tone, and validating the result by ear.

I propose a **desktop browser player with a local audio preparation script**. A native desktop app could eventually give us more control over audio devices and package the preparation tools into one installer. The browser gives us a smaller first build and enough audio control to test the core interaction on a desktop computer. Processing the recording separately keeps model inference and file conversion outside the live performance.

## Architecture

```mermaid
flowchart LR
    File["Local song file"] --> Prep["Python, Demucs and FFmpeg"]
    Prep --> Mix["Original mix and backing audio"]
    Prep --> Ref["Isolated guitar reference"]
    Ref --> Chart["Manually authored cue chart"]
    Mix --> Transport["Web Audio transport"]
    Chart --> Transport
    Transport --> Lanes["Live key cues"]
    Transport --> Review["Post-run review"]
    Keys["Computer keyboard"] --> Review
    Keys --> Guitar["Virtual guitar and effects"]
    Guitar --> Output["Headphones or speakers"]
    Transport --> Output
```

### Prepare audio locally

Use Python to run Demucs `htdemucs_6s` and FFmpeg on a local recording. Prepare the selected section with a common start and end across the original mix, isolated guitar, and backing track. Build the backing from the other stems at their relative levels. Listen to the result for guitar bleed and separation artifacts before using it as the reference backing.

Export aligned WAVs for the first short section. Prepare half-speed audio with FFmpeg’s `atempo` filter so the pitch stays the same. Check that audible attacks line up with chart cues at each speed and capture any correction in the prepared timing data. Keep source recordings and derivatives in local data storage. Use an original test riff as the bundled fixture. [Demucs model documentation](https://github.com/facebookresearch/demucs#separating-tracks) · [FFmpeg tempo filter](https://ffmpeg.org/ffmpeg-filters.html#atempo)

### Keep the backing, cues, and feedback on one clock

One Web Audio `AudioContext` owns playback. Decode the short audio assets and guitar samples before the count-in. Start the original mix and backing source on the same scheduled clock time, then use gain to choose what the player hears. Recreate sources at a shared position when seeking or restarting.

Draw cue positions from the current song position on each animation frame. Map keyboard event timestamps to the audible timeline using `getOutputTimestamp()` where available, with a calibration offset for device or player setup. Keyboard sound starts immediately and the timing adjustment applies to cue alignment and feedback. Schedule loop starts ahead on the audio clock so a delayed animation frame cannot shift the beat. Clear held voices and pending assistance on stop, seek, or focus loss. [Web Audio specification](https://www.w3.org/TR/webaudio-1.0/) · [Audio output timestamps](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/getOutputTimestamp)

### Play the guitar

Use clean electric-guitar samples recorded before amp effects, with different picks or articulations where needed. Keydown starts a sample at the mapped pitch. Keyup releases it with a short fade. Distinct pressed keys can sound together. Suppress key-repeat events while the key is held.

The first tone uses a drive stage, EQ, and speaker-cabinet simulation. Implement those with Web Audio gain, waveshaping, filters, and convolution. Tune a preset for the reference section by listening to the isolated guitar and comparing in the full mix. In Assisted Guitar, a matched key press schedules its linked muted sounds at offsets from the press, scaled to the practice speed. Link sounds between main notes to the preceding note so the app can play them in order. A missed main note produces no linked assistance. [Web Audio specification](https://www.w3.org/TR/webaudio-1.0/)

### Store the chart and review

Use a versioned JSON manifest with relative audio paths, section bounds, available practice speeds, a tone preset, a pitch-to-key map, and cue events. Store each cue with an ID, MIDI pitch, start time, and end time in seconds on the original-speed section timeline. Store assisted sounds as offsets attached to cue IDs. The chart can retain each pitch even when a different keyboard layout is selected.

Match each key press to one eligible note of the same pitch within a configurable timing window. Record misses when the window closes and judge holds by comparing the actual held duration with the chart duration at the selected speed. Score only completed portions of a run and assign each practice loop its own results.

## Technology stack

| Layer | First version |
| --- | --- |
| Player | React, TypeScript, and Vite. CSS for the interface and Canvas 2D for the scrolling cues. |
| Live audio | Web Audio API, clean guitar samples, and a cabinet impulse response. |
| Song preparation | Local Python script, Demucs `htdemucs_6s`, and FFmpeg. |
| Song data | Versioned JSON and local audio files. The player can load a prepared folder with the browser’s file picker. |
| Verification | Vitest for chart timing and keyboard-event matching, Playwright CLI for the browser flow, and a listening pass with headphones. |

Start with desktop Chromium as the reference browser. Serve the player as a static app and run audio preparation separately. [Vite guide](https://vite.dev/guide/) · [Vitest guide](https://vitest.dev/guide/)

## How this grows to other songs

An importer can take a local audio file, run the same separation pipeline, and feed the isolated guitar to Spotify Basic Pitch for a draft of the pitches and timings. The importer writes the same song manifest the player already understands. A simple editor can fix wrong notes and timing, and a manual chart or imported MIDI can populate the same format when the automatic result needs more work. Tone and muted strum details can be adjusted per song. [Spotify Basic Pitch](https://github.com/spotify/basic-pitch)

## What to verify before expanding the project

1. Using the selected section, switch between Listen and Play without losing the beat. In Play, the vocals and band stay audible while the virtual guitar supplies the part.
2. At normal and half speed, the same cues line up with the backing over repeated loops. Misses leave the backing running. Presses and releases audibly change the guitar in time with the keyboard.
3. Play the same run in Main Notes and Assisted Guitar. The extra sounds follow the performed notes and leave intentional gaps audible.
4. Deliberately skip a note and release two holds early and late. Confirm that Review identifies the right cues and lets the player hear those moments again.
5. Compare the original guitar with a good keyboard performance in the backing mix. The user’s listening judgment determines whether the tone and phrasing are close enough. The recording, exact section, usable samples, and tone match still need verification.
