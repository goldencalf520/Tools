'use strict';

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const JSZip = require('jszip');
const { parseCookies, validateCookies, cookieSummary } = require('./cookies');
const { AuthError, CancelledError } = require('./errors');
const u = require('./util');
const { crawl, rebuildChaptersFromRaw } = require('./crawl');
const { exportBook } = require('./export');

const DATA_DIR = process.env.WEREAD_DATA_DIR || path.join(__dirname, '..', 'data');
const OUTPUT_ROOT = path.join(DATA_DIR, 'output');
const PROFILE_ROOT = path.join(DATA_DIR, 'profiles');
const LOG_LIMIT = 2000;
const SUFFIX_TO_FORMAT = { '.pdf': 'pdf', '.epub': 'epub', '.md': 'md' };

// 按微信账号隔离书籍目录：同一账号重复提交同一本书可复用已抓章节
function ownerKeyFrom(cookies) {
  const vid = (cookies.find((c) => c.name === 'wr_vid') || {}).value || '';
  return crypto.createHash('sha256').update(String(vid)).digest('hex').slice(0, 12);
}

function jobWorkDir(job) {
  return job.workDir || path.join(OUTPUT_ROOT, 'books', job.ownerKey, job.bookId);
}

function updateProgress(job, text) {
  if (job.status !== 'running' || job.cancelRequested) return;
  if (text.includes('开始执行') || text.includes('准备环境')) { job.stage = '准备环境'; job.progress = 5; }
  else if (text.includes('正在打开书籍阅读页')) { job.stage = '登录校验'; job.progress = 10; }
  else if (text.includes('切换至双栏')) { job.stage = '切换翻页模式'; job.progress = 15; }
  else if (text.includes('目录共')) { job.stage = '解析目录'; job.progress = 20; }
  else if (text.includes('开始遍历抓取页面')) { job.stage = '抓取正文'; job.progress = 25; }
  else if (/页\]\ 本页/.test(text)) {
    const m = text.match(/第\s*(\d+)\s*页/);
    const page = m ? Number(m[1]) : 0;
    job.page = page;
    job.stage = `抓取正文 · 第 ${page} 页`;
  } else if (text.includes('抓取成功')) { job.stage = '抓取完成'; job.progress = 88; }
  else if (text.includes('开始导出全格式电子书')) { job.stage = '生成 PDF / EPUB / Markdown'; job.progress = 90; }
  else if (text.includes('生成完成')) { job.stage = '导出收尾'; job.progress = 97; }
  else if (text.includes('全部完成') || text.includes('全格式电子书已生成完毕')) { job.stage = '完成'; job.progress = 100; }
  else if (text.includes('长停顿')) job.stage = '温和抓取 · 防频控停顿中';
}

function logLevel(text) {
  if (text.startsWith('❌')) return 'error';
  if (text.startsWith('⚠️')) return 'warn';
  if (text.startsWith('🎉') || text.startsWith('✅')) return 'success';
  return 'info';
}

function makeLogger(job) {
  return (...args) => {
    let text = args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ').replace(/\r/g, '').trim();
    if (!text) return;
    for (const cookie of job.cookies || []) {
      if (cookie.value && cookie.value.length >= 5) text = text.split(cookie.value).join('***');
    }
    job.logSeq = (job.logSeq || 0) + 1;
    job.logs.push({ seq: job.logSeq, time: new Date().toTimeString().slice(0, 8), level: logLevel(text), text });
    if (job.logs.length > LOG_LIMIT) job.logs.splice(0, job.logs.length - LOG_LIMIT);
    updateProgress(job, text);
  };
}

async function collectFiles(job, workDir) {
  const outDir = path.join(workDir, 'output');
  let names = [];
  try { names = (await fs.readdir(outDir)).sort(); } catch (e) { return []; }
  const files = [];
  for (const name of names) {
    const ext = path.extname(name).toLowerCase();
    if (!SUFFIX_TO_FORMAT[ext] || name.startsWith('_temp_')) continue;
    if (job.formats.length && !job.formats.includes(SUFFIX_TO_FORMAT[ext])) continue;
    const stat = await fs.stat(path.join(outDir, name));
    if (!stat.isFile()) continue;
    files.push({ name, size: stat.size, url: `${process.env.API_PREFIX || ''}/api/jobs/${job.id}/download/${encodeURIComponent(name)}` });
  }
  return files;
}

