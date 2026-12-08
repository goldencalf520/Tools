'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { pipeline } = require('node:stream/promises');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const APP_ROOT = __dirname;
const PUBLIC_DIR = path.join(APP_ROOT, 'public');
const LOCAL_BIN_DIR = path.join(APP_ROOT, 'bin');
const TMP_ROOT = path.join(process.env.TMPDIR || os.tmpdir(), 'video-link-downloader');
const ENGINE_DIR = path.join(TMP_ROOT, 'engine');
const JOB_ROOT = path.join(TMP_ROOT, 'jobs');

const MAX_ACTIVE_JOBS = 3;
const JOB_TTL_MS = 60 * 60 * 1000;
const INFO_TIMEOUT_MS = 18 * 1000;
// 小红书笔记解析经常要 30 秒以上（老笔记尤其慢），单独放宽。
const INFO_TIMEOUT_XHS_MS = 75 * 1000;

for (const dir of [TMP_ROOT, ENGINE_DIR, JOB_ROOT]) {
  fs.mkdirSync(dir, { recursive: true });
}

/* ------------------------------------------------------------------ *
 * 引擎准备：优先使用系统已有的 yt-dlp / ffmpeg，没有则自动下载到临时目录
 * ------------------------------------------------------------------ */

const YTDLP_ASSETS = {
  'linux-x64': 'yt-dlp_linux',
  'linux-arm64': 'yt-dlp_linux_aarch64',
  'darwin-x64': 'yt-dlp_macos',
  'darwin-arm64': 'yt-dlp_macos',
  'win32-x64': 'yt-dlp.exe',
  'win32-arm64': 'yt-dlp.exe'
};

const FFMPEG_RELEASE = 'b6.1.1';
const FFMPEG_ASSETS = {
  'linux-x64': `https://github.com/eugeneware/ffmpeg-static/releases/download/${FFMPEG_RELEASE}/ffmpeg-linux-x64.gz`,
  'linux-arm64': `https://github.com/eugeneware/ffmpeg-static/releases/download/${FFMPEG_RELEASE}/ffmpeg-linux-arm64.gz`,
  'darwin-x64': `https://github.com/eugeneware/ffmpeg-static/releases/download/${FFMPEG_RELEASE}/ffmpeg-darwin-x64.gz`,
  'darwin-arm64': `https://github.com/eugeneware/ffmpeg-static/releases/download/${FFMPEG_RELEASE}/ffmpeg-darwin-arm64.gz`,
  'win32-x64': `https://github.com/eugeneware/ffmpeg-static/releases/download/${FFMPEG_RELEASE}/ffmpeg-win32-x64.gz`
};

const platformKey = `${process.platform}-${process.arch}`;
const isWindows = process.platform === 'win32';

const YTDLP_BINARY_SUFFIX = {
  'linux-x64': 'linux-x64',
  'linux-arm64': 'linux-arm64',
  'darwin-x64': 'macos-universal2',
  'darwin-arm64': 'macos-universal2',
  'win32-x64': 'windows-x64'
};

// 构建时通过 npm 安装的平台二进制，部署环境优先使用，避免运行时下载 GitHub。
function bundledYtDlpPath() {
  const suffix = YTDLP_BINARY_SUFFIX[platformKey];
  if (!suffix) return null;
  try {
    const pkgJson = require.resolve(`@involvex/yt-dlp-binary-${suffix}/package.json`);
    return path.join(path.dirname(pkgJson), isWindows ? 'yt-dlp.exe' : 'yt-dlp');
  } catch {
    return null;
  }
}

function bundledFfmpegPath() {
  try {
    const installer = require('@ffmpeg-installer/ffmpeg');
    return installer && installer.path ? installer.path : null;
  } catch {
    return null;
  }
}

const engine = {
  preparing: false,
  ready: false,
  error: null,
  ytdlp: { status: 'pending', path: null, version: null, source: null },
  ffmpeg: { status: 'pending', path: null, version: null, source: null }
};
let enginePromise = null;

function runCapture(bin, args, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    let child;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try { child && child.kill('SIGKILL'); } catch { /* ignore */ }
      finish({ ok: false, code: null, stdout, stderr, error: 'timeout' });
    }, timeoutMs);

    try {
      child = spawn(bin, args, { windowsHide: true });
    } catch (err) {
      finish({ ok: false, code: null, stdout, stderr, error: err.message });
      return;
    }
    child.stdout.on('data', (chunk) => { stdout = (stdout + chunk).slice(-64 * 1024); });
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-64 * 1024); });
    child.on('error', (err) => finish({ ok: false, code: null, stdout, stderr, error: err.message }));
    child.on('close', (code) => finish({ ok: code === 0, code, stdout, stderr, error: null }));
  });
}

function downloadFile(url, destPath, onProgress, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const request = client.get(url, {
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; video-link-downloader/1.0)',
        accept: '*/*'
      }
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) {
          reject(new Error('下载重定向次数过多'));
          return;
        }
        const next = new URL(res.headers.location, url).toString();
        resolve(downloadFile(next, destPath, onProgress, redirectsLeft - 1));
        return;
      }
      if (status !== 200) {
        res.resume();
        reject(new Error(`下载引擎失败（HTTP ${status}）`));
        return;
      }
      const total = Number(res.headers['content-length']) || 0;
      let received = 0;
      res.on('data', (chunk) => {
        received += chunk.length;
        if (onProgress) onProgress(received, total);
      });
      pipeline(res, fs.createWriteStream(destPath)).then(resolve).catch(reject);
    });
    request.on('error', reject);
    request.setTimeout(240 * 1000, () => request.destroy(new Error('下载引擎超时')));
  });
}

async function makeExecutable(filePath) {
  if (!isWindows) await fsp.chmod(filePath, 0o755);
}

async function probeBinary(candidate) {
  if (!candidate) return null;
  try {
    await fsp.access(candidate, fs.constants.X_OK);
  } catch {
    return null;
  }
  const result = await runCapture(candidate, ['--version'], 20000);
  if (!result.ok) return null;
  const version = (result.stdout.split('\n')[0] || '').trim() || 'unknown';
  return { path: candidate, version };
}

