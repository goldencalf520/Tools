const $ = (id) => document.getElementById(id);

const state = {
  jobId: null,
  logCursor: 0,
  lastStatus: null,
  autoScroll: true,
  streamController: null,
  streamToken: 0,
  connected: false,
  warned: false,
  filesKey: "",
  unseen: 0,
};

const STATUS_TEXT = {
  queued: "排队中",
  running: "进行中",
  succeeded: "已完成",
  failed: "失败",
  cancelled: "已取消",
};

const API_BASE = '/_svc/weread';

async function api(path, options = {}) {
  const response = await fetch(API_BASE + path, options);
  let data;
  try {
    data = await response.json();
  } catch (e) {
    data = { detail: "服务返回了无法解析的响应" };
  }
  if (!response.ok) {
    throw new Error(data.detail || `请求失败 (${response.status})`);
  }
  return data;
}

function showError(message) {
  let box = $("formError");
  if (!box) {
    box = document.createElement("div");
    box.id = "formError";
    box.className = "notice";
    box.style.background = "#fef2f2";
    box.style.borderColor = "#fecaca";
    box.style.color = "#991b1b";
    $("jobForm").insertBefore(box, $("submitBtn").closest(".actions"));
  }
  box.textContent = "⚠️ " + message;
  box.classList.remove("hidden");
}

function clearError() {
  const box = $("formError");
  if (box) box.classList.add("hidden");
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(2) + " MB";
}

function appendLog(line) {
  const consoleEl = $("console");
  if (consoleEl.dataset.placeholder === "1") {
    consoleEl.innerHTML = "";
    consoleEl.dataset.placeholder = "";
  }
  const div = document.createElement("div");
  div.className = "log-line log-" + (line.level || "info");
  const time = document.createElement("span");
  time.className = "log-time";
  time.textContent = "[" + (line.time || "--:--:--") + "]";
  div.appendChild(time);
  div.appendChild(document.createTextNode(line.text || ""));
  consoleEl.appendChild(div);
  if (state.autoScroll) {
    consoleEl.scrollTop = consoleEl.scrollHeight;
  } else {
    state.unseen += 1;
    updateBackLatest();
  }
}

function updateBackLatest() {
  const btn = $("backToLatest");
  if (!btn) return;
  if (state.unseen > 0 && !state.autoScroll) {
    btn.textContent = `↓ 回到最新 (${state.unseen} 条)`;
    btn.classList.remove("hidden");
  } else {
    btn.classList.add("hidden");
  }
}

function friendlyError(message) {
  return String(message || "").replace(/^(AuthError|CookieError|CancelledError|Error):\s*/, "");
}

function resetFiles(text) {
  const list = $("fileList");
  list.innerHTML = "";
  const p = document.createElement("p");
  p.className = "empty";
  p.textContent = text || "任务完成后，文件会出现在这里。";
  list.appendChild(p);
  $("zipBtn").classList.add("hidden");
  state.filesKey = "";
}

function renderFiles(job) {
  const files = job.files || [];
  const key = [
    job.status,
    job.partial ? 1 : 0,
    friendlyError(job.error),
    files.map((f) => `${f.name}:${f.size}`).join(","),
  ].join("|");
  if (key === state.filesKey) return;
  state.filesKey = key;

  const list = $("fileList");
  list.innerHTML = "";
  if (files.length) {
    if (job.status === "failed" || job.status === "cancelled") {
      const note = document.createElement("p");
      note.className = "file-note";
      const reason = friendlyError(job.error) || (job.status === "cancelled" ? "任务已取消" : "任务中断");
      note.textContent = `${job.status === "cancelled" ? "任务已取消" : "任务中断"}：${reason}。已导出中断前抓取的内容，可直接下载；需要全书请重新提交。`;
      list.appendChild(note);
    }
    files.forEach((file) => {
      const row = document.createElement("div");
      row.className = "file-item";
      const icon = document.createElement("span");
      icon.className = "file-icon";
      icon.textContent = file.name.endsWith(".pdf") ? "📕" : file.name.endsWith(".epub") ? "📘" : "📄";
      const name = document.createElement("span");
      name.className = "file-name";
      name.textContent = file.name;
      const size = document.createElement("span");
      size.className = "file-size";
      size.textContent = formatSize(file.size);
      const link = document.createElement("a");
      link.className = "btn btn-ghost";
      link.href = file.url;
      link.textContent = "下载";
      row.append(icon, name, size, link);
      list.appendChild(row);
    });
    $("zipBtn").classList.remove("hidden");
    $("zipBtn").href = `${API_BASE}/api/jobs/${job.id}/download/all`;
    return;
  }

  $("zipBtn").classList.add("hidden");
  const p = document.createElement("p");
  p.className = "empty";
  if (job.status === "failed" || job.status === "cancelled") {
    p.textContent = friendlyError(job.error) || (job.status === "cancelled" ? "任务已取消。" : "任务失败，请查看上方日志。");
  } else if (job.status === "queued") {
    p.textContent = "任务排队中，完成后文件会出现在这里。";
  } else {
    p.textContent = "任务抓取中，完成后文件会出现在这里。";
  }
  list.appendChild(p);
}

