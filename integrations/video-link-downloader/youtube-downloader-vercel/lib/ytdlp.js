'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { AppError, mapYtDlpError } = require('./errors');

const ROOT = path.resolve(__dirname, '..');
const IS_WINDOWS = process.platform === 'win32';
const BIN_NAME = IS_WINDOWS ? 'yt-dlp.exe' : 'yt-dlp';
const BUNDLED_BIN = path.join(ROOT, 'bin', BIN_NAME);
const TMP_BIN = path.join(os.tmpdir(), BIN_NAME);
const COOKIE_FILE = path.join(os.tmpdir(), 'yt-downloader-cookies.txt');

const BIN_ASSETS = {
  'linux-x64': 'yt-dlp_linux',
  'linux-arm64': 'yt-dlp_linux_aarch64',
  'darwin-x64': 'yt-dlp_macos',
  'darwin-arm64': 'yt-dlp_macos',
  'win32-x64': 'yt-dlp.exe',
  'win32-arm64': 'yt-dlp.exe'
};

const INFO_TTL_MS = 10 * 60 * 1000;
const URL_TTL_MS = 5 * 60 * 1000;

let ytDlpPathPromise = null;
let cookiePathPromise = null;
let ffmpegPathCache;

/** 简单的进程内 TTL 缓存，减少重复解析与函数冷启动后的等待 */
class TtlCache {
  constructor(max = 80, ttl = INFO_TTL_MS) {
    this.max = max;
    this.ttl = ttl;
    this.map = new Map();
  }

  get(key) {
    const hit = this.map.get(key);
    if (!hit) return null;
    if (Date.now() > hit.expiresAt) {
      this.map.delete(key);
      return null;
    }
    return hit.value;
  }

  set(key, value) {
    if (this.map.size >= this.max) {
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
    }
    this.map.set(key, { value, expiresAt: Date.now() + this.ttl });
  }
}

const infoCache = new TtlCache(60, INFO_TTL_MS);
const urlCache = new TtlCache(120, URL_TTL_MS);

