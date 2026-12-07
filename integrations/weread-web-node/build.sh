#!/bin/sh
# Trae FunctionWeb 构建脚本（POSIX sh，仅供部署使用）
set -eu

export NPM_CONFIG_REGISTRY='https://registry.npmjs.org/'
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

npm ci --registry='https://registry.npmjs.org/'
npm prune --omit=dev

rm -rf dist
mkdir -p dist

cp -R server.js lib public assets package.json package-lock.json run.sh dist/
chmod 755 dist/run.sh

# 补齐容器缺失的 Debian 11 (bullseye) NSPR / NSS 动态库，保证 HTTPS 正常
mkdir -p dist/os-libs
download_deb() {
  out="$1"; shift
  for url in "$@"; do
    if curl -fsSL --max-time 180 -o "$out" "$url"; then return 0; fi
  done
  return 1
}
if download_deb /tmp/libnspr4.deb \
  'https://mirrors.tuna.tsinghua.edu.cn/debian/pool/main/n/nspr/libnspr4_4.29-1_amd64.deb' \
  'https://deb.debian.org/debian/pool/main/n/nspr/libnspr4_4.29-1_amd64.deb'; then
  rm -rf /tmp/nspr-root && mkdir -p /tmp/nspr-root
  dpkg-deb -x /tmp/libnspr4.deb /tmp/nspr-root
  cp -a /tmp/nspr-root/usr/lib/x86_64-linux-gnu/libnspr4.so \
        /tmp/nspr-root/usr/lib/x86_64-linux-gnu/libplc4.so \
        /tmp/nspr-root/usr/lib/x86_64-linux-gnu/libplds4.so dist/os-libs/
fi
if download_deb /tmp/libnss3.deb \
  'https://mirrors.tuna.tsinghua.edu.cn/debian/pool/main/n/nss/libnss3_3.61-1%2Bdeb11u3_amd64.deb' \
  'https://deb.debian.org/debian/pool/main/n/nss/libnss3_3.61-1%2Bdeb11u3_amd64.deb'; then
  rm -rf /tmp/nss-root && mkdir -p /tmp/nss-root
  dpkg-deb -x /tmp/libnss3.deb /tmp/nss-root
  find /tmp/nss-root -name '*.so*' -type f -exec cp -a {} dist/os-libs/ \;
fi

# 浏览器内核不随包上传（体积过大），由运行时从包内解压 @sparticuz/chromium
mv node_modules dist/node_modules
npm cache clean --force >/dev/null 2>&1 || true
