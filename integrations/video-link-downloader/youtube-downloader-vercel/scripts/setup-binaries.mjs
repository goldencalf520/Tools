#!/usr/bin/env node
/**
 * 构建期准备外部可执行文件：yt-dlp 与 ffmpeg。
 *
 * Vercel 的 Serverless 函数运行在只读文件系统中，无法在运行时可靠地下载二进制，
 * 因此在 `npm install` / `npm run build` 阶段把对应平台的二进制放进 bin/ 目录，
 * 再由 vercel.json 的 includeFiles 一起打包进函数。
 */
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN_DIR = path.join(ROOT, 'bin');
const IS_WINDOWS = process.platform === 'win32';
const PLATFORM_KEY = `${process.platform}-${process.arch}`;

const YTDLP_VERSION = (process.env.YTDLP_VERSION || 'latest').trim();
const FFMPEG_RELEASE = (process.env.FFMPEG_RELEASE || 'b6.1.1').trim();

const YTDLP_ASSETS = {
  'linux-x64': 'yt-dlp_linux',
  'linux-arm64': 'yt-dlp_linux_aarch64',
  'darwin-x64': 'yt-dlp_macos',
  'darwin-arm64': 'yt-dlp_macos',
  'win32-x64': 'yt-dlp.exe',
  'win32-arm64': 'yt-dlp.exe'
};

const FFMPEG_ASSETS = {
  'linux-x64': 'ffmpeg-linux-x64.gz',
  'linux-arm64': 'ffmpeg-linux-arm64.gz',
  'darwin-x64': 'ffmpeg-darwin-x64.gz',
  'darwin-arm64': 'ffmpeg-darwin-arm64.gz',
  'win32-x64': 'ffmpeg-win32-x64.gz'
};

function buildYtDlpUrl() {
  if (process.env.YTDLP_DOWNLOAD_URL) return process.env.YTDLP_DOWNLOAD_URL;
  const asset = YTDLP_ASSETS[PLATFORM_KEY];
  if (!asset) return '';
  const base = 'https://github.com/yt-dlp/yt-dlp/releases';
  return YTDLP_VERSION === 'latest'
    ? `${base}/latest/download/${asset}`
    : `${base}/download/${encodeURIComponent(YTDLP_VERSION)}/${asset}`;
}

function buildFfmpegUrl() {
  if (process.env.FFMPEG_DOWNLOAD_URL) return process.env.FFMPEG_DOWNLOAD_URL;
  const asset = FFMPEG_ASSETS[PLATFORM_KEY];
  if (!asset) return '';
  return `https://github.com/eugeneware/ffmpeg-static/releases/download/${encodeURIComponent(FFMPEG_RELEASE)}/${asset}`;
}

function parseVersion(output) {
  const ffmpeg = output.match(/ffmpeg version (\S+)/i);
  if (ffmpeg) return ffmpeg[1];
  const firstLine = output.split('\n')[0].trim();
  return firstLine ? firstLine.split(/\s+/).filter(Boolean).pop() : null;
}

function runVersion(binPath, args) {
  return new Promise((resolve) => {
    const child = spawn(binPath, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    let out = '';
    // macOS 首次执行新二进制可能触发系统校验，耗时可达一分钟，这里放宽到 120 秒
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve(null);
    }, 120000);

    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const value = code === 0 ? parseVersion(out) : null;
      resolve(value || null);
    });
  });
}

async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

