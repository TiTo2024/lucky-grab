#!/usr/bin/env bash
# Start the local Vercel development environment.
set -e
cd "$(dirname "$0")"

echo ""
echo "  ============================================"
echo "     LUCKY GRAB  |  Local Vercel development"
echo "  ============================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "  [X] Node.js is not installed."
  echo ""
  echo "  1) Visit https://nodejs.org"
  echo "  2) Install Node.js 24.x"
  echo "  3) Reopen the terminal and run ./start.sh"
  echo ""
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "  Installing dependencies..."
  npm install --no-audit --no-fund
fi

echo "  Starting Vercel local development. (Press Ctrl + C to stop)"
echo ""
exec npm run dev
