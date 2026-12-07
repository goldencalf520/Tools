'use strict';

const path = require('path');

const PKG_DIR = path.dirname(require.resolve('@sparticuz/chromium/package.json'));
const BIN_DIR = path.join(PKG_DIR, 'bin');
let ready = null;

function inflate(file) {
  const mod = require(path.join(PKG_DIR, 'build', 'lambdafs.js'));
  return (mod.default || mod).inflate(file);
}

// 解压随包内置的 Chromium 与 AL2 系统库（兼容 Debian 11 / glibc 2.31）
async function ensureBrowser(log) {
  if (ready) return ready;
  ready = (async () => {
    const chromium = require('@sparticuz/chromium');
    if (log) log('🔧 正在解压内置浏览器，首次约 20–40 秒…');
    await inflate(path.join(BIN_DIR, 'al2.tar.br'));
    const osLibs = path.join(__dirname, '..', 'os-libs');
    process.env.LD_LIBRARY_PATH = [osLibs, '/tmp/al2/lib', process.env.LD_LIBRARY_PATH]
      .filter(Boolean)
      .join(':');
    process.env.FONTCONFIG_PATH = '/tmp/fonts';
    const executablePath = await chromium.executablePath();
    const args = [...chromium.args];
    for (const extra of ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']) {
      if (!args.includes(extra)) args.push(extra);
    }
    if (log) log('✅ 内置浏览器已就绪');
    return { executablePath, args };
  })();
  try {
    return await ready;
  } catch (e) {
    ready = null;
    throw new Error(`内置浏览器准备失败：${e.message}`);
  }
}

module.exports = { ensureBrowser };
