#!/bin/sh
# Trae FunctionWeb 启动脚本（POSIX sh）：前台运行并透传退出码
set -eu
cd "$(dirname "$0")"

export WEREAD_HOST='0.0.0.0'
export WEREAD_PORT="${PORT:-8000}"
export WEREAD_DATA_DIR="${TMPDIR:-/tmp}/weread-data"
export WEREAD_BROWSER_AUTO_INSTALL='1'
export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS='1'

mkdir -p "$WEREAD_DATA_DIR"
exec node server.js
