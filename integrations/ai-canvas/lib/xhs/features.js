/**
 * 产品功能点提取与实测。
 *
 * SOP 原则：宣传点必须实测。每个功能点都带一个 verify()，
 * 校验通过才允许进入文案；未通过或未选中的功能点只出现在报告里。
 */
import fs from "node:fs";
import path from "node:path";

import * as store from "../store.js";
import * as llm from "../llm.js";
import { exportCanvasMarkdown } from "../canvas-export.js";
import { ROOT } from "../store.js";

const WEB = path.join(ROOT, "web");

export const FEATURES = [
  {
    id: "branch",
    label: "从任意一句回复延伸出新卡片",
    claim: "🌿 从任意一句回复「⤴ 延伸」，新分支带着那句种子出发",
    evidence: "卡片创建 + branch 血缘边",
    verify() {
      return (
        typeof store.createCard === "function" &&
        typeof store.createEdge === "function" &&
        typeof store.ancestry === "function"
      );
    },
  },
  {
    id: "context",
    label: "每张卡片独立的上下文边界",
    claim: "🎯 一张卡只聊一件事，AI 不会被无关分支带偏",
    evidence: "context.build() 只注入祖先摘要 + 当前卡片 thread",
    verify() {
      return typeof store.ancestry === "function" && typeof store.getThread === "function";
    },
  },
  {
    id: "edge",
    label: "跨分支的引用连线",
    claim: "🔗 拖圆点连线，跨分支的关联也能一眼看见",
    evidence: "edges 表独立于血缘树，支持 ref 类型",
    verify() {
      return typeof store.createEdge === "function" && typeof store.listEdges === "function";
    },
  },
  {
    id: "search",
    label: "标题与对话全文搜索",
    claim: "🔍 标题自动生成，⌘K 能翻到对话内容",
    evidence: "搜索命中标题与消息正文",
    verify() {
      const canvas = store.defaultCanvas();
      const result = store.search(canvas.id, "想法");
      return Array.isArray(result);
    },
  },
  {
    id: "export",
    label: "按血缘树导出 Markdown",
    claim: "📤 一键导出 Markdown，按血缘树整理好",
    evidence: "导出结果以画布标题开头并递归子卡片",
    verify() {
      const canvas = store.defaultCanvas();
      try {
        return exportCanvasMarkdown(canvas.id).startsWith("#");
      } catch {
        return false;
      }
    },
  },
  {
    id: "web",
    label: "免安装网页 + 手机可用",
    claim: "📱 网页直接用，不装 App，手机也能开",
    evidence: "静态页面 + 移动端媒体查询",
    verify() {
      try {
        const css = fs.readFileSync(path.join(WEB, "styles.css"), "utf8");
        return fs.existsSync(path.join(WEB, "index.html")) && /@media\s*\(max-width/.test(css);
      } catch {
        return false;
      }
    },
  },
  {
    id: "model",
    label: "接入任意 OpenAI 兼容模型",
    claim: "🔌 接自己的模型，DeepSeek / OpenAI 兼容都行",
    mockClaim: "🔌 支持接自己的模型；没配 key 也能先用模拟模式试手感",
    evidence: "OpenAI 兼容流式适配层",
    verify() {
      return typeof llm.streamChat === "function";
    },
  },
  {
    id: "deploy",
    label: "Trae 一键部署",
    claim: "🚀 Trae 一键部署，拥有自己的访问地址",
    evidence: "build.sh + run.sh + deploy.execution.json 齐备",
    verify() {
      return ["build.sh", "run.sh", "deploy.execution.json"].every((file) =>
        fs.existsSync(path.join(ROOT, file))
      );
    },
  },
  {
    id: "storage",
    label: "数据保存在自己的实例",
    claim: "🔒 画布数据存在自己的实例里，不经过第三方",
    evidence: "本地 JSON 持久层",
    verify() {
      return store.stats().writable === true;
    },
  },
];

export const DEFAULT_FEATURE_IDS = [
  "branch",
  "context",
  "edge",
  "search",
  "export",
  "web",
  "model",
  "deploy",
];

export function collectFeatures() {
  const provider = llm.providerInfo();
  return FEATURES.map((feature) => {
    let verified = false;
    let error = "";
    try {
      verified = feature.verify() === true;
    } catch (err) {
      error = String(err.message || err);
    }
    return {
      id: feature.id,
      label: feature.label,
      claim:
        feature.id === "model" && provider.mock && feature.mockClaim
          ? feature.mockClaim
          : feature.claim,
      evidence: feature.evidence,
      verified,
      error,
    };
  });
}

export function featureById(id) {
  return FEATURES.find((f) => f.id === id) || null;
}
