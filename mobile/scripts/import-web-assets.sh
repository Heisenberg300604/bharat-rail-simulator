#!/bin/bash
# import-web-assets.sh — copy audio from the web project (models: scripts/convert-models.mjs)
# into the Unity project's Assets folder.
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
echo "--- Rail audio ---"
mkdir -p "$UNITY/Audio/Rail"
for f in "$WEB/audio/rail/"*.{mp3,wav,ogg} 2>/dev/null; do
    [ -f "$f" ] && cp -v "$f" "$UNITY/Audio/Rail/"
done

echo "--- Horn audio ---"
mkdir -p "$UNITY/Audio/Horns"
for f in "$WEB/audio/horns/"*.{mp3,wav,ogg} 2>/dev/null; do
    [ -f "$f" ] && cp -v "$f" "$UNITY/Audio/Horns/"
done

echo "--- Ambience audio ---"
mkdir -p "$UNITY/Audio/Ambience"
for f in "$WEB/audio/ambience/"*.{mp3,wav,ogg} 2>/dev/null; do
    [ -f "$f" ] && cp -v "$f" "$UNITY/Audio/Ambience/"
done

# ── Shared data (JSON) ──
echo "--- Shared data ---"
bash ../scripts/sync-shared.sh 2>/dev/null || echo "(sync-shared.sh not found, skipping JSON sync)"

echo ""
echo "=== Done! ==="
echo "Open Unity and refresh the project (Ctrl+R)."
echo "Then run: Bharat Rail > Setup Project"
