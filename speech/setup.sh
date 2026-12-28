#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (c) 2026 Rehearse contributors. See speech/LICENSE.
# Sets up Rehearse voice and mic on local system (VOICE-17): a Python environment for speech/helper.py and the
# models. Optional: Rehearse works without it. Run it again to repair or update; remove the folder to remove it.
# It never runs sudo: when something is missing it prints the command to run.
#
#   bash speech/setup.sh [--yes] [--from DIR]... [--check]
#
#   --yes       do not ask before downloading
#   --from DIR  copy a model file with the same checksum from DIR (searched to any depth) instead of downloading it;
#               the Hugging Face cache (~/.cache/huggingface/hub) is always searched
#   --check     only say what is there and what is missing
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}/rehearse/speech"
VENV="$DATA/venv"
MODELS="$DATA/models"
YES=0
CHECK=0
FROM=("${HF_HOME:-$HOME/.cache/huggingface}/hub")

while [ $# -gt 0 ]; do
  case "$1" in
    --yes) YES=1 ;;
    --check) CHECK=1 ;;
    --from) shift; FROM+=("${1:?--from needs a folder}") ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }

install_hint() {
  if command -v apt >/dev/null 2>&1; then say "  sudo apt install $1"
  elif command -v dnf >/dev/null 2>&1; then say "  sudo dnf install $2"
  elif command -v pacman >/dev/null 2>&1; then say "  sudo pacman -S $3"
  else say "  Install $2 with your package manager."; fi
}

# 1. Python with venv.
if ! command -v python3 >/dev/null 2>&1; then
  say "Python 3 is missing. Install it, then run this again:"; install_hint python3 python3 python; exit 1
fi
if ! python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)'; then
  say "Python 3.10 or newer is needed (found $(python3 --version 2>&1))."; exit 1
fi
if ! python3 -c 'import venv, ensurepip' >/dev/null 2>&1; then
  say "Python's venv is missing. Install it, then run this again:"
  install_hint python3-venv python3 python; exit 1
fi

# 2. What is missing.
missing_models=()
missing_bytes=0
while read -r path size sum url; do
  case "$path" in ''|'#'*) continue ;; esac
  f="$MODELS/$path"
  if [ -f "$f" ] && [ "$(stat -c %s "$f")" = "$size" ]; then continue; fi
  missing_models+=("$path")
  missing_bytes=$((missing_bytes + size))
done < "$HERE/models.txt"

env_ok=0
if [ -x "$VENV/bin/python" ] && "$VENV/bin/python" -c 'import onnx_asr, kokoro_onnx, piper_tts, av' >/dev/null 2>&1; then
  env_ok=1
fi

if [ "$CHECK" = 1 ]; then
  [ "$env_ok" = 1 ] && say "Python environment: ready ($VENV)" || say "Python environment: not set up"
  if [ ${#missing_models[@]} = 0 ]; then say "Models: ready ($MODELS)"; else say "Models missing: ${missing_models[*]}"; fi
  [ "$env_ok" = 1 ] && [ ${#missing_models[@]} = 0 ] && exit 0 || exit 1
fi

if [ "$env_ok" = 1 ] && [ ${#missing_models[@]} = 0 ]; then
  say "Making sure the environment has the right package versions…"
fi

# 3. Ask first.
if [ ${#missing_models[@]} -gt 0 ] && [ "$YES" = 0 ]; then
  say "Rehearse voice and mic on local system need about $((missing_bytes / 1000000)) MB of models"
  say "and about 350 MB of Python packages, in $DATA."
  say "Files already on this computer are copied instead of downloaded."
  read -r -p "Set it up now? [y/N] " answer
  case "$answer" in y|Y|yes|Yes) ;; *) say "Nothing was changed."; exit 0 ;; esac
fi

mkdir -p "$DATA" "$MODELS"

# 4. The Python environment, with fixed versions.
if [ ! -x "$VENV/bin/python" ]; then
  say "Making the Python environment…"
  python3 -m venv "$VENV"
fi
say "Installing the Python packages…"
"$VENV/bin/python" -m pip install --quiet --disable-pip-version-check -r "$HERE/requirements.txt"

# 5. The models: copy one that is already here, else download it; every file is checked against its checksum.
find_copy() {
  local name="$1" sum="$2" dir cand
  for dir in "${FROM[@]}"; do
    [ -d "$dir" ] || continue
    while IFS= read -r cand; do
      [ -n "$cand" ] || continue
      if [ "$(sha256sum "$cand" | cut -c1-64)" = "$sum" ]; then printf '%s\n' "$cand"; return 0; fi
    done < <(find -L "$dir" -name "$name" -type f 2>/dev/null)
  done
  return 1
}

while read -r path size sum url; do
  case "$path" in ''|'#'*) continue ;; esac
  f="$MODELS/$path"
  if [ -f "$f" ] && [ "$(stat -c %s "$f")" = "$size" ]; then continue; fi
  mkdir -p "$(dirname "$f")"
  tmp="$f.part"
  if src="$(find_copy "$(basename "$path")" "$sum")"; then
    say "Copying $path"
    cp "$src" "$tmp"
  else
    say "Downloading $path ($((size / 1000000)) MB)"
    curl -fL --retry 3 --progress-bar -o "$tmp" "$url"
  fi
  if [ "$(sha256sum "$tmp" | cut -c1-64)" != "$sum" ]; then
    rm -f "$tmp"; say "The file $path did not match its checksum. Nothing was kept; run this again."; exit 1
  fi
  mv "$tmp" "$f"
done < "$HERE/models.txt"

# 6. A last check: the helper starts and finds every model.
reply="$(printf '{"op": "ping"}\n{"op": "quit"}\n' | REHEARSE_SPEECH_MODELS="$MODELS" "$VENV/bin/python" "$HERE/helper.py" | head -1)"
case "$reply" in
  *'"parakeet": true'*'"kokoro": true'*'"piper": true'*) say "Rehearse voice and mic are ready. Open Settings › Voice in Rehearse." ;;
  *) say "The helper did not find every model: $reply"; exit 1 ;;
esac