// 任务中断时：用已落盘的逐页数据重建章节，并导出已抓到的部分
async function exportPartial(job, workDir, log) {
  const root = path.join(workDir, 'output', `${job.bookId}_v2`);
  const chaptersDir = path.join(root, 'chapters');
  const rawDir = path.join(root, 'raw');
  let mdCount = 0;
  let rawCount = 0;
  try { mdCount = (await fs.readdir(chaptersDir)).filter((f) => f.endsWith('.md')).length; } catch (e) { mdCount = 0; }
  try { rawCount = (await fs.readdir(rawDir)).filter((f) => f.startsWith('page_') && f.endsWith('.json')).length; } catch (e) { rawCount = 0; }
  if (!mdCount && !rawCount) return false;

  if (rawCount) {
    log(`🧩 检测到 ${rawCount} 页已落盘内容，正在重建章节（含未收尾章节）…`);
    try {
      await rebuildChaptersFromRaw(job.bookId, workDir, log);
    } catch (e) {
      log(`⚠️ 章节重建失败：${e.message}`);
    }
  }
  log('📦 正在导出中断前已抓取的内容…');
  const ok = await exportBook(job.bookId, workDir, log);
  if (!ok) return false;
  job.files = await collectFiles(job, workDir);
  return job.files.length > 0;
}

class JobManager {
  constructor() {
    this.jobs = new Map();
    this.queue = [];
    this.running = false;
    this.worker = null;
  }

  start() {
    if (this.worker) return;
    this.running = true;
    this.worker = this.pump();
  }

  async shutdown() {
    this.running = false;
    this.queue.length = 0;
    this.worker = null;
  }

