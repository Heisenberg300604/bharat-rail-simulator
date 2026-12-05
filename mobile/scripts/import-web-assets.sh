#!/bin/bash
# import-web-assets.sh — copy GLB models and audio from the web project
# into the Unity project's Assets folder.
# Run from the mobile/ directory.

set -e

WEB="../web/public/assets"
UNITY="Assets/_Game"

echo "=== Importing web assets into Unity project ==="

# ── GLB Models ──
echo "--- Locomotive models ---"
mkdir -p "$UNITY/Models/Locomotive"
for f in "$WEB/models/locomotive/"*.glb; do
    [ -f "$f" ] && cp -v "$f" "$UNITY/Models/Locomotive/"
done

echo "--- Coach/stock models ---"
mkdir -p "$UNITY/Models/Stock"
for f in "$WEB/models/stock/"*.glb; do
    [ -f "$f" ] && cp -v "$f" "$UNITY/Models/Stock/"
done

echo "--- Station models ---"
mkdir -p "$UNITY/Models/Station"
for f in "$WEB/models/station/"*.glb; do
    [ -f "$f" ] && cp -v "$f" "$UNITY/Models/Station/"
done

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
