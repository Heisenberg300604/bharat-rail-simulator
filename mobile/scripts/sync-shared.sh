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

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MOBILE_DIR="$(dirname "$SCRIPT_DIR")"
REPO_ROOT="$(dirname "$MOBILE_DIR")"
WEB_DIR="$REPO_ROOT/web"
SHARED_DIR="$REPO_ROOT/shared"
DATA_DIR="$MOBILE_DIR/Assets/_Game/Data"
TEST_DIR="$MOBILE_DIR/Assets/Tests/EditMode/TestData"

echo "=== Bharat Rail Simulator: sync shared data ==="

# Step 1: Generate shared/ from web
echo "[1/4] Generating shared data from web..."
cd "$WEB_DIR"
if [ -f "scripts/export-shared.mjs" ]; then
    node scripts/export-shared.mjs
else
    echo "WARNING: export-shared.mjs not found. Using existing shared/ data."
fi

# Step 2: Copy route and config data
echo "[2/4] Copying routes and config..."
mkdir -p "$DATA_DIR/Routes" "$DATA_DIR/Config" "$DATA_DIR/Network"

if [ -d "$SHARED_DIR/routes" ]; then
    cp -r "$SHARED_DIR/routes/"*.json "$DATA_DIR/Routes/" 2>/dev/null || true
fi
if [ -d "$SHARED_DIR/config" ]; then
    cp -r "$SHARED_DIR/config/"*.json "$DATA_DIR/Config/" 2>/dev/null || true
fi
if [ -d "$SHARED_DIR/network" ]; then
    cp -r "$SHARED_DIR/network/"*.json "$DATA_DIR/Network/" 2>/dev/null || true
fi

# Step 3: Copy golden tests
echo "[3/4] Copying golden tests..."
mkdir -p "$TEST_DIR"
if [ -d "$SHARED_DIR/golden-tests" ]; then
    cp -r "$SHARED_DIR/golden-tests/"*.json "$TEST_DIR/" 2>/dev/null || true
fi

# Step 4: Summary
echo "[4/4] Done."
echo ""
echo "Copied to:"
echo "  Routes:  $DATA_DIR/Routes/"
echo "  Config:  $DATA_DIR/Config/"
echo "  Network: $DATA_DIR/Network/"
echo "  Tests:   $TEST_DIR/"
echo ""
echo "Next: open Unity and run EditMode tests to verify golden tests pass."
