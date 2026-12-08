import test from 'node:test';
import assert from 'node:assert/strict';
import { addRecentSlug, clearCatalogFilters, deriveCatalogView, escapeHtml, filterTools, getLaunchHref, getToolCardModel, getToolStatus, normalizeText, safeReadJson, safeWriteJson, selectCatalogCategory, selectCatalogView, toggleSlug } from '../public/assets/catalog-core.mjs';

const tools = [
  {
    slug: 'caption-maker',
    name: 'Caption Maker',
    summary: '为小红书草拟标题与文案',
    category: '内容创作',
    tags: ['小红书', '标题'],
    icon: '标',
    cover: 'violet',
    mode: 'local',
    href: '/tools/caption-maker/',
    launchUrl: null,
    source: 'public/tools/caption-maker/app',
  },
  {
    slug: 'voice-trainer',
    name: 'Voice Trainer',
    summary: '练习中文朗读语速',
    category: '个人效率',
    tags: ['朗读', '语速'],
    icon: '语',
    cover: 'teal',
    mode: 'local',
    href: '/tools/voice-trainer/',
    launchUrl: null,
    source: 'public/tools/voice-trainer/app',
  },
  {
    slug: 'book-export',
    name: 'Book Export',
    summary: '导出个人阅读笔记',
    category: '媒体工具',
    tags: ['微信读书', '笔记'],
    icon: '读',
    cover: 'amber',
    mode: 'self-hosted',
    href: '/tools/book-export/',
    launchUrl: null,
    source: 'integrations/book-export',
  },
];

test('normalizeText collapses whitespace and ignores letter case', () => {
  assert.equal(normalizeText('  Caption   MAKER  '), 'caption maker');
});

test('filterTools searches names, summaries, and tags with normalized text', () => {
  assert.deepEqual(
    filterTools(tools, { query: '  CAPTION   maker ' }).map((tool) => tool.slug),
    ['caption-maker'],
  );
  assert.deepEqual(
    filterTools(tools, { query: '微信读书' }).map((tool) => tool.slug),
    ['book-export'],
  );
});

test('filterTools intersects a category with the search query', () => {
  assert.deepEqual(
    filterTools(tools, { category: '个人效率', query: '朗读' }).map((tool) => tool.slug),
    ['voice-trainer'],
  );
  assert.deepEqual(
    filterTools(tools, { category: '个人效率', query: '标题' }),
    [],
  );
});

test('filterTools returns only favorited tools when view is favorites', () => {
  assert.deepEqual(
    filterTools(tools, { view: 'favorites', favorites: new Set(['book-export', 'caption-maker']) }).map((tool) => tool.slug),
    ['caption-maker', 'book-export'],
  );
});

test('filterTools orders recent tools by the supplied newest-first slug list', () => {
  assert.deepEqual(
    filterTools(tools, { view: 'recent', recent: ['voice-trainer', 'caption-maker'] }).map((tool) => tool.slug),
    ['voice-trainer', 'caption-maker'],
  );
});

test('filterTools keeps registry order for the all view and returns an empty list for no matches', () => {
  assert.deepEqual(filterTools(tools, { view: 'all' }).map((tool) => tool.slug), [
    'caption-maker',
    'voice-trainer',
    'book-export',
  ]);
  assert.deepEqual(filterTools(tools, { query: '不存在的工具' }), []);
});

test('filterTools handles a missing recent list and unknown view without throwing', () => {
  assert.deepEqual(filterTools(tools, { view: 'recent' }), []);
  assert.deepEqual(filterTools(tools, { view: 'unknown' }).map((tool) => tool.slug), [
    'caption-maker',
    'voice-trainer',
    'book-export',
  ]);
});

test('safeReadJson returns the fallback when browser storage is blocked or malformed', () => {
  const fallback = ['caption-maker'];
  const blockedStorage = { getItem() { throw new Error('storage blocked'); } };
  const malformedStorage = { getItem() { return '{broken'; } };
  assert.deepEqual(safeReadJson(blockedStorage, 'favorites', fallback), fallback);
  assert.deepEqual(safeReadJson(malformedStorage, 'favorites', fallback), fallback);
});

test('safeWriteJson reports storage failure and persists valid JSON when available', () => {
  const blockedStorage = { setItem() { throw new Error('storage blocked'); } };
  let saved = '';
  const workingStorage = { setItem(_key, value) { saved = value; } };
  assert.equal(safeWriteJson(blockedStorage, 'favorites', ['caption-maker']), false);
  assert.equal(safeWriteJson(workingStorage, 'favorites', ['caption-maker']), true);
  assert.deepEqual(JSON.parse(saved), ['caption-maker']);
});

test('toggleSlug toggles a unique item and adds new items to the front', () => {
  assert.deepEqual(toggleSlug(['voice-trainer', 'caption-maker'], 'voice-trainer'), ['caption-maker']);
  assert.deepEqual(toggleSlug(['voice-trainer', 'caption-maker'], 'neon-clash'), [
    'neon-clash',
    'voice-trainer',
    'caption-maker',
  ]);
});

test('getLaunchHref sends external tools to their configured URL and local tools to their route', () => {
  assert.equal(getLaunchHref({ mode: 'external', href: '/tools/ai-canvas/', launchUrl: 'https://tools.example.test' }), 'https://tools.example.test');
  assert.equal(getLaunchHref({ mode: 'local', href: '/tools/voice-speed/', launchUrl: 'https://ignored.example.test' }), '/tools/voice-speed/');
  assert.equal(getLaunchHref({ mode: 'self-hosted', href: '/tools/weread-export/', launchUrl: null }), '/tools/weread-export/');
});