async function probeFfmpeg(candidate) {
  if (!candidate) return null;
  try {
    await fsp.access(candidate, fs.constants.X_OK);
  } catch {
    return null;
  }
  const result = await runCapture(candidate, ['-version'], 20000);
  if (!result.ok) return null;
  const line = (result.stdout.split('\n')[0] || '').trim();
  return { path: candidate, version: line.replace(/^ffmpeg version\s*/i, '').split(' ')[0] || 'unknown' };
}

async function probeFromPath(name) {
  const finder = isWindows ? 'where' : 'which';
  const result = await runCapture(finder, [name], 5000);
  if (!result.ok) return null;
  const first = result.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
  return first || null;
}

async function resolveYtDlp() {
  const candidates = [
    process.env.YTDLP_PATH,
    path.join(LOCAL_BIN_DIR, isWindows ? 'yt-dlp.exe' : 'yt-dlp'),
    bundledYtDlpPath(),
    path.join(ENGINE_DIR, isWindows ? 'yt-dlp.exe' : 'yt-dlp'),
    await probeFromPath('yt-dlp')
  ].filter(Boolean);

  for (const candidate of candidates) {
    const found = await probeBinary(candidate);
    if (found) {
      engine.ytdlp = {
        status: 'ready',
        path: found.path,
        version: found.version,
        source: found.path.startsWith(APP_ROOT) ? 'bundled' : 'local'
      };
      return found.path;
    }
  }

  const asset = YTDLP_ASSETS[platformKey];
  if (!asset) throw new Error(`暂不支持当前平台（${platformKey}）自动准备 yt-dlp`);

  const url = process.env.YTDLP_URL
    || `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`;
  const target = path.join(ENGINE_DIR, isWindows ? 'yt-dlp.exe' : 'yt-dlp');
  engine.ytdlp = { status: 'downloading', path: null, version: null, source: 'download' };

  await downloadFile(url, target);
  await makeExecutable(target);

  const verified = await probeBinary(target);
  if (!verified) throw new Error('yt-dlp 下载完成但无法运行');
  engine.ytdlp = { status: 'ready', path: verified.path, version: verified.version, source: 'downloaded' };
  return verified.path;
}

async function resolveFfmpeg() {
  const candidates = [
    process.env.FFMPEG_PATH,
    path.join(LOCAL_BIN_DIR, isWindows ? 'ffmpeg.exe' : 'ffmpeg'),
    bundledFfmpegPath(),
    path.join(ENGINE_DIR, isWindows ? 'ffmpeg.exe' : 'ffmpeg'),
    await probeFromPath('ffmpeg')
  ].filter(Boolean);

  for (const candidate of candidates) {
    const found = await probeFfmpeg(candidate);
    if (found) {
      engine.ffmpeg = {
        status: 'ready',
        path: found.path,
        version: found.version,
        source: found.path.startsWith(APP_ROOT) ? 'bundled' : 'local'
      };
      return found.path;
    }
  }

  const url = process.env.FFMPEG_URL || FFMPEG_ASSETS[platformKey];
  if (!url) {
    engine.ffmpeg = { status: 'missing', path: null, version: null, source: null };
    return null;
  }

  const target = path.join(ENGINE_DIR, isWindows ? 'ffmpeg.exe' : 'ffmpeg');
  const gzPath = `${target}.gz`;
  engine.ffmpeg = { status: 'downloading', path: null, version: null, source: 'download' };

  try {
    await downloadFile(url, gzPath);
    await pipeline(fs.createReadStream(gzPath), zlib.createGunzip(), fs.createWriteStream(target));
    await fsp.unlink(gzPath).catch(() => {});
    await makeExecutable(target);
    const verified = await probeFfmpeg(target);
    if (!verified) throw new Error('ffmpeg 下载完成但无法运行');
    engine.ffmpeg = { status: 'ready', path: verified.path, version: verified.version, source: 'downloaded' };
    return verified.path;
  } catch (err) {
    // ffmpeg 只影响高清合并与 MP3 转码，失败时降级而不是让整个服务不可用。
    engine.ffmpeg = { status: 'missing', path: null, version: null, source: null, warning: err.message };
    return null;
  }
}

async function prepareEngine() {
  engine.preparing = true;
  engine.error = null;
  engine.ready = false;
  try {
    await resolveYtDlp();
    await resolveFfmpeg();
    engine.ready = true;
  } catch (err) {
    engine.error = err.message;
  } finally {
    engine.preparing = false;
  }
  return engine;
}

function ensureEngine() {
  if (!enginePromise) {
    enginePromise = prepareEngine().finally(() => {
      if (!engine.ready) enginePromise = null;
    });
  }
  return enginePromise;
}

/* ------------------------------------------------------------------ *
 * 下载任务
 * ------------------------------------------------------------------ */

const jobs = new Map();

const FORMAT_LABELS = {
  'mp4-1080': '高清 1080p',
  'mp4-720': '流畅 720p',
  mp3: '纯音频 MP3'
};

