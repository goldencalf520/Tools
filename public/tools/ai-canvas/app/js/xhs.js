import { api } from "./api.js";

/* ============================================================
   小红书内容工作台
   功能点实测 → 生成 4 图 + 文案 → SOP 校验 → 一键导出
   ============================================================ */

const $ = (s) => document.querySelector(s);

const X = {
  open: false,
  loaded: false,
  busy: false,
  status: null,
  plan: null,
  pages: [],
  validation: null,
  tab: 0,
  variant: 0,
  selected: new Set(),
  entry: location.origin,
};

let toastTimer;
function flash(msg) {
  const el = $("#xhs-status");
  if (el) el.textContent = msg;
}

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function open() {
  X.open = true;
  $("#xhs").classList.add("open");
  $("#xhs").setAttribute("aria-hidden", "false");
  if (!X.loaded) {
    X.loaded = true;
    refreshStatus()
      .then(generate)
      .catch((err) => flash("加载失败：" + err.message));
  }
}

function close() {
  X.open = false;
  $("#xhs").classList.remove("open");
  $("#xhs").setAttribute("aria-hidden", "true");
}

async function refreshStatus() {
  const status = await api.xhsStatus();
  X.status = status;
  if (!X.selected.size) {
    const defaults = new Set(status.defaults?.features || []);
    status.features.forEach((feature) => {
      if (feature.verified && defaults.has(feature.id)) X.selected.add(feature.id);
    });
  }
  if (!$("#xhs-entry").value) {
    $("#xhs-entry").value = location.origin;
  }
  renderFeatures();
  renderShotStatus();
}

function renderShotStatus() {
  const shots = X.status?.shots || {};
  const ready = Object.values(shots).filter((s) => s.ready).length;
  const chrome = X.status?.chrome;
  $("#xhs-status").textContent = `截图 ${ready}/3 · ${chrome ? "Chrome 可用" : "无 Chrome 仅出 HTML"}`;
}

function renderFeatures() {
  const box = $("#xhs-features");
  box.innerHTML = "";
  const features = X.status?.features || [];
  for (const feature of features) {
    const row = el("label", `xhs-feature${feature.verified ? "" : " off"}`);
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = X.selected.has(feature.id);
    input.disabled = !feature.verified;
    input.addEventListener("change", () => {
      if (input.checked) X.selected.add(feature.id);
      else X.selected.delete(feature.id);
      updateFeatureCount();
      markDirty();
    });
    const text = el("div", "xhs-feature-text");
    text.appendChild(el("b", "", feature.label));
    text.appendChild(el("span", "", feature.verified ? feature.evidence : "实测未通过，已排除"));
    row.appendChild(input);
    row.appendChild(el("i", "xhs-tick"));
    row.appendChild(text);
    box.appendChild(row);
  }
  updateFeatureCount();
}

function updateFeatureCount() {
  const total = X.status?.features?.filter((f) => f.verified).length || 0;
  $("#xhs-count").textContent = `${X.selected.size} / ${total} 已实测`;
}

function renderTitles() {
  const box = $("#xhs-titles");
  box.innerHTML = "";
  const options = X.plan?.title_options || [];
  options.forEach((option, index) => {
    const button = el("button", `xhs-seg-btn${index === X.variant ? " active" : ""}`, option.text);
    button.title = option.formula;
    button.onclick = () => {
      X.variant = index;
      renderTitles();
      generate();
    };
    box.appendChild(button);
  });
}

function renderTabs() {
  const box = $("#xhs-tabs");
  box.innerHTML = "";
  const labels = [...X.pages.map((page) => page.label), "发布文案"];
  labels.forEach((label, index) => {
    const button = el("button", `xhs-tab${index === X.tab ? " active" : ""}`, label);
    button.onclick = () => setTab(index);
    box.appendChild(button);
  });
}

function setTab(index) {
  X.tab = index;
  renderTabs();
  const copyMode = index >= X.pages.length;
  $("#xhs-copy").hidden = !copyMode;
  $("#xhs-iframe").style.visibility = copyMode ? "hidden" : "visible";
  if (copyMode) {
    const plan = X.plan;
    $("#xhs-copy").textContent = `${plan.body_text}\n\n${plan.tags.join(" ")}\n\n${plan.pinned}`;
    return;
  }
  const page = X.pages[index];
  if (!page) return;
  $("#xhs-iframe").srcdoc = page.html;
  fitFrame();
}

function fitFrame() {
  const view = $("#xhs-viewport");
  if (!view || X.tab >= X.pages.length) return;
  const rect = view.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const scale = Math.min((rect.width - 28) / 1080, (rect.height - 28) / 1440, 1);
  $("#xhs-iframe").style.transform = `translate(-50%,-50%) scale(${scale})`;
}