function renderJob(job) {
  const pill = $("statusPill");
  pill.textContent = job.cancelling ? "取消中" : STATUS_TEXT[job.status] || job.status;
  pill.className = "pill pill-" + job.status;

  const cancelBtn = $("cancelBtn");
  const cancellable = ["queued", "running"].includes(job.status);
  cancelBtn.classList.toggle("hidden", !cancellable);
  if (cancellable) {
    cancelBtn.disabled = Boolean(job.cancelling);
    cancelBtn.textContent = job.cancelling ? "正在取消…" : "取消任务";
  }

  $("progressFill").style.width = (job.progress || 0) + "%";
  $("progressText").textContent = (job.progress || 0) + "%";
  $("metaBook").textContent = job.book_id || "—";
  $("metaTitle").textContent = job.title || "—";
  $("metaCookie").textContent = job.cookies_info || "—";
  $("metaStage").textContent = job.stage || "—";
  $("metaId").textContent = job.id || "—";

  renderFiles(job);

  if (job.status !== state.lastStatus) {
    state.lastStatus = job.status;
    if (["queued", "running"].includes(job.status)) {
      $("submitBtn").disabled = true;
      $("submitBtn").textContent = "导出中…";
    } else if (["succeeded", "failed", "cancelled"].includes(job.status)) {
      $("submitBtn").disabled = false;
      $("submitBtn").textContent = "开始导出";
      loadHistory();
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function systemLog(text, level) {
  appendLog({ time: new Date().toTimeString().slice(0, 8), level: level || "info", text });
}

function setIdleButton() {
  $("submitBtn").disabled = false;
  $("submitBtn").textContent = "开始导出";
}

function handleStreamEvent(payloadEvent) {
  if (typeof payloadEvent.after === "number") state.logCursor = payloadEvent.after;
  (payloadEvent.logs || []).forEach(appendLog);
  if (payloadEvent.job) renderJob(payloadEvent.job);
}

function warnDisconnected(message) {
  if (state.warned) return;
  state.warned = true;
  systemLog(message, "error");
}

// 连接任务进度流；断网/断流后按日志游标自动重连，完成后不再重试
async function connectStream() {
  if (!state.jobId) return;
  const token = ++state.streamToken;
  if (state.streamController) state.streamController.abort();
  const controller = new AbortController();
  state.streamController = controller;
  let backoff = 1000;

  while (!controller.signal.aborted && token === state.streamToken) {
    let watchdog = null;
    let terminal = false;
    try {
      const res = await fetch(`${API_BASE}/api/jobs/${encodeURIComponent(state.jobId)}/stream?after=${state.logCursor}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (res.status === 404) {
        systemLog("当前实例找不到该任务（可能已随实例回收），无法继续同步，请重新提交导出。", "error");
        setIdleButton();
        break;
      }
      if (!res.ok) throw new Error(`同步连接失败（HTTP ${res.status}）`);
      if (state.connected) systemLog("🔄 已重新连接，继续同步进度…", "info");
      state.connected = true;
      state.warned = false;
      backoff = 1000;

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const arm = () => {
        if (watchdog) clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          try { reader.cancel(); } catch (e) { /* ignore */ }
        }, 30000);
      };
      arm();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        arm();
        buffer += decoder.decode(value, { stream: true });
        let index = buffer.indexOf("\n\n");
        while (index >= 0) {
          const chunk = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          const dataLine = chunk.split("\n").find((line) => line.startsWith("data: "));
          if (dataLine) {
            let payloadEvent = null;
            try { payloadEvent = JSON.parse(dataLine.slice(6)); } catch (e) { payloadEvent = null; }
            if (payloadEvent) {
              handleStreamEvent(payloadEvent);
              if (payloadEvent.job && ["succeeded", "failed", "cancelled"].includes(payloadEvent.job.status)) {
                terminal = true;
              }
            }
          }
          index = buffer.indexOf("\n\n");
        }
      }
      if (watchdog) clearTimeout(watchdog);
      if (terminal) break;
      warnDisconnected("⚠️ 进度连接已断开，正在自动重连…");
    } catch (e) {
      if (controller.signal.aborted || e.name === "AbortError") break;
      warnDisconnected(`⚠️ 进度连接中断（${e.message}），正在自动重连…`);
    } finally {
      if (watchdog) clearTimeout(watchdog);
    }
    if (controller.signal.aborted || token !== state.streamToken) break;
    await sleep(backoff);
    backoff = Math.min(backoff + 1000, 5000);
  }
  if (state.streamController === controller) state.streamController = null;
}

function resetConsole(message) {
  const el = $("console");
  el.innerHTML = "";
  el.dataset.placeholder = "1";
  state.autoScroll = true;
  state.unseen = 0;
  updateBackLatest();
  appendLog({ time: "--:--:--", level: "info", text: message });
}

async function submitJob(event) {
  event.preventDefault();
  clearError();
  const formats = Array.from(document.querySelectorAll('input[name="format"]:checked')).map((el) => el.value);
  if (!formats.length) {
    showError("请至少选择一种导出格式");
    return;
  }
  const payload = {
    book_input: $("bookInput").value.trim(),
    cookie: $("cookieInput").value.trim(),
    formats,
    force: $("forceInput").checked,
    password: $("passwordInput").value.trim(),
  };
  $("submitBtn").disabled = true;
  $("submitBtn").textContent = "提交中…";
  state.streamToken += 1;
  if (state.streamController) {
    state.streamController.abort();
    state.streamController = null;
  }
  try {
    const job = await api("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    state.jobId = job.id;
    state.logCursor = 0;
    state.lastStatus = null;
    state.connected = false;
    state.warned = false;
    state.filesKey = "";
    resetConsole("任务已创建，正在连接执行流…");
    resetFiles("任务抓取中，完成后文件会出现在这里。");
    renderJob(job);
    loadHistory();
    connectStream();
  } catch (e) {
    showError(e.message);
    setIdleButton();
  }
}

async function loadHistory() {
  try {
    const data = await api("/api/jobs");
    const list = $("historyList");
    list.innerHTML = "";
    if (!data.jobs.length) {
      const p = document.createElement("p");
      p.className = "history-empty";
      p.textContent = "暂无任务记录。";
      list.appendChild(p);
      return;
    }
    data.jobs.forEach((job) => {
      const row = document.createElement("div");
      row.className = "history-row";
      const id = document.createElement("span");
      id.className = "hid";
      id.textContent = job.id;
      const book = document.createElement("span");
      book.className = "hbook";
      book.textContent = job.title || job.book_input;
      book.title = job.book_input;
      const pill = document.createElement("span");
      pill.className = "pill pill-" + job.status;
      pill.textContent = STATUS_TEXT[job.status] || job.status;
      const open = document.createElement("button");
      open.className = "btn btn-mini";
      open.textContent = "查看";
      open.addEventListener("click", () => viewJob(job.id));
      row.append(id, book, pill, open);
      list.appendChild(row);
    });
  } catch (e) {
    console.warn(e);
  }
}

function viewJob(id) {
  state.jobId = id;
  state.logCursor = 0;
  state.lastStatus = null;
  state.connected = false;
  state.warned = false;
  state.filesKey = "";
  resetConsole(`已载入任务 ${id}，正在同步进度…`);
  resetFiles("正在同步任务状态…");
  setIdleButton();
  connectStream();
}

async function loadConfig() {
  try {
    const config = await api("/api/config");
    if (config.needs_password) $("passwordField").classList.remove("hidden");
    if (config.hosted) {
      $("modeBadge").textContent = "在线运行";
    }
    $("version").textContent = "v" + config.version;
  } catch (e) {
    console.warn(e);
  }
}

$("jobForm").addEventListener("submit", submitJob);
$("clearLogBtn").addEventListener("click", () => {
  $("console").innerHTML = "";
  state.autoScroll = true;
  state.unseen = 0;
  updateBackLatest();
});
$("console").addEventListener("scroll", () => {
  const el = $("console");
  state.autoScroll = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  if (state.autoScroll) {
    state.unseen = 0;
    updateBackLatest();
  }
});
$("backToLatest").addEventListener("click", () => {
  const el = $("console");
  state.autoScroll = true;
  state.unseen = 0;
  updateBackLatest();
  el.scrollTop = el.scrollHeight;
});
$("checkCookieBtn").addEventListener("click", async () => {
  const cookie = $("cookieInput").value.trim();
  const result = $("cookieCheck");
  if (!cookie) {
    result.className = "cookie-check bad";
    result.textContent = "✗ 请先粘贴 Cookie";
    return;
  }
  const btn = $("checkCookieBtn");
  btn.disabled = true;
  result.className = "cookie-check";
  result.textContent = "检查中…";
  try {
    const data = await api("/api/check-cookie", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cookie, password: $("passwordInput").value.trim() }),
    });
    result.className = "cookie-check ok";
    result.textContent = `✓ 已识别 ${data.count} 项：${data.summary}（登录状态在任务开始时校验）`;
  } catch (e) {
    result.className = "cookie-check bad";
    result.textContent = "✗ " + e.message;
  } finally {
    btn.disabled = false;
  }
});
$("refreshHistory").addEventListener("click", loadHistory);
$("cancelBtn").addEventListener("click", async () => {
  if (!state.jobId) return;
  if (!window.confirm("确定取消当前任务吗？已抓取的章节会尽量导出。")) return;
  $("cancelBtn").disabled = true;
  $("cancelBtn").textContent = "正在取消…";
  try {
    await api(`/api/jobs/${encodeURIComponent(state.jobId)}/cancel`, { method: "POST" });
    systemLog("已请求取消任务，将在当前页面处理完后停止…", "info");
  } catch (e) {
    systemLog("取消失败：" + e.message, "error");
    $("cancelBtn").disabled = false;
    $("cancelBtn").textContent = "取消任务";
  }
});

loadConfig();
loadHistory();
