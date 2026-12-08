#!/bin/sh
# 发布沙箱构建脚本：安装三个子服务的依赖（主站本身零依赖）。
set -eu

export NPM_CONFIG_REGISTRY="${NPM_CONFIG_REGISTRY:-https://registry.npmjs.org/}"
# 微信读书使用 @sparticuz/chromium 内置内核，跳过 Playwright 浏览器下载。
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

cd "$(dirname "$0")/.."

echo "[deploy-setup] ai-canvas (zero dependencies)"
echo "[deploy-setup] video-link-downloader"
npm install --no-audit --no-fund --prefix integrations/video-link-downloader
echo "[deploy-setup] weread-web-node"
npm ci --no-audit --no-fund --prefix integrations/weread-web-node

echo "[deploy-setup] done"
