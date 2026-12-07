#!/usr/bin/env node
/**
 * 部署链路校验（本地预演）。
 *
 * 覆盖 SOP P2 的验收节点：
 * 构建产物 → 启动 → /api/health → 静态页面 → 卡片 → SSE 对话 →
 * 搜索 / 导出 / 连线 → 小红书预览与导出。
 *
 * 用法：npm run verify
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8791;
const BASE = `http://127.0.0.1:${PORT}`;
const results = [];

function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  console.log(`${mark}  ${name}${detail ? `  — ${detail}` : ""}`);
}

function assert(name, ok, detail = "") {
  record(name, Boolean(ok), detail);
  return Boolean(ok);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function request(pathname, options = {}) {
  const response = await fetch(`${BASE}${pathname}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(options.timeout || 15000),
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 非 JSON（静态页 / zip / SSE） */
  }
  return { response, text, json };
}

async function waitHealth(timeoutMs = 25000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return true;
    } catch {
      /* 还没起来 */
    }
    await sleep(300);
  }
  return false;
}

function checkArtifacts() {
  const required = [
    "server.js",
    "package.json",
    "build.sh",
    "run.sh",
    "deploy.execution.json",
    "web/index.html",
    "web/styles.css",
    "lib/xhs/plan.js",
  ];
  assert(
    "交付文件齐备",
    required.every((file) => fs.existsSync(path.join(ROOT, file))),
    required.filter((file) => !fs.existsSync(path.join(ROOT, file))).join("、") || "全部存在"
  );

  let config = null;
  try {
    config = JSON.parse(fs.readFileSync(path.join(ROOT, "deploy.execution.json"), "utf8"));
  } catch (err) {
    assert("deploy.execution.json 可解析", false, err.message);
    return;
  }
  assert("部署配置 schema 正确", config.schema_version === 1);
  assert(
    "构建契约：nodejs20 + build.sh + dist",
    config.build?.runtime_key === "nodejs20" &&
      config.build?.build_script === "build.sh" &&
      config.build?.output_dir === "dist",
    JSON.stringify(config.build)
  );
  assert(
    "运行契约：run.sh + 端口 8000",
    config.runtime?.runtime_key === "nodejs20" &&
      config.runtime?.start_script === "run.sh" &&
      config.runtime?.port === 8000,
    JSON.stringify(config.runtime)
  );

  const serverSource = fs.readFileSync(path.join(ROOT, "server.js"), "utf8");
  assert("服务监听 0.0.0.0 并读取 PORT", serverSource.includes('"0.0.0.0"') && serverSource.includes("process.env.PORT"));
  const runSource = fs.readFileSync(path.join(ROOT, "run.sh"), "utf8");
  assert("run.sh 为 POSIX sh", runSource.startsWith("#!/bin/sh") && !/\bbash\b/.test(runSource));
}

