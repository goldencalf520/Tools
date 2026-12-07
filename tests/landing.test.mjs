import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(resolve(projectRoot, path), 'utf8');

test('the root page is a JinNiu landing page that opens the tool catalog', () => {
  const html = read('public/index.html');
  assert.match(html, /<title>[^<]*金牛工作台/);
  assert.match(html, /href="\/tools\/"/);
  assert.match(html, /assets\/landing\.css/);
  assert.match(html, /assets\/landing\.mjs/);
  assert.doesNotMatch(html, /小红书工具库/);
});

test('the searchable catalog now lives at /tools/', () => {
  assert.ok(existsSync(resolve(projectRoot, 'public/tools/index.html')));
  const html = read('public/tools/index.html');
  assert.match(html, /金牛工作台/);
  assert.match(html, /id="tool-grid"/);
  assert.match(html, /data-view="all"/);
  assert.match(html, /href="\/"/);
  assert.match(html, /同源工具共享存储/);
  assert.doesNotMatch(html, /小红书工具库/);
});

test('the new theme is light stone, ink, and restrained gold', () => {
  const landingCss = read('public/assets/landing.css');
  const catalogCss = read('public/assets/catalog.css');
  const detailCss = read('public/assets/tool-detail.css');
  const frameCss = read('public/assets/tool-frame.css');

  assert.match(landingCss, /--stone:\s*#f2f3ee/i);
  assert.match(landingCss, /--ink:\s*#17231d/i);
  assert.match(landingCss, /--gold:\s*#9b7a36/i);
  assert.match(catalogCss, /color-scheme:\s*light/i);
  assert.match(catalogCss, /--bg:\s*#f2f3ee/i);
  assert.match(detailCss, /color-scheme:\s*light/i);
  assert.match(frameCss, /background:\s*#f7f7f2/i);
});

test('service detail pages use the new brand and return to the catalog', () => {
  for (const slug of ['ai-canvas', 'video-downloader', 'weread-export']) {
    const html = read(`public/tools/${slug}/index.html`);
    assert.match(html, /金牛工作台/);
    assert.match(html, /href="\/tools\/"/);
    assert.doesNotMatch(html, /小红书工具库/);
  }
});
