/** 小红书内容工厂 API。 */
import { buildPlan } from "./plan.js";
import { renderPages, shotStatus } from "./render.js";
import { validatePlan } from "./validate.js";
import { buildCopyMarkdown, buildBundle } from "./export.js";
import { collectFeatures, DEFAULT_FEATURE_IDS } from "./features.js";
import { findChrome } from "./capture.js";
import * as llm from "../llm.js";

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

function readJson(req, limit = 512 * 1024) {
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

function parseOptions(source) {
  const featureRaw = source.features;
  const features = Array.isArray(featureRaw)
    ? featureRaw
    : String(featureRaw || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
  return {
    entry: String(source.entry || "").trim(),
    variant: Number(source.variant) || 0,
    features: features.length ? features : DEFAULT_FEATURE_IDS,
    provider: llm.providerInfo(),
  };
}

export async function handleXhs(req, res, url) {
  if (!url.pathname.startsWith("/api/xhs/")) return false;
  const action = url.pathname.slice("/api/xhs/".length).replace(/\/+$/, "");

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    res.end();
    return true;
  }

  if (req.method === "GET" && (action === "status" || action === "")) {
    const query = Object.fromEntries(url.searchParams.entries());
    const plan = buildPlan(parseOptions(query));
    json(res, 200, {
      ok: true,
      chrome: Boolean(findChrome()),
      shots: shotStatus(),
      features: collectFeatures(),
      defaults: {
        entry: plan.meta.entry,
        variant: 0,
        features: DEFAULT_FEATURE_IDS,
      },
      provider: llm.providerInfo(),
    });
    return true;
  }

  if (req.method === "GET" && action === "plan") {
    const query = Object.fromEntries(url.searchParams.entries());
    json(res, 200, { ok: true, plan: buildPlan(parseOptions(query)) });
    return true;
  }

  if (req.method !== "POST") {
    json(res, 405, { detail: "仅支持 GET / POST" });
    return true;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (err) {
    json(res, err.status || 400, { detail: err.message });
    return true;
  }

  const options = parseOptions(body);

  if (action === "preview") {
    const plan = buildPlan(options);
    const pages = renderPages(plan);
    const validation = validatePlan(plan, { pages });
    json(res, 200, {
      ok: true,
      plan,
      pages: pages.map((page) => ({
        key: page.key,
        file: page.file,
        label: page.label,
        page: page.page,
        html: page.html,
      })),
      copy: buildCopyMarkdown(plan, validation),
      validation,
      chrome: Boolean(findChrome()),
    });
    return true;
  }

  if (action === "validate") {
    const plan = buildPlan(options);
    const pages = renderPages(plan);
    const validation = validatePlan(plan, { pages });
    json(res, 200, { ok: true, validation, plan: { title: plan.title, entry: plan.meta.entry } });
    return true;
  }

  if (action === "export") {
    try {
      const bundle = await buildBundle({ ...options, render: body.render !== false });
      if (!bundle.validation.ok || !bundle.zip) {
        json(res, 422, {
          detail: "SOP 校验未通过，已阻止导出",
          validation: bundle.validation,
        });
        return true;
      }
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Length": bundle.zip.length,
        "Content-Disposition": `attachment; filename="ai-canvas-xhs.zip"; filename*=UTF-8''${encodeURIComponent(
          bundle.filename
        )}`,
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
      });
      res.end(bundle.zip);
    } catch (err) {
      console.error("[ai-canvas] xhs export:", err);
      json(res, 500, { detail: "导出失败，请稍后重试" });
    }
    return true;
  }

  json(res, 404, { detail: "小红书接口不存在" });
  return true;
}