async function normalizeInputUrl(raw) {
  if (typeof raw !== 'string') return null;
  let value = raw.trim();
  if (!value) return null;
  // 分享文案里通常夹着链接，取出第一个 URL 即可（同时去掉包裹用的反引号和尾随标点）。
  const embedded = value.match(/https?:\/\/[^\s"'<>`]+/i);
  if (embedded) value = embedded[0].replace(/[`"'<>，。！？；：、）】》)\]}.,;:!?]+$/, '');
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(parsed.protocol)) return null;
  let host = parsed.hostname.toLowerCase().replace(/^(www|m)\./, '');

  // 小红书分享短链需要先展开成真正的笔记地址（xhslink.com / xhslink.cn）。
  if (host === 'xhslink.com' || host === 'xhslink.cn') {
    const resolved = await resolveRedirect(parsed.toString());
    if (!resolved) return null;
    try {
      parsed = new URL(resolved);
    } catch {
      return null;
    }
    host = parsed.hostname.toLowerCase().replace(/^(www|m)\./, '');
  }

  // B站分享短链先展开成标准播放页，避免把短链直接丢给解析器。
  if (host === 'b23.tv') {
    const resolved = await resolveRedirect(parsed.toString());
    if (!resolved) return null;
    try {
      parsed = new URL(resolved);
    } catch {
      return null;
    }
    host = parsed.hostname.toLowerCase().replace(/^(www|m)\./, '');
  }

  const allowed = [
    'youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be',
    'bilibili.com', 'b23.tv',
    'xiaohongshu.com', 'xhslink.com', 'xhslink.cn', 'rednote.com'
  ];
  if (!allowed.includes(host)) return null;

  // B站多语言路径（/zh-Hans/video/BV...）会被 yt-dlp 当成普通网页，统一还原成标准播放页。
  if (host === 'bilibili.com') {
    const match = parsed.pathname.match(/^\/(?:[a-zA-Z]{2}(?:-[a-zA-Z]+)?\/)?video\/(BV[0-9A-Za-z]+|av\d+)/i);
    if (match) {
      return `https://www.bilibili.com/video/${match[1]}${parsed.search}`;
    }
  }

  // 小红书国际站 rednote.com 与 xiaohongshu.com 的笔记路径统一还原成标准播放页。
  if (host === 'xiaohongshu.com' || host === 'rednote.com') {
    const match = parsed.pathname.match(/^\/(?:explore|discovery\/item)\/([0-9a-zA-Z]+)/);
    if (!match) return null;
    return `https://www.xiaohongshu.com/explore/${match[1]}${parsed.search}`;
  }

  return parsed.toString();
}

function invalidUrlMessage(raw) {
  const text = typeof raw === 'string' ? raw : '';
  if (/xhslink\.(com|cn)/i.test(text)) {
    return '这个小红书分享链接不是笔记，或已失效，请打开笔记后复制完整链接。';
  }
  return '请粘贴小红书、B站或 YouTube 的视频链接。';
}

// 展开短链（xhslink.com / xhslink.cn 等），只读取重定向目标。
function resolveRedirect(target, redirects = 5, timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (redirects < 0) return resolve(null);
    // 已经落到内容页就停止跟随，避免小红书跳登录页、B站跳风控页。
    try {
      const current = new URL(target);
      const isNote = /(^|\.)(xiaohongshu\.com|rednote\.com)$/i.test(current.hostname)
        && /^\/(explore|discovery\/item)\//.test(current.pathname);
      const isVideo = /(^|\.)bilibili\.com$/i.test(current.hostname)
        && /\/video\/(BV[0-9A-Za-z]+|av\d+)/i.test(current.pathname);
      if (isNote || isVideo) {
        return resolve(target);
      }
    } catch { /* ignore */ }
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    let request;
    try {
      request = https.get(target, {
        headers: { 'user-agent': BROWSER_UA, accept: 'text/html,*/*' }
      }, (res) => {
        const status = res.statusCode || 0;
        res.resume();
        if (status >= 300 && status < 400 && res.headers.location) {
          const next = new URL(res.headers.location, target).toString();
          resolveRedirect(next, redirects - 1, timeoutMs).then(finish);
          return;
        }
        finish(status === 200 ? target : null);
      });
    } catch {
      finish(null);
      return;
    }
    request.on('error', () => finish(null));
    request.setTimeout(timeoutMs, () => request.destroy());
  });
}

function formatArgs(format, ffmpegPath) {
  if (format === 'mp3') {
    if (ffmpegPath) {
      return ['-f', 'ba/b[ext=mp4]/b', '-x', '--audio-format', 'mp3', '--audio-quality', '0'];
    }
    return ['-f', 'ba[ext=m4a]/ba/b[ext=mp4]/b'];
  }
  const height = format === 'mp4-720' ? 720 : 1080;
  if (ffmpegPath) {
    return ['-f', `bv*[height<=${height}]+ba/b[height<=${height}]/b`, '--merge-output-format', 'mp4'];
  }
  return ['-f', `b[height<=${Math.min(height, 720)}][ext=mp4]/b[ext=mp4]/b`];
}

// B站对海外/代理出口 IP 很容易返回 412。没有显式配置代理时，B站链接直连。
function proxyArgsFor(url) {
  const hasEnvProxy = process.env.HTTPS_PROXY || process.env.https_proxy
    || process.env.HTTP_PROXY || process.env.http_proxy;
  if (!hasEnvProxy && /bilibili\.com|b23\.tv/i.test(url)) return ['--proxy', ''];
  return [];
}

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BILI_COOKIE_TTL = 6 * 3600 * 1000;
let biliAnonCookie = { value: '', expiresAt: 0 };

function isBilibili(url) {
  return /bilibili\.com|b23\.tv/i.test(url);
}

function isXiaohongshu(url) {
  return /xiaohongshu\.com|xhslink\.(com|cn)|rednote\.com/i.test(url);
}

// 匿名 buvid Cookie 可显著降低 B站风控（412）概率。
async function getBiliAnonCookie() {
  if (biliAnonCookie.value && Date.now() < biliAnonCookie.expiresAt) return biliAnonCookie.value;
  try {
    const res = await fetch('https://api.bilibili.com/x/frontend/finger/spi', {
      headers: { 'user-agent': BROWSER_UA },
      signal: AbortSignal.timeout(5000)
    });
    const data = await res.json();
    const b3 = data && data.data && data.data.b_3;
    const b4 = data && data.data && data.data.b_4;
    if (!b3) return '';
    biliAnonCookie = {
      value: `buvid3=${b3}${b4 ? `; buvid4=${b4}` : ''}`,
      expiresAt: Date.now() + BILI_COOKIE_TTL
    };
    return biliAnonCookie.value;
  } catch {
    return '';
  }
}

async function resolveCookie(url, userCookie) {
  const cookie = sanitizeCookie(userCookie);
  if (cookie) return cookie;
  if (isBilibili(url)) return getBiliAnonCookie();
  return '';
}

function sanitizeCookie(raw) {
  if (typeof raw !== 'string') return '';
  const value = raw.replace(/[\r\n]/g, ' ').trim();
  if (!value || value.length > 4096) return '';
  return value;
}

