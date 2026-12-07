import { api } from "./api.js";
import { initXhs, isXhsOpen } from "./xhs.js";

/* ============================================================
   思维画布 · 前端
   画布 / 卡片 / 连线 / 面板 / 流式对话
   ============================================================ */

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CARD_W = 304;
const GAP = 24;

const S = {
  canvas: null,
  provider: null,
  cards: {},          // id -> card
  edges: [],          // [{id, from_card, to_card, type}]
  view: { x: 0, y: 0, k: 1 },
  sel: null,
  threads: {},        // id -> messages[]
  paths: {},          // id -> [{id,title}]
  streaming: null,    // {cardId, msg}
};

const els = {
  viewport: $("#viewport"),
  world: $("#world"),
  edges: $("#edges"),
  grid: $("#grid"),
  empty: $("#empty"),
  panel: $("#panel"),
  panelBody: $("#panel-body"),
  crumb: $("#crumb"),
  panelTitle: $("#panel-title"),
  panelMeta: $("#panel-meta"),
  input: $("#input"),
  send: $("#send"),
  palette: $("#palette"),
  paletteInput: $("#palette-input"),
  paletteResults: $("#palette-results"),
};

const cardEls = new Map();
let drag = null;
let pan = null;
let link = null;
let liveEl = null;
let panelToken = 0;

/* ---------------------------------------------------------- 小工具 */
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

function isEditing() {
  const a = document.activeElement;
  return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable);
}

/* ---------------------------------------------------------- 启动 */
async function boot() {
  bindGlobal();
  try {
    const data = await api.bootstrap();
    S.canvas = data.canvas;
    S.provider = data.provider;
    data.cards.forEach((c) => (S.cards[c.id] = c));
    S.edges = data.edges;
    $("#canvas-title").value = S.canvas.title;
    renderProvider();
    renderCards();
    if (!data.cards.length) {
      els.empty.classList.add("show");
    } else {
      requestAnimationFrame(() => fit());
    }
    await setupScene();
  } catch (e) {
    toast("无法连接后端：" + e.message);
  }
}

function renderProvider() {
  const b = $("#provider-badge");
  if (!S.provider) return;
  if (S.provider.mock) {
    b.textContent = "引擎就绪 · 模拟";
    b.className = "badge";
    b.title = "未配置模型密钥，当前使用本地模拟回复。设置 LLM_API_KEY 后自动切换真实模型。";
  } else {
    b.textContent = "引擎就绪";
    b.className = "badge live";
    b.title = `${S.provider.model} · 已连接 ${S.provider.base_url || "模型接口"}`;
  }
}

/* 截图场景：?scene=empty|overview|thread&capture=1 */
async function reloadCanvas() {
  const data = await api.canvas(S.canvas.id);
  const incoming = new Set(data.cards.map((card) => card.id));
  for (const id of Object.keys(S.cards)) {
    if (!incoming.has(id)) delete S.cards[id];
  }
  data.cards.forEach((card) => (S.cards[card.id] = card));
  S.edges = data.edges;
  S.threads = {};
  S.paths = {};
  els.empty.classList.remove("show");
  renderCards();
}

async function setupScene() {
  const params = new URLSearchParams(location.search);
  const scene = params.get("scene");
  if (!scene) return;
  if (params.get("capture") === "1") document.body.classList.add("capture-mode");

  if (scene === "empty") {
    closePanel();
    if (!Object.keys(S.cards).length) els.empty.classList.add("show");
    return;
  }

  if (!Object.keys(S.cards).length) {
    try {
      await api.demo(S.canvas.id);
      await reloadCanvas();
    } catch (_) {}
  }

  if (scene === "overview") {
    closePanel();
    els.empty.classList.remove("show");
    requestAnimationFrame(() => fit());
    return;
  }

  if (scene === "thread") {
    const root =
      Object.values(S.cards).find((card) => !card.parent_id) || Object.values(S.cards)[0];
    if (!root) return;
    await openPanel(root.id);
    await new Promise((resolve) => setTimeout(resolve, 340));
    els.input.blur();
    const actions = els.panelBody.querySelectorAll(".msg.ai .actions");
    const target = actions[actions.length - 1];
    if (target) target.scrollIntoView({ block: "center" });
    else els.panelBody.scrollTop = Math.floor(els.panelBody.scrollHeight * 0.55);
  }
}

/* ---------------------------------------------------------- 视图 */
function applyView() {
  const { x, y, k } = S.view;
  els.world.style.transform = `translate(${x}px,${y}px) scale(${k})`;
  els.grid.style.backgroundSize = `${28 * k}px ${28 * k}px`;
  els.grid.style.backgroundPosition = `${x}px ${y}px`;
  $("#z-lvl").textContent = Math.round(k * 100) + "%";
}

