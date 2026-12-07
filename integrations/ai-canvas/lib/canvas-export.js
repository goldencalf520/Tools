/** 画布导出：按血缘树输出 Markdown。 */
import * as store from "./store.js";

export function exportCanvasMarkdown(canvasId) {
  const canvas = store.getCanvas(canvasId);
  const cards = store.listCards(canvasId);
  const byParent = new Map();
  for (const card of cards) {
    const key = card.parent_id || "__root__";
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(card);
  }

  const out = [`# ${canvas?.title || "未命名画布"}\n`];
  const walk = (parentId, depth) => {
    const children = (byParent.get(parentId || "__root__") || []).sort((a, b) => a.x - b.x);
    for (const card of children) {
      out.push(`${"#".repeat(Math.min(depth + 2, 6))} ${card.title || "未命名想法"}\n`);
      for (const message of store.getThread(card.id)) {
        out.push(`**${message.role === "user" ? "我" : "AI"}**：${message.content}\n`);
      }
      walk(card.id, depth + 1);
    }
  };
  walk(null, 0);
  return out.join("\n");
}
