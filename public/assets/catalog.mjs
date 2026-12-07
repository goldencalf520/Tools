import {
  addRecentSlug,
  clearCatalogFilters,
  deriveCatalogView,
  escapeHtml,
  getToolCardModel,
  safeReadJson,
  safeWriteJson,
  selectCatalogCategory,
  selectCatalogView,
  toggleSlug,
} from './catalog-core.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const FAVORITES_KEY = 'xhs-tool-library:favorites';
const RECENT_KEY = 'xhs-tool-library:recent';
const RECENT_LIMIT = 20;
const CATEGORY_ORDER = ['内容创作', '灵感与文案', '个人效率', '视频与音频', '阅读与整理', '休闲游戏'];

const el = {
  appShell: $('#app-shell'),
  collectionNav: $('#collection-nav'),
  categoryList: $('#category-list'),
  quickCategories: $('#quick-categories'),
  searchForm: $('#search-form'),
  searchInput: $('#search-input'),
  toolGrid: $('#tool-grid'),
  heading: $('#page-title'),
  headingCount: $('#heading-count'),
  description: $('#page-description'),
  totalCount: $('#total-count'),
  resultCount: $('#result-count'),
  emptyState: $('#empty-state'),
  emptyTitle: $('#empty-title'),
  emptyDescription: $('#empty-description'),
  errorState: $('#error-state'),
  errorMessage: $('#error-message'),
  dialog: $('#add-tool-dialog'),
  template: $('#tool-template'),
  copyFeedback: $('#copy-feedback'),
  sidebarBackdrop: $('#sidebar-backdrop'),
  mobileMenu: $('#mobile-menu'),
};

const storage = (() => {
  try { return window.localStorage; }
  catch { return null; }
})();