function friendlyError(stderr) {
  const text = (stderr || '').toString();
  if (/412|Precondition Failed/i.test(text)) {
    return 'B站暂时拒绝了服务器请求（412），请在「高级设置」里填入自己的 Cookie 后重试。';
  }
  if (/Sign in to confirm|not a bot|confirm you.re not a bot/i.test(text)) {
    return 'YouTube 要求登录验证。请稍后重试，或换一个网络环境。';
  }
  if (/Private video|login|会员|大会员|cookies/i.test(text)) {
    return '该内容需要登录，请在「高级设置」里填入对应网站（小红书 / B站）的 Cookie。';
  }
  if (/Note not found|笔记不存在|笔记已删除|note.*not.*(exist|available)/i.test(text)) {
    return '这篇小红书笔记不可用，可能已被删除或设为私密。';
  }
  if (/Video unavailable|This video is unavailable/i.test(text)) {
    return '视频不可用，可能已被删除或设为私密。';
  }
  if (/Unsupported URL/i.test(text)) {
    return '无法识别这个链接，请检查是否为视频播放页。';
  }
  if (/Requested format is not available/i.test(text)) {
    return '该视频没有所选清晰度，请换一个格式再试。';
  }
  if (/SSL|TLS|handshake/i.test(text)) {
    return '连接视频服务器时网络握手失败，请重试；B站可尝试在「高级设置」填入 Cookie。';
  }
  if (/Unable to download webpage|Failed to resolve|getaddrinfo|ECONN|timed out/i.test(text)) {
    return '连接视频网站失败，请稍后重试。';
  }
  if (/unusual and will be skipped/i.test(text)) {
    return '这个链接格式不受支持，请粘贴视频播放页链接。';
  }
  return '下载失败，请稍后重试。';
}

function pickMime(ext) {
  switch (ext.toLowerCase()) {
    case '.mp4': return 'video/mp4';
    case '.mp3': return 'audio/mpeg';
    case '.m4a': return 'audio/mp4';
    case '.webm': return 'video/webm';
    case '.mov': return 'video/quicktime';
    case '.mkv': return 'video/x-matroska';
    default: return 'application/octet-stream';
  }
}

// MP3 任务兜底：若引擎留下的是视频/其他音频容器，用 ffmpeg 抽出 MP3。
async function ensureMp3File(dir, found) {
  if (path.extname(found.name).toLowerCase() === '.mp3') return found;
  if (!engine.ffmpeg.path) return found;
  const base = path.basename(found.name, path.extname(found.name));
  const target = path.join(dir, `${base}.mp3`);
  const result = await runFfmpeg(['-y', '-loglevel', 'error', '-i', found.path, '-vn', '-c:a', 'libmp3lame', '-q:a', '2', target]);
  if (!result.ok) return found;
  try {
    const stat = await fsp.stat(target);
    return { path: target, name: path.basename(target), size: stat.size };
  } catch {
    return found;
  }
}

async function pickLargestFile(dir) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  let best = null;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (/\.(part|ytdl|temp)$/i.test(entry.name)) continue;
    const full = path.join(dir, entry.name);
    try {
      const stat = await fsp.stat(full);
      if (!best || stat.size > best.size) best = { path: full, name: entry.name, size: stat.size };
    } catch { /* ignore */ }
  }
  return best;
}

function activeJobCount() {
  let count = 0;
  for (const job of jobs.values()) {
    if (job.state === 'running' || job.state === 'merging') count += 1;
  }
  return count;
}

function publicJob(job) {
  return {
    id: job.id,
    url: job.url,
    format: job.format,
    formatLabel: FORMAT_LABELS[job.format] || job.format,
    title: job.title || null,
    state: job.state,
    percent: Math.min(100, Math.round(job.percent * 10) / 10),
    downloaded: job.downloaded,
    total: job.total,
    speed: job.speed,
    eta: job.eta,
    error: job.error,
    file: job.file ? { name: job.file.name, size: job.file.size, url: `${process.env.API_PREFIX || ''}/api/jobs/${job.id}/file` } : null,
    note: job.note || null
  };
}

function scheduleCleanup(job) {
  const timer = setTimeout(() => {
    jobs.delete(job.id);
    fsp.rm(job.dir, { recursive: true, force: true }).catch(() => {});
  }, JOB_TTL_MS);
  if (timer.unref) timer.unref();
}

/* ------------------------------------------------------------------ *
 * B站直连：yt-dlp 抓网页容易被云端 IP 风控（412），改走官方接口
 * ------------------------------------------------------------------ */

function parseBiliId(url) {
  const match = url.match(/\/video\/(BV[0-9A-Za-z]+|av(\d+))/i);
  if (!match) return null;
  if (/^BV/i.test(match[1])) return { bvid: match[1] };
  return { aid: match[2] };
}

function biliQuery(id) {
  return id.bvid ? `bvid=${id.bvid}` : `aid=${id.aid}`;
}

function httpGetJson(target, headers, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    let request;
    try {
      request = https.get(target, { headers }, (res) => {
        const status = res.statusCode || 0;
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > 4 * 1024 * 1024) request.destroy();
        });
        res.on('end', () => {
          if (status !== 200) return finish(reject, new Error(`B站接口返回 HTTP ${status}`));
          try {
            finish(resolve, JSON.parse(body));
          } catch {
            finish(reject, new Error('B站接口返回内容异常'));
          }
        });
      });
    } catch (err) {
      finish(reject, err);
      return;
    }
    request.on('error', (err) => finish(reject, err));
    request.setTimeout(timeoutMs, () => request.destroy(new Error('B站接口请求超时')));
  });
}

async function biliApiHeaders(url, userCookie) {
  const cookie = await resolveCookie(url, userCookie);
  const headers = {
    'user-agent': BROWSER_UA,
    referer: 'https://www.bilibili.com/',
    origin: 'https://www.bilibili.com',
    accept: 'application/json, text/plain, */*'
  };
  if (cookie) headers.cookie = cookie;
  return headers;
}

