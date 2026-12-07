/**
 * 小红书内容规划：标题 / 正文 / 标签 / 置顶评论 / 4 图分镜。
 *
 * 内容结构严格对齐 SOP 第 7 节：
 * 钩子 → 解决方案 → 核心优势 → 部署步骤 → 使用步骤 → 注意事项 → 互动 CTA。
 */
import { collectFeatures, DEFAULT_FEATURE_IDS } from "./features.js";

export const THEME = {
  coral: "#FF4D2E",
  cream: "#F7F2E9",
  ink: "#151515",
  font: '"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC","Microsoft YaHei",sans-serif',
};

const TITLE_OPTIONS = [
  { text: "AI对话，能长成一棵树🌳", formula: "结果 + 反差" },
  { text: "把AI聊天变成一张思考地图🗺️", formula: "痛点 + 结果" },
  { text: "聊完AI，留下一张思考地图🗺️", formula: "场景 + 结果" },
];

const IMAGE_STEPS = [
  {
    file: "02-新建卡片.png",
    key: "step1",
    kind: "step",
    step: "01",
    section: "新建卡片",
    title: "双击空白，落下一张卡",
    subtitle: "一张卡只装一件事，标题由第一句话自动生成",
    shot: "empty",
    annotations: [
      { n: 1, label: "点这里写第一句", x: 40.1, y: 52.6, w: 9.6, h: 4.0, tag: "left" },
      { n: 2, label: "右下角也能加", x: 81.8, y: 94.6, w: 16.6, h: 4.0, tag: "above" },
      { n: 3, label: "双击空白也能建", x: 42.3, y: 56.6, w: 14.5, h: 1.9, tag: "below" },
    ],
    legend: ["点这里写第一句", "右下角也能加", "双击空白也能建"],
  },
  {
    file: "03-延伸分支.png",
    key: "step2",
    kind: "step",
    step: "02",
    section: "延伸分支",
    title: "从一句回复，长出新分支",
    subtitle: "悬停 AI 回复，点「⤴ 从这句延伸」，新卡片带着那句种子出发",
    shot: "thread",
    annotations: [
      { n: 1, label: "在回复里点延伸", x: 65.5, y: 37.2, w: 33.0, h: 8.0, tag: "below" },
      { n: 2, label: "输入框继续追问", x: 65.6, y: 93.3, w: 32.9, h: 6.3, tag: "above" },
      { n: 3, label: "顶部直接加", x: 72.9, y: 7.6, w: 7.2, h: 2.7, tag: "right" },
    ],
    legend: ["先在卡片里聊出那一句", "输入框继续追问", "面板顶部也能加一张"],
  },
  {
    file: "04-连成地图.png",
    key: "step3",
    kind: "step",
    step: "03",
    section: "连成地图",
    title: "让想法自己连成一张图",
    subtitle: "血缘用实线，引用用虚线；⌘K 搜标题和对话，随时回到任意一张",
    shot: "overview",
    annotations: [
      { n: 1, label: "血缘连线", x: 57.2, y: 30.8, w: 9.4, h: 4.2, tag: "below" },
      { n: 2, label: "⌘K / 导出", x: 33.9, y: 1.6, w: 4.2, h: 2.6, tag: "below" },
      { n: 3, label: "对话数 · 分支数", x: 9.3, y: 60.0, w: 8.4, h: 3.2, tag: "below" },
    ],
    legend: ["实线血缘，虚线引用", "⌘K 搜索 / 导出", "底部看对话与分支数"],
  },
];

const COVER = {
  file: "01-封面.png",
  key: "cover",
  kind: "cover",
  label: "封面",
  brand: "思维画布",
  brandEn: "AI CANVAS",
  brandPills: ["Trae 一键部署", "自用分享"],
  prefix: "AI 对话 · 思考画布",
  titleLines: ["对话会分叉", "想法连成图"],
  subtitle: "新建一张卡 → 从一句话延伸 → 自动长成一张地图",
  pills: ["免安装", "接自己的模型", "手机电脑都能用"],
  sticker: ["亲测", "可用"],
  shot: "overview",
};

function normalizeEntry(raw) {
  const value = String(raw || "").trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const pathname = url.pathname === "/" ? "" : url.pathname.replace(/\/+$/, "");
    return `${url.origin}${pathname}`;
  } catch {
    return null;
  }
}

function isLocalEntry(entry) {
  try {
    const host = new URL(entry).hostname;
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.endsWith(".local")
    );
  } catch {
    return true;
  }
}

function charCount(text) {
  return [...String(text)].length;
}