function zoomAt(cx, cy, factor) {
  const v = S.view;
  const k2 = clamp(v.k * factor, 0.28, 1.8);
  v.x = cx - (cx - v.x) * (k2 / v.k);
  v.y = cy - (cy - v.y) * (k2 / v.k);
  v.k = k2;
  applyView();
}

function visibleWidth() {
  return window.innerWidth - (els.panel.classList.contains("open") && window.innerWidth > 820 ? 424 : 0);
}

function viewportCenter() {
  const v = S.view;
  const w = visibleWidth(), h = window.innerHeight;
  return { x: (w / 2 - v.x) / v.k, y: (h / 2 - v.y) / v.k };
}

function fit() {
  const cards = Object.values(S.cards);
  if (!cards.length) return;
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const c of cards) {
    const el = cardEls.get(c.id);
    const h = el ? el.offsetHeight : 160;
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + CARD_W);
    maxY = Math.max(maxY, c.y + h);
  }
  const pad = 120;
  const vw = visibleWidth(), vh = window.innerHeight;
  const k = clamp(Math.min((vw - pad * 2) / (maxX - minX), (vh - pad * 2) / (maxY - minY)), 0.3, 1.05);
  S.view.k = k;
  S.view.x = (vw - (maxX - minX) * k) / 2 - minX * k;
  S.view.y = (vh - (maxY - minY) * k) / 2 - minY * k;
  applyView();
}

let animId = null;
function animateView(tx, ty) {
  if (animId) cancelAnimationFrame(animId);
  const sx = S.view.x, sy = S.view.y, t0 = performance.now(), dur = 240;
  const step = (now) => {
    const p = clamp((now - t0) / dur, 0, 1);
    const e = 1 - Math.pow(1 - p, 3);
    S.view.x = sx + (tx - sx) * e;
    S.view.y = sy + (ty - sy) * e;
    applyView();
    animId = p < 1 ? requestAnimationFrame(step) : null;
  };
  animId = requestAnimationFrame(step);
}

function ensureVisible(id) {
  const c = S.cards[id];
  if (!c) return;
  const v = S.view;
  const el = cardEls.get(id);
  const h = el ? el.offsetHeight : 160;
  const left = c.x * v.k + v.x, right = left + CARD_W * v.k;
  const top = c.y * v.k + v.y, bottom = top + h * v.k;
  const availW = visibleWidth();
  let dx = 0, dy = 0;
  if (right > availW - 64) dx = availW - 64 - right;
  if (left < 48) dx = 48 - left;
  if (bottom > window.innerHeight - 40) dy = window.innerHeight - 40 - bottom;
  if (top < 84) dy = 84 - top;
  if (dx || dy) animateView(v.x + dx, v.y + dy);
}

function focusCard(id) {
  const c = S.cards[id];
  if (!c) return;
  const v = S.view;
  const el = cardEls.get(id);
  const h = el ? el.offsetHeight : 160;
  const vw = visibleWidth(), vh = window.innerHeight;
  v.x = vw / 2 - (c.x + CARD_W / 2) * v.k;
  v.y = vh / 2 - (c.y + h / 2) * v.k;
  applyView();
  selectCard(id, true);
}

/* ---------------------------------------------------------- 卡片渲染 */
function renderCards() {
  for (const [id, el] of [...cardEls]) {
    if (!S.cards[id]) {
      el.remove();
      cardEls.delete(id);
    }
  }
  for (const card of Object.values(S.cards)) {
    let el = cardEls.get(card.id);
    if (!el) {
      el = mountCard(card);
      els.world.appendChild(el);
      cardEls.set(card.id, el);
    }
    updateCard(card.id);
  }
  drawEdges();
}

