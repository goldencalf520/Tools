import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const routeSpecs = [
  { slug: 'keep-diary', files: ['app/index.html', 'app/app.js', 'app/styles.css'] },
  { slug: 'prompt-cards', files: ['app/index.html', 'app/app.js', 'app/styles.css'] },
  { slug: 'voice-speed', files: ['app/index.html'] },
  {
    slug: 'neon-clash',
    files: ['app/index.html', 'app/og-cover.png'],
  },
  {
    slug: 'ai-canvas',
    files: ['app/index.html', 'app/styles.css', 'app/js/app.js', 'app/js/api.js'],
  },
  {
    slug: 'video-downloader',
    files: ['app/index.html', 'app/style.css', 'app/app.js'],
  },
  {
    slug: 'weread-export',
    files: ['app/index.html', 'app/style.css', 'app/app.js'],
  },
];

function projectPath(path) {
  return resolve(projectRoot, path);
}

for (const spec of routeSpecs) {
  test(`${spec.slug} has an entry wrapper and all required static assets`, () => {
    const wrapperPath = projectPath(`public/tools/${spec.slug}/index.html`);
    assert.ok(existsSync(wrapperPath), `missing route wrapper: ${wrapperPath}`);
    const wrapper = readFileSync(wrapperPath, 'utf8');
    assert.match(wrapper, /href=["']\/tools\/["']/, 'wrapper needs a return-to-catalog link');
    assert.match(wrapper, /金牛工作台/);
    assert.doesNotMatch(wrapper, /小红书工具库/);
    const iframeSrc = /<iframe\b[^>]*\bsrc=["']([^"']+)["']/i.exec(wrapper)?.[1];
    assert.equal(iframeSrc, './app/index.html');
    assert.ok(existsSync(resolve(dirname(wrapperPath), iframeSrc)));
    assert.doesNotMatch(wrapper, /\bsandbox=/i, 'same-origin tools need localStorage, so do not imply iframe isolation');

    for (const relativePath of spec.files) {
      assert.ok(existsSync(projectPath(`public/tools/${spec.slug}/${relativePath}`)), `missing ${relativePath}`);
    }
  });
}

test('Neon Clash built page keeps every relative script and stylesheet reachable', () => {
  const entry = projectPath('public/tools/neon-clash/app/index.html');
  const html = readFileSync(entry, 'utf8');
  const refs = [...html.matchAll(/(?:src|href)=["'](\.\/[^"']+)["']/g)].map((match) => match[1]);
  assert.ok(refs.length >= 2, 'expected the game script and stylesheet references');
  for (const ref of refs) {
    assert.ok(existsSync(resolve(dirname(entry), ref)), `unresolved game asset: ${ref}`);
  }
});

test('Neon Clash source and lockfile are included for future rebuilds', () => {
  assert.ok(existsSync(projectPath('integrations/neon-clash/package.json')));
  assert.ok(existsSync(projectPath('integrations/neon-clash/package-lock.json')));
  assert.ok(existsSync(projectPath('integrations/neon-clash/src/game/boot.ts')));
});

const serviceRoutes = [
  {
    slug: 'ai-canvas',
    text: ['独立 Node 服务', 'https://37lh2rbozpskgto3xd4.traesite.cn'],
    sourceFiles: ['server.js', 'lib/llm.js', 'web/index.html'],
    sourceRoot: 'integrations/ai-canvas',
  },
  {
    slug: 'video-downloader',
    text: ['独立 Node 服务', 'https://37l9oowp2au0t8y13br.traesite.cn', '仅供个人'],
    sourceFiles: ['server.js', 'public/app.js', 'youtube-downloader-vercel/api/download.js', 'youtube-downloader-vercel/lib/ytdlp.js'],
    sourceRoot: 'integrations/video-link-downloader',
  },
  {
    slug: 'weread-export',
    text: ['独立 Node 服务', 'Playwright', 'Cookie'],
    sourceFiles: ['server.js', 'lib/jobs.js', 'public/index.html', 'tests/run.js'],
    sourceRoot: 'integrations/weread-web-node',
  },
];

for (const spec of serviceRoutes) {
  test(`${spec.slug} opens the embedded UI and keeps its backend source`, () => {
    const page = projectPath(`public/tools/${spec.slug}/index.html`);
    assert.ok(existsSync(page), `missing tool page: ${page}`);
    const html = readFileSync(page, 'utf8');
    for (const phrase of spec.text) assert.ok(html.includes(phrase), `missing disclosure: ${phrase}`);
    assert.match(html, /金牛工作台/);
    assert.match(html, /class="tool-frame"/);
    assert.doesNotMatch(html, /npm install|npx playwright install|WEREAD_ACCESS_PASSWORD='/);
    for (const file of spec.sourceFiles) {
      assert.ok(existsSync(projectPath(`${spec.sourceRoot}/${file}`)), `missing source: ${file}`);
    }
  });
}

test('Neon Clash uses subpath-safe routing inside the tool frame', () => {
  const mainEntry = projectPath('integrations/neon-clash/src/main.tsx');
  const source = readFileSync(mainEntry, 'utf8');
  assert.match(source, /HashRouter/);
  assert.doesNotMatch(source, /BrowserRouter/);
});

test('Voice Speed does not load third-party web fonts', () => {
  const entry = readFileSync(projectPath('public/tools/voice-speed/app/index.html'), 'utf8');
  assert.doesNotMatch(entry, /fonts\.googleapis\.com|fonts\.gstatic\.com/i);
});

test('visible tool copy has no em dash punctuation', () => {
  const copyFiles = [
    'public/index.html',
    'public/tools/keep-diary/app/index.html',
    'public/tools/keep-diary/app/app.js',
    'public/tools/prompt-cards/app/index.html',
    'public/tools/prompt-cards/app/app.js',
    'public/tools/voice-speed/app/index.html',
    'integrations/neon-clash/src/pages/Home.tsx',
  ];
  for (const file of copyFiles) {
    const source = readFileSync(projectPath(file), 'utf8');
    assert.doesNotMatch(source, /—/, `visible copy contains an em dash in ${file}`);
  }
});
