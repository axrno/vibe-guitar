# Prepare a song

Vibe Guitar opens a folder containing a timed chart, the original mix, and a backing track. The preparation command makes that folder locally from your recording and chart.

## Create the chart

Pick a short section in the exact version of the recording you intend to play. Write down its starting time in the recording, then express the note times in seconds **from the start of that section**. Use unique IDs for the notes and assign each pitch used in the chart to a lowercase keyboard letter.

Save a `chart.json` like this example, whose notes are illustrative.

```json
{
  "title": "My song",
  "artist": "My band",
  "section": "Verse riff",
  "bpm": 112,
  "duration": 4,
  "keymap": { "a": 40, "s": 45 },
  "notes": [
    { "id": "low-e", "pitch": 40, "start": 0.2, "end": 0.45, "assists": [0.35] },
    { "id": "a", "pitch": 45, "start": 0.75, "end": 1.25 }
  ]
}
```

`pitch` is the MIDI note number. For standard tuning, the two lowest open guitar strings are low E (40) and A (45). The optional `assists` array gives the delay from that note to each muted strike in Assisted Guitar. In the example, the first strike is 0.35 seconds after the first note starts.

Add a `"rig": { "preset": "Clean", "drive": 0.4, "guitar": 0.8 }` field to set the starting amp tone and levels when the song opens. An optional `outputDb` between −12 and +12 matches guitar loudness to the backing.

## Prepare the audio

Install FFmpeg and run the following from the project folder. If you need stem separation, install [Demucs](https://pypi.org/project/demucs/) in the Python environment used to run the script. The initial run downloads the `htdemucs_6s` model, then processes the recording on your computer. [Demucs model documentation](https://github.com/facebookresearch/demucs#separating-tracks)

```sh
python3 scripts/prepare_song.py "local-songs/recording.wav" \
  "local-songs/chart.json" "local-songs/prepared" --start 32.5
```

If you already have a guitar stem and a backing track, pass both to skip separation. Export them from the same time origin as the original mix. The command checks that all three tracks cover the selected time range.

```sh
python3 scripts/prepare_song.py "local-songs/recording.wav" \
  "local-songs/chart.json" "local-songs/prepared" --start 32.5 \
  --guitar "local-songs/guitar.wav" --backing "local-songs/backing.wav"
```

Choose a new output folder for each preparation. The output contains `song.json`, the two mix tracks at normal and half speed, and `guitar.wav` for tone comparison. A shared tempo pass applies the same timing adjustments to both half-speed tracks. [FFmpeg tempo filter](https://ffmpeg.org/ffmpeg-filters.html#atempo)

In Vibe Guitar, choose **Open song folder** and select the whole prepared folder. Compare the cues against the mix at each speed and check whether the backing leaves any audible guitar. If the cues are off, adjust the source chart and prepare it again in a new folder.