async function checkApi() {
  const health = await request("/api/health");
  assert(
    "GET /api/health 正常",
    health.response.ok && health.json?.ok === true,
    `${health.response.status} · ${health.json?.node || "-"} · ${health.json?.provider?.mock ? "模拟模型" : health.json?.provider?.model}`
  );
  assert("健康检查声明 nodejs20", health.json?.runtime === "nodejs20");
  assert("数据目录可写", health.json?.store?.writable === true, health.json?.store?.data_dir);

  const home = await request("/");
  assert("首页可访问", home.response.ok && home.text.includes("思维画布"));
  assert(
    "静态资源禁用缓存",
    (home.response.headers.get("cache-control") || "").includes("no-store"),
    home.response.headers.get("cache-control") || "缺失"
  );

  const boot = await request("/api/bootstrap");
  const canvas = boot.json?.canvas;
  assert("GET /api/bootstrap 返回画布", boot.response.ok && canvas?.id, canvas?.title);

  const created = await request("/api/cards", {
    method: "POST",
    body: JSON.stringify({ canvas_id: canvas.id, x: 120, y: 80, title: "部署校验卡片" }),
  });
  const card = created.json;
  assert("POST /api/cards 创建卡片", created.response.ok && card?.id, card?.id);

  const sseResponse = await fetch(`${BASE}/api/cards/${card.id}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "部署校验：这条消息用于验证流式回复与落库" }),
    signal: AbortSignal.timeout(30000),
  });
  const sse = await sseResponse.text();
  assert(
    "SSE 流式对话完整",
    sseResponse.ok &&
      sse.includes('"type":"start"') &&
      sse.includes('"type":"delta"') &&
      sse.includes('"type":"done"'),
    `${sse.length} bytes`
  );

  const thread = await request(`/api/cards/${card.id}/thread`);
  assert(
    "对话落库（user + assistant）",
    thread.json?.messages?.length === 2 &&
      thread.json.messages.some((m) => m.role === "assistant" && m.content.length > 10),
    `${thread.json?.messages?.length || 0} 条`
  );

  const child = await request("/api/cards", {
    method: "POST",
    body: JSON.stringify({
      canvas_id: canvas.id,
      x: 420,
      y: 80,
      parent_id: card.id,
      title: "部署校验分支",
      origin_quote: "这句话用来长出新分支",
    }),
  });
  assert("创建分支卡片并自动连血缘", child.response.ok && child.json?.parent_id === card.id);

  const edge = await request("/api/edges", {
    method: "POST",
    body: JSON.stringify({
      canvas_id: canvas.id,
      from_card: card.id,
      to_card: child.json.id,
      type: "ref",
    }),
  });
  assert("跨分支引用连线", edge.response.ok && edge.json?.id);

  const search = await request(`/api/search?canvas_id=${canvas.id}&q=${encodeURIComponent("部署校验")}`);
  assert("全文搜索命中卡片", search.response.ok && (search.json?.results || []).length >= 1, `${search.json?.results?.length || 0} 条`);

  const exported = await request(`/api/canvas/${canvas.id}/export`);
  assert("导出 Markdown", exported.response.ok && exported.text.startsWith("#"), `${exported.text.length} 字符`);

  const xhsStatus = await request("/api/xhs/status");
  assert(
    "小红书工作台状态",
    xhsStatus.response.ok && Array.isArray(xhsStatus.json?.features),
    `Chrome ${xhsStatus.json?.chrome ? "可用" : "不可用"} · 截图 ${Object.values(xhsStatus.json?.shots || {}).filter((s) => s.ready).length}/3`
  );

  const preview = await request("/api/xhs/preview", {
    method: "POST",
    body: JSON.stringify({ entry: BASE }),
    timeout: 30000,
  });
  const validation = preview.json?.validation;
  assert(
    "小红书预览生成 4 图",
    preview.response.ok && preview.json?.pages?.length === 4,
    `${preview.json?.pages?.length || 0} 页`
  );
  assert(
    "SOP 结构校验通过",
    validation?.ok === true,
    validation ? `${validation.passed}/${validation.total} · ${validation.errors?.join("；") || "无阻断项"}` : "无返回"
  );

  const xhsExport = await fetch(`${BASE}/api/xhs/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entry: BASE, render: false }),
    signal: AbortSignal.timeout(30000),
  });
  const zip = Buffer.from(await xhsExport.arrayBuffer());
  assert(
    "小红书导出 ZIP",
    xhsExport.ok && zip.subarray(0, 2).toString() === "PK",
    `${xhsExport.status} · ${(zip.length / 1024).toFixed(0)}KB`
  );
}

async function main() {
  console.log("\n== 1. 构建与部署契约 ==");
  checkArtifacts();

  console.log("\n== 2. 构建 ==");
  const build = spawnSync("sh", ["build.sh"], { cwd: ROOT, encoding: "utf8" });
  assert("build.sh 执行成功", build.status === 0, (build.stderr || build.stdout).trim().split("\n").slice(-1)[0]);
  const startScript = path.join(ROOT, "dist", "run.sh");
  assert("dist 产物可运行", fs.existsSync(startScript) && fs.existsSync(path.join(ROOT, "dist", "web", "index.html")));

  console.log("\n== 3. 启动与接口冒烟 ==");
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-canvas-verify-"));
  const env = {
    ...process.env,
    PORT: String(PORT),
    CANVAS_DATA_DIR: dataDir,
    LLM_API_KEY: "",
    OPENAI_API_KEY: "",
    NODE_ENV: "production",
  };
  const server = spawn("sh", [startScript], { cwd: path.join(ROOT, "dist"), env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  server.stdout.on("data", (chunk) => (logs += chunk.toString()));
  server.stderr.on("data", (chunk) => (logs += chunk.toString()));

  try {
    const ready = await waitHealth();
    assert("服务启动并通过健康检查", ready, ready ? `${BASE} · ${healthLine(logs)}` : logs.slice(-500));
    if (ready) await checkApi();
  } catch (err) {
    record("接口冒烟执行", false, err.message);
  } finally {
    server.kill("SIGTERM");
    await sleep(500);
    server.kill("SIGKILL");
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  const failed = results.filter((item) => !item.ok);
  console.log(`\n== 结果：${results.length - failed.length}/${results.length} 通过 ==`);
  if (failed.length) {
    console.log("失败项：");
    for (const item of failed) console.log(`- ${item.name} ${item.detail ? `：${item.detail}` : ""}`);
    process.exit(1);
  }
  console.log("部署链路校验通过，可以发布。\n");
}

function healthLine(logs) {
  return logs.split("\n").find((line) => line.includes("引擎就绪")) || "listening";
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