function mountCard(card) {
  const el = document.createElement("div");
  el.className = "card" + (card.parent_id ? " child" : "");
  el.dataset.id = card.id;
  el.innerHTML = `
    <div class="card-head">
      <span class="dot"></span>
      <div class="card-title" contenteditable="false" spellcheck="false" data-ph="未命名想法"></div>
      <button class="card-menu" title="更多">⋯</button>
    </div>
    <div class="card-origin"></div>
    <div class="card-body"></div>
    <div class="card-foot">
      <span class="m-msgs"></span><span class="sep">·</span><span class="m-branch"></span>
    </div>
    <button class="handle" title="拖出去长出一张新卡片">+</button>`;

  // 拖拽 / 选中
  el.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".handle") || e.target.closest(".card-menu")) return;
    if (e.target.isContentEditable) return;
    if (e.button !== 0) return;
    selectCard(card.id, false);
    drag = { id: card.id, sx: e.clientX, sy: e.clientY, ox: card.x, oy: card.y, moved: false };
    el.style.zIndex = 9000;
    document.body.style.userSelect = "none";
  });

  // 标题编辑
  const title = el.querySelector(".card-title");
  title.addEventListener("pointerdown", (e) => {
    if (title.isContentEditable) e.stopPropagation();
  });
  title.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    title.contentEditable = "true";
    title.focus();
    const r = document.createRange();
    r.selectNodeContents(title);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  });
  title.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      title.blur();
    }
  });
  title.addEventListener("blur", async () => {
    title.contentEditable = "false";
    const val = (title.textContent || "").trim();
    if (val !== (card.title || "")) {
      card.title = val;
      try {
        await api.patchCard(card.id, { title: val });
      } catch (err) {
        toast("标题保存失败");
      }
      if (S.sel === card.id) renderPanelHead();
    }
  });

  // 菜单
  el.querySelector(".card-menu").addEventListener("click", (e) => {
    e.stopPropagation();
    openCardMenu(card, e.currentTarget);
  });

  // 分支手柄
  el.querySelector(".handle").addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    e.preventDefault();
    selectCard(card.id, false);
    link = { from: card.id, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
  });

  return el;
}

function updateCard(id) {
  const card = S.cards[id];
  const el = cardEls.get(id);
  if (!card || !el) return;

  el.style.transform = `translate(${card.x}px,${card.y}px)`;
  el.style.zIndex = S.sel === id ? 9999 : Math.round(card.y) + 2000;
  el.classList.toggle("selected", S.sel === id);
  el.classList.toggle("child", !!card.parent_id);
  el.classList.toggle("streaming", S.streaming?.cardId === id);

  const title = el.querySelector(".card-title");
  if (document.activeElement !== title && (title.textContent || "") !== (card.title || "")) {
    title.textContent = card.title || "";
  }

  const origin = el.querySelector(".card-origin");
  origin.textContent = card.origin_quote ? "↳ " + card.origin_quote : "";

  renderCardBody(id);
  renderCardFoot(id);
}

function threadOf(id) {
  return S.threads[id] || null;
}

function renderCardBody(id) {
  const card = S.cards[id];
  const el = cardEls.get(id);
  if (!card || !el) return;
  const body = el.querySelector(".card-body");
  const thread = threadOf(id);
  const msgs = thread ? thread.slice(-2) : (card.preview || []);

  if (!msgs.length) {
    body.innerHTML = `<div class="mini empty">空白卡片 · 点开开始对话</div>`;
    return;
  }
  body.innerHTML = msgs
    .map((m) => {
      const role = m.role === "user" ? "user" : "assistant";
      const text = (m.content || "").trim() || (m.streaming ? "…" : "");
      return `<div class="mini ${role}">${esc(text)}</div>`;
    })
    .join("");
}

function renderCardFoot(id) {
  const card = S.cards[id];
  const el = cardEls.get(id);
  if (!card || !el) return;
  const thread = threadOf(id);
  const count = thread ? thread.length : card.message_count || 0;
  const kids = Object.values(S.cards).filter((c) => c.parent_id === id).length;
  el.querySelector(".m-msgs").textContent = count ? `${count} 条对话` : "尚无对话";
  el.querySelector(".m-branch").textContent = kids ? `${kids} 个分支` : "无分支";
  if (S.streaming?.cardId === id) {
    el.querySelector(".m-branch").innerHTML = `<span class="live"><i></i>生成中</span>`;
  }
}

let previewRaf = null;
const previewQueue = new Set();
function queuePreview(id) {
  previewQueue.add(id);
  if (previewRaf) return;
  previewRaf = requestAnimationFrame(() => {
    previewRaf = null;
    previewQueue.forEach((cid) => {
      renderCardBody(cid);
      renderCardFoot(cid);
    });
    previewQueue.clear();
  });
}

/* ---------------------------------------------------------- 连线 */
function curve(a, b, ah, bh) {
  const ac = { x: a.x + CARD_W / 2, y: a.y + ah / 2 };
  const bc = { x: b.x + CARD_W / 2, y: b.y + bh / 2 };
  const dx = bc.x - ac.x, dy = bc.y - ac.y;
  let p1, p2, c1, c2;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const s = dx >= 0 ? 1 : -1;
    p1 = { x: a.x + (dx >= 0 ? CARD_W : 0), y: a.y + ah / 2 };
    p2 = { x: b.x + (dx >= 0 ? 0 : CARD_W), y: b.y + bh / 2 };
    const d = Math.max(46, Math.abs(p2.x - p1.x) * 0.5);
    c1 = { x: p1.x + s * d, y: p1.y };
    c2 = { x: p2.x - s * d, y: p2.y };
  } else {
    const s = dy >= 0 ? 1 : -1;
    p1 = { x: a.x + CARD_W / 2, y: a.y + (dy >= 0 ? ah : 0) };
    p2 = { x: b.x + CARD_W / 2, y: b.y + (dy >= 0 ? 0 : bh) };
    const d = Math.max(46, Math.abs(p2.y - p1.y) * 0.5);
    c1 = { x: p1.x, y: p1.y + s * d };
    c2 = { x: p2.x, y: p2.y - s * d };
  }
  return {
    d: `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`,
    ax: p1.x, ay: p1.y,
  };
}

