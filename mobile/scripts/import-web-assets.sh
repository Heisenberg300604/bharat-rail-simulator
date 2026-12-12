#!/bin/bash
# import-web-assets.sh — bring the web project's assets into the Unity project: everything goes through
# scripts/sync-shared.sh (exported data, models via scripts/convert-models.mjs, sounds via scripts/convert-audio.mjs).
# Run from the mobile/ directory.

set -e

WEB="../web/public/assets"
UNITY="Assets/_Game"

echo "=== Importing web assets into Unity project ==="

# ── GLB Models ──
# Models are NOT copied raw (they use meshopt + WebP, which glTFast does not read without extra
# packages): scripts/convert-models.mjs writes plain copies to Assets/Resources/Models/.
echo "--- Models: run node scripts/convert-models.mjs ---"

# ── Audio ──
# Sounds are NOT copied raw: scripts/convert-audio.mjs decodes the web MP3/FLAC files to WAV sources (Unity encodes
# them per platform, see Assets/Editor/AudioImportSettings.cs), bakes the web's seamless loops and copies the index
# JSONs and CREDITS.md into Assets/_Game/Audio/Resources/Audio/. It needs ../shared/audio/audio.json
# (web/scripts/export-shared.mjs), so the shared-data sync below runs it.
echo "--- Audio: run by sync-shared.sh (node scripts/convert-audio.mjs) ---"

# ── Shared data (JSON) ──
echo "--- Shared data ---"
bash "$(dirname "$0")/sync-shared.sh"

echo ""
echo "=== Done! ==="
echo "Open Unity and refresh the project (Ctrl+R)."
echo "Then run: Bharat Rail > Setup Project"
