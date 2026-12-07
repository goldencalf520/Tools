import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findForbiddenArtifacts, validateProject, validateRegistry } from '../scripts/catalog-validation.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(resolve(projectRoot, 'public/data/tools.json'), 'utf8'));

function createTempProject() {
  const root = resolve(projectRoot, `.tmp-catalog-${process.pid}-${Date.now()}`);
  mkdirSync(join(root, 'public/data'), { recursive: true });
  mkdirSync(join(root, 'public/tools/sample-tool'), { recursive: true });
  mkdirSync(join(root, 'integrations/sample-tool'), { recursive: true });
  const tools = [{
    slug: 'sample-tool',
    name: 'Sample Tool',
    summary: 'A small test tool',
    category: '内容创作',
    tags: ['测试'],
    icon: '测',
    cover: 'violet',
    mode: 'local',
    href: '/tools/sample-tool/',
    launchUrl: null,
    source: 'integrations/sample-tool',
  }];
  writeFileSync(join(root, 'public/data/tools.json'), JSON.stringify({ tools }));
  writeFileSync(join(root, 'public/tools/sample-tool/index.html'), '<!doctype html><title>Sample Tool</title>');
  writeFileSync(join(root, 'integrations/sample-tool/README.md'), 'Source included');
  writeFileSync(join(root, 'vercel.json'), JSON.stringify({ framework: null, outputDirectory: 'public', cleanUrls: false, trailingSlash: true }));
  return root;
}

test('validateRegistry accepts the current tool manifest', () => {
  const result = validateRegistry(manifest.tools);
  assert.equal(result.valid, true, result.error);
  assert.equal(manifest.tools.length, 7);
});

test('validateRegistry rejects duplicate slugs, unsupported modes, covers, and unsafe URLs', () => {
  assert.equal(validateRegistry([...manifest.tools, { ...manifest.tools[0] }]).valid, false);
  assert.equal(validateRegistry([{ ...manifest.tools[1], mode: 'server' }]).valid, false);
  assert.equal(validateRegistry([{ ...manifest.tools[1], cover: 'unknown' }]).valid, false);
  assert.equal(validateRegistry([{ ...manifest.tools[0], launchUrl: 'javascript:alert(1)' }]).valid, false);
});

test('validateProject accepts local routes and source folders without hard-coded tool counts', () => {
  const tempRoot = createTempProject();
  try {
    const result = validateProject(tempRoot);
    assert.equal(result.valid, true, result.errors.join('\n'));
    assert.equal(result.count, 1);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('validateProject reports missing local pages and source paths', () => {
  const tempRoot = createTempProject();
  try {
    rmSync(join(tempRoot, 'public/tools/sample-tool/index.html'));
    rmSync(join(tempRoot, 'integrations/sample-tool'), { recursive: true, force: true });
    const result = validateProject(tempRoot);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => error.includes('public/tools/sample-tool/index.html')));
    assert.ok(result.errors.some((error) => error.includes('integrations/sample-tool')));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('findForbiddenArtifacts catches private data, dependency, binary, and archive paths', () => {
  const tempRoot = resolve(projectRoot, `.tmp-integrations-${process.pid}-${Date.now()}`);
  mkdirSync(join(tempRoot, 'data'), { recursive: true });
  mkdirSync(join(tempRoot, 'node_modules'), { recursive: true });
  mkdirSync(join(tempRoot, 'bin'), { recursive: true });
  writeFileSync(join(tempRoot, '.env'), 'dummy=not-a-secret');
  writeFileSync(join(tempRoot, 'archive.zip'), 'test');
  try {
    const findings = findForbiddenArtifacts(tempRoot);
    for (const fragment of ['.env', 'data', 'node_modules', 'bin', '.zip']) {
      assert.ok(findings.some((item) => item.includes(fragment)), `missing forbidden path ${fragment}`);
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Vercel serves the static output without catch-all rewrites', () => {
  const config = JSON.parse(readFileSync(resolve(projectRoot, 'vercel.json'), 'utf8'));
  assert.equal(config.framework, null);
  assert.equal(config.outputDirectory, 'public');
  assert.equal(config.cleanUrls, false);
  assert.equal(Object.hasOwn(config, 'rewrites'), false);
});

test('validateProject rejects a catch-all rewrite that would break static tool paths', () => {
  const tempRoot = createTempProject();
  try {
    writeFileSync(join(tempRoot, 'vercel.json'), JSON.stringify({
      framework: null,
      outputDirectory: 'public',
      cleanUrls: false,
      rewrites: [{ source: '/(.*)', destination: '/api' }],
    }));
    const result = validateProject(tempRoot);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => error.includes('rewrites')));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('the Vercel build validator succeeds from the project root', () => {
  const result = spawnSync(process.execPath, [resolve(projectRoot, 'scripts/validate-catalog.mjs')], {
    cwd: projectRoot,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error));
  assert.match(result.stdout, /工具|通过/);
});

test('integrations contain no checked-in user data or generated dependencies', () => {
  assert.equal(existsSync(resolve(projectRoot, 'integrations/.env')), false);
  const result = findForbiddenArtifacts(resolve(projectRoot, 'integrations'));
  assert.deepEqual(result, []);
});

test('primary and hover CTA colors meet WCAG AA contrast on white text', () => {
  const relativeLuminance = (hex) => {
    const channels = hex.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16) / 255);
    const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const contrast = (foreground, background) => {
    const values = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
  };

  for (const file of ['public/assets/catalog.css', 'public/assets/tool-detail.css']) {
    const css = readFileSync(resolve(projectRoot, file), 'utf8');
    for (const token of ['--cta-start', '--cta-end', '--cta-hover-start', '--cta-hover-end']) {
      const color = new RegExp(`${token}:\\s*(#[0-9a-f]{6})`, 'i').exec(css)?.[1];
      assert.ok(color, `${file} must define ${token}`);
      assert.ok(contrast(color, '#ffffff') >= 4.5, `${file} ${token} has insufficient contrast: ${color}`);
    }
  }
});

test('local tools disclose shared-origin storage access and warn against secrets', () => {
  const html = readFileSync(resolve(projectRoot, 'public/index.html'), 'utf8');
  const readme = readFileSync(resolve(projectRoot, 'README.md'), 'utf8');
  assert.match(html, /同源工具共享存储/);
  assert.match(readme, /localStorage.*同源脚本可读取共享存储/);
  assert.match(readme, /Cookie.*API Key|API Key.*Cookie/);
});