function exists(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function downloadBinary(dest) {
  const key = `${process.platform}-${process.arch}`;
  const asset = BIN_ASSETS[key];
  if (!asset) {
    throw new AppError(`暂不支持当前运行平台（${key}）`, {
      status: 500,
      code: 'PLATFORM_UNSUPPORTED',
      hint: '请手动放置 yt-dlp 并通过环境变量 YTDLP_PATH 指定路径。'
    });
  }

  const version = (process.env.YTDLP_VERSION || 'latest').trim();
  const url =
    version === 'latest'
      ? `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`
      : `https://github.com/yt-dlp/yt-dlp/releases/download/${encodeURIComponent(version)}/${asset}`;

  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(120000)
  });
  if (!response.ok || !response.body) {
    throw new Error(`下载 yt-dlp 失败：HTTP ${response.status}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  await fsp.writeFile(dest, buffer, { mode: 0o755 });
  await fsp.chmod(dest, 0o755);
  return dest;
}

/**
 * 解析 yt-dlp 可执行文件：
 * 1. 环境变量 YTDLP_PATH
 * 2. 构建期准备并打包进函数的 bin/yt-dlp
 * 3. /tmp 中的运行时回退副本（bin 缺失时自动下载）
 */
function getYtDlpPath() {
  if (!ytDlpPathPromise) {
    ytDlpPathPromise = (async () => {
      const candidates = [process.env.YTDLP_PATH, BUNDLED_BIN, TMP_BIN].filter(Boolean);
      for (const candidate of candidates) {
        if (exists(candidate)) return candidate;
      }
      console.warn('[engine] bin/yt-dlp 不存在，尝试在运行时下载到临时目录');
      return downloadBinary(TMP_BIN);
    })().catch((error) => {
      ytDlpPathPromise = null;
      throw new AppError('下载引擎未就绪，请稍后重试', {
        status: 503,
        code: 'ENGINE_MISSING',
        hint: '部署后首次请求可能需要初始化。若持续失败，请检查构建日志中 setup-binaries 是否成功。',
        detail: String(error && error.message)
      });
    });
  }
  return ytDlpPathPromise;
}

function getFfmpegPath() {
  if (ffmpegPathCache !== undefined) return ffmpegPathCache;

  const candidates = [
    process.env.FFMPEG_PATH,
    path.join(ROOT, 'bin', IS_WINDOWS ? 'ffmpeg.exe' : 'ffmpeg'),
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/usr/bin/ffmpeg'
  ];

  ffmpegPathCache = candidates.find((item) => item && fs.existsSync(item)) || null;
  return ffmpegPathCache;
}

/** 把环境变量中的 Cookie 写入临时目录（只在进程内写一次） */
function getCookiePath() {
  if (!cookiePathPromise) {
    cookiePathPromise = (async () => {
      const fileFromEnv = process.env.YOUTUBE_COOKIES_FILE;
      if (fileFromEnv && fs.existsSync(fileFromEnv)) return fileFromEnv;

      const base64 = (process.env.YOUTUBE_COOKIES_BASE64 || '').replace(/\s+/g, '');
      const raw = process.env.YOUTUBE_COOKIES || '';
      let content = raw;

      if (!content && base64) {
        try {
          content = Buffer.from(base64, 'base64').toString('utf8');
        } catch {
          content = '';
        }
      }

      if (!content || !/youtube\.com/i.test(content)) return null;

      await fsp.writeFile(COOKIE_FILE, content, { mode: 0o600 });
      return COOKIE_FILE;
    })().catch((error) => {
      console.warn('[engine] Cookie 写入失败：', error.message);
      return null;
    });
  }
  return cookiePathPromise;
}

async function buildCommonArgs() {
  const args = [
    '--ignore-config',
    '--no-warnings',
    '--no-playlist',
    '--no-check-certificates',
    '--no-progress',
    '--no-color',
    '--no-call-home',
    '--socket-timeout',
    '30',
    '--retries',
    '3',
    '--extractor-retries',
    '3'
  ];

  if (process.env.JS_RUNTIME !== 'off') {
    args.push('--js-runtimes', process.env.JS_RUNTIME || 'node');
  }

  const cookies = await getCookiePath();
  if (cookies) args.push('--cookies', cookies);

  if (process.env.YTDLP_PROXY) {
    args.push('--proxy', process.env.YTDLP_PROXY);
  }

  const clients = (process.env.YOUTUBE_PLAYER_CLIENTS || '').trim();
  if (clients) {
    args.push('--extractor-args', `youtube:player_client=${clients}`);
  }

  return args;
}

function collect(bin, args, { timeoutMs = 60000, maxOutput = 32 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(bin, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        env: { ...process.env, LC_ALL: 'C' }
      });
    } catch (error) {
      reject(
        new AppError('下载引擎启动失败', {
          status: 503,
          code: 'ENGINE_START_FAILED',
          detail: error.message
        })
      );
      return;
    }

    const stdout = [];
    const stderr = [];
    let stdoutSize = 0;
    let stderrSize = 0;
    let killedByTimeout = false;

    const timer = setTimeout(() => {
      killedByTimeout = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdoutSize += chunk.length;
      if (stdoutSize <= maxOutput) stdout.push(chunk);
      else child.kill('SIGKILL');
    });
    child.stderr.on('data', (chunk) => {
      if (stderrSize < 256 * 1024) {
        stderr.push(chunk);
        stderrSize += chunk.length;
      }
    });

    child.on('error', (error) => {
      clearTimeout(timer);
      reject(
        new AppError('下载引擎不可用', {
          status: 503,
          code: 'ENGINE_MISSING',
          hint: '请确认构建日志中 setup-binaries 步骤执行成功。',
          detail: error.message
        })
      );
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(stdout).toString('utf8');
      const err = Buffer.concat(stderr).toString('utf8');

      if (killedByTimeout) {
        reject(
          new AppError('处理超时，请稍后重试', {
            status: 504,
            code: 'ENGINE_TIMEOUT',
            hint: '视频较长或网络较慢时可能超时，可配置 YTDLP_PROXY 改善网络。'
          })
        );
        return;
      }

      if (code === 0) {
        resolve({ stdout: out, stderr: err });
        return;
      }

      if (/no such option: --js-runtimes|unrecognized arguments: --js-runtimes/i.test(err)) {
        const unsupported = new Error('JS_RUNTIME_UNSUPPORTED');
        unsupported.code = 'JS_RUNTIME_UNSUPPORTED';
        reject(unsupported);
        return;
      }

      reject(mapYtDlpError(err, '解析视频'));
    });
  });
}

async function execYtDlp(args, options) {
  const bin = await getYtDlpPath();
  const common = await buildCommonArgs();
  try {
    return await collect(bin, [...common, ...args], options);
  } catch (error) {
    // 旧版本 yt-dlp 不认识 --js-runtimes，自动降级重试一次
    if (error && error.code === 'JS_RUNTIME_UNSUPPORTED') {
      const filtered = [];
      for (let i = 0; i < common.length; i += 1) {
        if (common[i] === '--js-runtimes') {
          i += 1;
          continue;
        }
        filtered.push(common[i]);
      }
      return collect(bin, [...filtered, ...args], options);
    }
    throw error;
  }
}

function timeoutFromEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function pickThumbnail(info) {
  const candidates = [info.thumbnail, ...(Array.isArray(info.thumbnails) ? [...info.thumbnails].reverse().map((t) => t.url) : [])];
  return candidates.find((url) => typeof url === 'string' && /^https?:\/\//.test(url)) || '';
}

function normalizeFormats(formats) {
  if (!Array.isArray(formats)) return [];
  return formats.map((format) => ({
    format_id: format.format_id,
    ext: format.ext,
    height: format.height || 0,
    width: format.width || 0,
    vcodec: format.vcodec || 'none',
    acodec: format.acodec || 'none',
    filesize: format.filesize || format.filesize_approx || 0,
    tbr: format.tbr || 0,
    abr: format.abr || 0,
    fps: format.fps || 0,
    protocol: format.protocol || ''
  }));
}

/**
 * 解析视频元信息。结果缓存 10 分钟，避免前端切换格式时重复请求 YouTube。
 */
async function getVideoInfo(target) {
  const cacheKey = `info:${target.videoId}`;
  const cached = infoCache.get(cacheKey);
  if (cached) return cached;

  const { stdout } = await execYtDlp(['-J', '--no-playlist', target.canonicalUrl], {
    timeoutMs: timeoutFromEnv('YTDLP_INFO_TIMEOUT_MS', 60000),
    maxOutput: 40 * 1024 * 1024
  });

  let raw;
  try {
    raw = JSON.parse(stdout);
  } catch {
    throw new AppError('视频信息解析失败，请稍后重试', {
      status: 502,
      code: 'INFO_PARSE_FAILED'
    });
  }

  if (raw._type === 'playlist' || Array.isArray(raw.entries)) {
    throw new AppError('暂不支持播放列表，请粘贴单个视频链接', {
      status: 400,
      code: 'PLAYLIST_UNSUPPORTED'
    });
  }

  const liveStatus = raw.live_status || '';
  if (raw.is_live || liveStatus === 'is_live' || liveStatus === 'is_upcoming') {
    throw new AppError('暂不支持直播或即将开始的视频', {
      status: 400,
      code: 'LIVE_UNSUPPORTED',
      hint: '请等待直播结束并生成回放后再下载。'
    });
  }

  const info = {
    id: raw.id || target.videoId,
    title: raw.title || '未命名视频',
    author: raw.uploader || raw.channel || raw.creator || '未知作者',
    duration: Number(raw.duration) || 0,
    thumbnail: pickThumbnail(raw),
    isLive: Boolean(raw.is_live),
    formats: normalizeFormats(raw.formats)
  };

  if (!info.formats.length) {
    throw new AppError('没有获取到可下载的视频格式，请稍后重试', {
      status: 502,
      code: 'NO_FORMATS'
    });
  }

  infoCache.set(cacheKey, info);
  return info;
}

/**
 * 通过 yt-dlp 的 `-g` 获取真实媒体地址（由 yt-dlp 负责处理签名与 CDN 选择）。
 * 返回 1 个地址（独立音轨/渐进式视频）或 2 个地址（视频 + 音频）。
 */
async function resolveStreamUrls(target, selector) {
  const cacheKey = `urls:${target.videoId}:${selector}`;
  const cached = urlCache.get(cacheKey);
  if (cached) return cached;

  const { stdout } = await execYtDlp(['-g', '-f', selector, '--no-playlist', target.canonicalUrl], {
    timeoutMs: timeoutFromEnv('YTDLP_STREAM_TIMEOUT_MS', 60000),
    maxOutput: 2 * 1024 * 1024
  });

  const urls = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^https?:\/\//i.test(line));

  if (!urls.length) {
    throw new AppError('没有找到可用的下载地址，请更换清晰度或格式', {
      status: 502,
      code: 'NO_STREAM_URL'
    });
  }

  // 某些格式（如 HLS）会输出多行分片地址，这里只接受 1~2 个直链
  if (urls.length > 2) {
    throw new AppError('该视频的媒体格式暂不兼容，请更换清晰度', {
      status: 415,
      code: 'UNSUPPORTED_STREAM'
    });
  }

  urlCache.set(cacheKey, urls);
  return urls;
}

async function getEngineStatus() {
  const result = { ytdlp: null, ffmpeg: null };
  const bin = await getYtDlpPath().catch(() => null);
  if (bin) {
    result.ytdlp = await probeVersion(bin, ['--version'], (out) => out.trim().split(/\s+/).pop());
  }

  const ffmpeg = getFfmpegPath();
  if (ffmpeg) {
    result.ffmpeg = await probeVersion(ffmpeg, ['-version'], (out) => {
      const match = out.match(/ffmpeg version\s+(\S+)/i);
      return match ? match[1] : 'ffmpeg';
    });
  }

  return result;
}

function probeVersion(bin, args, parse) {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    let out = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve(null);
    }, 10000);

    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? parse(out) || null : null);
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

module.exports = {
  getYtDlpPath,
  getFfmpegPath,
  getVideoInfo,
  resolveStreamUrls,
  getEngineStatus
};