async function fetchBiliView(url, userCookie) {
  const id = parseBiliId(url);
  if (!id) throw new Error('无法识别这个 B站 链接');
  const headers = await biliApiHeaders(url, userCookie);
  const data = await httpGetJson(`https://api.bilibili.com/x/web-interface/view?${biliQuery(id)}`, headers);
  if (data.code !== 0) {
    const err = new Error(data.message || `B站接口错误（${data.code}）`);
    err.biliCode = data.code;
    throw err;
  }
  const detail = data.data || {};
  const pages = Array.isArray(detail.pages) ? detail.pages : [];
  const pageParam = Number(new URL(url).searchParams.get('p')) || 1;
  const page = pages[pageParam - 1] || pages[0] || null;
  const duration = Number(detail.duration) || 0;
  const minutes = Math.floor(duration / 60);
  const seconds = String(Math.floor(duration % 60)).padStart(2, '0');
  return {
    title: detail.title || '',
    uploader: (detail.owner && detail.owner.name) || '',
    thumbnail: String(detail.pic || '').replace(/^http:\/\//i, 'https://'),
    duration,
    durationText: duration ? `${minutes}:${seconds}` : '',
    site: 'B站',
    isLive: false,
    bvid: detail.bvid,
    aid: detail.aid,
    cid: page ? page.cid : null
  };
}

async function fetchBiliPlayUrl(url, view, qn, userCookie) {
  const id = parseBiliId(url);
  const headers = await biliApiHeaders(url, userCookie);
  const query = `${biliQuery(id)}&cid=${view.cid}&qn=${qn}&fnval=16&fourk=1`;
  const data = await httpGetJson(`https://api.bilibili.com/x/player/playurl?${query}`, headers);
  if (data.code !== 0) throw new Error(data.message || `B站播放地址获取失败（${data.code}）`);
  return data.data || {};
}

function sanitizeFileName(name) {
  return String(name || 'video')
    .replace(/[\\/:*?"<>|\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'video';
}

function downloadToFile(job, target, dest, headers, onChunk, redirects = 6) {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = https.get(target, { headers }, (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
          res.resume();
          downloadToFile(job, new URL(res.headers.location, target).toString(), dest, headers, onChunk, redirects - 1)
            .then(resolve, reject);
          return;
        }
        if (status !== 200) {
          res.resume();
          reject(new Error(`视频流下载失败（${new URL(target).host} HTTP ${status}）`));
          return;
        }
        const total = Number(res.headers['content-length']) || 0;
        let received = 0;
        res.on('data', (chunk) => {
          received += chunk.length;
          onChunk(chunk.length, total);
        });
        pipeline(res, fs.createWriteStream(dest)).then(resolve).catch(reject);
      });
    } catch (err) {
      reject(err);
      return;
    }
    job.abort = () => {
      try { request.destroy(new Error('已取消')); } catch { /* ignore */ }
    };
    request.on('error', reject);
    request.setTimeout(60 * 1000, () => request.destroy(new Error('视频流下载超时')));
  });
}

async function downloadStreamWithFallback(job, stream, dest, headers, onChunk) {
  const urls = [
    stream.baseUrl || stream.base_url,
    ...((stream.backupUrl || stream.backup_url) || [])
  ].filter(Boolean);
  let lastError = null;
  for (const url of urls) {
    try {
      await downloadToFile(job, url, dest, headers, onChunk);
      return;
    } catch (err) {
      if (job.state === 'cancelled' || /已取消/.test(err.message)) throw err;
      lastError = err;
      console.error(`[bili] stream failed: ${err.message}`);
    }
  }
  throw lastError || new Error('视频流地址不可用');
}

function runFfmpeg(args, timeoutMs = 300000) {
  return new Promise((resolve) => {
    let settled = false;
    let stderr = '';
    let child;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try { child && child.kill('SIGKILL'); } catch { /* ignore */ }
      finish({ ok: false, stderr: 'ffmpeg 处理超时' });
    }, timeoutMs);
    try {
      child = spawn(engine.ffmpeg.path, args, { windowsHide: true });
    } catch (err) {
      finish({ ok: false, stderr: err.message });
      return;
    }
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString('utf8')).slice(-4096); });
    child.on('error', (err) => finish({ ok: false, stderr: err.message }));
    child.on('close', (code) => finish({ ok: code === 0, stderr }));
  });
}

