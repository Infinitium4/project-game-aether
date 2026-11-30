#!/usr/bin/env bash
# Régénère les trois propositions (Blender >= 4.2 via le module bpy).
set -e
PY="${PYTHON:-python}"
for i in a b c; do "$PY" -I "$(dirname "$0")/build.py" $i --samples "${SAMPLES:-64}" "$@"; done
