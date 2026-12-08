const asArray = (value) => (Array.isArray(value) ? value : []);

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ');
}

function isFavorite(favorites, slug) {
  if (favorites instanceof Set) return favorites.has(slug);
  return asArray(favorites).includes(slug);
}

function matchesQuery(tool, query) {
  if (!query) return true;
  const searchable = [tool.name, tool.summary, tool.category, ...asArray(tool.tags)]
    .map(normalizeText)
    .join(' ');
  return searchable.includes(query);
}

export function filterTools(tools, filters = {}) {
  const registry = asArray(tools);
  const query = normalizeText(filters.query);
  const category = String(filters.category ?? '').trim();
  const view = ['all', 'recent', 'favorites'].includes(filters.view) ? filters.view : 'all';
  const favorites = filters.favorites;
  const recent = asArray(filters.recent);
  const recentOrder = new Map(recent.map((slug, index) => [slug, index]));

  const matches = registry.filter((tool) => {
    if (category && tool.category !== category) return false;
    if (view === 'favorites' && !isFavorite(favorites, tool.slug)) return false;
    if (view === 'recent' && !recentOrder.has(tool.slug)) return false;
    return matchesQuery(tool, query);
  });

  if (view === 'recent') {
    matches.sort((a, b) => recentOrder.get(a.slug) - recentOrder.get(b.slug));
  }

  return matches;
}

export function safeReadJson(storage, key, fallback) {
  try {
    const raw = storage.getItem(key);
    if (raw == null || raw === '') return fallback;
    return JSON.parse(raw) ?? fallback;
  } catch {
    return fallback;
  }
}

