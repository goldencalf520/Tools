#!/bin/sh
# 一键构建：语法检查 + 产出可直接运行的 dist/
# 运行时不依赖 npm install（零第三方依赖，Node 20 自带全部能力）。
set -eu

cd "$(dirname "$0")"

command -v node >/dev/null 2>&1 || {
  echo "[build] 缺少 Node.js，请安装 Node.js 20 或更高版本" >&2
  exit 1
}

node -e 'const major = Number(process.versions.node.split(".")[0]); if (major < 20) { console.error("[build] 需要 Node.js 20+，当前 " + process.versions.node); process.exit(1); }'

echo "[build] 语法检查"
node --check server.js
for file in lib/*.js lib/xhs/*.js scripts/*.mjs; do
  [ -f "$file" ] || continue
  node --check "$file"
done

echo "[build] 产出 dist/"
rm -rf dist
mkdir -p dist
cp server.js package.json run.sh dist/
cp -R lib web dist/
if [ -d xhs-assets ]; then
  cp -R xhs-assets dist/
fi
chmod 755 dist/run.sh

test -f dist/server.js
test -f dist/web/index.html
test -f dist/run.sh

echo "[build] 完成：dist/"