async function startBiliJob({ url, format, cookie, info }) {
  const id = crypto.randomBytes(8).toString('hex');
  const dir = path.join(JOB_ROOT, id);
  fs.mkdirSync(dir, { recursive: true });

  const job = {
    id,
    url,
    format,
    title: info && info.title ? info.title : null,
    state: 'running',
    percent: 0,
    downloaded: null,
    total: null,
    speed: null,
    eta: null,
    error: null,
    file: null,
    note: null,
    dir,
    proc: null,
    abort: null,
    createdAt: Date.now()
  };
  jobs.set(id, job);

  const fail = (message) => {
    job.state = 'error';
    job.error = message;
    console.error(`[bili] job ${id} failed: ${message}`);
    scheduleCleanup(job);
  };

  (async () => {
    try {
      const view = await fetchBiliView(url, cookie);
      if (!job.title) job.title = view.title;
      const targetHeight = format === 'mp4-1080' ? 1080 : 720;
      const qn = format === 'mp4-1080' ? 80 : 64;
      const play = await fetchBiliPlayUrl(url, view, qn, cookie);
      const dash = play.dash || null;
      const mediaHeaders = {
        'user-agent': BROWSER_UA,
        referer: 'https://www.bilibili.com/',
        origin: 'https://www.bilibili.com',
        accept: '*/*'
      };

      const baseName = sanitizeFileName(view.title || 'video');
      let video = null;
      let audio = null;
      if (dash) {
        const videos = (dash.video || []).filter((item) => Number(item.height) <= targetHeight);
        const pool = videos.length ? videos : (dash.video || []);
        const maxHeight = pool.reduce((max, item) => Math.max(max, Number(item.height) || 0), 0);
        const sameHeight = pool.filter((item) => Number(item.height) === maxHeight);
        video = sameHeight.find((item) => /^avc/i.test(item.codecs || '')) || sameHeight[0] || null;
        const audios = (dash.audio || []).slice().sort((a, b) => (Number(b.bandwidth) || 0) - (Number(a.bandwidth) || 0));
        audio = audios[0] || null;
      }

      if (video && Number(video.height) && Number(video.height) < targetHeight && format !== 'mp3') {
        job.note = `B站未登录最高提供 ${video.height}P，已按该清晰度下载。`;
      }

      const wantsMp4 = format !== 'mp3';
      const canMerge = Boolean(engine.ffmpeg.path) && Boolean(video && audio);

      if (wantsMp4 && !canMerge) {
        const durl = (play.durl || [])[0];
        if (!durl || !durl.url) {
          fail(engine.ffmpeg.path
            ? '这个视频没有可用的 MP4 直链，请换个清晰度或填入 Cookie 后重试。'
            : '当前环境缺少 ffmpeg，无法合并 B站音视频。');
          return;
        }
        const outName = `${baseName}.mp4`;
        const outPath = path.join(dir, outName);
        job.total = Number(durl.size) || null;
        let loaded = 0;
        await downloadStreamWithFallback(job, { baseUrl: durl.url, backup_url: durl.backup_url }, outPath, mediaHeaders, (n) => {
          loaded += n;
          job.downloaded = loaded;
          if (job.total) job.percent = Math.min(99, (loaded / job.total) * 100);
        });
        if (job.state === 'cancelled') throw new Error('已取消');
        const stat = await fsp.stat(outPath);
        job.file = { path: outPath, name: outName, size: stat.size, mime: 'video/mp4' };
        job.state = 'done';
        job.percent = 100;
        job.speed = null;
        job.eta = 0;
        scheduleCleanup(job);
        return;
      }

      if (!audio) {
        fail('这个视频没有可下载的音频流，请填入 Cookie 后重试。');
        return;
      }

      const audioPath = path.join(dir, 'audio.m4s');
      let audioLoaded = 0;
      let audioTotal = 0;
      await downloadStreamWithFallback(job, audio, audioPath, mediaHeaders, (n, total) => {
        audioLoaded += n;
        if (total) audioTotal = total;
        job.downloaded = audioLoaded;
        if (audioTotal) {
          job.total = audioTotal;
          job.percent = wantsMp4 ? Math.min(50, (audioLoaded / audioTotal) * 50) : Math.min(90, (audioLoaded / audioTotal) * 90);
        }
      });

      let videoPath = null;
      if (wantsMp4 && video) {
        videoPath = path.join(dir, 'video.m4s');
        let videoLoaded = 0;
        let videoTotal = 0;
        await downloadStreamWithFallback(job, video, videoPath, mediaHeaders, (n, total) => {
          videoLoaded += n;
          if (total) videoTotal = total;
          const combined = audioTotal + videoTotal;
          job.downloaded = audioLoaded + videoLoaded;
          if (combined) {
            job.total = combined;
            job.percent = Math.min(99, ((audioLoaded + videoLoaded) / combined) * 100);
          }
        });
        if (job.state === 'cancelled') throw new Error('已取消');
        job.state = 'merging';
        job.percent = 99;
      }

      if (job.state === 'cancelled') throw new Error('已取消');

      if (wantsMp4 && videoPath) {
        const outName = `${baseName}.mp4`;
        const outPath = path.join(dir, outName);
        const merged = await runFfmpeg([
          '-y', '-loglevel', 'error',
          '-i', videoPath,
          '-i', audioPath,
          '-c', 'copy',
          '-movflags', '+faststart',
          outPath
        ]);
        if (!merged.ok) {
          fail('音视频合并失败，请稍后重试。');
          return;
        }
        const stat = await fsp.stat(outPath);
        job.file = { path: outPath, name: outName, size: stat.size, mime: 'video/mp4' };
      } else {
        const mp3Ready = Boolean(engine.ffmpeg.path);
        if (mp3Ready) {
          const outName = `${baseName}.mp3`;
          const outPath = path.join(dir, outName);
          let converted = await runFfmpeg(['-y', '-loglevel', 'error', '-i', audioPath, '-vn', '-c:a', 'libmp3lame', '-q:a', '2', outPath]);
          if (!converted.ok) {
            converted = await runFfmpeg(['-y', '-loglevel', 'error', '-i', audioPath, '-vn', '-c:a', 'mp3', '-q:a', '2', outPath]);
          }
          if (!converted.ok) {
            fail('音频转码失败，请稍后重试。');
            return;
          }
          const stat = await fsp.stat(outPath);
          job.file = { path: outPath, name: outName, size: stat.size, mime: 'audio/mpeg' };
        } else {
          const outName = `${baseName}.m4a`;
          const outPath = path.join(dir, outName);
          await fsp.rename(audioPath, outPath);
          const stat = await fsp.stat(outPath);
          job.file = { path: outPath, name: outName, size: stat.size, mime: 'audio/mp4' };
          job.note = '当前环境没有 ffmpeg，已改为下载 M4A 音频。';
        }
      }

      job.state = 'done';
      job.percent = 100;
      job.speed = null;
      job.eta = 0;
      if (!job.title && job.file) job.title = job.file.name.replace(/\.[^.]+$/, '');
      scheduleCleanup(job);
    } catch (err) {
      if (job.state === 'cancelled' || /已取消/.test(err.message)) {
        job.state = 'cancelled';
        await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
        scheduleCleanup(job);
        return;
      }
      console.error(`[bili] job ${id} error: ${(err && (err.stack || err.message)) || err}`);
      fail((err && err.message) || 'B站下载失败，请稍后重试。');
    }
  })();

  return job;
}


