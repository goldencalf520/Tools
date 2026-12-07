#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export WEREAD_HOST="${WEREAD_HOST:-127.0.0.1}"
export WEREAD_PORT="${WEREAD_PORT:-8000}"
echo "打开 http://${WEREAD_HOST}:${WEREAD_PORT}"
exec node server.js