export function safeWriteJson(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function toggleSlug(list, slug, limit = Infinity) {
  const current = [...new Set(asArray(list).filter((item) => typeof item === 'string' && item.length > 0))];
  const next = current.includes(slug) ? current.filter((item) => item !== slug) : [slug, ...current];
  return next.slice(0, Math.max(0, limit));
}

export function getLaunchHref(tool) {
  if (tool?.mode === 'external' && typeof tool.launchUrl === 'string' && tool.launchUrl.startsWith('https://')) {
    return tool.launchUrl;
  }
  return typeof tool?.href === 'string' && tool.href.startsWith('/tools/') ? tool.href : '/';
}

export function getToolStatus(tool) {
  if (tool?.mode === 'local') {
    const source = typeof tool?.source === 'string' ? tool.source : '';
    return source.startsWith('integrations/') ? '独立服务界面' : '浏览器可用';
  }
  if (tool?.mode === 'external') return '独立在线版';
  return '需要自托管';
}

export function getToolCardModel(tool, { isFavorite = false } = {}) {
  const href = getLaunchHref(tool);
  const external = tool?.mode === 'external' && href.startsWith('https://');
  const source = typeof tool?.source === 'string' ? tool.source : '';
  const isService = tool?.mode === 'local' && source.startsWith('integrations/');
  const actionLabel = tool?.mode === 'local'
    ? '打开工具'
    : tool?.mode === 'external'
      ? '打开在线版'
      : '查看接入方式';

  return {
    href,
    target: external ? '_blank' : null,
    rel: external ? 'noopener noreferrer' : null,
    actionLabel,
    statusLabel: getToolStatus(tool),
    statusClass: isService ? 'mode-service' : `mode-${tool?.mode || 'self-hosted'}`,
    detailsHref: tool?.mode === 'external' && typeof tool.href === 'string' ? tool.href : null,
    isFavorite: Boolean(isFavorite),
  };
}

export function deriveCatalogView(tools, filters = {}) {
  const category = String(filters.category ?? '').trim();
  const query = String(filters.query ?? '').trim();
  const view = ['all', 'recent', 'favorites'].includes(filters.view) ? filters.view : 'all';
  const filtered = filterTools(tools, { ...filters, category, query, view });
  let title = '全部工具';
  let description = '从灵感、文案到日常效率，把常用工具收进一个工作台。';

  if (category) {
    title = category;
    description = `浏览「${category}」分类下的工具。`;
  } else if (view === 'recent') {
    title = '最近使用';
    description = '继续打开最近用过的工具。';
  } else if (view === 'favorites') {
    title = '已收藏';
    description = '把常用工具留在顺手的位置。';
  } else if (normalizeText(query)) {
    title = '搜索结果';
    description = `关键词：${query}`;
  }

  let emptyTitle = '';
  let emptyDescription = '';
  if (filtered.length === 0) {
    const favorites = filters.favorites instanceof Set
      ? filters.favorites.size
      : asArray(filters.favorites).length;
    if (view === 'favorites' && favorites === 0) {
      emptyTitle = '还没有收藏的工具';
      emptyDescription = '点工具封面上的星标，就能把它留在这里。';
    } else if (view === 'recent' && asArray(filters.recent).length === 0) {
      emptyTitle = '还没有最近使用记录';
      emptyDescription = '打开任意工具后，它会出现在这里。';
    } else if (category) {
      emptyTitle = `「${category}」暂时没有匹配项`;
      emptyDescription = '可以清空关键词，或浏览其他分类。';
    } else {
      emptyTitle = '没有找到匹配的工具';
      emptyDescription = '换个关键词，或者清空筛选条件再看看。';
    }
  }

  return {
    tools: filtered,
    title,
    description,
    count: filtered.length,
    isEmpty: filtered.length === 0,
    emptyTitle,
    emptyDescription,
  };
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

export function selectCatalogView(state, view) {
  const selectedView = ['all', 'recent', 'favorites'].includes(view) ? view : 'all';
  return { ...state, category: '', view: selectedView };
}

export function selectCatalogCategory(state, category) {
  return { ...state, category: String(category ?? '').trim(), view: 'all' };
}

export function clearCatalogFilters(state) {
  return { ...state, query: '', category: '', view: 'all' };
}

export function addRecentSlug(recent, slug, limit = 20) {
  const existing = asArray(recent).filter((item) => typeof item === 'string' && item !== slug);
  const next = slug ? [slug, ...existing] : existing;
  return next.slice(0, Math.max(0, limit));
}

const ALLOWED_MODES = new Set(['local', 'external', 'self-hosted']);
const ALLOWED_COVERS = new Set(['violet', 'teal', 'amber', 'coral', 'cobalt', 'mint', 'rose']);

export function validateRegistry(tools) {
  if (!Array.isArray(tools) || tools.length === 0) {
    return { valid: false, error: '工具注册表必须包含至少一个工具。' };
  }

  const slugs = new Set();
  for (const [index, tool] of tools.entries()) {
    const label = tool?.slug || `第 ${index + 1} 项`;
    if (!tool || typeof tool !== 'object' || Array.isArray(tool)) {
      return { valid: false, error: `工具记录无效：${label}。` };
    }

    const required = ['slug', 'name', 'summary', 'category', 'icon', 'cover', 'mode', 'href', 'source'];
    if (required.some((key) => typeof tool[key] !== 'string' || !tool[key].trim())) {
      return { valid: false, error: `工具记录缺少必填字段：${label}。` };
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(tool.slug)) {
      return { valid: false, error: `工具 slug 格式无效：${tool.slug}。` };
    }
    if (slugs.has(tool.slug)) return { valid: false, error: `工具 slug 重复：${tool.slug}。` };
    slugs.add(tool.slug);

    if (!Array.isArray(tool.tags) || tool.tags.some((tag) => typeof tag !== 'string' || !tag.trim())) {
      return { valid: false, error: `工具标签格式无效：${tool.slug}。` };
    }
    if (!ALLOWED_MODES.has(tool.mode)) return { valid: false, error: `运行模式无效：${tool.slug}。` };
    if (!ALLOWED_COVERS.has(tool.cover)) return { valid: false, error: `封面配色无效：${tool.slug}。` };
    if (!/^\/tools\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\/$/.test(tool.href)) {
      return { valid: false, error: `本地路由格式无效：${tool.slug}。` };
    }
    if (tool.source.startsWith('/') || tool.source.includes('\\') || tool.source.split('/').some((part) => part === '.' || part === '..')) {
      return { valid: false, error: `源码路径必须是项目内相对路径：${tool.slug}。` };
    }

    if (tool.mode === 'external') {
      try {
        if (new URL(tool.launchUrl).protocol !== 'https:') {
          return { valid: false, error: `外部链接必须使用 HTTPS：${tool.slug}。` };
        }
      } catch {
        return { valid: false, error: `外部链接无效：${tool.slug}。` };
      }
    } else if (tool.launchUrl != null && tool.launchUrl !== '') {
      return { valid: false, error: `非外链工具不应设置 launchUrl：${tool.slug}。` };
    }
  }

  return { valid: true, error: '' };
}
