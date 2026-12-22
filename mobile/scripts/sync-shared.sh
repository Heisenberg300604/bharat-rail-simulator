#!/bin/bash
# Sync shared data from the web game to the mobile Unity project.
# Run from the mobile/ directory.
#
# Usage: ./scripts/sync-shared.sh
#
# Prerequisites:
#   - Node.js installed
#   - web/scripts/export-shared.mjs exists and works
#   - Unity project at mobile/Assets/_Game/Data/
#
# WEB_DIR=<dir>/web syncs from another copy of web/ (e.g. `git archive <commit> web | tar -x -C <dir>` when web/src
# holds unfinished work): node_modules and the current web/scripts must be in it, and <dir>/mobile must link to this
# folder (some recorders write here). <dir>/shared is copied to shared/.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MOBILE_DIR="$(dirname "$SCRIPT_DIR")"
REPO_ROOT="$(dirname "$MOBILE_DIR")"
export WEB_DIR="${WEB_DIR:-$REPO_ROOT/web}"
SHARED_DIR="$REPO_ROOT/shared"
DATA_DIR="$MOBILE_DIR/Assets/_Game/Data"
TEST_DIR="$MOBILE_DIR/Assets/Tests/EditMode/TestData"

echo "=== Bharat Rail Simulator: sync shared data ==="

# Step 1: Generate shared/ from web
echo "[1/6] Generating shared data from web..."
cd "$WEB_DIR"
if [ -f "scripts/export-shared.mjs" ]; then
    node scripts/export-shared.mjs
else
    echo "WARNING: export-shared.mjs not found. Using existing shared/ data."
fi
# Golden data recorded by running the web simulation modules (one script per area).
for g in scripts/golden/*.mjs; do
    echo "  golden: $g"
    node "$g"
done

if [ "$WEB_DIR" != "$REPO_ROOT/web" ]; then
    rsync -a --delete "$(dirname "$WEB_DIR")/shared/" "$SHARED_DIR/"
fi

# Step 2: Copy route and config data
echo "[2/6] Copying routes and config..."
ROUTES_DEST="$DATA_DIR/Resources/Routes"
mkdir -p "$ROUTES_DEST" "$DATA_DIR/Config" "$DATA_DIR/Network"

# Routes go under Resources/ so Unity can Resources.Load<TextAsset>("Routes/net-ndls-agc").
# Remove stale net-*.json first, so deleted legs do not linger (existing .meta files, and so
# their GUIDs, are kept for routes that still exist; orphaned .meta files are removed below).
rm -f "$ROUTES_DEST"/net-*.json
if [ -d "$SHARED_DIR/routes" ]; then
    cp "$SHARED_DIR/routes/"net-*.json "$ROUTES_DEST/"
fi
for m in "$ROUTES_DEST"/net-*.json.meta; do
    [ -e "$m" ] && [ ! -e "${m%.meta}" ] && rm -f "$m"
done
if [ -d "$SHARED_DIR/config" ]; then
    cp "$SHARED_DIR/config/"*.json "$DATA_DIR/Config/"
fi
if [ -d "$SHARED_DIR/network" ]; then
    cp "$SHARED_DIR/network/"*.json "$DATA_DIR/Network/"
fi

# Step 3: Copy golden tests
echo "[3/6] Copying golden tests..."
mkdir -p "$TEST_DIR"
if [ -d "$SHARED_DIR/golden-tests" ]; then
    cp "$SHARED_DIR/golden-tests/"*.json "$TEST_DIR/"
fi

# Step 4: 3D models (web GLBs -> plain GLBs glTFast reads: meshopt decoded, WebP -> JPEG/PNG)
echo "[4/6] Converting 3D models..."
cd "$MOBILE_DIR"
node scripts/convert-models.mjs
# meshes the web builds in code and the app loads (golden/vans.mjs: the Utkrisht SLR's close-up body)
cp "$SHARED_DIR/models/"*.bytes "$MOBILE_DIR/Assets/Resources/Models/Stock/"

# Step 5: sounds (web MP3/FLAC -> WAV sources Unity encodes per platform; web loops baked seamless; index JSONs,
# CREDITS.md and the audio manifest shared/audio/audio.json -> Assets/_Game/Audio/Resources/Audio/)
echo "[5/6] Converting sounds..."
cd "$MOBILE_DIR"
node scripts/convert-audio.mjs

# Step 6: Summary
echo "[6/6] Done."
echo ""
echo "Copied to:"
echo "  Routes:  $ROUTES_DEST/ ($(ls "$ROUTES_DEST"/net-*.json | wc -l | tr -d " ") files)"
echo "  Config:  $DATA_DIR/Config/"
echo "  Network: $DATA_DIR/Network/"
echo "  Tests:   $TEST_DIR/"
echo "  Models:  $MOBILE_DIR/Assets/Resources/Models/"
echo "  Audio:   $MOBILE_DIR/Assets/_Game/Audio/Resources/Audio/"
echo ""
echo "Next: open Unity and run EditMode tests to verify golden tests pass."
