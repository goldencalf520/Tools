/**
 * 思维画布 · Node 20 单进程后端（零外部依赖）。
 *
 * 一条 `node server.js` 跑起全部能力：画布 / 卡片 / SSE 对话 / 搜索 / 导出 /
 * 健康检查 / 小红书内容工厂。
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as store from "./lib/store.js";
import * as context from "./lib/context.js";
import * as llm from "./lib/llm.js";
import { exportCanvasMarkdown } from "./lib/canvas-export.js";
import { handleXhs } from "./lib/xhs/api.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(ROOT, "web");
const VERSION = "1.0.0";
const STARTED_AT = Date.now();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

function logError(scope, err) {
  console.error(`[ai-canvas] ${scope}:`, err?.stack || err);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

function sendText(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("请求内容过大"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("请求格式不是合法 JSON"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function sse(obj) {
  return `data: ${JSON.stringify(obj)}\n\n`;
}

function providerPayload() {
  const info = llm.providerInfo();
  return { mock: info.mock, model: info.model, base_url: info.base_url };
}

// ------------------------------------------------------------------ 业务路由
async function handleApi(req, res, url) {
  const parts = url.pathname.split("/").filter(Boolean);
  const method = req.method;

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
    });
    return res.end();
  }

  // GET /api/health
  if (method === "GET" && parts[0] === "api" && parts[1] === "health") {
    return sendJson(res, 200, {
      ok: true,
      app: "ai-canvas",
      name: "思维画布",
      version: VERSION,
      node: process.version,
      runtime: "nodejs20",
      uptime_s: Math.round((Date.now() - STARTED_AT) / 1000),
      provider: providerPayload(),
      store: store.stats(),
      time: new Date().toISOString(),
    });
  }

  // GET /api/bootstrap
  if (method === "GET" && parts[0] === "api" && parts[1] === "bootstrap") {
    const canvas = store.defaultCanvas();
    return sendJson(res, 200, {
      canvas,
      provider: providerPayload(),
      cards: store.listCards(canvas.id),
      edges: store.listEdges(canvas.id),
      health: { ok: true, version: VERSION },
    });
  }

  // /api/canvas/:id
  if (parts[0] === "api" && parts[1] === "canvas" && parts[2]) {
    const canvasId = decodeURIComponent(parts[2]);
    const canvas = store.getCanvas(canvasId);
    if (!canvas) return sendJson(res, 404, { detail: "画布不存在" });

    if (method === "GET" && !parts[3]) {
      return sendJson(res, 200, {
        canvas,
        cards: store.listCards(canvasId),
        edges: store.listEdges(canvasId),
      });
    }

    if (method === "PATCH" && !parts[3]) {
      const body = await readBody(req);
      store.renameCanvas(canvasId, String(body.title || "未命名画布").slice(0, 80));
      return sendJson(res, 200, store.getCanvas(canvasId));
    }

    if (method === "GET" && parts[3] === "export") {
      return sendText(res, 200, exportCanvasMarkdown(canvasId));
    }

    if (method === "POST" && parts[3] === "demo") {
      return sendJson(res, 200, store.seedDemo(canvasId));
    }
  }

  // /api/cards
  if (parts[0] === "api" && parts[1] === "cards" && !parts[2] && method === "POST") {
    const body = await readBody(req);
    if (!store.getCanvas(body.canvas_id)) {
      return sendJson(res, 404, { detail: "画布不存在" });
    }
    const card = store.createCard(
      body.canvas_id,
      Number(body.x) || 0,
      Number(body.y) || 0,
      body.parent_id || null,
      String(body.title || ""),
      body.origin_quote || null
    );
    card.message_count = 0;
    card.preview = [];
    card.origin = card.origin_quote
      ? { parent: card.parent_id, quote: card.origin_quote }
      : null;
    return sendJson(res, 200, card);
  }

  // /api/cards/:id
  if (parts[0] === "api" && parts[1] === "cards" && parts[2]) {
    const cardId = decodeURIComponent(parts[2]);
    const card = store.getCard(cardId);
    if (!card) return sendJson(res, 404, { detail: "卡片不存在" });

    if (method === "PATCH" && !parts[3]) {
      const body = await readBody(req);
      const updated = store.updateCard(cardId, body);
      return sendJson(res, 200, updated);
    }

    if (method === "DELETE" && !parts[3]) {
      store.deleteCard(cardId);
      return sendJson(res, 200, { ok: true });
    }

    if (method === "GET" && parts[3] === "thread") {
      return sendJson(res, 200, {
        card: store.getCard(cardId),
        messages: store.getThread(cardId),
        path: store.rootPath(cardId),
      });
    }

    if (method === "POST" && parts[3] === "messages") {
      return streamReply(req, res, cardId);
    }
  }

  // /api/edges
  if (parts[0] === "api" && parts[1] === "edges") {
    if (method === "POST" && !parts[2]) {
      const body = await readBody(req);
      if (body.from_card === body.to_card) {
        return sendJson(res, 400, { detail: "不能连接自己" });
      }
      if (!store.getCard(body.from_card) || !store.getCard(body.to_card)) {
        return sendJson(res, 404, { detail: "卡片不存在" });
      }
      return sendJson(
        res,
        200,
        store.createEdge(body.canvas_id, body.from_card, body.to_card, body.type || "ref")
      );
    }
    if (method === "DELETE" && parts[2]) {
      store.deleteEdge(decodeURIComponent(parts[2]));
      return sendJson(res, 200, { ok: true });
    }
  }

  // /api/search
  if (method === "GET" && parts[0] === "api" && parts[1] === "search") {
    const canvasId = url.searchParams.get("canvas_id") || "";
    const query = (url.searchParams.get("q") || "").trim();
    if (!query) return sendJson(res, 200, { results: [] });
    return sendJson(res, 200, { results: store.search(canvasId, query) });
  }

  return sendJson(res, 404, { detail: "接口不存在" });
}

// ------------------------------------------------------------------ SSE 对话
async function streamReply(req, res, cardId) {
  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendJson(res, err.status || 400, { detail: err.message });
  }
  const text = String(body.text || "").trim();
  if (!text) return sendJson(res, 400, { detail: "消息为空" });

  store.addMessage(cardId, "user", text);
  let card = store.getCard(cardId);
  let newTitle = null;
  if (!String(card.title || "").trim()) {
    newTitle = context.deriveTitle(text);
    store.updateCard(cardId, { title: newTitle });
  }

  card = store.getCard(cardId);
  const thread = store.getThread(cardId);
  const ancestors = store.ancestry(cardId);
  const threads = {};
  for (const ancestor of ancestors) threads[ancestor.id] = store.getThread(ancestor.id);
  const built = context.build(card, ancestors, thread, threads);
  const meta = { title: card.title || "", origin_quote: card.origin_quote };

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    "Access-Control-Allow-Origin": "*",
  });
  res.flushHeaders?.();

  const controller = new AbortController();
  let closed = false;
  const onClose = () => {
    if (!res.writableEnded) {
      closed = true;
      controller.abort();
    }
  };
  res.on("close", onClose);

  res.write(sse({ type: "start", card_id: cardId, title: newTitle }));

  const chunks = [];
  let error = null;
  try {
    for await (const delta of llm.streamChat(built.system, built.messages, meta, controller.signal)) {
      if (closed) break;
      chunks.push(delta);
      res.write(sse({ type: "delta", text: delta }));
    }
  } catch (err) {
    if (!closed) {
      error = err?.message || "生成失败";
      logError("llm", err);
    }
  }

  const content = chunks.join("").trim();
  let saved = null;
  if (content) saved = store.addMessage(cardId, "assistant", content);

  if (!closed) {
    if (error) {
      res.write(sse({ type: "error", message: friendlyError(error) }));
    } else {
      res.write(sse({ type: "done", message: saved, title: newTitle }));
    }
    res.end();
  }
  res.off("close", onClose);
}

function friendlyError(message) {
  if (/401|403|auth|key/i.test(message)) return "模型鉴权失败，请检查 LLM_API_KEY 是否正确";
  if (/timeout|超时/i.test(message)) return "模型响应超时，请稍后重试";
  if (/模型接口/.test(message)) return message;
  return "生成失败，请稍后重试";
}

// ------------------------------------------------------------------ 静态资源
function serveStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return sendText(res, 405, "Method Not Allowed");
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendText(res, 400, "Bad Request");
  }
  if (pathname === "/") pathname = "/index.html";

  const target = path.resolve(WEB, `.${pathname}`);
  if (!target.startsWith(WEB + path.sep) && target !== WEB) {
    return sendText(res, 403, "Forbidden");
  }

  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    return sendText(res, 404, "页面不存在");
  }
  if (!stat.isFile()) return sendText(res, 404, "页面不存在");

  const type = MIME[path.extname(target).toLowerCase()] || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": stat.size,
    // 部署后立刻生效，避免浏览器缓存旧页面
    "Cache-Control": "no-store, no-cache, must-revalidate",
    Pragma: "no-cache",
    Expires: "0",
    "X-Content-Type-Options": "nosniff",
  });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(target).pipe(res);
}

// ------------------------------------------------------------------ 启动
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      if (await handleXhs(req, res, url)) return;
      await handleApi(req, res, url);
      return;
    }
    serveStatic(req, res, url);
  } catch (err) {
    logError("request", err);
    if (!res.headersSent) {
      sendJson(res, err.status || 500, {
        detail: err.status ? err.message : "服务器内部错误，请稍后重试",
      });
    } else {
      res.end();
    }
  }
});

const PORT = Number(process.env.PORT) || 8000;
const HOST = "0.0.0.0";

server.listen(PORT, HOST, () => {
  const info = llm.providerInfo();
  console.log(`[ai-canvas] 引擎就绪 http://${HOST}:${PORT}`);
  console.log(`[ai-canvas] 模型：${info.mock ? "本地模拟（未配置 LLM_API_KEY）" : info.model}`);
  console.log(`[ai-canvas] 数据：${store.STORE_FILE}`);
});

server.on("error", (err) => {
  console.error("[ai-canvas] 启动失败：", err.message);
  process.exit(1);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}

process.on("unhandledRejection", (err) => logError("unhandledRejection", err));
process.on("uncaughtException", (err) => {
  logError("uncaughtException", err);
  process.exit(1);
});