function drawEdges() {
  let out = "";
  for (const e of S.edges) {
    const a = S.cards[e.from_card], b = S.cards[e.to_card];
    if (!a || !b) continue;
    const ea = cardEls.get(a.id), eb = cardEls.get(b.id);
    const p = curve(a, b, ea ? ea.offsetHeight : 160, eb ? eb.offsetHeight : 160);
    const ref = e.type === "ref";
    out += `<path d="${p.d}" fill="none"
      stroke="${ref ? "rgba(255,255,255,.15)" : "rgba(124,140,255,.4)"}"
      stroke-width="${ref ? 1.2 : 1.5}" ${ref ? 'stroke-dasharray="5 7"' : ""}
      stroke-linecap="round"/>`;
    out += `<circle cx="${p.ax}" cy="${p.ay}" r="2.4"
      fill="${ref ? "rgba(255,255,255,.28)" : "rgba(124,140,255,.8)"}"/>`;
  }
  if (link) {
    const a = S.cards[link.from];
    const ea = cardEls.get(link.from);
    if (a) {
      const v = S.view;
      const wx = (link.x - v.x) / v.k;
      const wy = (link.y - v.y) / v.k;
      const p1 = { x: a.x + CARD_W, y: a.y + (ea ? ea.offsetHeight : 160) / 2 };
      out += `<path d="M ${p1.x} ${p1.y} C ${p1.x + 70} ${p1.y}, ${wx - 70} ${wy}, ${wx} ${wy}"
        fill="none" stroke="rgba(124,140,255,.9)" stroke-width="1.8" stroke-dasharray="4 4"/>`;
      out += `<circle cx="${wx}" cy="${wy}" r="4" fill="rgba(124,140,255,.9)"/>`;
    }
  }
  els.edges.innerHTML = out;
}

/* ---------------------------------------------------------- 选择 / 面板 */
function selectCard(id, open) {
  S.sel = id;
  renderCards();
  if (open !== false) openPanel(id);
}

async function ensureThread(id) {
  if (S.threads[id]) return;
  try {
    const data = await api.thread(id);
    S.threads[id] = data.messages;
    S.paths[id] = data.path;
    if (data.card && data.card.title && S.cards[id]) {
      S.cards[id].title = data.card.title;
      S.cards[id].message_count = data.messages.length;
    }
  } catch (e) {
    toast("对话加载失败");
  }
}

async function openPanel(id) {
  if (!S.cards[id]) return;
  S.sel = id;
  const token = ++panelToken;
  els.panel.classList.add("open");
  els.panel.setAttribute("aria-hidden", "false");
  renderCards();

  const cached = !!S.threads[id];
  if (cached) renderPanel();
  else {
    els.panelBody.innerHTML = `<div class="empty-thread">加载中…</div>`;
    renderPanelHead();
  }

  await ensureThread(id);
  if (token !== panelToken) return;
  renderPanel();
  ensureVisible(id);
  if (window.innerWidth > 820) setTimeout(() => els.input.focus(), 250);
}

function closePanel() {
  els.panel.classList.remove("open");
  els.panel.setAttribute("aria-hidden", "true");
  S.sel = null;
  renderCards();
}

function renderPanelHead() {
  const id = S.sel;
  const card = S.cards[id];
  if (!card) return;

  const path = S.paths[id] || [{ id, title: card.title }];
  els.crumb.innerHTML = path
    .map((p, i) => {
      const last = i === path.length - 1;
      return `${i ? "<span>›</span>" : ""}<b data-goto="${p.id}" class="${last ? "cur" : ""}">${esc(p.title || "未命名")}</b>`;
    })
    .join("");
  els.crumb.querySelectorAll("b").forEach((b) => {
    b.onclick = () => focusCard(b.dataset.goto);
  });

  els.panelTitle.textContent = card.title || "";
  els.panelTitle.title = "双击重命名";
  const thread = threadOf(id) || [];
  const kids = Object.values(S.cards).filter((c) => c.parent_id === id).length;
  els.panelMeta.innerHTML =
    `<span>${thread.length} 条对话</span>` +
    (kids ? `<span class="pill">${kids} 个分支</span>` : "") +
    (card.parent_id ? `<span class="pill teal">分支卡片</span>` : "") +
    `<button class="mini-btn" id="btn-branch">＋ 延伸一张</button>`;
  const bb = $("#btn-branch");
  if (bb) bb.onclick = () => createChild(card, null, null);
}