function renderValidation() {
  const validation = X.validation;
  if (!validation) return;
  const verdict = $("#xhs-verdict");
  verdict.className = `xhs-verdict ${validation.ok ? "ok" : "bad"}`;
  verdict.textContent = validation.ok
    ? `SOP 校验通过 · ${validation.passed}/${validation.total} 项`
    : `SOP 校验未通过 · ${validation.errors.length} 项阻断`;

  const box = $("#xhs-checks");
  box.innerHTML = "";
  const items = [];
  for (const error of validation.errors.slice(0, 4)) items.push({ text: error, bad: true });
  for (const warning of validation.warnings.slice(0, 3)) items.push({ text: warning, bad: false });
  if (!items.length) items.push({ text: "标题 / 正文 / 标签 / 配图 / 视觉规范全部通过", bad: false });
  for (const item of items) {
    box.appendChild(el("span", `xhs-check${item.bad ? " bad" : ""}`, item.text));
  }

  $("#xhs-export").disabled = !validation.ok || X.busy;
}

function markDirty() {
  $("#xhs-export").disabled = true;
  flash("参数已修改，点「生成内容」刷新");
}

async function generate() {
  if (X.busy) return;
  X.busy = true;
  const button = $("#xhs-generate");
  button.disabled = true;
  button.textContent = "生成中…";
  try {
    const data = await api.xhsPreview({
      entry: $("#xhs-entry").value.trim() || location.origin,
      variant: X.variant,
      features: [...X.selected],
    });
    X.plan = data.plan;
    X.pages = data.pages;
    X.validation = data.validation;
    X.status.chrome = data.chrome;
    renderTitles();
    renderTabs();
    setTab(Math.min(X.tab, X.pages.length - 1));
    renderValidation();
    flash(
      data.chrome
        ? `已生成 4 图 · 校验 ${data.validation.passed}/${data.validation.total}`
        : "已生成 HTML · 当前环境无 Chrome，导出 ZIP 将包含 HTML"
    );
  } catch (err) {
    toast("生成失败：" + err.message);
    flash("生成失败");
  } finally {
    X.busy = false;
    button.disabled = false;
    button.textContent = "生成内容";
  }
}

async function validate() {
  if (!X.plan) return generate();
  X.busy = true;
  try {
    const data = await api.xhsValidate({
      entry: $("#xhs-entry").value.trim() || location.origin,
      variant: X.variant,
      features: [...X.selected],
    });
    X.validation = data.validation;
    renderValidation();
    flash("校验完成");
  } catch (err) {
    toast("校验失败：" + err.message);
  } finally {
    X.busy = false;
  }
}

async function exportZip() {
  if (X.busy) return;
  X.busy = true;
  const button = $("#xhs-export");
  const original = button.textContent;
  button.disabled = true;
  button.textContent = "出图中…";
  flash("正在渲染 1080×1440 配图…");
  try {
    const blob = await api.xhsExport({
      entry: $("#xhs-entry").value.trim() || location.origin,
      variant: X.variant,
      features: [...X.selected],
      render: true,
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "思维画布-小红书素材.zip";
    a.click();
    URL.revokeObjectURL(url);
    flash("已导出：4 图 + 发布文案 + 校验报告");
    toast("导出完成");
  } catch (err) {
    if (err.validation) {
      X.validation = err.validation;
      renderValidation();
    }
    toast("导出失败：" + err.message);
    flash("导出失败，请查看校验项");
  } finally {
    X.busy = false;
    button.disabled = !X.validation?.ok;
    button.textContent = original;
  }
}

function bind() {
  $("#btn-xhs").onclick = open;
  $("#xhs-close").onclick = close;
  $("#xhs").addEventListener("pointerdown", (event) => {
    if (event.target === $("#xhs")) close();
  });
  $("#xhs-generate").onclick = generate;
  $("#xhs-validate").onclick = validate;
  $("#xhs-export").onclick = exportZip;
  $("#xhs-entry").addEventListener("keydown", (event) => {
    if (event.key === "Enter") generate();
  });
  $("#xhs-entry").addEventListener("input", markDirty);
  $("#xhs-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("#xhs-copy").textContent || "");
      toast("文案已复制");
    } catch {
      toast("复制失败，请手动选择");
    }
  });
  window.addEventListener("resize", () => {
    if (X.open) fitFrame();
  });
  window.addEventListener("keydown", (event) => {
    if (X.open && event.key === "Escape") {
      event.preventDefault();
      close();
    }
  });
}

export function initXhs() {
  bind();
}

export function isXhsOpen() {
  return X.open;
}