async function download(url, dest, attempt = 1) {
  const maxAttempts = 4;
  try {
    console.log(`[setup] 下载 (${attempt}/${maxAttempts}): ${url}`);
    const response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(240000),
      headers: { 'user-agent': 'youtube-downloader-vercel-build' }
    });

    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status}`);
    }

    const total = Number(response.headers.get('content-length') || 0);
    let received = 0;

    const fileStream = createWriteStream(dest, { mode: 0o755 });
    const reader = response.body.getReader();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.length;
      if (!fileStream.write(value)) {
        await new Promise((resolve) => fileStream.once('drain', resolve));
      }
      if (total > 0) {
        const percent = ((received / total) * 100).toFixed(0);
        process.stdout.write(`\r[setup] ${(received / 1024 / 1024).toFixed(1)} / ${(total / 1024 / 1024).toFixed(1)} MB (${percent}%)`);
      }
    }

    await new Promise((resolve, reject) => {
      fileStream.end((err) => (err ? reject(err) : resolve()));
    });
    if (total > 0) process.stdout.write('\n');
    await fs.chmod(dest, 0o755);
  } catch (error) {
    if (attempt >= maxAttempts) throw error;
    const delay = attempt * 1500;
    console.warn(`\n[setup] 下载失败：${error.message}，${delay}ms 后重试`);
    await new Promise((resolve) => setTimeout(resolve, delay));
    return download(url, dest, attempt + 1);
  }
}

async function installTool({ name, binName, url, gzip, verifyArgs, marker }) {
  const target = path.join(BIN_DIR, binName);
  const markerFile = path.join(BIN_DIR, `.${name}-version`);
  const temp = `${target}.download`;

  if (await exists(target)) {
    const installed = await runVersion(target, verifyArgs);
    const recorded = await fs.readFile(markerFile, 'utf8').catch(() => '');
    if (installed && (marker.endsWith(':latest') || recorded.trim() === marker)) {
      console.log(`[setup] ${name} 已就绪（${installed}），跳过下载`);
      return;
    }
    console.warn(`[setup] 现有 ${name} 不可用或版本不匹配，重新下载`);
    await fs.rm(target, { force: true });
  }

  if (!url) {
    throw new Error(`[setup] 当前平台（${PLATFORM_KEY}）没有预置 ${name} 下载地址，请手动放到 bin/${binName} 或设置对应下载地址环境变量。`);
  }

  try {
    await fs.rm(temp, { force: true });
    await download(url, temp);

    if (gzip) {
      const compressed = await fs.readFile(temp);
      await fs.writeFile(target, gunzipSync(compressed), { mode: 0o755 });
      await fs.rm(temp, { force: true });
    } else {
      await fs.rename(temp, target);
    }

    await fs.chmod(target, 0o755);
    const verified = await runVersion(target, verifyArgs);
    if (!verified) {
      await fs.rm(target, { force: true });
      throw new Error('文件已下载但无法执行，请检查平台或版本是否正确');
    }

    await fs.writeFile(markerFile, marker);
    console.log(`[setup] ${name} ${verified} 已就绪：bin/${binName}`);
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw new Error(`[setup] 准备 ${name} 失败：${error.message}`);
  }
}

/** 清理上次中断留下的半成品文件，避免被 includeFiles 误打包 */
async function cleanStaleDownloads() {
  const entries = await fs.readdir(BIN_DIR).catch(() => []);
  await Promise.all(
    entries
      .filter((name) => name.endsWith('.download'))
      .map((name) => fs.rm(path.join(BIN_DIR, name), { force: true }))
  );
}

async function main() {
  await fs.mkdir(BIN_DIR, { recursive: true });
  await cleanStaleDownloads();

  await installTool({
    name: 'yt-dlp',
    binName: IS_WINDOWS ? 'yt-dlp.exe' : 'yt-dlp',
    url: buildYtDlpUrl(),
    gzip: false,
    verifyArgs: ['--version'],
    marker: `${YTDLP_VERSION}:${YTDLP_ASSETS[PLATFORM_KEY] || 'custom'}`
  });

  await installTool({
    name: 'ffmpeg',
    binName: IS_WINDOWS ? 'ffmpeg.exe' : 'ffmpeg',
    url: buildFfmpegUrl(),
    gzip: true,
    verifyArgs: ['-version'],
    marker: `${FFMPEG_RELEASE}:${FFMPEG_ASSETS[PLATFORM_KEY] || 'custom'}`
  });
}

main().catch((error) => {
  console.error(error.message || error);
  console.error(
    '\n提示：构建环境需要访问 github.com。若网络受限，可设置完整下载地址后重试：\n' +
      '  YTDLP_DOWNLOAD_URL=https://你的镜像/yt-dlp_macos npm install\n' +
      '  FFMPEG_DOWNLOAD_URL=https://你的镜像/ffmpeg-darwin-arm64.gz npm install'
  );
  process.exit(1);
});