function renderPanel() {
  const id = S.sel;
  const card = S.cards[id];
  if (!card) return;
  renderPanelHead();

  const thread = threadOf(id) || [];
  const parent = card.origin_quote && card.parent_id ? S.cards[card.parent_id] : null;

  let html = "";
  if (parent) {
    html += `<div class="origin-block">
      <div class="t">延伸自 · ${esc(parent.title || "未命名")}</div>
      <div class="q">${esc(card.origin_quote)}</div>
    </div>`;
  }
  if (!thread.length) {
    html += `<div class="empty-thread">这张卡片还没有内容。<br/>说出你此刻的想法，它会从这里开始独立生长。</div>`;
  }

  html += thread
    .map((m, i) => {
      if (m.role === "user") {
        return `<div class="msg user"><div class="txt">${esc(m.content)}</div></div>`;
      }
      if (m.streaming) {
        return `<div class="msg ai"><div class="role">AI</div>
          <div class="txt" id="live-text">${esc(m.content)}</div></div>`;
      }
      return `<div class="msg ai"><div class="role">AI</div>
        <div class="txt">${esc(m.content)}</div>
        <div class="actions"><button class="mini-btn" data-branch="${i}">⤴ 从这句延伸</button></div></div>`;
    })
    .join("");

  els.panelBody.innerHTML = html;
  liveEl = els.panelBody.querySelector("#live-text");

  els.panelBody.querySelectorAll("[data-branch]").forEach((btn) => {
    btn.onclick = () => {
      const m = thread[+btn.dataset.branch];
      if (m) createChild(card, null, m.content);
    };
  });

  scrollThread();
}

function scrollThread() {
  els.panelBody.scrollTop = els.panelBody.scrollHeight;
}

/* ---------------------------------------------------------- 发送 */
async function send() {
  const id = S.sel;
  const card = S.cards[id];
  if (!card) return;
  if (S.streaming) {
    toast("正在生成回复，请稍候…");
    return;
  }
  const text = els.input.value.trim();
  if (!text) return;

  if (!S.threads[id]) await ensureThread(id);
  const thread = S.threads[id] || (S.threads[id] = []);

  thread.push({ id: "tmp_u_" + Date.now(), role: "user", content: text });
  const ai = { id: "tmp_a_" + Date.now(), role: "assistant", content: "", streaming: true };
  thread.push(ai);
  S.streaming = { cardId: id, msg: ai };

  els.input.value = "";
  autosize();
  els.send.disabled = true;
  renderPanel();
  queuePreview(id);

  try {
    await api.streamMessage(id, text, {
      start: (d) => {
        if (d.title && S.cards[id]) {
          S.cards[id].title = d.title;
          updateCard(id);
          renderPanelHead();
        }
      },
      delta: (d) => {
        ai.content += d.text;
        if (S.sel === id && liveEl) liveEl.textContent = ai.content + "▍";
        queuePreview(id);
      },
      done: (d) => {
        if (d.message) ai.id = d.message.id;
      },
      error: (d) => {
        ai.content += (ai.content ? "\n\n" : "") + "⚠️ " + d.message;
        ai.error = true;
      },
    });
  } catch (e) {
    ai.content += (ai.content ? "\n\n" : "") + "⚠️ " + e.message;
    ai.error = true;
  }

  S.streaming = null;
  ai.streaming = false;

  // 与服务端对齐（真实 id、标题、计数）
  try {
    const data = await api.thread(id);
    S.threads[id] = data.messages;
    S.paths[id] = data.path;
    if (data.card) {
      S.cards[id].title = data.card.title;
      S.cards[id].message_count = data.messages.length;
      S.cards[id].preview = data.messages.slice(-2).map((m) => ({ role: m.role, content: m.content }));
    }
  } catch (_) {}

  if (S.sel === id) renderPanel();
  renderCards();
}

function autosize() {
  els.input.style.height = "auto";
  els.input.style.height = Math.min(els.input.scrollHeight, 150) + "px";
  els.send.disabled = !els.input.value.trim() || !!S.streaming;
}

/* ---------------------------------------------------------- 分支 */
function measure(id) {
  const el = cardEls.get(id);
  return el ? el.offsetHeight : 160;
}

function collides(x, y, h, ignoreId) {
  for (const c of Object.values(S.cards)) {
    if (c.id === ignoreId) continue;
    const ch = measure(c.id);
    if (x < c.x + CARD_W + GAP && x + CARD_W + GAP > c.x &&
        y < c.y + ch + GAP && y + h + GAP > c.y) return true;
  }
  return false;
}

