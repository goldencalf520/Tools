const toolCards = [...document.querySelectorAll('[data-tool-card]')];
const totalTargets = [...document.querySelectorAll('[data-tool-total]')];
const categoryTargets = [...document.querySelectorAll('[data-category-count]')];

const CATEGORY_ALIASES = {
  日常效率: '个人效率',
};

async function hydrateLanding() {
  try {
    const response = await fetch('/data/tools.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`工具清单读取失败（${response.status}）`);
    const payload = await response.json();
    const tools = Array.isArray(payload?.tools) ? payload.tools : [];
    if (!tools.length) return;

    const bySlug = new Map(tools.map((tool) => [tool.slug, tool]));
    for (const card of toolCards) {
      const tool = bySlug.get(card.dataset.toolCard);
      if (!tool) continue;
      const name = card.querySelector('[data-tool-name]');
      const summary = card.querySelector('[data-tool-summary]');
      const link = card.querySelector('[data-tool-link]');
      if (name && tool.name) name.textContent = tool.name;
      if (summary && tool.summary) summary.textContent = tool.summary;
      if (link && tool.href) link.href = tool.href;
    }

    for (const target of totalTargets) target.textContent = String(tools.length);

    for (const target of categoryTargets) {
      const category = CATEGORY_ALIASES[target.dataset.categoryCount] || target.dataset.categoryCount;
      target.textContent = String(tools.filter((tool) => tool.category === category).length);
    }
  } catch {
    // Static fallback content remains usable when the manifest cannot be loaded.
  }
}

hydrateLanding();