function startJob({ url, format, cookie, info }) {
  const id = crypto.randomBytes(8).toString('hex');
  const dir = path.join(JOB_ROOT, id);
  fs.mkdirSync(dir, { recursive: true });

  const job = {
    id,
    url,
    format,
    title: info && info.title ? info.title : null,
    state: 'running',
    percent: 0,
    downloaded: null,
    total: null,
    speed: null,
    eta: null,
    error: null,
    file: null,
    note: null,
    dir,
    proc: null,
    createdAt: Date.now()
  };

  const args = [
    '--newline',
    '--no-colors',
    '--no-playlist',
    '--continue',
    '--no-overwrites',
    '--socket-timeout', '20',
    '--retries', '3',
    '--progress-template',
    'PROG|%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(progress._percent_str)s',
    '-o', path.join(dir, '%(title).120B.%(ext)s')
  ];

  if (engine.ffmpeg.path) args.push('--ffmpeg-location', path.dirname(engine.ffmpeg.path));
  if (isBilibili(url) || isXiaohongshu(url)) args.push('--user-agent', BROWSER_UA);
  if (cookie) args.push('--add-headers', `Cookie:${cookie}`);

  const fmt = formatArgs(format, engine.ffmpeg.path);
  if (!engine.ffmpeg.path && format === 'mp3') {
    job.note = '当前环境没有 ffmpeg，已改为下载 M4A 音频。';
  }
  args.push(...fmt, ...proxyArgsFor(url), url);

  let child;
  try {
    child = spawn(engine.ytdlp.path, args, { windowsHide: true });
  } catch (err) {
    job.state = 'error';
    job.error = `无法启动 yt-dlp：${err.message}`;
    scheduleCleanup(job);
    jobs.set(id, job);
    return job;
  }
  job.proc = child;

  let stdoutBuffer = '';
  let stderrBuffer = '';
  let stderrTail = '';

  child.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk.toString('utf8');
    let newline;
    while ((newline = stdoutBuffer.indexOf('\n')) !== -1) {
      const line = stdoutBuffer.slice(0, newline).trim();
      stdoutBuffer = stdoutBuffer.slice(newline + 1);
      if (line.startsWith('PROG|')) {
        const parts = line.split('|');
        const downloaded = Number(parts[2]);
        const total = Number(parts[3]) || Number(parts[4]);
        const speed = Number(parts[5]);
        const eta = Number(parts[6]);
        const pct = parseFloat(String(parts[7] || '').replace('%', ''));
        if (Number.isFinite(pct)) job.percent = Math.max(job.percent, Math.min(100, pct));
        if (Number.isFinite(downloaded) && downloaded > 0) job.downloaded = downloaded;
        if (Number.isFinite(total) && total > 0) job.total = total;
        if (Number.isFinite(speed) && speed > 0) job.speed = speed;
        if (Number.isFinite(eta) && eta >= 0) job.eta = eta;
        if (job.percent >= 99.5 && job.state === 'running') job.state = 'merging';
        if (job.state === 'merging' && job.percent < 99.5) job.state = 'running';
      }
    }
  });

  child.stderr.on('data', (chunk) => {
    const text = chunk.toString('utf8');
    stderrTail = (stderrTail + text).slice(-8192);
    stderrBuffer += text;
    let newline;
    while ((newline = stderrBuffer.indexOf('\n')) !== -1) {
      stderrBuffer = stderrBuffer.slice(newline + 1);
    }
  });

  child.on('error', (err) => {
    job.state = 'error';
    job.error = `无法启动 yt-dlp：${err.message}`;
    scheduleCleanup(job);
  });

  child.on('close', async (code) => {
    if (job.state === 'cancelled') {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
      scheduleCleanup(job);
      return;
    }
    if (code === 0) {
      let found = await pickLargestFile(dir);
      if (found && format === 'mp3') found = await ensureMp3File(dir, found);
      if (!found) {
        job.state = 'error';
        job.error = '下载完成但没有找到文件，请重试。';
      } else {
        job.state = 'done';
        job.percent = 100;
        job.speed = null;
        job.eta = 0;
        if (job.note) job.note = job.note;
        job.file = { ...found, mime: pickMime(path.extname(found.name)) };
        if (!job.title) job.title = found.name.replace(/\.[^.]+$/, '');
      }
    } else {
      job.state = 'error';
      job.error = friendlyError(stderrTail);
      console.error(`[video-downloader] job ${job.id} failed with code ${code}:\n${stderrTail.slice(-1200)}`);
    }
    scheduleCleanup(job);
  });

  jobs.set(id, job);
  return job;
}

/* ------------------------------------------------------------------ *
 * HTTP 服务
 * ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('请求格式不正确'));
      }
    });
    req.on('error', reject);
  });
}

async function handleInfo(req, res) {
  const body = await readBody(req);
  const url = await normalizeInputUrl(body.url);
  if (!url) return sendJson(res, 400, { error: invalidUrlMessage(body.url) });
  await ensureEngine();
  if (!engine.ready) return sendJson(res, 503, { error: '下载引擎正在准备，请稍候。' });

  if (isBilibili(url)) {
    try {
      const info = await fetchBiliView(url, body.cookie);
      return sendJson(res, 200, {
        title: info.title,
        uploader: info.uploader,
        thumbnail: info.thumbnail,
        duration: info.duration,
        durationText: info.durationText,
        site: 'B站',
        isLive: info.isLive
      });
    } catch (err) {
      console.error(`[info] bilibili api failed: ${err.message}`);
    }
  }

  const cookie = await resolveCookie(url, body.cookie);
  const args = [
    '--dump-single-json', '--skip-download', '--no-playlist', '--no-warnings',
    '--socket-timeout', '10'
  ];
  if (isBilibili(url) || isXiaohongshu(url)) args.push('--user-agent', BROWSER_UA);
  if (cookie) args.push('--add-headers', `Cookie:${cookie}`);
  args.push(...proxyArgsFor(url), url);

  const infoTimeoutMs = isXiaohongshu(url) ? INFO_TIMEOUT_XHS_MS : INFO_TIMEOUT_MS;
  const result = await new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let child;
    const timer = setTimeout(() => {
      try { child && child.kill('SIGKILL'); } catch { /* ignore */ }
      resolve({ ok: false, stderr: 'timeout' });
    }, infoTimeoutMs);
    try {
      child = spawn(engine.ytdlp.path, args, { windowsHide: true });
    } catch (err) {
      clearTimeout(timer);
      resolve({ ok: false, stderr: err.message });
      return;
    }
    child.stdout.on('data', (chunk) => { stdout = (stdout + chunk).slice(-4 * 1024 * 1024); });
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-8192); });
    child.on('error', (err) => { clearTimeout(timer); resolve({ ok: false, stderr: err.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, stdout, stderr }); });
  });

  if (!result.ok) {
    console.error(`[info] failed for ${url}: ${String(result.stderr).slice(-1500)}`);
    if (result.stderr === 'timeout') {
      const isYouTube = /youtu\.?be|youtube\.com/i.test(url);
      const isXhs = isXiaohongshu(url);
      return sendJson(res, 504, {
        error: isYouTube
          ? '服务器网络暂时无法访问 YouTube，可以试试小红书或 B站链接，或稍后重试。'
          : (isXhs ? '解析小红书笔记超时，请稍后重试。' : '解析超时，请稍后重试。')
      });
    }
    return sendJson(res, 422, { error: friendlyError(result.stderr) });
  }
  try {
    const info = JSON.parse(result.stdout);
    const duration = Number(info.duration) || 0;
    const minutes = Math.floor(duration / 60);
    const seconds = String(Math.floor(duration % 60)).padStart(2, '0');
    return sendJson(res, 200, {
      title: info.title || '',
      uploader: info.uploader || info.channel || '',
      thumbnail: String(info.thumbnail || '').replace(/^http:\/\//i, 'https://'),
      duration,
      durationText: duration ? `${minutes}:${seconds}` : '',
      site: /bilibili|b23\.tv/i.test(url) ? 'B站' : (/xiaohongshu|xhslink|rednote/i.test(url) ? '小红书' : 'YouTube'),
      isLive: Boolean(info.is_live)
    });
  } catch {
    return sendJson(res, 422, { error: '解析视频信息失败，请重试。' });
  }
}