  submit(bookInput, cookieText, formats, force) {
    const bookId = u.extractBookId(bookInput);
    if (!bookId) throw new Error('请输入有效的微信读书链接或书籍 ID');
    const cookies = parseCookies(cookieText);
    validateCookies(cookies);
    const picks = (Array.isArray(formats) ? formats : []).filter((f) => ['pdf', 'epub', 'md'].includes(f));
    if (!picks.length) throw new Error('请至少选择一种导出格式');
    const job = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      bookInput: String(bookInput).trim(),
      bookId,
      title: '',
      author: '',
      formats: picks,
      force: Boolean(force),
      createdAt: Date.now(),
      status: 'queued',
      stage: '排队中',
      progress: 0,
      logs: [],
      files: [],
      error: '',
      cookiesInfo: cookieSummary(cookies),
      ownerKey: ownerKeyFrom(cookies),
      cookies,
      timedOut: false,
      cancelRequested: false,
      logSeq: 0,
    };
    this.jobs.set(job.id, job);
    this.queue.push(job.id);
    return job;
  }

  get(id) { return this.jobs.get(id) || null; }

  publicJob(job) {
    return {
      id: job.id, book_input: job.bookInput, book_id: job.bookId, title: job.title, author: job.author,
      formats: job.formats,
      status: job.status, stage: job.stage, progress: job.progress, error: job.error,
      cookies_info: job.cookiesInfo,
      queue_position: Math.max(0, this.queue.indexOf(job.id)),
      created_at: Math.floor(job.createdAt / 1000), files: job.files, log_count: job.logs.length,
      partial: Boolean(job.partial), cancelling: job.status === 'running' && Boolean(job.cancelRequested),
    };
  }

  list(limit = 20) {
    return [...this.jobs.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map((job) => this.publicJob(job));
  }

  cancel(job) {
    if (job.status === 'queued') {
      job.status = 'cancelled';
      job.stage = '已取消';
      this.queue = this.queue.filter((id) => id !== job.id);
      return 'queued';
    }
    if (job.status === 'running' && !job.cancelRequested) {
      job.cancelRequested = true;
      job.stage = '正在取消';
      return 'running';
    }
    return null;
  }

  async pump() {
    while (this.running) {
      const id = this.queue.shift();
      if (!id) { await u.sleep(150); continue; }
      const job = this.jobs.get(id);
      if (!job || job.status === 'cancelled') continue;
      try {
        await this.runJob(job);
      } catch (e) {
        job.status = 'failed';
        job.stage = '任务失败';
        job.error = `${e.name || 'Error'}: ${e.message || e}`;
        job.cookies = null;
      }
    }
  }

  async runJob(job) {
    job.status = 'running';
    job.stage = '准备环境';
    job.progress = 3;
    const log = makeLogger(job);
    const workDir = jobWorkDir(job);
    job.workDir = workDir;
    const shouldStop = () => job.cancelRequested || job.timedOut || job.status === 'cancelled';
    let timer = null;

    try {
      if (job.force) {
        await fs.rm(workDir, { recursive: true, force: true });
        log('🧹 已按“强制重新抓取”清空该书的历史进度');
      }
      await fs.mkdir(workDir, { recursive: true });
      const timeoutMs = Number(process.env.WEREAD_JOB_TIMEOUT || 21600) * 1000;
      timer = setTimeout(() => {
        job.timedOut = true;
        log('❌ 任务超过设定时限，正在停止…');
      }, timeoutMs);
      log(`🚀 任务已启动，书籍 ID: ${job.bookId}`);
      await crawl(job.bookId, workDir, job.cookies, path.join(PROFILE_ROOT, job.id), log, {
        force: job.force,
        shouldStop,
        onMeta: (meta) => {
          job.title = meta.title || job.title;
          job.author = meta.author || job.author;
        },
        onProgress: (p) => {
          if (job.status !== 'running' || job.cancelRequested) return;
          job.page = p.page || 0;
          job.savedChapters = p.savedChapters || 0;
          job.totalChapters = p.totalChapters || 0;
          if (job.totalChapters) {
            job.progress = Math.min(85, 25 + Math.round((60 * job.savedChapters) / job.totalChapters));
            job.stage = `抓取正文 · 第 ${job.page} 页 · ${job.savedChapters}/${job.totalChapters} 章`;
          }
        },
      });
      if (shouldStop()) throw job.timedOut ? new Error('任务超时') : new CancelledError();
      log('【步骤 2/2】正在生成精排 PDF、EPUB 与 Markdown 笔记...');
      const ok = await exportBook(job.bookId, workDir, log);
      if (!ok) throw new Error('导出未正常完成，请查看日志');
      job.files = await collectFiles(job, workDir);
      if (!job.files.length) {
        throw new Error('没有生成可下载的文件，请至少选择 EPUB 或 Markdown');
      }
      job.status = 'succeeded';
      job.progress = 100;
      job.stage = '已完成';
      log('🎉 全部完成！可在页面下载导出文件。');
    } catch (e) {
      const cancelled = e instanceof CancelledError || job.cancelRequested || job.status === 'cancelled';
      // 中断/超时/取消时，先保持 running 状态导出已抓内容，避免进度流提前结束
      job.stage = '导出中断前内容';
      let partial = false;
      try {
        partial = await exportPartial(job, workDir, log);
      } catch (err) {
        log(`⚠️ 中断前内容导出失败：${err.message}`);
      }
      if (partial) {
        job.partial = true;
        log(`📦 已导出中断前抓取的内容（${job.files.length} 个文件），可在“导出文件”处下载。`);
      }
      if (cancelled) {
        job.status = 'cancelled';
        job.stage = '已取消';
      } else {
        job.status = 'failed';
        job.stage = e instanceof AuthError ? '登录校验失败' : '任务失败';
        job.error = `${e.name || 'Error'}: ${e.message || e}`;
        log('❌ ' + job.error);
        if (e.stack) log(e.stack.split('\n').slice(0, 6).join('\n'));
      }
    } finally {
      if (timer) clearTimeout(timer);
      // Forget credentials as soon as the job is over.
      job.cookies = null;
    }
  }
}

async function buildJobZip(job) {
  const outDir = path.join(jobWorkDir(job), 'output');
  const zip = new JSZip();
  let names = [];
  try { names = (await fs.readdir(outDir)).sort(); } catch (e) { return null; }
  let count = 0;
  for (const name of names) {
    const ext = path.extname(name).toLowerCase();
    if (!SUFFIX_TO_FORMAT[ext] || name.startsWith('_temp_')) continue;
    if (job.formats.length && !job.formats.includes(SUFFIX_TO_FORMAT[ext])) continue;
    zip.file(name, await fs.readFile(path.join(outDir, name)));
    count += 1;
  }
  if (!count) return null;
  const stream = zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE' });
  return { stream, filename: `weread-${job.bookId}-exports.zip` };
}

module.exports = { JobManager, OUTPUT_ROOT, buildJobZip, jobWorkDir };
