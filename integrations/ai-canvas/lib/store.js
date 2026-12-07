/**
 * JSON 持久层（零依赖，单进程）。
 *
 * 本地默认写 ./data/canvas.json；当运行目录只读（例如线上 FunctionWeb）时，
 * 自动降级到系统临时目录，保证进程可启动、写入不报错。
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import "./env.js";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function probeWritable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.probe-${process.pid}`);
    fs.writeFileSync(probe, "1");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function resolveDataDir() {
  const explicit = (process.env.CANVAS_DATA_DIR || "").trim();
  const candidates = [];
  if (explicit) candidates.push(path.resolve(explicit));
  candidates.push(path.join(ROOT, "data"));
  candidates.push(path.join(os.tmpdir(), "ai-canvas"));
  for (const dir of candidates) {
    if (probeWritable(dir)) return dir;
  }
  return path.join(os.tmpdir(), "ai-canvas");
}

export const DATA_DIR = resolveDataDir();
export const STORE_FILE = path.join(DATA_DIR, "canvas.json");

const state = {
  version: 1,
  canvases: [],
  cards: [],
  messages: [],
  edges: [],
};

let lastError = "";

function load() {
  try {
    if (!fs.existsSync(STORE_FILE)) return;
    const raw = fs.readFileSync(STORE_FILE, "utf8");
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw);
    for (const key of ["canvases", "cards", "messages", "edges"]) {
      if (Array.isArray(parsed[key])) state[key] = parsed[key];
    }
  } catch (err) {
    lastError = String(err.message || err);
    // 损坏文件不阻塞启动，先备份再空库运行
    try {
      fs.copyFileSync(STORE_FILE, `${STORE_FILE}.broken-${Date.now()}`);
    } catch {
      /* ignore */
    }
  }
}

function save() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, STORE_FILE);
    lastError = "";
  } catch (err) {
    lastError = String(err.message || err);
  }
}

load();

function now() {
  return Date.now();
}

function nid(prefix) {
  return `${prefix}_${crypto.randomBytes(5).toString("hex")}`;
}

function canvasById(id) {
  return state.canvases.find((c) => c.id === id) || null;
}

// ------------------------------------------------------------------ canvas
export function defaultCanvas() {
  if (state.canvases.length) {
    return [...state.canvases].sort((a, b) => a.created_at - b.created_at)[0];
  }
  const canvas = { id: nid("cv"), title: "我的思考画布", created_at: now() };
  state.canvases.push(canvas);
  save();
  return canvas;
}

export function getCanvas(id) {
  return canvasById(id);
}

export function renameCanvas(id, title) {
  const canvas = canvasById(id);
  if (!canvas) return;
  canvas.title = title;
  save();
}

// ------------------------------------------------------------------ cards
export function createCard(canvasId, x, y, parentId = null, title = "", originQuote = null) {
  const ts = now();
  const card = {
    id: nid("cd"),
    canvas_id: canvasId,
    parent_id: parentId || null,
    title: title || "",
    x: Number(x) || 0,
    y: Number(y) || 0,
    origin_quote: originQuote || null,
    created_at: ts,
    updated_at: ts,
  };
  state.cards.push(card);
  let edgeId = null;
  if (parentId) {
    const edge = {
      id: nid("ed"),
      canvas_id: canvasId,
      from_card: parentId,
      to_card: card.id,
      type: "branch",
      created_at: ts,
    };
    state.edges.push(edge);
    edgeId = edge.id;
  }
  save();
  return { ...card, edge_id: edgeId };
}

export function getCard(id) {
  return state.cards.find((c) => c.id === id) || null;
}

export function updateCard(id, fields = {}) {
  const card = getCard(id);
  if (!card) return null;
  const allowed = ["title", "x", "y", "origin_quote", "parent_id"];
  let changed = false;
  for (const key of allowed) {
    if (fields[key] !== undefined && fields[key] !== null) {
      card[key] = fields[key];
      changed = true;
    }
  }
  if (changed) {
    card.updated_at = now();
    save();
  }
  return card;
}

export function deleteCard(id) {
  const before = state.cards.length;
  state.cards = state.cards.filter((c) => c.id !== id);
  if (state.cards.length === before) return;
  state.messages = state.messages.filter((m) => m.card_id !== id);
  state.edges = state.edges.filter((e) => e.from_card !== id && e.to_card !== id);
  // 子卡片保留，只断开血缘，避免误删整棵子树
  for (const card of state.cards) {
    if (card.parent_id === id) card.parent_id = null;
  }
  save();
}

export function listCards(canvasId) {
  const cards = state.cards
    .filter((c) => c.canvas_id === canvasId)
    .sort((a, b) => a.created_at - b.created_at);

  const grouped = new Map();
  for (const message of state.messages) {
    const list = grouped.get(message.card_id) || [];
    list.push(message);
    grouped.set(message.card_id, list);
  }

  return cards.map((card) => {
    const thread = (grouped.get(card.id) || []).sort((a, b) => a.seq - b.seq);
    return {
      ...card,
      message_count: thread.length,
      preview: thread.slice(-2).map((m) => ({ role: m.role, content: m.content })),
      origin: card.origin_quote
        ? { parent: card.parent_id, quote: card.origin_quote }
        : null,
    };
  });
}

export function ancestry(id) {
  const chain = [];
  let current = getCard(id);
  if (!current) return [];
  current = current.parent_id ? getCard(current.parent_id) : null;
  let guard = 0;
  while (current && guard < 40) {
    chain.unshift(current);
    current = current.parent_id ? getCard(current.parent_id) : null;
    guard += 1;
  }
  return chain;
}