async function handleCreateJob(req, res) {
  const body = await readBody(req);
  const url = await normalizeInputUrl(body.url);
  if (!url) return sendJson(res, 400, { error: invalidUrlMessage(body.url) });
  const format = ['mp4-1080', 'mp4-720', 'mp3'].includes(body.format) ? body.format : 'mp4-1080';
  await ensureEngine();
  if (!engine.ready) return sendJson(res, 503, { error: '下载引擎正在准备，请稍候。' });
  if (activeJobCount() >= MAX_ACTIVE_JOBS) {
    return sendJson(res, 429, { error: '当前下载任务较多，请等待现有任务完成后再试。' });
  }

  const info = body.info && typeof body.info === 'object' ? body.info : null;
  console.log(`[job] ${format} ${url}`);
  const cookie = await resolveCookie(url, body.cookie);
  const job = isBilibili(url) && parseBiliId(url)
    ? await startBiliJob({ url, format, cookie, info })
    : startJob({ url, format, cookie, info });
  return sendJson(res, 200, { job: publicJob(job) });
}

function handleJobFile(req, res, job) {
  if (!job || !job.file) return sendJson(res, 404, { error: '文件不存在或已过期。' });
  let stat;
  try {
    stat = fs.statSync(job.file.path);
  } catch {
    return sendJson(res, 404, { error: '文件不存在或已过期。' });
  }
  const asciiName = job.file.name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(job.file.name);
  res.writeHead(200, {
    'content-type': job.file.mime,
    'content-length': stat.size,
    'content-disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encoded}`,
    'cache-control': 'no-store'
  });
  fs.createReadStream(job.file.path).pipe(res);
}

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.replace(/^\/+/, ''));
  const resolved = path.resolve(PUBLIC_DIR, rel);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    return sendJson(res, 403, { error: '禁止访问' });
  }
  fs.stat(resolved, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(resolved).toLowerCase()] || 'application/octet-stream',
      'content-length': stat.size,
      'cache-control': 'no-store'
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsed.pathname;

  try {
    if (pathname === '/api/health') {
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/status' && req.method === 'GET') {
      await ensureEngine();
      return sendJson(res, 200, {
        ready: engine.ready,
        preparing: engine.preparing,
        error: engine.error,
        ytdlp: { ...engine.ytdlp },
        ffmpeg: { ...engine.ffmpeg },
        activeJobs: activeJobCount()
      });
    }

    if (pathname === '/api/engine/retry' && req.method === 'POST') {
      enginePromise = null;
      ensureEngine();
      return sendJson(res, 202, { ok: true });
    }

    if (pathname === '/api/info' && req.method === 'POST') {
      return await handleInfo(req, res);
    }

    if (pathname === '/api/jobs' && req.method === 'POST') {
      return await handleCreateJob(req, res);
    }

    const jobMatch = pathname.match(/^\/api\/jobs\/([a-f0-9]+)(\/file|\/cancel)?$/);
    if (jobMatch) {
      const job = jobs.get(jobMatch[1]);
      if (!job) return sendJson(res, 404, { error: '任务不存在或已过期。' });
      if (jobMatch[2] === '/file' && req.method === 'GET') {
        return handleJobFile(req, res, job);
      }
      if (jobMatch[2] === '/cancel' && req.method === 'POST') {
        if (!['done', 'error', 'cancelled'].includes(job.state)) {
          job.state = 'cancelled';
          try { job.abort && job.abort(); } catch { /* ignore */ }
          try { job.proc && job.proc.kill('SIGTERM'); } catch { /* ignore */ }
        }
        return sendJson(res, 200, { job: publicJob(job) });
      }
      return sendJson(res, 200, { job: publicJob(job) });
    }

    if (pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: '接口不存在' });
    }

    return serveStatic(req, res, pathname);
  } catch (err) {
    return sendJson(res, 500, { error: err.message || '服务器错误' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[video-downloader] listening on http://${HOST}:${PORT}`);
  ensureEngine().then(() => {
    if (engine.ready) {
      console.log(`[video-downloader] yt-dlp: ${engine.ytdlp.version} (${engine.ytdlp.source})`);
      console.log(`[video-downloader] ffmpeg: ${engine.ffmpeg.path ? engine.ffmpeg.version : 'not available'}`);
    } else {
      console.error(`[video-downloader] engine not ready: ${engine.error}`);
    }
  });
});

function shutdown() {
  for (const job of jobs.values()) {
    try { job.proc && job.proc.kill('SIGTERM'); } catch { /* ignore */ }
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