test('getToolStatus explains which tools run locally, externally, or need self-hosting', () => {
  assert.equal(getToolStatus({ mode: 'local' }), '浏览器可用');
  assert.equal(getToolStatus({ mode: 'local', source: 'public/tools/voice-speed/app' }), '浏览器可用');
  assert.equal(getToolStatus({ mode: 'local', source: 'integrations/ai-canvas' }), '独立服务界面');
  assert.equal(getToolStatus({ mode: 'external' }), '独立在线版');
  assert.equal(getToolStatus({ mode: 'self-hosted' }), '需要自托管');
});

test('getToolCardModel describes a local tool without opening a new tab', () => {
  assert.deepEqual(getToolCardModel(tools[1], { isFavorite: false }), {
    href: '/tools/voice-trainer/',
    target: null,
    rel: null,
    actionLabel: '打开工具',
    statusLabel: '浏览器可用',
    statusClass: 'mode-local',
    detailsHref: null,
    isFavorite: false,
  });
});

test('getToolCardModel marks an embedded service page without a new tab', () => {
  const service = { ...tools[0], mode: 'local', source: 'integrations/ai-canvas', launchUrl: null };
  const model = getToolCardModel(service);
  assert.equal(model.href, '/tools/caption-maker/');
  assert.equal(model.target, null);
  assert.equal(model.actionLabel, '打开工具');
  assert.equal(model.statusLabel, '独立服务界面');
  assert.equal(model.statusClass, 'mode-service');
});

test('getToolCardModel opens HTTPS external services in a safe new tab', () => {
  const external = { ...tools[0], mode: 'external', launchUrl: 'https://tools.example.test' };
  assert.deepEqual(getToolCardModel(external, { isFavorite: true }), {
    href: 'https://tools.example.test',
    target: '_blank',
    rel: 'noopener noreferrer',
    actionLabel: '打开在线版',
    statusLabel: '独立在线版',
    statusClass: 'mode-external',
    detailsHref: '/tools/caption-maker/',
    isFavorite: true,
  });
});

test('getToolCardModel falls back to the local detail route for an unsafe external URL', () => {
  const external = { ...tools[0], mode: 'external', launchUrl: 'javascript:alert(1)' };
  const model = getToolCardModel(external);
  assert.equal(model.href, '/tools/caption-maker/');
  assert.equal(model.target, null);
  assert.equal(model.rel, null);
});

test('deriveCatalogView supplies a search-result empty state', () => {
  const view = deriveCatalogView(tools, { query: 'missing tool', view: 'all' });
  assert.equal(view.title, '搜索结果');
  assert.equal(view.description, '关键词：missing tool');
  assert.equal(view.count, 0);
  assert.equal(view.isEmpty, true);
  assert.equal(view.emptyTitle, '没有找到匹配的工具');
});

test('deriveCatalogView explains an empty favorites view and a selected category', () => {
  const favorites = deriveCatalogView(tools, { view: 'favorites', favorites: new Set() });
  assert.equal(favorites.title, '已收藏');
  assert.equal(favorites.emptyTitle, '还没有收藏的工具');

  const category = deriveCatalogView(tools, { category: '媒体工具', query: 'missing' });
  assert.equal(category.title, '媒体工具');
  assert.equal(category.emptyTitle, '「媒体工具」暂时没有匹配项');
});

test('escapeHtml prevents tool metadata from creating markup', () => {
  assert.equal(escapeHtml(`<script src='x'>"&`), '&lt;script src=&#39;x&#39;&gt;&quot;&amp;');
});

test('selectCatalogView clears category while preserving the query and local records', () => {
  const state = { query: 'caption', category: '内容创作', view: 'all', favorites: ['caption-maker'], recent: ['voice-trainer'] };
  assert.deepEqual(selectCatalogView(state, 'recent'), {
    query: 'caption', category: '', view: 'recent', favorites: ['caption-maker'], recent: ['voice-trainer'],
  });
});

test('selectCatalogCategory selects one category and resets the view to all', () => {
  const state = { query: 'voice', category: '', view: 'favorites', favorites: ['voice-trainer'], recent: [] };
  assert.deepEqual(selectCatalogCategory(state, '个人效率'), {
    query: 'voice', category: '个人效率', view: 'all', favorites: ['voice-trainer'], recent: [],
  });
});

test('clearCatalogFilters resets query, category, and view without erasing local records', () => {
  const state = { query: 'voice', category: '个人效率', view: 'recent', favorites: ['caption-maker'], recent: ['voice-trainer'] };
  assert.deepEqual(clearCatalogFilters(state), {
    query: '', category: '', view: 'all', favorites: ['caption-maker'], recent: ['voice-trainer'],
  });
});

test('addRecentSlug moves the opened tool to the front without duplicates or exceeding the limit', () => {
  assert.deepEqual(addRecentSlug(['caption-maker', 'voice-trainer'], 'voice-trainer'), ['voice-trainer', 'caption-maker']);
  assert.deepEqual(addRecentSlug(['a', 'b', 'c'], 'd', 3), ['d', 'a', 'b']);
});
