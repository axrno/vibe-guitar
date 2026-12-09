"""Prepare the audio and chart for a local Vibe Guitar song folder."""

import argparse
import importlib.util
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import wave


SAMPLE_RATE = 44_100
MODEL = "htdemucs_6s"


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def load_chart(path):
    chart = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(chart, dict):
        raise ValueError("The chart must be a JSON object.")

    text_fields = ("title", "artist", "section")
    for name in text_fields:
        value = chart.get(name)
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"Set a nonempty {name} in the chart.")

    bpm, duration = chart.get("bpm"), chart.get("duration")
    if not number(bpm) or bpm <= 0 or not number(duration) or duration <= 0:
        raise ValueError("Chart BPM and section duration must be positive numbers.")

    keymap = chart.get("keymap")
    if not isinstance(keymap, dict) or not keymap:
        raise ValueError("Assign notes to letter keys in the chart keymap.")
    if any(
        not re.fullmatch("[a-z]", key) or type(pitch) is not int or not 0 <= pitch <= 127
        for key, pitch in keymap.items()
    ) or len(set(keymap.values())) != len(keymap):
        raise ValueError("Keymap entries must use lowercase letter keys and unique MIDI pitches.")

    notes = chart.get("notes")
    if not isinstance(notes, list) or not notes:
        raise ValueError("Add at least one cue in the chart notes.")

    ids = set()
    pitches = set(keymap.values())
    for cue in notes:
        if not isinstance(cue, dict):
            raise ValueError("Each note must be a JSON object.")
        note_id, pitch = cue.get("id"), cue.get("pitch")
        if not isinstance(note_id, str) or not note_id.strip() or note_id in ids:
            raise ValueError("Each note must have a unique, nonempty id.")
        ids.add(note_id)
        start, end = cue.get("start"), cue.get("end")
        if type(pitch) is not int or pitch not in pitches:
            raise ValueError(f"Assign note {note_id}'s MIDI pitch to a key.")
        if not number(start) or not number(end) or not 0 <= start < end <= duration:
            raise ValueError(f"Note {note_id} must start and end inside the section.")
        assists = cue.get("assists", [])
        if not isinstance(assists, list) or any(
            not number(offset) or offset < 0 or start + offset >= duration
            for offset in assists
        ):
            raise ValueError(f"Note {note_id}'s assist offsets must fit inside the section.")

    manifest = {name: chart[name] for name in (*text_fields, "bpm", "duration", "keymap", "notes")}
    if "rig" in chart:
        rig = chart["rig"]
        if not isinstance(rig, dict) or rig.get("preset") not in ("Clean", "Crunch", "Heavy") or any(
            not number(rig.get(name)) or not 0 <= rig[name] <= 1 for name in ("drive", "guitar")
        ):
            raise ValueError("The song rig needs an amp preset and drive and guitar levels from 0 to 1.")
        output_db = rig.get("outputDb", 0)
        if not number(output_db) or abs(output_db) > 12:
            raise ValueError("The song rig outputDb must be between -12 and 12.")
        manifest["rig"] = rig
    return manifest


def ffmpeg(*args):
    subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", *map(str, args)],
        check=True,
    )


def to_wav(source, target, filters="anull"):
    ffmpeg(
        "-i", source, "-map", "0:a:0", "-af", filters, "-ar", SAMPLE_RATE,
        "-ac", 2, "-c:a", "pcm_s16le", "-map_metadata", "-1", target,
    )


def frames(path):
    with wave.open(str(path), "rb") as audio:
        return audio.getnframes()


def separate(mix, working):
    if importlib.util.find_spec("demucs") is None:
        raise ValueError("Install Demucs in this Python environment or supply --guitar and --backing.")
    separated = working / "separated"
    subprocess.run(
        [
            sys.executable, "-m", "demucs", "-n", MODEL, "--two-stems", "guitar",
            "--float32", "--clip-mode", "clamp", "-o", str(separated), str(mix),
        ],
        check=True,
    )
    track = separated / MODEL / mix.stem
    return track / "guitar.wav", track / "no_guitar.wav"


