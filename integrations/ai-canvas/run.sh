#!/bin/sh
# 线上启动脚本（POSIX sh）。平台注入 PORT，默认 8000。
set -eu

cd "$(dirname "$0")"
export PORT="${PORT:-8000}"
export NODE_ENV="${NODE_ENV:-production}"

echo "[run] ai-canvas on 0.0.0.0:${PORT}"
exec node server.js
