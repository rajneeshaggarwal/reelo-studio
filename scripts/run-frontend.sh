#!/usr/bin/env bash
# Starts the Vite dev server, which proxies /api and /files to the backend on :8080.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/frontend"

if [[ ! -d node_modules ]]; then
  echo "Installing frontend dependencies..."
  npm install --no-audit --no-fund
fi

echo "Reelo web UI: http://localhost:5173"
exec npm run dev -- --host 127.0.0.1