function freeSlot(x, y, h, ignoreId) {
  if (!collides(x, y, h, ignoreId)) return { x, y };
  for (let i = 1; i <= 40; i++) {
    const yy = y + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 44;
    if (!collides(x, yy, h, ignoreId)) return { x, y: yy };
  }
  return { x, y };
}

function childSlot(parent) {
  const kids = Object.values(S.cards).filter((c) => c.parent_id === parent.id);
  const n = kids.length;
  const off = n === 0 ? 0 : Math.ceil(n / 2) * 300 * (n % 2 ? 1 : -1);
  return freeSlot(parent.x + CARD_W + 96, parent.y + off, 170, parent.id);
}

async function createChild(parent, pos, quote) {
  const slot = pos ? freeSlot(pos.x, pos.y, 170, parent.id) : childSlot(parent);
  const q = quote ? (quote.length > 90 ? quote.slice(0, 90) + "…" : quote) : null;
  try {
    const card = await api.createCard({
      canvas_id: S.canvas.id,
      x: slot.x,
      y: slot.y,
      parent_id: parent.id,
      origin_quote: q,
    });
    card.message_count = 0;
    card.preview = [];
    S.cards[card.id] = card;
    S.threads[card.id] = [];
    S.paths[card.id] = [...(S.paths[parent.id] || [{ id: parent.id, title: parent.title }]),
      { id: card.id, title: card.title }];
    if (card.edge_id) {
      S.edges.push({ id: card.edge_id, from_card: parent.id, to_card: card.id, type: "branch" });
    }
    els.empty.classList.remove("show");
    renderCards();
    selectCard(card.id, true);
    setTimeout(() => els.input.focus(), 320);
  } catch (e) {
    toast("创建失败：" + e.message);
  }
}

async function newCardAt(x, y) {
  try {
    const card = await api.createCard({ canvas_id: S.canvas.id, x, y });
    card.message_count = 0;
    card.preview = [];
    S.cards[card.id] = card;
    S.threads[card.id] = [];
    S.paths[card.id] = [{ id: card.id, title: "" }];
    els.empty.classList.remove("show");
    renderCards();
    selectCard(card.id, true);
    setTimeout(() => els.input.focus(), 300);
  } catch (e) {
    toast("创建失败：" + e.message);
  }
}

/* ---------------------------------------------------------- 卡片菜单 */
let menuEl = null;
function closeCardMenu() {
  if (menuEl) {
    menuEl.remove();
    menuEl = null;
  }
}

function openCardMenu(card, anchor) {
  closeCardMenu();
  const r = anchor.getBoundingClientRect();
  menuEl = document.createElement("div");
  menuEl.className = "card-menu-pop";
  menuEl.style.left = Math.min(r.left - 110, window.innerWidth - 150) + "px";
  menuEl.style.top = r.bottom + 6 + "px";
  menuEl.innerHTML = `
    <button data-act="branch">从这张卡片延伸</button>
    <button data-act="delete" class="danger">删除卡片</button>`;
  document.body.appendChild(menuEl);

  menuEl.addEventListener("click", async (e) => {
    const act = e.target.dataset.act;
    if (!act) return;
    closeCardMenu();
    if (act === "branch") createChild(card, null, null);
    if (act === "delete") await removeCard(card.id);
  });

  setTimeout(() => {
    document.addEventListener("pointerdown", onDocDownForMenu, { once: true });
  }, 0);
}

function onDocDownForMenu(e) {
  if (menuEl && !menuEl.contains(e.target)) closeCardMenu();
}

async function removeCard(id) {
  const card = S.cards[id];
  if (!card) return;
  if (!confirm(`删除「${card.title || "未命名想法"}」及其对话？此操作不可撤销。`)) return;
  try {
    await api.deleteCard(id);
    delete S.cards[id];
    delete S.threads[id];
    delete S.paths[id];
    S.edges = S.edges.filter((e) => e.from_card !== id && e.to_card !== id);
    Object.values(S.cards).forEach((c) => {
      if (c.parent_id === id) c.parent_id = null;
    });
    if (S.sel === id) closePanel();
    renderCards();
    if (!Object.keys(S.cards).length) els.empty.classList.add("show");
  } catch (e) {
    toast("删除失败：" + e.message);
  }
}

