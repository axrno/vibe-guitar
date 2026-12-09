# Guitar sample credits

The pitched guitar sounds come from the **FreePats FSBS Electric Guitar Direct** sound bank, version 2022-09-11. They are bridge-pickup recordings of a Fender electric guitar taken directly from an instrument input. FreePats released the recordings under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). [FreePats sound bank](https://freepats.zenvoid.org/ElectricGuitar/clean-electric-guitar.html) · [Source files](https://github.com/freepats/electric-guitar-FSBS-direct)

The app uses selected hard-pick samples. The bundled WAVs are converted to 32 kHz mono PCM, with leading silence trimmed and a short fade at the end. The muted stroke in `mute.wav` blends a clipped excerpt of the low E recording with synthesized pick noise.

“Circuit Breaker” is an original demo produced by `scripts/generate_demo.py` with these samples and synthesized percussion. The song can be regenerated locally with `python3 scripts/generate_demo.py` and FFmpeg.
