(() => {
  'use strict';

  const MAX_CONTENT = 20000;
  const MAX_TITLE = 80;
  const STORE_KEY = 'prompt-skill-vault.v1';

  const TYPE_META = {
    prompt: { label: 'Prompt', full: 'Prompt 提示词' },
    skill: { label: 'Skill', full: 'Skill 技能' }
  };

  const DEFAULT_CATEGORIES = {
    prompt: ['写作表达', '编程开发', '营销文案', '效率办公', '学习研究', '设计创意'],
    skill: ['开发工具', '自动化', '内容创作', '数据分析', '效率提升']
  };

  const ICONS = {
    link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 007.5.5l2-2a5 5 0 00-7-7l-1.1 1.1"/><path d="M14 11a5 5 0 00-7.5-.5l-2 2a5 5 0 007 7l1.1-1.1"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5h10"/></svg>',
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>'
  };

  /* ---------------- 工具函数 ---------------- */
  const $ = (sel, root = document) => root.querySelector(sel);

  const uid = () =>
    (window.crypto && crypto.randomUUID)
      ? crypto.randomUUID()
      : 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

  const escapeHtml = (str) =>
    String(str == null ? '' : str).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));

  const pad = (n) => String(n).padStart(2, '0');

  const formatShortDate = (ts) => {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  const formatFullDate = (ts) => {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const typeLabel = (type) => (TYPE_META[type] || TYPE_META.prompt).label;

  const normalizeTags = (value) => {
    if (Array.isArray(value)) {
      return [...new Set(value.map((t) => String(t).trim()).filter(Boolean))].slice(0, 8);
    }
    return [...new Set(String(value || '').split(/[,，、\s]+/).map((t) => t.trim()).filter(Boolean))].slice(0, 8);
  };

  const normalizeLink = (raw) => {
    const value = String(raw || '').trim();
    if (!value) return { value: '' };
    if (value.startsWith('#') || value.startsWith('/')) return { value };
    if (/^https?:\/\//i.test(value)) return { value };
    if (/^[\w-]+(\.[\w-]+)+(\/[^\s]*)?$/.test(value)) return { value: 'https://' + value };
    return { error: '请输入有效链接，例如 https://example.com' };
  };

  const normalizeCard = (raw) => {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || '').trim().slice(0, MAX_TITLE);
    const content = String(raw.content || '').slice(0, MAX_CONTENT);
    if (!title || !content.trim()) return null;
    const type = raw.type === 'skill' ? 'skill' : 'prompt';
    const now = Date.now();
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
      type,
      title,
      category: String(raw.category || '').trim().slice(0, 20) || '未分类',
      tags: normalizeTags(raw.tags),
      link: normalizeLink(raw.link).value || '',
      content,
      createdAt: Number(raw.createdAt) || now,
      updatedAt: Number(raw.updatedAt) || now
    };
  };

  /* ---------------- 示例数据 ---------------- */
  const seedCards = () => {
    const now = Date.now();
    const day = 86400000;
    const raw = [
      {
        type: 'prompt',
        title: '小红书爆款标题生成器',
        category: '营销文案',
        tags: ['小红书', '标题', '选题'],
        link: 'https://www.xiaohongshu.com',
        content: `你是一名深耕小红书 5 年的内容策划，擅长写出高点击、不夸张的标题。

请根据我提供的产品信息，输出 10 条标题，要求：
1. 每条控制在 20 字以内，前 10 个字必须出现核心利益点；
2. 覆盖 5 种钩子：痛点、反差、身份、数字、悬念，每种各 2 条；
3. 口语化，像真人分享，不使用「最」「第一」「绝对」等绝对化用语；
4. 每条标题后用括号标注使用的钩子类型。

产品信息：
- 产品名称：{{产品名}}
- 目标人群：{{人群}}
- 核心卖点：{{卖点}}

输出格式：
01. 标题（钩子类型）`,
        createdAt: now - day * 9,
        updatedAt: now - day * 1
      },
      {
        type: 'prompt',
        title: '代码审查搭档',
        category: '编程开发',
        tags: ['代码审查', '重构', '工程效率'],
        link: 'https://github.com',
        content: `你是一位资深工程师，负责审查我提交的代码变更。

审查维度（按优先级）：
1. 正确性：边界条件、空值、异常路径是否处理；
2. 安全：输入校验、权限判断、敏感信息泄露；
3. 可维护性：命名、重复逻辑、函数长度；
4. 性能：不必要的循环、重复请求、内存占用。

输出要求：
- 先给出 3 行以内的总体结论；
- 再按「文件:行号：问题：建议」列出问题，按严重程度排序；
- 只指出真实存在的问题，不要为了凑数而提出建议；
- 如果代码没有问题，请直接说明并说明理由。

待审查代码：
\`\`\`
{{粘贴代码}}
\`\`\``,
        createdAt: now - day * 12,
        updatedAt: now - day * 3
      },
      {
        type: 'prompt',
        title: '长文结构化提炼',
        category: '学习研究',
        tags: ['阅读', '摘要', '结构化'],
        link: '',
        content: `请把我提供的长文拆解成可用于复习的结构化笔记。

输出结构：
【一句话结论】
用不超过 40 字概括全文核心观点。

【关键论点】
- 论点 1：原文依据 + 我的理解
- 论点 2：……
（最多 6 条，按重要性排序）

【概念清单】
| 概念 | 一句话解释 | 是否需要进一步查证 |

【可执行动作】
列出 3 条我明天就能做的事。

要求：
- 只使用原文信息，不要补充原文没有的事实；
- 原文没有说清的地方标注「原文未说明」；
- 全文控制在 800 字以内。

原文：
{{粘贴文章}}`,
        createdAt: now - day * 6,
        updatedAt: now - day * 2
      },
      {
        type: 'prompt',
        title: '品牌语气改写器',
        category: '写作表达',
        tags: ['文案', '品牌', '改写'],
        link: '',
        content: `你是一名品牌文案编辑。请在不改变信息的前提下，把下面的文案改写成指定语气。

品牌语气设定：
- 人设：{{例如：专业但不端着的产品经理}}
- 读者：{{例如：25-35 岁的效率工具用户}}
- 禁用词：{{例如：赋能、闭环、抓手、极致}}
- 句子长度：以短句为主，单句不超过 25 字

改写规则：
1. 保留原文全部事实与数据，不新增承诺；
2. 删掉空洞形容词，换成具体动作或结果；
3. 每段开头先给结论，再给解释；
4. 输出改写后的完整版本，并附 3 条修改说明。

原文：
{{粘贴文案}}`,
        createdAt: now - day * 15,
        updatedAt: now - day * 4
      },
      {
        type: 'prompt',
        title: '产品需求文档（PRD）生成器',
        category: '效率办公',
        tags: ['PRD', '产品', '需求'],
        link: '',
        content: `你是一名产品经理。请根据以下背景，输出一份可以直接评审的 PRD 初稿。

背景信息：
- 产品：{{产品名}}
- 要解决的问题：{{一句话描述}}
- 目标用户：{{用户画像}}

PRD 结构：
1. 背景与目标（含 1 个可量化指标）
2. 用户场景（3 个真实场景，每个不超过 2 行）
3. 功能范围（P0 / P1 / 不做，各自列出）
4. 主流程（用文字描述步骤，标注异常分支）
5. 验收标准（可测试的描述，不写「体验流畅」这类空话）
6. 风险与依赖

要求：不编造用户调研数据；信息不足时明确写出「待确认」。`,
        createdAt: now - day * 20,
        updatedAt: now - day * 7
      },
      {
        type: 'prompt',
        title: '海报视觉灵感提示词',
        category: '设计创意',
        tags: ['海报', '视觉', '配图'],
        link: '',
        content: `请围绕主题「{{主题}}」输出 3 组视觉方案，用于 AI 绘图工具。

每组包含：
- 画面主体与构图（前景 / 中景 / 背景分别是什么）
- 色彩方案（3 个主色，附十六进制色值）
- 光线与材质（例如：柔和侧光、哑光纸质感）
- 中文排版建议（主标题位置、字号层级）
- 一段可直接使用的英文绘图提示词（不超过 60 词）

限制：
- 不出现真实品牌标识与人脸特写；
- 画面留出 30% 的空白用于放标题；
- 三组方案风格必须明显不同。`,
        createdAt: now - day * 25,
        updatedAt: now - day * 8
      },
      {
        type: 'skill',
        title: '前端页面快速搭建',
        category: '开发工具',
        tags: ['前端', 'HTML', '响应式'],
        link: 'https://developer.mozilla.org/zh-CN/',
        content: `适用场景：需要从一个想法快速产出可上线的前端页面。

执行步骤：
1. 明确页面目标：一屏之内用户要完成什么动作；
2. 列出信息层级：标题、说明、主按钮、次要信息；
3. 选择实现方式：纯静态优先，确需交互再加脚本；
4. 编写结构语义化的 HTML，避免无意义的 div 嵌套；
5. 用 CSS 变量统一颜色、圆角、间距；
6. 做 3 个断点的响应式检查：375px、768px、1280px；
7. 自测：键盘可操作、对比度足够、无横向滚动。

质量红线：
- 不使用未压缩的大图；
- 不引入用不到的依赖；
- 所有可点击元素具备 hover 与 focus 态。`,
        createdAt: now - day * 11,
        updatedAt: now - day * 2
      },
      {
        type: 'skill',
        title: '小红书图文笔记生产',
        category: '内容创作',
        tags: ['小红书', '图文', '选题'],
        link: 'https://creator.xiaohongshu.com',
        content: `适用场景：为一个工具或产品产出 1 篇可发布的小红书图文笔记。

产出清单：
1. 标题 3 选 1，20 字以内，利益点前置；
2. 首图文案：一句话说清「是什么 + 能做什么」；
3. 3-6 张步骤图的结构说明（每张只讲一件事）；
4. 正文 300-500 字，按「痛点 → 方案 → 步骤 → 注意 → 互动」组织；
5. 10 个以内标签，平台词 + 场景词 + 工具词组合。

检查项：
- 所有卖点必须实际验证过，线上不可用的能力不写；
- 不写「破解、无水印、白嫖」等违规词；
- 外链统一用「复制到浏览器打开」引导；
- 图片不含二维码与个人信息。`,
        createdAt: now - day * 8,
        updatedAt: now - day * 1
      },
      {
        type: 'skill',
        title: '数据周报自动化',
        category: '数据分析',
        tags: ['周报', '数据', '自动化'],
        link: '',
        content: `适用场景：每周固定时间汇总业务数据并生成周报。

执行流程：
1. 明确指标口径：每个指标写清分子、分母、时间范围；
2. 收集数据：导出原始表格，保留一份未修改的副本；
3. 计算环比与同比，异常值单独标注；
4. 用「结论先行」写 3 条核心发现，每条不超过 2 行；
5. 附上下周需要验证的 2 个假设；
6. 输出 Markdown 版本，方便直接粘贴到文档。

禁止事项：
- 不修改原始数据；
- 不在结论中使用「大幅」「显著」等无依据描述，必须给出具体数值。`,
        createdAt: now - day * 18,
        updatedAt: now - day * 5
      },
      {
        type: 'skill',
        title: '本地文件批处理',
        category: '自动化',
        tags: ['脚本', '批处理', '效率'],
        link: '',
        content: `适用场景：需要对一个目录下的文件做批量重命名、格式转换或归档。

操作规范：
1. 先备份原始目录，再执行任何批处理；
2. 先在小样本（3-5 个文件）上验证脚本；
3. 脚本必须具备 dry-run 模式，先打印将要执行的操作；
4. 输出目录与源目录分开，避免覆盖；
5. 记录处理日志：文件名、操作、结果、耗时；
6. 全部完成后随机抽查 5 个文件确认结果。

安全红线：
- 不使用 rm -rf 直接清理源目录；
- 覆盖文件前必须二次确认；
- 处理包含个人信息的文件时，不在日志中记录内容。`,
        createdAt: now - day * 22,
        updatedAt: now - day * 6
      },
      {
        type: 'skill',
        title: '会议纪要整理',
        category: '效率提升',
        tags: ['会议', '纪要', '协作'],
        link: '',
        content: `适用场景：把一段会议记录或录音转写整理成可执行的会议纪要。

输出结构：
1. 会议信息：主题、时间、参会人、缺席人；
2. 一句话结论：这次会议决定了什么；
3. 讨论要点：每条不超过 2 行，标注提出人；
4. 决议清单：已确认的事项，附生效时间；
5. 待办事项：负责人 + 截止时间 + 交付物，三者缺一不可；
6. 待确认问题：没有结论的事项单独列出。

整理原则：
- 只记录会上说过的内容，不补充个人推测；
- 有分歧的地方保留双方观点；
- 待办事项必须有人名和时间，否则归入待确认。`,
        createdAt: now - day * 30,
        updatedAt: now - day * 9
      }
    ];

    return raw.map((item, index) => normalizeCard({ ...item, id: 'seed-' + (index + 1) }));
  };

  /* ---------------- 存储 ---------------- */
  function readStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw === null) {
        const seeds = seedCards();
        writeStore(seeds);
        return seeds;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return seedCards();
      return parsed.map(normalizeCard).filter(Boolean);
    } catch (err) {
      console.warn('读取本地数据失败，使用示例数据', err);
      return seedCards();
    }
  }

  function writeStore(list) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(list));
      return true;
    } catch (err) {
      console.warn('保存本地数据失败', err);
      toast('本地存储空间不足，改动可能无法保存', 'error');
      return false;
    }
  }

  let cards = readStore();

  const state = {
    view: 'all',
    category: 'all',
    tag: 'all',
    sort: 'updated',
    q: '',
    detailId: null,
    editingId: null,
    formType: 'prompt',
    formDirty: false
  };

  /* ---------------- DOM 引用 ---------------- */
  const dom = {
    navItems: [...document.querySelectorAll('.nav-item')],
    categoryList: $('#categoryList'),
    clearCategory: $('#clearCategory'),
    tagFilter: $('#tagFilter'),
    sortSelect: $('#sortSelect'),
    searchInput: $('#searchInput'),
    newBtn: $('#newBtn'),
    emptyCreate: $('#emptyCreate'),
    viewTitle: $('#viewTitle'),
    viewSubtitle: $('#viewSubtitle'),
    resultCount: $('#resultCount'),
    activeFilters: $('#activeFilters'),
    cardGrid: $('#cardGrid'),
    emptyState: $('#emptyState'),
    emptyTitle: $('#emptyTitle'),
    emptyText: $('#emptyText'),
    storageInfo: $('#storageInfo'),
    exportBtn: $('#exportBtn'),
    importBtn: $('#importBtn'),
    importInput: $('#importInput'),

    drawerOverlay: $('#drawerOverlay'),
    drawerClose: $('#drawerClose'),
    drawerBadge: $('#drawerBadge'),
    drawerCategory: $('#drawerCategory'),
    drawerDate: $('#drawerDate'),
    drawerTitle: $('#drawerTitle'),
    drawerTags: $('#drawerTags'),
    drawerLinkPanel: $('#drawerLinkPanel'),
    drawerLinkText: $('#drawerLinkText'),
    drawerOpenLink: $('#drawerOpenLink'),
    drawerContent: $('#drawerContent'),
    drawerCharCount: $('#drawerCharCount'),
    drawerCopy: $('#drawerCopy'),
    drawerEdit: $('#drawerEdit'),
    drawerDelete: $('#drawerDelete'),

    formOverlay: $('#formOverlay'),
    formTitle: $('#formTitle'),
    formClose: $('#formClose'),
    formCancel: $('#formCancel'),
    formSubmit: $('#formSubmit'),
    formHint: $('#formHint'),
    cardForm: $('#cardForm'),
    typeSeg: $('#typeSeg'),
    fTitle: $('#fTitle'),
    fCategory: $('#fCategory'),
    fTags: $('#fTags'),
    fLink: $('#fLink'),
    fContent: $('#fContent'),
    categoryOptions: $('#categoryOptions'),
    contentCounter: $('#contentCounter'),
    contentMeter: $('#contentMeter'),

    confirmOverlay: $('#confirmOverlay'),
    confirmTitle: $('#confirmTitle'),
    confirmText: $('#confirmText'),
    confirmOk: $('#confirmOk'),
    confirmCancel: $('#confirmCancel'),
    toastStack: $('#toastStack')
  };

  /* ---------------- Toast ---------------- */
  function toast(message, variant) {
    const el = document.createElement('div');
    el.className = 'toast' + (variant ? ' ' + variant : '');
    el.textContent = message;
    dom.toastStack.appendChild(el);
    while (dom.toastStack.children.length > 3) {
      dom.toastStack.removeChild(dom.toastStack.firstElementChild);
    }
    setTimeout(() => {
      el.style.transition = 'opacity .2s ease, transform .2s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      setTimeout(() => el.remove(), 220);
    }, 2200);
  }

  /* ---------------- 确认弹窗 ---------------- */
  let confirmResolve = null;

  function confirmDialog({ title, text, okText = '删除', danger = true }) {
    dom.confirmTitle.textContent = title;
    dom.confirmText.textContent = text;
    dom.confirmOk.textContent = okText;
    dom.confirmOk.className = 'btn ' + (danger ? 'danger' : 'primary');
    dom.confirmOverlay.hidden = false;
    dom.confirmOk.focus();
    return new Promise((resolve) => {
      confirmResolve = resolve;
    });
  }

  function settleConfirm(value) {
    if (!confirmResolve) return;
    dom.confirmOverlay.hidden = true;
    const resolve = confirmResolve;
    confirmResolve = null;
    resolve(value);
  }

  dom.confirmOk.addEventListener('click', () => settleConfirm(true));
  dom.confirmCancel.addEventListener('click', () => settleConfirm(false));
  dom.confirmOverlay.addEventListener('mousedown', (e) => {
    if (e.target === dom.confirmOverlay) settleConfirm(false);
  });

  /* ---------------- 数据操作 ---------------- */
  const getCard = (id) => cards.find((c) => c.id === id);

  const persist = () => writeStore(cards);

  function saveCard(data) {
    const now = Date.now();
    let saved = null;
    if (state.editingId) {
      const card = getCard(state.editingId);
      if (!card) return;
      Object.assign(card, data, { updatedAt: now });
      saved = card;
      toast('卡片已更新', 'success');
    } else {
      saved = { ...data, id: uid(), createdAt: now, updatedAt: now };
      cards.unshift(saved);
      toast('卡片已创建', 'success');
    }
    persist();
    state.editingId = null;
    closeForm(true);
    renderAll();
    if (saved && state.detailId === saved.id) openDrawer(saved);
    updateStorageInfo();
  }

  async function deleteCard(id) {
    const card = getCard(id);
    if (!card) return;
    const ok = await confirmDialog({
      title: '删除卡片',
      text: `「${card.title}」删除后无法恢复，确定继续吗？`,
      okText: '删除'
    });
    if (!ok) return;
    cards = cards.filter((c) => c.id !== id);
    persist();
    if (state.detailId === id) closeDetail();
    renderAll();
    toast('卡片已删除');
  }

  async function copyText(text, successText) {
    try {
      await navigator.clipboard.writeText(text);
      toast(successText || '已复制到剪贴板', 'success');
      return;
    } catch (err) {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (e) {
        ok = false;
      }
      area.remove();
      toast(ok ? (successText || '已复制到剪贴板') : '复制失败，请手动选择内容', ok ? 'success' : 'error');
    }
  }

  /* ---------------- 路由 ---------------- */
  function parseRoute() {
    const raw = location.hash.replace(/^#\/?/, '');
    if (raw.startsWith('card/')) {
      return { detailId: decodeURIComponent(raw.slice(5)) };
    }
    return { view: ['all', 'prompt', 'skill'].includes(raw) ? raw : 'all' };
  }

  function applyRoute() {
    const route = parseRoute();
    if (route.detailId) {
      const card = getCard(route.detailId);
      if (!card) {
        location.replace('#/' + state.view);
        return;
      }
      state.detailId = card.id;
      openDrawer(card);
      renderGrid();
      renderNav();
      return;
    }
    state.detailId = null;
    if (dom.drawerOverlay.hidden === false) dom.drawerOverlay.hidden = true;
    const changedView = state.view !== route.view;
    state.view = route.view;
    if (changedView) {
      state.category = 'all';
      state.tag = 'all';
    }
    renderAll();
  }

  function navigateView(view) {
    if (state.view === view && !state.detailId && location.hash === '#/' + view) {
      renderAll();
      return;
    }
    location.hash = '#/' + view;
  }

  window.addEventListener('hashchange', applyRoute);

  /* ---------------- 列表渲染 ---------------- */
  function viewSource() {
    return cards.filter((c) => state.view === 'all' || c.type === state.view);
  }

  function deriveCategories(source) {
    const map = new Map();
    source.forEach((card) => {
      const key = card.category || '未分类';
      map.set(key, (map.get(key) || 0) + 1);
    });
    return [...map.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
  }

  function filteredCards() {
    let list = viewSource();
    if (state.category !== 'all') {
      list = list.filter((c) => c.category === state.category);
    }
    if (state.tag !== 'all') {
      list = list.filter((c) => c.tags.includes(state.tag));
    }
    const q = state.q.trim().toLowerCase();
    if (q) {
      list = list.filter((c) => {
        const haystack = `${c.title}\n${c.category}\n${c.tags.join(' ')}\n${c.content}`.toLowerCase();
        return haystack.includes(q);
      });
    }
    const sorted = [...list];
    if (state.sort === 'created') {
      sorted.sort((a, b) => b.createdAt - a.createdAt);
    } else if (state.sort === 'title') {
      sorted.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    } else {
      sorted.sort((a, b) => b.updatedAt - a.updatedAt);
    }
    return sorted;
  }

  function renderNav() {
    dom.navItems.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === state.view);
    });
    document.querySelectorAll('[data-count]').forEach((el) => {
      const key = el.dataset.count;
      el.textContent = key === 'all' ? cards.length : cards.filter((c) => c.type === key).length;
    });
  }

  function renderCategories() {
    const source = viewSource();
    const groups = deriveCategories(source);
    const allCard = `
      <button type="button" class="category-item ${state.category === 'all' ? 'active' : ''}" data-category="all">
        <span class="cat-name">全部分类</span>
        <span class="cat-count">${source.length}</span>
      </button>`;
    const rows = groups.map((g) => `
      <button type="button" class="category-item ${state.category === g.name ? 'active' : ''}" data-category="${escapeHtml(g.name)}">
        <span class="cat-name">${escapeHtml(g.name)}</span>
        <span class="cat-count">${g.count}</span>
      </button>`).join('');
    dom.categoryList.innerHTML = allCard + rows;
  }

  function renderTagFilter() {
    const set = new Set();
    viewSource().forEach((card) => card.tags.forEach((t) => set.add(t)));
    if (state.tag !== 'all' && !set.has(state.tag)) state.tag = 'all';
    const tags = [...set].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    dom.tagFilter.innerHTML =
      '<option value="all">全部标签</option>' +
      tags.map((t) => `<option value="${escapeHtml(t)}"${state.tag === t ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('');
  }

  function renderHeader() {
    const meta = {
      all: ['全部卡片', '集中管理你的提示词与技能资产'],
      prompt: ['Prompt 提示词', '可复用的提示词模板与变量说明'],
      skill: ['Skill 技能', '可复用的技能说明与执行步骤']
    }[state.view];
    dom.viewTitle.textContent = meta[0];
    dom.viewSubtitle.textContent = meta[1];
  }

  function renderActiveFilters() {
    const pills = [];
    if (state.category !== 'all') pills.push({ label: `分类：${state.category}`, clear: 'category' });
    if (state.tag !== 'all') pills.push({ label: `标签：${state.tag}`, clear: 'tag' });
    if (state.q.trim()) pills.push({ label: `搜索：${state.q.trim()}`, clear: 'q' });
    if (!pills.length) {
      dom.activeFilters.hidden = true;
      dom.activeFilters.innerHTML = '';
      return;
    }
    dom.activeFilters.hidden = false;
    const pillHtml = pills.map((p) =>
      `<span class="filter-pill">${escapeHtml(p.label)}<button type="button" data-clear="${p.clear}" aria-label="移除筛选">×</button></span>`
    ).join('');
    const clearAll = pills.length > 1
      ? '<button type="button" class="text-btn clear-all" data-clear-all>全部清除</button>'
      : '';
    dom.activeFilters.innerHTML = pillHtml + clearAll;
  }

  function cardExcerpt(content) {
    const text = String(content || '').replace(/\s+/g, ' ').trim();
    return text.length > 140 ? text.slice(0, 140) + '…' : text;
  }

  function renderGrid() {
    const list = filteredCards();
    dom.resultCount.textContent = `${list.length} 张`;

    if (!list.length) {
      dom.cardGrid.innerHTML = '';
      dom.emptyState.hidden = false;
      const searching = Boolean(state.q.trim()) || state.category !== 'all' || state.tag !== 'all';
      dom.emptyTitle.textContent = searching ? '没有匹配的卡片' : '还没有卡片';
      dom.emptyText.textContent = searching
        ? '试试更换关键词，或清除分类与标签筛选。'
        : '创建第一张卡片，把常用提示词与技能沉淀下来。';
      dom.emptyCreate.textContent = searching ? '清除筛选' : '新建卡片';
      dom.emptyCreate.dataset.mode = searching ? 'clear' : 'create';
      return;
    }

    dom.emptyState.hidden = true;
    dom.cardGrid.innerHTML = list.map((card, index) => {
      const excerpt = cardExcerpt(card.content);
      const tags = card.tags.slice(0, 3).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
      const more = card.tags.length > 3 ? `<span class="tag">+${card.tags.length - 3}</span>` : '';
      const linkBtn = card.link
        ? `<button type="button" class="card-link" data-link="${card.id}" title="${escapeHtml(card.link)}">${ICONS.link}关联页面</button>`
        : '';
      return `
        <article class="card${state.detailId === card.id ? ' is-active' : ''}" data-id="${card.id}" tabindex="0" role="button"
          aria-label="${escapeHtml(card.title)}" style="animation-delay:${Math.min(index, 8) * 18}ms">
          <div class="card-top">
            <span class="badge${card.type === 'skill' ? ' skill' : ''}">${typeLabel(card.type)}</span>
            <span class="category-chip">${escapeHtml(card.category)}</span>
          </div>
          <h3>${escapeHtml(card.title)}</h3>
          <p class="excerpt">${escapeHtml(excerpt)}</p>
          <div class="tag-row">${tags}${more}</div>
          <div class="card-foot">
            <span class="card-date">${formatShortDate(card.updatedAt)}</span>
            ${linkBtn}
            <div class="card-actions">
              <button type="button" class="mini-btn" data-act="copy" data-id="${card.id}" aria-label="复制内容">${ICONS.copy}</button>
              <button type="button" class="mini-btn" data-act="edit" data-id="${card.id}" aria-label="编辑卡片">${ICONS.edit}</button>
              <button type="button" class="mini-btn del" data-act="delete" data-id="${card.id}" aria-label="删除卡片">${ICONS.trash}</button>
            </div>
          </div>
        </article>`;
    }).join('');
  }

  function updateStorageInfo() {
    const label = `${cards.length} 张卡片`;
    let bytes = 0;
    try {
      bytes = new Blob([JSON.stringify(cards)]).size;
    } catch (e) {
      bytes = 0;
    }
    const size = bytes > 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
    dom.storageInfo.textContent = `${label} · 本地占用 ${size}`;
  }

  function renderAll() {
    const available = deriveCategories(viewSource()).map((g) => g.name);
    if (state.category !== 'all' && !available.includes(state.category)) {
      state.category = 'all';
    }
    renderNav();
    renderCategories();
    renderTagFilter();
    renderHeader();
    renderActiveFilters();
    renderGrid();
    updateStorageInfo();
  }

  /* ---------------- 卡片交互 ---------------- */
  function openDetail(id) {
    const target = '#/card/' + encodeURIComponent(id);
    if (location.hash === target) {
      const card = getCard(id);
      if (card) {
        state.detailId = card.id;
        openDrawer(card);
        renderGrid();
      }
      return;
    }
    location.hash = target;
  }

  function closeDetail(silent) {
    if (dom.drawerOverlay.hidden === false) dom.drawerOverlay.hidden = true;
    state.detailId = null;
    if (!silent) {
      const target = '#/' + state.view;
      if (location.hash !== target) {
        location.hash = target;
        return;
      }
    }
    renderAll();
  }

  function renderContent(content) {
    const blocks = [];
    let buffer = '';
    String(content).split('\n').forEach((line) => {
      if (buffer.length + line.length > 2200 && buffer) {
        blocks.push(buffer);
        buffer = '';
      }
      buffer += (buffer ? '\n' : '') + line;
    });
    if (buffer) blocks.push(buffer);
    return blocks.map((b) => `<div class="content-block">${escapeHtml(b)}</div>`).join('');
  }

  function openDrawer(card) {
    dom.drawerBadge.textContent = typeLabel(card.type);
    dom.drawerBadge.className = 'badge' + (card.type === 'skill' ? ' skill' : '');
    dom.drawerCategory.textContent = card.category;
    dom.drawerDate.textContent = '更新于 ' + formatFullDate(card.updatedAt);
    dom.drawerTitle.textContent = card.title;
    dom.drawerTags.innerHTML = card.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
    dom.drawerLinkPanel.hidden = !card.link;
    dom.drawerLinkText.textContent = card.link || '';
    dom.drawerLinkText.title = card.link || '';
    dom.drawerContent.innerHTML = renderContent(card.content);
    dom.drawerContent.scrollTop = 0;
    dom.drawerCharCount.textContent = `共 ${card.content.length.toLocaleString()} 字`;
    dom.drawerOverlay.hidden = false;
  }

  function openCardLink(card) {
    if (!card || !card.link) return;
    if (card.link.startsWith('#')) {
      location.hash = card.link;
      return;
    }
    window.open(card.link, '_blank', 'noopener,noreferrer');
  }

  dom.cardGrid.addEventListener('click', (e) => {
    const cardEl = e.target.closest('.card');
    if (!cardEl) return;
    const id = cardEl.dataset.id;
    const actBtn = e.target.closest('[data-act]');
    if (actBtn) {
      e.stopPropagation();
      const card = getCard(id);
      if (!card) return;
      if (actBtn.dataset.act === 'copy') copyText(card.content, '内容已复制');
      if (actBtn.dataset.act === 'edit') openForm(card);
      if (actBtn.dataset.act === 'delete') deleteCard(id);
      return;
    }
    const linkBtn = e.target.closest('[data-link]');
    if (linkBtn) {
      e.stopPropagation();
      openCardLink(getCard(linkBtn.dataset.link));
      return;
    }
    openDetail(id);
  });

  dom.cardGrid.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const cardEl = e.target.closest('.card');
    if (!cardEl || e.target !== cardEl) return;
    e.preventDefault();
    openDetail(cardEl.dataset.id);
  });

  dom.drawerClose.addEventListener('click', () => closeDetail());
  dom.drawerOverlay.addEventListener('mousedown', (e) => {
    if (e.target === dom.drawerOverlay) closeDetail();
  });
  dom.drawerCopy.addEventListener('click', () => {
    const card = getCard(state.detailId);
    if (card) copyText(card.content, '内容已复制');
  });
  dom.drawerEdit.addEventListener('click', () => {
    const card = getCard(state.detailId);
    if (card) openForm(card);
  });
  dom.drawerDelete.addEventListener('click', () => {
    if (state.detailId) deleteCard(state.detailId);
  });
  dom.drawerOpenLink.addEventListener('click', () => {
    const card = getCard(state.detailId);
    if (card) openCardLink(card);
  });

  /* ---------------- 表单 ---------------- */
  function setFormType(type) {
    state.formType = type === 'skill' ? 'skill' : 'prompt';
    [...dom.typeSeg.children].forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.type === state.formType);
    });
    renderCategoryOptions();
  }

  function renderCategoryOptions() {
    const existing = [...new Set(cards.map((c) => c.category).filter((c) => c && c !== '未分类'))];
    const preset = DEFAULT_CATEGORIES[state.formType] || [];
    const merged = [...new Set([...preset, ...existing])];
    dom.categoryOptions.innerHTML = merged.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('');
  }

  function clearFieldErrors() {
    document.querySelectorAll('.field-error').forEach((el) => {
      el.hidden = true;
      el.textContent = '';
    });
    [dom.fTitle, dom.fLink, dom.fContent].forEach((el) => el.classList.remove('invalid'));
  }

  function showFieldError(field, message) {
    const el = document.querySelector(`[data-error="${field}"]`);
    if (el) {
      el.textContent = message;
      el.hidden = false;
    }
    const input = { title: dom.fTitle, link: dom.fLink, content: dom.fContent }[field];
    if (input) {
      input.classList.add('invalid');
      input.focus();
    }
  }

  function updateCounter() {
    const len = dom.fContent.value.length;
    const ratio = Math.min(1, len / MAX_CONTENT);
    dom.contentCounter.textContent = `${len.toLocaleString()} / ${MAX_CONTENT.toLocaleString()}`;
    dom.contentCounter.className = 'counter' + (len >= MAX_CONTENT ? ' limit' : len >= MAX_CONTENT * 0.9 ? ' warn' : '');
    dom.contentMeter.style.width = ratio * 100 + '%';
    dom.contentMeter.className = len >= MAX_CONTENT ? 'limit' : len >= MAX_CONTENT * 0.9 ? 'warn' : '';
  }

  function openForm(card) {
    state.editingId = card ? card.id : null;
    state.formDirty = false;
    clearFieldErrors();
    dom.formTitle.textContent = card ? '编辑卡片' : '新建卡片';
    dom.formSubmit.textContent = card ? '保存修改' : '保存卡片';
    dom.formHint.textContent = '';
    dom.fTitle.value = card ? card.title : '';
    dom.fCategory.value = card ? card.category : '';
    dom.fTags.value = card ? card.tags.join('，') : '';
    dom.fLink.value = card ? card.link : '';
    dom.fContent.value = card ? card.content : '';
    setFormType(card ? card.type : (state.view === 'skill' ? 'skill' : 'prompt'));
    updateCounter();
    dom.formOverlay.hidden = false;
    setTimeout(() => dom.fTitle.focus(), 30);
  }

  function closeForm(force) {
    if (!force && state.formDirty) {
      confirmDialog({
        title: '放弃编辑',
        text: '当前修改尚未保存，确定关闭吗？',
        okText: '放弃修改'
      }).then((ok) => {
        if (ok) closeForm(true);
      });
      return;
    }
    dom.formOverlay.hidden = true;
    state.editingId = null;
    state.formDirty = false;
  }

  function submitForm() {
    clearFieldErrors();
    const title = dom.fTitle.value.trim();
    const content = dom.fContent.value;
    if (!title) return showFieldError('title', '请输入卡片标题');
    if (title.length > MAX_TITLE) return showFieldError('title', `标题不能超过 ${MAX_TITLE} 个字`);
    if (!content.trim()) return showFieldError('content', '请输入卡片内容');
    const linkResult = normalizeLink(dom.fLink.value);
    if (linkResult.error) return showFieldError('link', linkResult.error);

    saveCard({
      type: state.formType,
      title,
      category: dom.fCategory.value.trim() || '未分类',
      tags: normalizeTags(dom.fTags.value),
      link: linkResult.value,
      content: content.slice(0, MAX_CONTENT)
    });
  }

  dom.typeSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-type]');
    if (!btn) return;
    setFormType(btn.dataset.type);
    state.formDirty = true;
  });
  dom.newBtn.addEventListener('click', () => openForm(null));
  dom.formClose.addEventListener('click', () => closeForm());
  dom.formCancel.addEventListener('click', () => closeForm());
  dom.formSubmit.addEventListener('click', submitForm);
  dom.formOverlay.addEventListener('mousedown', (e) => {
    if (e.target === dom.formOverlay) closeForm();
  });
  dom.cardForm.addEventListener('submit', (e) => {
    e.preventDefault();
    submitForm();
  });
  dom.cardForm.addEventListener('input', (e) => {
    state.formDirty = true;
    if (e.target === dom.fContent) updateCounter();
    if (e.target.classList.contains('invalid')) {
      e.target.classList.remove('invalid');
      const err = document.querySelector(`[data-error="${{ fTitle: 'title', fLink: 'link', fContent: 'content' }[e.target.id] || ''}"]`);
      if (err) err.hidden = true;
    }
  });

  dom.fContent.addEventListener('paste', (e) => {
    const clipboard = e.clipboardData || window.clipboardData;
    const text = clipboard ? clipboard.getData('text') : '';
    if (!text) return;
    const start = dom.fContent.selectionStart;
    const end = dom.fContent.selectionEnd;
    const nextLength = dom.fContent.value.length - (end - start) + text.length;
    if (nextLength > MAX_CONTENT) {
      setTimeout(() => toast('单张卡片内容上限 20000 字，超出部分已截断', 'error'), 30);
    }
  });

  /* ---------------- 筛选交互 ---------------- */
  dom.navItems.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.detailId) {
        state.detailId = null;
        dom.drawerOverlay.hidden = true;
      }
      state.category = 'all';
      state.tag = 'all';
      navigateView(btn.dataset.view);
    });
  });

  dom.categoryList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-category]');
    if (!btn) return;
    state.category = btn.dataset.category;
    renderCategories();
    renderActiveFilters();
    renderGrid();
  });

  dom.clearCategory.addEventListener('click', () => {
    state.category = 'all';
    renderCategories();
    renderActiveFilters();
    renderGrid();
  });

  dom.tagFilter.addEventListener('change', () => {
    state.tag = dom.tagFilter.value;
    renderActiveFilters();
    renderGrid();
  });

  dom.sortSelect.addEventListener('change', () => {
    state.sort = dom.sortSelect.value;
    renderGrid();
  });

  let searchTimer = null;
  dom.searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.q = dom.searchInput.value;
      renderActiveFilters();
      renderGrid();
    }, 140);
  });

  dom.activeFilters.addEventListener('click', (e) => {
    if (e.target.closest('[data-clear-all]')) {
      state.category = 'all';
      state.tag = 'all';
      state.q = '';
      dom.searchInput.value = '';
      renderAll();
      return;
    }
    const clearBtn = e.target.closest('[data-clear]');
    if (!clearBtn) return;
    if (clearBtn.dataset.clear === 'category') state.category = 'all';
    if (clearBtn.dataset.clear === 'tag') state.tag = 'all';
    if (clearBtn.dataset.clear === 'q') {
      state.q = '';
      dom.searchInput.value = '';
    }
    renderAll();
  });

  dom.emptyCreate.addEventListener('click', () => {
    if (dom.emptyCreate.dataset.mode === 'clear') {
      state.category = 'all';
      state.tag = 'all';
      state.q = '';
      dom.searchInput.value = '';
      renderAll();
      return;
    }
    openForm(null);
  });

  /* ---------------- 备份 ---------------- */
  function exportBackup() {
    const payload = {
      app: 'prompt-skill-vault',
      version: 1,
      exportedAt: new Date().toISOString(),
      cards
    };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = new Date();
      a.href = url;
      a.download = `卡片库备份-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast('备份已导出', 'success');
    } catch (err) {
      toast('导出失败，请重试', 'error');
    }
  }

  function importBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const list = Array.isArray(parsed) ? parsed : parsed.cards;
        if (!Array.isArray(list)) throw new Error('文件格式不正确');
        const cleaned = list.map(normalizeCard).filter(Boolean);
        if (!cleaned.length) throw new Error('没有可导入的卡片');
        const ok = await confirmDialog({
          title: '导入备份',
          text: `将合并 ${cleaned.length} 张卡片到当前卡片库，相同 ID 的卡片会被覆盖。`,
          okText: '导入',
          danger: false
        });
        if (!ok) return;
        cleaned.forEach((incoming) => {
          const index = cards.findIndex((c) => c.id === incoming.id);
          if (index >= 0) cards[index] = incoming;
          else cards.push(incoming);
        });
        persist();
        renderAll();
        toast(`已导入 ${cleaned.length} 张卡片`, 'success');
      } catch (err) {
        toast(err && err.message ? err.message : '导入失败', 'error');
      } finally {
        dom.importInput.value = '';
      }
    };
    reader.onerror = () => toast('读取文件失败', 'error');
    reader.readAsText(file);
  }

  dom.exportBtn.addEventListener('click', exportBackup);
  dom.importBtn.addEventListener('click', () => dom.importInput.click());
  dom.importInput.addEventListener('change', (e) => importBackup(e.target.files && e.target.files[0]));

  /* ---------------- 键盘 ---------------- */
  document.addEventListener('keydown', (e) => {
    const meta = e.metaKey || e.ctrlKey;
    if (meta && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      dom.searchInput.focus();
      dom.searchInput.select();
      return;
    }
    if (e.key === 'Escape') {
      if (!dom.confirmOverlay.hidden) {
        settleConfirm(false);
        return;
      }
      if (!dom.formOverlay.hidden) {
        closeForm();
        return;
      }
      if (!dom.drawerOverlay.hidden) {
        closeDetail();
      }
    }
  });

  /* ---------------- 启动 ---------------- */
  applyRoute();
})();