/* ---------------------------------------------------------- 全局交互 */
function bindGlobal() {
  // 平移
  els.viewport.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".card")) return;
    if (e.target.closest("#empty")) return;
    if (e.button !== 0) return;
    pan = { sx: e.clientX, sy: e.clientY, ox: S.view.x, oy: S.view.y, moved: false };
    els.viewport.classList.add("panning");
  });

  // 双击空白新建
  els.viewport.addEventListener("dblclick", (e) => {
    if (e.target.closest(".card") || e.target.closest("#empty")) return;
    const v = S.view;
    newCardAt((e.clientX - v.x) / v.k - CARD_W / 2, (e.clientY - v.y) / v.k - 60);
  });

  window.addEventListener("pointermove", (e) => {
    if (pan) {
      const dx = e.clientX - pan.sx, dy = e.clientY - pan.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) pan.moved = true;
      S.view.x = pan.ox + dx;
      S.view.y = pan.oy + dy;
      applyView();
    }
    if (drag) {
      const card = S.cards[drag.id];
      if (!card) return;
      const dx = (e.clientX - drag.sx) / S.view.k;
      const dy = (e.clientY - drag.sy) / S.view.k;
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
      card.x = drag.ox + dx;
      card.y = drag.oy + dy;
      const el = cardEls.get(card.id);
      if (el) el.style.transform = `translate(${card.x}px,${card.y}px)`;
      drawEdges();
    }
    if (link) {
      link.x = e.clientX;
      link.y = e.clientY;
      if (Math.abs(e.clientX - link.sx) + Math.abs(e.clientY - link.sy) > 4) link.moved = true;
      drawEdges();
    }
  });

  window.addEventListener("pointerup", async (e) => {
    if (pan) {
      els.viewport.classList.remove("panning");
      pan = null;
    }
    if (drag) {
      const { id, moved } = drag;
      const card = S.cards[id];
      const el = cardEls.get(id);
      if (el) el.style.zIndex = "";
      document.body.style.userSelect = "";
      drag = null;
      if (card && moved) {
        try {
          await api.patchCard(id, { x: card.x, y: card.y });
        } catch (_) {}
      } else if (card && !moved) {
        openPanel(id);
      }
    }
    if (link) {
      const src = S.cards[link.from];
      const wasClick = !link.moved;
      const targetEl = document.elementFromPoint(e.clientX, e.clientY);
      const node = targetEl && targetEl.closest ? targetEl.closest(".card") : null;
      const current = link;
      link = null;

      if (!src) {
        drawEdges();
        return;
      }
      if (wasClick) {
        createChild(src, null, null);
      } else if (node && node.dataset.id !== current.from) {
        const to = node.dataset.id;
        try {
          const edge = await api.createEdge({
            canvas_id: S.canvas.id,
            from_card: current.from,
            to_card: to,
            type: "ref",
          });
          if (!S.edges.some((x) => x.id === edge.id)) S.edges.push(edge);
          drawEdges();
        } catch (err) {
          toast("连线失败");
        }
      } else {
        const v = S.view;
        createChild(src, {
          x: (e.clientX - v.x) / v.k - CARD_W / 2,
          y: (e.clientY - v.y) / v.k - 40,
        }, null);
      }
      drawEdges();
    }
  });

  // 缩放
  els.viewport.addEventListener("wheel", (e) => {
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  $("#z-in").onclick = () => zoomAt(visibleWidth() / 2, window.innerHeight / 2, 1.2);
  $("#z-out").onclick = () => zoomAt(visibleWidth() / 2, window.innerHeight / 2, 1 / 1.2);
  $("#z-fit").onclick = () => fit();
  $("#z-new").onclick = () => {
    const c = viewportCenter();
    newCardAt(c.x - CARD_W / 2, c.y - 60);
  };

  // 面板
  $("#panel-close").onclick = closePanel;

  els.panelTitle.addEventListener("dblclick", () => {
    els.panelTitle.contentEditable = "true";
    els.panelTitle.focus();
    const r = document.createRange();
    r.selectNodeContents(els.panelTitle);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  });
  els.panelTitle.addEventListener("blur", async () => {
    els.panelTitle.contentEditable = "false";
    const id = S.sel;
    if (!id) return;
    const val = (els.panelTitle.textContent || "").trim();
    if (val !== (S.cards[id].title || "")) {
      S.cards[id].title = val;
      try {
        await api.patchCard(id, { title: val });
      } catch (_) {}
      updateCard(id);
      renderPanelHead();
    }
  });

  // 输入
  els.input.addEventListener("input", autosize);
  els.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
  els.send.onclick = send;

  // 画布标题
  $("#canvas-title").addEventListener("change", (e) => {
    S.canvas.title = e.target.value.trim() || "未命名画布";
    api.renameCanvas?.(S.canvas.id, S.canvas.title);
  });

  // 模型徽章
  $("#provider-badge").onclick = () => {
    if (S.provider?.mock) {
      toast("当前为本地模拟。设置 LLM_API_KEY / LLM_BASE_URL / LLM_MODEL 后重启即可接入真实模型");
    } else {
      toast(`${S.provider.model} · ${S.provider.base_url}`);
    }
  };

  // 搜索
  $("#btn-search").onclick = () => openPalette();
  els.palette.addEventListener("pointerdown", (e) => {
    if (e.target === els.palette) closePalette();
  });
  let searchTimer;
  els.paletteInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(els.paletteInput.value.trim()), 140);
  });
  els.paletteInput.addEventListener("keydown", onPaletteKey);

  // 导出
  $("#btn-export").onclick = async () => {
    try {
      const text = await api.exportText(S.canvas.id);
      const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${S.canvas.title || "canvas"}.md`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast("已导出 Markdown");
    } catch (e) {
      toast("导出失败");
    }
  };

  // 空状态
  $("#btn-first").onclick = () => {
    const c = viewportCenter();
    newCardAt(c.x - CARD_W / 2, c.y - 60);
  };
  $("#btn-demo").onclick = async () => {
    try {
      await api.demo(S.canvas.id);
      const data = await api.canvas(S.canvas.id);
      data.cards.forEach((c) => (S.cards[c.id] = c));
      S.edges = data.edges;
      els.empty.classList.remove("show");
      renderCards();
      fit();
    } catch (e) {
      toast("载入示例失败");
    }
  };

  // 键盘
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("resize", () => {
    if (!S.sel) fit();
  });
}

function onKeydown(e) {
  if (isXhsOpen()) return;
  const mod = e.metaKey || e.ctrlKey;

  if (e.key === "Escape") {
    if (els.palette.classList.contains("open")) return closePalette();
    if (menuEl) return closeCardMenu();
    if (link) {
      link = null;
      drawEdges();
      return;
    }
    if (els.panel.classList.contains("open")) return closePanel();
    return;
  }

  if (mod && e.key.toLowerCase() === "k") {
    e.preventDefault();
    return openPalette();
  }

  if (isEditing()) return;

  if (e.key === "n" || e.key === "N") {
    e.preventDefault();
    const c = viewportCenter();
    newCardAt(c.x - CARD_W / 2, c.y - 60);
    return;
  }

  if ((e.key === "Delete" || e.key === "Backspace") && S.sel) {
    e.preventDefault();
    removeCard(S.sel);
  }
}

/* ---------------------------------------------------------- 搜索面板 */
let paletteItems = [];
let paletteIdx = 0;

function openPalette() {
  els.palette.classList.add("open");
  els.palette.setAttribute("aria-hidden", "false");
  els.paletteInput.value = "";
  paletteItems = Object.values(S.cards)
    .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))
    .slice(0, 12)
    .map((c) => ({ id: c.id, title: c.title || "未命名想法", hit: (c.preview?.[0]?.content || "").slice(0, 90) }));
  paletteIdx = 0;
  renderPalette();
  setTimeout(() => els.paletteInput.focus(), 30);
}

function closePalette() {
  els.palette.classList.remove("open");
  els.palette.setAttribute("aria-hidden", "true");
}

async function runSearch(q) {
  if (!q) {
    paletteItems = Object.values(S.cards).slice(0, 12).map((c) => ({
      id: c.id, title: c.title || "未命名想法", hit: "",
    }));
  } else {
    try {
      const { results } = await api.search(S.canvas.id, q);
      paletteItems = results.map((r) => ({
        id: r.id, title: r.title || "未命名想法", hit: r.hit || "",
      }));
    } catch (_) {
      paletteItems = [];
    }
  }
  paletteIdx = 0;
  renderPalette();
}

function renderPalette() {
  if (!paletteItems.length) {
    els.paletteResults.innerHTML = `<div class="p-empty">没有找到相关卡片</div>`;
    return;
  }
  els.paletteResults.innerHTML = paletteItems
    .map((it, i) => `<div class="p-item ${i === paletteIdx ? "active" : ""}" data-i="${i}">
        <div class="t">${esc(it.title)}</div>
        ${it.hit ? `<div class="h">${esc(it.hit)}</div>` : ""}
      </div>`)
    .join("");
  els.paletteResults.querySelectorAll(".p-item").forEach((el) => {
    el.onclick = () => gotoPaletteItem(+el.dataset.i);
  });
}

function onPaletteKey(e) {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    paletteIdx = Math.min(paletteIdx + 1, paletteItems.length - 1);
    renderPalette();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    paletteIdx = Math.max(paletteIdx - 1, 0);
    renderPalette();
  } else if (e.key === "Enter") {
    e.preventDefault();
    gotoPaletteItem(paletteIdx);
  } else if (e.key === "Escape") {
    closePalette();
  }
}

function gotoPaletteItem(i) {
  const it = paletteItems[i];
  if (!it) return;
  closePalette();
  focusCard(it.id);
}

/* ---------------------------------------------------------- go */
initXhs();
boot();