function readList(key) {
  const value = safeReadJson(storage, key, []);
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

const state = {
  query: '',
  category: '',
  view: 'all',
  favorites: new Set(readList(FAVORITES_KEY)),
  recent: readList(RECENT_KEY).slice(0, RECENT_LIMIT),
};
let tools = [];

function orderedCategories() {
  return [...new Set(tools.map((tool) => tool.category).filter(Boolean))].sort((a, b) => {
    const indexA = CATEGORY_ORDER.indexOf(a);
    const indexB = CATEGORY_ORDER.indexOf(b);
    if (indexA === -1 && indexB === -1) return a.localeCompare(b, 'zh-CN');
    if (indexA === -1) return 1;
    if (indexB === -1) return -1;
    return indexA - indexB;
  });
}

function renderCollectionNav() {
  const recentCount = tools.filter((tool) => state.recent.includes(tool.slug)).length;
  const favoriteCount = tools.filter((tool) => state.favorites.has(tool.slug)).length;
  const counts = { all: tools.length, recent: recentCount, favorites: favoriteCount };

  $$('.nav-item[data-view]', el.collectionNav).forEach((button) => {
    const active = state.view === button.dataset.view && !state.category;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
    const count = button.querySelector('.nav-count');
    if (count) count.textContent = String(counts[button.dataset.view] ?? 0);
  });

  el.categoryList.innerHTML = orderedCategories().map((category) => {
    const count = tools.filter((tool) => tool.category === category).length;
    const active = state.category === category;
    return `<button class="nav-item ${active ? 'is-active' : ''}" type="button" data-category="${escapeHtml(category)}" ${active ? 'aria-current="page"' : ''}>
      <span class="category-marker" aria-hidden="true"></span><span>${escapeHtml(category)}</span><span class="nav-count">${count}</span>
    </button>`;
  }).join('');
}

function renderQuickCategories() {
  const categories = orderedCategories().slice(0, 5);
  const allActive = !state.category;
  el.quickCategories.innerHTML = [
    `<button class="filter-chip ${allActive ? 'is-active' : ''}" type="button" data-category="" aria-pressed="${allActive}">全部分类</button>`,
    ...categories.map((category) => `<button class="filter-chip ${state.category === category ? 'is-active' : ''}" type="button" data-category="${escapeHtml(category)}" aria-pressed="${state.category === category}">${escapeHtml(category)}</button>`),
  ].join('');
}

function renderCard(tool) {
  const model = getToolCardModel(tool, { isFavorite: state.favorites.has(tool.slug) });
  const tags = Array.isArray(tool.tags) ? tool.tags.slice(0, 2) : [];
  const target = model.target ? ` target="${model.target}" rel="${model.rel}"` : '';
  const details = model.detailsHref
    ? `<a class="tool-details" href="${escapeHtml(model.detailsHref)}">接入信息</a>`
    : '';

  return `<article class="tool-card" data-slug="${escapeHtml(tool.slug)}">
    <div class="tool-cover" data-cover="${escapeHtml(tool.cover)}">
      <span class="cover-category">${escapeHtml(tool.category)}</span>
      <span class="cover-monogram" aria-hidden="true">${escapeHtml(tool.icon)}</span>
      <button class="favorite-button ${model.isFavorite ? 'is-favorite' : ''}" type="button" data-favorite="${escapeHtml(tool.slug)}" aria-label="${model.isFavorite ? '取消收藏' : '收藏'} ${escapeHtml(tool.name)}" aria-pressed="${model.isFavorite}">${model.isFavorite ? '★' : '☆'}</button>
    </div>
    <div class="tool-card-body">
      <div class="tool-title-row">
        <span class="tool-mark" aria-hidden="true">${escapeHtml(tool.icon)}</span>
        <h2 class="tool-title">${escapeHtml(tool.name)}</h2>
        <span class="tool-status ${model.statusClass}">${model.statusLabel}</span>
      </div>
      <p class="tool-summary">${escapeHtml(tool.summary)}</p>
      <div class="tool-tags" aria-label="工具标签">${tags.map((tag) => `<span class="tool-tag">${escapeHtml(tag)}</span>`).join('')}</div>
      <div class="card-actions">
        <a class="tool-launch" data-open-tool="${escapeHtml(tool.slug)}" href="${escapeHtml(model.href)}"${target}>${model.actionLabel}<span class="launch-arrow" aria-hidden="true">↗</span></a>
        ${details}
      </div>
    </div>
  </article>`;
}

function renderLoading() {
  el.toolGrid.hidden = false;
  el.emptyState.hidden = true;
  el.errorState.hidden = true;
  el.toolGrid.setAttribute('aria-busy', 'true');
  el.toolGrid.innerHTML = Array.from({ length: 6 }, () => `<div class="skeleton-card" aria-hidden="true">
    <div class="skeleton-cover"></div><div class="skeleton-body">
      <div class="skeleton-line medium"></div><div class="skeleton-line"></div><div class="skeleton-line short"></div>
    </div>
  </div>`).join('');
}

function render() {
  const view = deriveCatalogView(tools, {
    query: state.query,
    category: state.category,
    view: state.view,
    favorites: state.favorites,
    recent: state.recent,
  });

  el.heading.textContent = view.title;
  el.headingCount.textContent = String(view.count);
  el.description.textContent = view.description;
  el.totalCount.textContent = `${tools.length} 个工具`;
  el.resultCount.textContent = `${view.count} 个工具`;
  el.toolGrid.innerHTML = view.tools.map(renderCard).join('');
  el.toolGrid.setAttribute('aria-busy', 'false');
  el.toolGrid.hidden = view.isEmpty;
  el.emptyState.hidden = !view.isEmpty;
  el.errorState.hidden = true;
  el.emptyTitle.textContent = view.emptyTitle;
  el.emptyDescription.textContent = view.emptyDescription;
  renderCollectionNav();
  renderQuickCategories();
}

function showError(error) {
  el.toolGrid.innerHTML = '';
  el.toolGrid.hidden = true;
  el.toolGrid.setAttribute('aria-busy', 'false');
  el.emptyState.hidden = true;
  el.errorState.hidden = false;
  el.errorMessage.textContent = error instanceof Error ? error.message : '请检查网络后重试。';
  el.totalCount.textContent = '目录未加载';
  el.resultCount.textContent = '暂不可用';
}

async function loadTools() {
  renderLoading();
  try {
    const response = await fetch('/data/tools.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`读取工具清单失败（${response.status}）`);
    const data = await response.json();
    if (!data || !Array.isArray(data.tools)) throw new Error('工具清单格式不正确。');
    tools = data.tools;
    render();
  } catch (error) {
    showError(error);
  }
}

function closeMobileSidebar() {
  el.appShell.classList.remove('is-sidebar-open');
  el.sidebarBackdrop.hidden = true;
  el.mobileMenu.setAttribute('aria-expanded', 'false');
}

function setCategory(category) {
  Object.assign(state, selectCatalogCategory(state, category));
  closeMobileSidebar();
  render();
}

function setView(view) {
  Object.assign(state, selectCatalogView(state, view));
  closeMobileSidebar();
  render();
}

function clearFilters() {
  Object.assign(state, clearCatalogFilters(state));
  el.searchInput.value = '';
  render();
  el.searchInput.focus();
}

function toggleFavorite(slug) {
  state.favorites = new Set(toggleSlug([...state.favorites], slug));
  safeWriteJson(storage, FAVORITES_KEY, [...state.favorites]);
  render();
}

function recordRecent(slug) {
  state.recent = addRecentSlug(state.recent, slug, RECENT_LIMIT);
  safeWriteJson(storage, RECENT_KEY, state.recent);
  renderCollectionNav();
}

function openGuide() {
  if (typeof el.dialog.showModal === 'function') el.dialog.showModal();
  else el.dialog.setAttribute('open', '');
  el.copyFeedback.textContent = '';
}

function toggleMobileSidebar() {
  const open = !el.appShell.classList.contains('is-sidebar-open');
  el.appShell.classList.toggle('is-sidebar-open', open);
  el.sidebarBackdrop.hidden = !open;
  el.mobileMenu.setAttribute('aria-expanded', String(open));
}

async function copyTemplate() {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(el.template.value);
    el.copyFeedback.textContent = '示例已复制';
  } catch {
    el.template.focus();
    el.template.select();
    el.copyFeedback.textContent = '自动复制不可用，示例已选中';
  }
}

el.searchForm.addEventListener('submit', (event) => event.preventDefault());
el.searchInput.addEventListener('input', () => {
  state.query = el.searchInput.value.trim();
  render();
});
el.collectionNav.addEventListener('click', (event) => {
  const button = event.target.closest('[data-view]');
  if (button) setView(button.dataset.view);
});
el.categoryList.addEventListener('click', (event) => {
  const button = event.target.closest('[data-category]');
  if (button) setCategory(button.dataset.category);
});
el.quickCategories.addEventListener('click', (event) => {
  const button = event.target.closest('[data-category]');
  if (button) setCategory(button.dataset.category);
});
el.toolGrid.addEventListener('click', (event) => {
  const favoriteButton = event.target.closest('[data-favorite]');
  if (favoriteButton) {
    event.preventDefault();
    event.stopPropagation();
    toggleFavorite(favoriteButton.dataset.favorite);
    return;
  }
  const openLink = event.target.closest('[data-open-tool]');
  if (openLink) recordRecent(openLink.dataset.openTool);
});
$('#clear-filters').addEventListener('click', clearFilters);
$('#retry-load').addEventListener('click', loadTools);
$('#add-tool-button').addEventListener('click', openGuide);
$('#sidebar-guide').addEventListener('click', openGuide);
$('#copy-template').addEventListener('click', copyTemplate);
$('#mobile-menu').addEventListener('click', toggleMobileSidebar);
el.sidebarBackdrop.addEventListener('click', closeMobileSidebar);
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    el.searchInput.focus();
    el.searchInput.select();
  }
});

loadTools();