export function rootPath(id) {
  const chain = [];
  let current = getCard(id);
  let guard = 0;
  while (current && guard < 40) {
    chain.push({ id: current.id, title: current.title });
    current = current.parent_id ? getCard(current.parent_id) : null;
    guard += 1;
  }
  return chain.reverse();
}

// ------------------------------------------------------------------ messages
export function addMessage(cardId, role, content) {
  const seq =
    state.messages
      .filter((m) => m.card_id === cardId)
      .reduce((max, m) => Math.max(max, m.seq || 0), 0) + 1;
  const message = {
    id: nid("m"),
    card_id: cardId,
    role,
    content,
    seq,
    created_at: now(),
  };
  state.messages.push(message);
  save();
  return message;
}

export function getThread(cardId) {
  return state.messages
    .filter((m) => m.card_id === cardId)
    .sort((a, b) => a.seq - b.seq);
}

// ------------------------------------------------------------------ edges
export function createEdge(canvasId, fromCard, toCard, type = "ref") {
  const existing = state.edges.find(
    (e) => e.from_card === fromCard && e.to_card === toCard && e.type === type
  );
  if (existing) return existing;
  const edge = {
    id: nid("ed"),
    canvas_id: canvasId,
    from_card: fromCard,
    to_card: toCard,
    type,
    created_at: now(),
  };
  state.edges.push(edge);
  save();
  return edge;
}

export function deleteEdge(edgeId) {
  state.edges = state.edges.filter((e) => e.id !== edgeId);
  save();
}

export function listEdges(canvasId) {
  return state.edges.filter((e) => e.canvas_id === canvasId);
}

// ------------------------------------------------------------------ search
export function search(canvasId, query, limit = 20) {
  const q = String(query || "").trim();
  if (!q) return [];
  const needle = q.toLowerCase();
  const cards = state.cards.filter((c) => c.canvas_id === canvasId);

  const results = [];
  for (const card of cards) {
    const title = (card.title || "").toLowerCase();
    const titleHit = title.includes(needle);
    const messages = getThread(card.id);
    const hitMessage = messages.find((m) =>
      (m.content || "").toLowerCase().includes(needle)
    );
    if (!titleHit && !hitMessage) continue;
    results.push({
      ...card,
      n: messages.length,
      title_hit: titleHit ? 1 : 0,
      hit: hitMessage ? hitMessage.content.slice(0, 140) : "",
    });
  }
  return results
    .sort((a, b) => b.title_hit - a.title_hit || b.updated_at - a.updated_at)
    .slice(0, limit);
}

// ------------------------------------------------------------------ demo
export function seedDemo(canvasId) {
  if (state.cards.some((c) => c.canvas_id === canvasId)) {
    return { ok: false, reason: "画布已有内容" };
  }

  const a = createCard(canvasId, 0, 0, null, "AI 沉浸式对话画布");
  for (const [role, text] of [
    ["user", "我想做一个产品：对话发生在画布上的卡片里，想到新的方向就长出一张新卡片。"],
    ["assistant", "这个结构的核心不是聊天，而是思考的拓扑。\n\n先把三个对象定清楚：画布负责全局视野，卡片承载一段有边界的对话，连线表达「从哪来」。"],
    ["user", "那卡片之间会出现很多条不同的路径。"],
    ["assistant", "对。这正是它区别于线性对话的地方：一次探索留下的是分叉树，而不是被新消息冲掉的上下文。"],
  ]) {
    addMessage(a.id, role, text);
  }

  const b = createCard(canvasId, 400, -230, a.id, "卡片 = 一段可独立生长的对话", "卡片承载一段有边界的对话");
  for (const [role, text] of [
    ["user", "为什么一定要卡片？不能就在一个长对话里开分支吗？"],
    ["assistant", "因为边界本身就是上下文。\n\n一张卡片只装一件事，AI 的注意力就不会被无关分支稀释；用户回看时，也只需要读一屏，而不是翻三百条消息。"],
  ]) {
    addMessage(b.id, role, text);
  }

  const c = createCard(canvasId, 400, 130, a.id, "连线 = 想法的血缘", "连线表达「从哪来」");
  for (const [role, text] of [
    ["user", "连线应该记录什么？"],
    ["assistant", "不是记录「说了什么」，而是记录「为什么从这里长出来」。\n\n所以默认语义就够了：延伸 / 引用 / 反驳。让用户画图是灾难，让系统推断语义才是产品。"],
  ]) {
    addMessage(c.id, role, text);
  }

  const d = createCard(canvasId, 800, -330, b.id, "上下文如何继承？", "一张卡片只装一件事");
  for (const [role, text] of [
    ["user", "子卡片要继承父卡片的全部上下文吗？"],
    ["assistant", "我倾向「选择性继承」：父卡片的摘要常驻，细节按需展开。\n\n否则深度到第五层，每张卡片都要背着一整个家族的记忆，成本会指数爆炸。"],
  ]) {
    addMessage(d.id, role, text);
  }

  return { ok: true };
}

export function stats() {
  return {
    data_dir: DATA_DIR,
    store_file: STORE_FILE,
    writable: probeWritable(DATA_DIR),
    last_error: lastError,
    canvases: state.canvases.length,
    cards: state.cards.length,
    messages: state.messages.length,
    edges: state.edges.length,
  };
}

export function allCanvases() {
  return [...state.canvases];
}
