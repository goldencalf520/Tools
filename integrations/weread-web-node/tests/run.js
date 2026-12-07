'use strict';

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs/promises');
const assert = require('assert/strict');
const { parseCookies, validateCookies, cookieSummary } = require('../lib/cookies');
const { refineChapterText, splitPages, renderMd, extractBookId } = require('../lib/util');
const { exportBook } = require('../lib/export');

const PORT = 8123;
const BASE = `http://127.0.0.1:${PORT}`;
const COOKIE = 'wr_vid=abcdef1234567890; wr_skey=supersecret; wr_rt=test-token';
const PASSWORD = 'test-pass-123';

function unitTests() {
  const cookies = parseCookies('Cookie: wr_vid=abc; wr_skey=secret; foo=1');
  validateCookies(cookies);
  assert.equal(cookies.length, 3);
  assert.equal(cookies[0].domain, '.weread.qq.com');

  const json = parseCookies('[{"name":"wr_vid","value":"abc"},{"name":"wr_rt","value":"tok"}]');
  validateCookies(json);
  validateCookies(parseCookies('{"wr_vid":"abc","wr_skey":"secret"}'));
  validateCookies(parseCookies('.weread.qq.com\tTRUE\t/\tFALSE\t1893456000\twr_vid\tabc\n.weread.qq.com\tTRUE\t/\tFALSE\t1893456000\twr_rt\ttok'));
  assert.throws(() => validateCookies(parseCookies('foo=bar')));
  const summary = cookieSummary(cookies);
  assert.ok(!summary.includes('secret') && !summary.includes('abc'));

  assert.equal(extractBookId('https://weread.qq.com/web/reader/3b132980813ab94eeg013129'), '3b132980813ab94eeg013129');
  assert.equal(refineChapterText('你好**。小标题**继续'), '你好**。小标题**继续');
  const pages = splitPages([
    { t: '第一章', x: 10, y: 100, f: '24px', side: 0, seq: 0 },
    { t: '正文内容', x: 10, y: 140, f: '16px', side: 0, seq: 0 },
  ]);
  assert.equal(pages.length, 1);
  const rendered = renderMd('第一章', [
    { type: 'line', cls: 'js', text: '正文内容' },
    { type: 'line', cls: 'yw', text: '引文' },
  ], 1);
  assert.ok(rendered.body.includes('<p class="yw">引文</p>'));
  console.log('✓ unit tests');
}

async function exportChainTest() {
  const workDir = await fs.mkdtemp(path.join(require('os').tmpdir(), 'weread-export-'));
  const bookId = 'testbook123';
  const root = path.join(workDir, 'output', `${bookId}_v2`);
  await fs.mkdir(path.join(root, 'chapters'), { recursive: true });
  await fs.writeFile(path.join(root, 'meta.json'), JSON.stringify({
    title: '测试书籍', author: '测试作者', intro: '导出链路测试',
  }), 'utf8');
  await fs.writeFile(
    path.join(root, 'chapters', '0001.md'),
    '# 第一章　开始\n\n这是第一段正文。\n\n<p class="yw">引用样式测试。</p>',
    'utf8',
  );
  const ok = await exportBook(bookId, workDir, () => {});
  assert.equal(ok, true);
  const outDir = path.join(workDir, 'output');
  const names = await fs.readdir(outDir);
  assert.ok(names.some((n) => n.endsWith('.md')), '应生成 Markdown');
  assert.ok(names.some((n) => n.endsWith('.epub')), '应生成 EPUB');
  await fs.rm(workDir, { recursive: true, force: true });
  console.log('✓ export chain test (Markdown/EPUB)');
}

async function waitForServer() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/config`);
      if (res.ok) return;
    } catch (e) { /* not ready */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not start');
}

async function api(pathname, options) {
  const response = await fetch(BASE + pathname, options);
  const data = await response.json();
  return { status: response.status, data };
}

async function e2eTests() {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env,
      WEREAD_ACCESS_PASSWORD: PASSWORD,
      WEREAD_DATA_DIR: path.join(__dirname, '..', 'data', 'test-run'),
      WEREAD_PORT: String(PORT),
      WEREAD_HOST: '127.0.0.1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`[server:err] ${d}`));
  try {
    await waitForServer();
    const config = await api('/api/config');
    assert.equal(config.data.demo_mode, undefined);
    assert.equal(config.data.needs_password, true);

    const noPassword = await api('/api/jobs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ book_input: '3b132980813ab94eeg013129', cookie: COOKIE }),
    });
    assert.equal(noPassword.status, 401);

    const bad = await api('/api/jobs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ book_input: '3b132980813ab94eeg013129', cookie: 'foo=bar', password: PASSWORD }),
    });
    assert.equal(bad.status, 400);
    assert.ok(bad.data.detail.includes('wr_vid'));

    const badBook = await api('/api/jobs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ book_input: '', cookie: COOKIE, password: PASSWORD }),
    });
    assert.equal(badBook.status, 400);

    const streamBad = await api('/api/jobs/stream', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ book_input: '3b132980813ab94eeg013129', cookie: 'foo=bar', password: PASSWORD }),
    });
    assert.equal(streamBad.status, 400);

    const missingStream = await api('/api/jobs/not-exist/stream');
    assert.equal(missingStream.status, 404);

    const missingDownload = await api('/api/jobs/not-exist/download/all');
    assert.equal(missingDownload.status, 404);

    const checkOk = await api('/api/check-cookie', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cookie: COOKIE, password: PASSWORD }),
    });
    assert.equal(checkOk.status, 200);
    assert.equal(checkOk.data.ok, true);

    const checkBad = await api('/api/check-cookie', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cookie: 'foo=bar', password: PASSWORD }),
    });
    assert.equal(checkBad.status, 400);

    const noFormats = await api('/api/jobs', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ book_input: '3b132980813ab94eeg013129', cookie: COOKIE, password: PASSWORD, formats: [] }),
    });
    assert.equal(noFormats.status, 400);
    assert.ok(noFormats.data.detail.includes('导出格式'));

    console.log('✓ end-to-end API tests (config / password / cookie validation)');
  } finally {
    child.kill('SIGTERM');
  }
}

(async () => {
  unitTests();
  await exportChainTest();
  await e2eTests();
  console.log('All Node tests passed.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
