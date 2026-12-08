const JSON_HEADERS = { "Content-Type": "application/json" };
const API_BASE = "/_svc/ai";

async function req(url, opts = {}) {
  const res = await fetch(API_BASE + url, opts);
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const j = await res.json();
      msg = j.detail || msg;
    } catch (_) {}
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  bootstrap: () => req("/api/bootstrap"),
  canvas: (id) => req(`/api/canvas/${id}`),

  renameCanvas: (id, title) =>
    req(`/api/canvas/${id}`, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ title }) }),

  createCard: (data) =>
    req("/api/cards", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  patchCard: (id, data) =>
    req(`/api/cards/${id}`, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  deleteCard: (id) => req(`/api/cards/${id}`, { method: "DELETE" }),

  thread: (id) => req(`/api/cards/${id}/thread`),

  createEdge: (data) =>
    req("/api/edges", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  deleteEdge: (id) => req(`/api/edges/${id}`, { method: "DELETE" }),

  search: (canvasId, q) =>
    req(`/api/search?canvas_id=${encodeURIComponent(canvasId)}&q=${encodeURIComponent(q)}`),

  demo: (canvasId) => req(`/api/canvas/${canvasId}/demo`, { method: "POST" }),

  xhsStatus: () => req("/api/xhs/status"),

  xhsPreview: (data) =>
    req("/api/xhs/preview", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  xhsValidate: (data) =>
    req("/api/xhs/validate", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(data) }),

  async xhsExport(data) {
    const res = await fetch(API_BASE + "/api/xhs/export", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      let message = "导出失败";
      let validation = null;
      try {
        const json = await res.json();
        message = json.detail || message;
        validation = json.validation || null;
      } catch (_) {}
      throw Object.assign(new Error(message), { validation });
    }
    return res.blob();
  },

  async exportText(canvasId) {
    const res = await fetch(`${API_BASE}/api/canvas/${canvasId}/export`);
    if (!res.ok) throw new Error("导出失败");
    return res.text();
  },

  /** 发送消息并消费 SSE 流 */
  async streamMessage(cardId, text, handlers = {}) {
    const res = await fetch(`${API_BASE}/api/cards/${cardId}/messages`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ text }),
    });
    if (!res.ok || !res.body) {
      let msg = `${res.status}`;
      try {
        const j = await res.json();
        msg = j.detail || msg;
      } catch (_) {}
      throw new Error(msg);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let idx;
      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        const raw = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const line = raw.split("\n").find((l) => l.startsWith("data:"));
        if (!line) continue;
        let obj;
        try {
          obj = JSON.parse(line.slice(5).trim());
        } catch (_) {
          continue;
        }
        if (handlers[obj.type]) handlers[obj.type](obj);
      }
    }
  },
};
