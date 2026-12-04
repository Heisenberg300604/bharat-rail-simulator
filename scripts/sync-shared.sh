#!/usr/bin/env bash
# sync-shared.sh — Copy shared/ outputs to mobile/Assets/_Game/Data/
#
# Usage: ./scripts/sync-shared.sh
#   (run from repo root, after: cd web && node scripts/export-shared.mjs)

set -euo pipefail
cd "$(dirname "$0")/.."

SHARED="shared"
MOBILE="mobile/Assets/_Game/Data"
TESTS="mobile/Assets/Tests/EditMode/TestData"

echo "Syncing shared/ -> mobile..."

# Config
mkdir -p "$MOBILE/Config"
cp "$SHARED/config/game-config.json" "$MOBILE/Config/"
echo "  config -> $MOBILE/Config/"

# Network
mkdir -p "$MOBILE/Network"
cp "$SHARED/network/india-network.json" "$MOBILE/Network/"
echo "  network -> $MOBILE/Network/"

# Routes (if any)
if [ -d "$SHARED/routes" ] && ls "$SHARED/routes/"*.json &>/dev/null; then
  mkdir -p "$MOBILE/Routes"
  cp "$SHARED/routes/"*.json "$MOBILE/Routes/"
  echo "  routes -> $MOBILE/Routes/"
fi

# Golden tests -> test data
mkdir -p "$TESTS"
cp "$SHARED/golden-tests/"*.json "$TESTS/"
echo "  golden-tests -> $TESTS/"

# Also keep a copy in Data for runtime reference
mkdir -p "$MOBILE/GoldenTests"
cp "$SHARED/golden-tests/"*.json "$MOBILE/GoldenTests/"
echo "  golden-tests -> $MOBILE/GoldenTests/"

echo "Done."