def render_half_speed(output, length):
    # Use one multichannel atempo pass so both mixes get identical timing adjustments.
    filters = (
        "[0:a][1:a]join=inputs=2:channel_layout=quad:map=0.0-FL|0.1-FR|1.0-BL|1.1-BR,"
        f"atempo=0.5,apad=whole_len={length},atrim=end_sample={length},asplit[full][band];"
        "[full]pan=stereo|c0=c0|c1=c1[fullout];[band]pan=stereo|c0=c2|c1=c3[bandout]"
    )
    ffmpeg(
        "-i", output / "mix.wav", "-i", output / "backing.wav", "-filter_complex", filters,
        "-map", "[fullout]", "-c:a", "pcm_s16le", output / "mix-half.wav",
        "-map", "[bandout]", "-c:a", "pcm_s16le", output / "backing-half.wav",
    )


def prepare(args):
    chart = load_chart(args.chart)
    if not number(args.start) or args.start < 0:
        raise ValueError("The section start must be a nonnegative time in seconds.")
    if (args.guitar is None) != (args.backing is None):
        raise ValueError("Supply both --guitar and --backing to use existing stems.")
    if args.output.exists() or args.output.is_symlink():
        raise ValueError(f"Choose a new output folder. {args.output} already exists.")
    if shutil.which("ffmpeg") is None:
        raise ValueError("Install FFmpeg and make sure ffmpeg is available on PATH.")
    for path in (args.recording, args.guitar, args.backing):
        if path is not None and not path.is_file():
            raise ValueError(f"Audio file not found: {path}")

    first = round(args.start * SAMPLE_RATE)
    count = round(chart["duration"] * SAMPLE_RATE)
    if count < 1:
        raise ValueError("Section duration is shorter than one audio sample.")
    last = first + count
    destination = args.output.absolute()
    destination.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix=".vibe-guitar-", dir=destination.parent) as temp:
        working = Path(temp)
        output = working / "song"
        output.mkdir()
        mix = working / "recording.wav"
        to_wav(args.recording, mix)
        if frames(mix) < last:
            raise ValueError("The requested section extends past the end of the recording.")
        guitar, backing = (args.guitar, args.backing) if args.guitar else separate(mix, working)

        filters = (
            f"aresample={SAMPLE_RATE},asetpts=N/SR/TB,"
            f"atrim=start_sample={first}:end_sample={last},volume=-2dB"
        )
        for name, source in (("mix", mix), ("backing", backing), ("guitar", guitar)):
            target = output / f"{name}.wav"
            to_wav(source, target, filters)
            if frames(target) != count:
                raise ValueError(f"The {name} audio does not cover the full section.")

        render_half_speed(output, count * 2)
        if any(frames(output / name) != count * 2 for name in ("mix-half.wav", "backing-half.wav")):
            raise ValueError("Half-speed audio did not render to the expected length.")

        manifest = {
            "version": 1,
            **chart,
            "audio": {
                "1": {"mix": "mix.wav", "backing": "backing.wav"},
                "0.5": {"mix": "mix-half.wav", "backing": "backing-half.wav"},
            },
        }
        (output / "song.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        if destination.exists() or destination.is_symlink():
            raise ValueError(f"Choose a new output folder. {destination} already exists.")
        output.rename(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recording", type=Path, help="The original full mix.")
    parser.add_argument("chart", type=Path, help="JSON with section metadata and timed cues.")
    parser.add_argument("output", type=Path, help="A new folder for the prepared song.")
    parser.add_argument("--start", type=float, required=True, help="Section start in the recording, in seconds.")
    parser.add_argument("--guitar", type=Path, help="Optional existing, time-aligned guitar stem.")
    parser.add_argument("--backing", type=Path, help="Optional existing, time-aligned backing track.")
    args = parser.parse_args()
    try:
        prepare(args)
    except (OSError, ValueError, OverflowError, wave.Error) as error:
        parser.exit(1, f"Song preparation failed. {error}\n")
    except subprocess.CalledProcessError as error:
        if error.cmd[0] == "ffmpeg":
            parser.exit(1, "Song preparation failed. FFmpeg could not process the audio. See its error above.\n")
        parser.exit(1, "Song preparation failed. Demucs could not separate the recording. See its error above.\n")
    print(f"Prepared {args.output}. Open this folder in Vibe Guitar.")


if __name__ == "__main__":
    main()