export function buildPlan({
  entry = "",
  variant = 0,
  featureIds = DEFAULT_FEATURE_IDS,
  provider = null,
} = {}) {
  const normalizedEntry = normalizeEntry(entry) || normalizeEntry(process.env.PUBLIC_URL) || "http://localhost:8000";
  const features = collectFeatures();
  const requested = Array.isArray(featureIds) && featureIds.length ? featureIds : DEFAULT_FEATURE_IDS;
  const selected = [];
  const excluded = [];

  for (const feature of features) {
    if (!feature.verified) {
      excluded.push({ ...feature, reason: "实测未通过" });
    } else if (requested.includes(feature.id)) {
      selected.push(feature);
    } else {
      excluded.push({ ...feature, reason: "本次未选中" });
    }
  }

  const titleOption = TITLE_OPTIONS[Number(variant) % TITLE_OPTIONS.length] || TITLE_OPTIONS[0];

  const deploySteps = [
    "🛠️ 【部署】Trae → 插件市场 → 一键部署 → 使用",
    "⚙️ 【配置】运行时 nodejs20 · 构建 build.sh · 启动 run.sh · 端口 8000",
    "🌐 【发布】等构建完成拿到域名，浏览器打开就能用",
  ];
  const usageSteps = [
    "✨ 【使用】双击空白新建卡片 → 说第一句话",
    "🌿 【分叉】悬停 AI 回复 → ⤴ 从这句延伸",
    "🗂️ 【整理】拖圆点连线 / ⌘K 搜索 / 导出 Markdown",
  ];
  const notes = [
    "⚠️ 没配模型密钥时是本地模拟回复，填上 LLM_API_KEY 才会接真模型。",
    "⚠️ 线上实例的数据在临时目录，重启 / 重新部署会重置；重要内容先导出 Markdown。",
    "⚠️ 公开部署时别放隐私内容；请只整理自己的内容与已获授权的素材。",
  ];

  const benefits = selected.map((feature) => feature.claim);
  const body = {
    hook:
      "和 AI 聊到一半，突然想岔到另一个方向——🤯\n只能新开一个窗口，聊完回头一看，思路全散在十几个 tab 里 😵‍💫",
    solution:
      "后来我把对话搬到了一张画布上 🎨\n每张卡片是一段独立对话，想到别处去，就从这句话旁边长出一张新卡 🌱",
    benefits,
    deploy: deploySteps,
    usage: usageSteps,
    notes,
    cta:
      "💬 你最想要下一步的哪个功能？多画布、卡片合并、还是可分享的 HTML？评论区告诉我～👇",
  };

  const bodyText = [
    body.hook,
    body.solution,
    benefits.join("\n"),
    deploySteps.join("\n"),
    usageSteps.join("\n"),
    notes.join("\n"),
    body.cta,
    `👉 入口：${normalizedEntry}`,
    "（📋 复制到浏览器打开）",
  ].join("\n\n");

  const tags = [
    "#AI工具",
    "#思维导图",
    "#效率工具",
    "#知识管理",
    "#AI对话",
    "#独立开发",
    "#Trae",
    "#学习方法",
    "#自媒体工具",
  ];

  const pinned =
    `👉 入口：${normalizedEntry}\n` +
    "📋 复制到浏览器打开（微信里可能打不开）\n" +
    "💬 想先加什么功能？多画布 / 卡片合并 / 分享页，评论区许愿～🙏";

  const warnings = [];
  if (isLocalEntry(normalizedEntry)) {
    warnings.push("入口还是本地地址，发布前请替换成公开域名");
  }
  if (provider?.mock) {
    warnings.push("当前是模拟模式：文案已按「可接模型」表述，未夸大为已接通");
  }
  if (!selected.length) {
    warnings.push("没有选中任何已实测功能点，正文会缺少核心优势");
  }

  return {
    meta: {
      product: "思维画布",
      product_en: "AI Canvas",
      tagline: "把 AI 对话变成一张会分叉的地图",
      entry: normalizedEntry,
      entry_host: new URL(normalizedEntry).host,
      entry_local: isLocalEntry(normalizedEntry),
      generated_at: new Date().toISOString(),
      variant: Number(variant) || 0,
      theme: THEME,
    },
    title: titleOption.text,
    title_options: TITLE_OPTIONS,
    title_chars: charCount(titleOption.text),
    body,
    body_text: bodyText,
    tags,
    pinned,
    cover: COVER,
    images: [COVER, ...IMAGE_STEPS],
    features: features,
    selected_features: selected.map((f) => f.id),
    excluded_features: excluded,
    provider: provider || null,
    warnings,
  };
}

export function countChars(text) {
  return charCount(text);
}

export function imageOrder(plan) {
  return plan.images.map((image, index) => ({
    ...image,
    page: index + 1,
    total: plan.images.length,
  }));
}

export { isLocalEntry, normalizeEntry };
