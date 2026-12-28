# speech: Rehearse voice and mic on local system

The local voice and mic of Release 2 (`VOICE-15` to `VOICE-17` in [../docs/product/04-interview-setup.md](../docs/product/04-interview-setup.md)). Optional: Rehearse works without it.

**License:** this folder is under the GNU General Public License, version 3 or later (`LICENSE` here), because the helper uses GPL packages (`piper-tts`, `phonemizer`, espeak-ng). The rest of Rehearse stays under the MIT License. The Java backend runs the helper as a separate program and talks to it only through its standard input and output (decided with the user on 2026-12-28).

- `setup.sh`: makes the Python environment and gets the models into `~/.local/share/rehearse/speech/` (about 0.9 GB of models and 350 MB of packages). It asks first, copies files that are already on the computer (the Hugging Face cache, or `--from DIR`), checks every file's checksum, and never runs `sudo`. `--check` only says what is there.
- `helper.py`: the program the Java backend starts. Its requests are written at the top of the file.
- `models.txt`: each model file's size, SHA-256 and source. `requirements.txt`: the fixed package versions.
- `tests/test_helper.py`: `~/.local/share/rehearse/speech/venv/bin/python -m unittest discover -s speech/tests`. The model tests speak with Piper and give the audio to the mic, so no recording of a person is needed. They are skipped when the models are not set up.

Models: Parakeet TDT 0.6B v2 (mic), Kokoro 82M (voices Michael and Heart), Piper (voices Ryan and Lessac).

Heat: the helper uses at most 4 threads (`REHEARSE_SPEECH_THREADS`) at low priority; run its tests the same way, for example with `taskset -c 0-3 nice -n 10`.
