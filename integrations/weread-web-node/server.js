'use strict';

const path = require('path');
const express = require('express');
const { JobManager, buildJobZip, jobWorkDir } = require('./lib/jobs');
const { CookieError, parseCookies, validateCookies, cookieSummary } = require('./lib/cookies');

const app = express();
const manager = new JobManager();

app.use(express.json({ limit: '2mb' }));
app.use('/static', express.static(path.join(__dirname, 'public')));

function checkPassword(body, req) {
  const expected = String(process.env.WEREAD_ACCESS_PASSWORD || '').trim();
  if (!expected) return;
  const given = String((body && body.password) || req.get('x-access-password') || '');
  if (given !== expected) {
    const error = new Error('访问密码不正确');
    error.status = 401;
    throw error;
  }
}

function getJob(req) {
  const job = manager.get(req.params.jobId);
  if (!job) {
    const error = new Error('任务不存在');
    error.status = 404;
    throw error;
  }
  return job;
}

function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);
}

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.get('/favicon.ico', (req, res) => res.status(204).end());

app.get('/api/config', (req, res) => {
  res.json({
    needs_password: Boolean(String(process.env.WEREAD_ACCESS_PASSWORD || '').trim()),
    hosted: process.env.WEREAD_BROWSER_AUTO_INSTALL === '1',
    version: '1.0.0',
  });
});

// 快速检查 Cookie 格式与关键字段，不启动浏览器
app.post('/api/check-cookie', (req, res) => {
  checkPassword(req.body, req);
  try {
    const cookies = parseCookies((req.body && req.body.cookie) || '');
    validateCookies(cookies);
    res.json({ ok: true, count: cookies.length, summary: cookieSummary(cookies) });
  } catch (error) {
    if (error instanceof CookieError) error.status = 400;
    throw error;
  }
});

function submitJob(req) {
  checkPassword(req.body, req);
  const body = req.body || {};
  try {
    return manager.submit(body.book_input || '', body.cookie || '', body.formats || [], body.force);
  } catch (error) {
    if (error instanceof CookieError || /链接或书籍 ID|Cookie|导出格式/.test(error.message)) error.status = 400;
    throw error;
  }
}

app.post('/api/jobs', asyncRoute(async (req, res) => {
  const job = submitJob(req);
  res.status(202).json(manager.publicJob(job));
}));

// 流式推送任务进度：只要连接保持，托管平台就不会回收实例
function streamJob(req, res, job, startCursor = 0) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  let cursor = Math.max(0, Number(startCursor) || 0);
  let closed = false;
  let timer = null;
  let holdTimer = null;
  let lifeTimer = null;
  const cleanup = () => {
    closed = true;
    if (timer) clearInterval(timer);
    if (holdTimer) clearTimeout(holdTimer);
    if (lifeTimer) clearTimeout(lifeTimer);
  };
  req.on('close', cleanup);
  const send = () => {
    if (closed) return;
    const logs = job.logs.filter((item) => item.seq > cursor);
    if (logs.length) cursor = logs[logs.length - 1].seq;
    res.write(`data: ${JSON.stringify({ job: manager.publicJob(job), logs, after: cursor })}\n\n`);
    if (!['succeeded', 'failed', 'cancelled'].includes(job.status)) return;
    if (timer) { clearInterval(timer); timer = null; }
    if (lifeTimer) { clearTimeout(lifeTimer); lifeTimer = null; }
    if (job.status !== 'succeeded') {
      cleanup();
      res.end();
      return;
    }
    // 成功后保持连接与实例存活一段时间，方便用户立即下载导出文件
    res.write(': done\n\n');
    timer = setInterval(() => { if (!closed) res.write(': keep-alive\n\n'); }, 15000);
    holdTimer = setTimeout(() => {
      if (!closed) { cleanup(); res.end(); }
    }, 600000);
  };
  send();
  if (!timer) {
    timer = setInterval(send, 1000);
    // 主动轮换长连接，客户端会按日志游标自动重连，避免代理静默断流
    const maxMs = Number(process.env.WEREAD_STREAM_MAX_MS || 480000);
    lifeTimer = setTimeout(() => {
      if (closed) return;
      res.write(': rotating\n\n');
      cleanup();
      res.end();
    }, maxMs);
  }
}

// 新建任务并直接推送进度（兼容旧接口）
app.post('/api/jobs/stream', asyncRoute(async (req, res) => {
  streamJob(req, res, submitJob(req), 0);
}));

// 重新接入已有任务：断网/断流后可从 after 处继续接收日志
app.get('/api/jobs/:jobId/stream', (req, res) => {
  const job = getJob(req);
  streamJob(req, res, job, Math.max(0, Number(req.query.after) || 0));
});

app.get('/api/jobs', (req, res) => res.json({ jobs: manager.list() }));

app.get('/api/jobs/:jobId', (req, res) => res.json(manager.publicJob(getJob(req))));

app.get('/api/jobs/:jobId/logs', (req, res) => {
  const job = getJob(req);
  const after = Math.max(0, Number(req.query.after) || 0);
  const logs = job.logs.filter((item) => item.seq > after);
  const next = logs.length ? logs[logs.length - 1].seq : after;
  res.json({ after: next, logs, status: job.status });
});

app.post('/api/jobs/:jobId/cancel', (req, res) => {
  const job = getJob(req);
  if (!manager.cancel(job)) {
    const error = new Error('任务已结束，无法取消');
    error.status = 409;
    throw error;
  }
  res.json(manager.publicJob(job));
});

app.get('/api/jobs/:jobId/download/all', asyncRoute(async (req, res) => {
  const job = getJob(req);
  if (!job.files.length) {
    const error = new Error('任务尚未生成可下载文件');
    error.status = 409;
    throw error;
  }
  const result = await buildJobZip(job);
  if (!result) {
    const error = new Error('没有可下载的文件');
    error.status = 404;
    throw error;
  }
  res.set('Content-Type', 'application/zip');
  res.set('Content-Disposition', `attachment; filename="${result.filename}"`);
  result.stream.on('error', () => {
    if (!res.headersSent) res.status(500);
    res.destroy();
  });
  res.on('close', () => result.stream.destroy());
  result.stream.pipe(res);
}));

app.get('/api/jobs/:jobId/download/:filename', asyncRoute(async (req, res) => {
  const job = getJob(req);
  if (!job.files.length) {
    const error = new Error('任务尚未生成可下载文件');
    error.status = 409;
    throw error;
  }
  const filename = decodeURIComponent(req.params.filename);
  const allowed = new Set(job.files.map((f) => f.name));
  if (!allowed.has(filename)) {
    const error = new Error('文件不存在');
    error.status = 404;
    throw error;
  }
  const file = path.join(jobWorkDir(job), 'output', filename);
  res.download(file, filename);
}));

app.use((error, req, res, next) => {
  res.status(error.status || 500).json({ detail: error.message || '服务器内部错误' });
});

const host = process.env.WEREAD_HOST || '127.0.0.1';
const port = Number(process.env.WEREAD_PORT || process.env.PORT || 8000);
manager.start();
app.listen(port, host, () => {
  console.log(`打开 http://${host}:${port}`);
});
