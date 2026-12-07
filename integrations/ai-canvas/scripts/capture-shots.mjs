#!/usr/bin/env node
/**
 * 采集最终 UI 截图（1200×1134），供小红书 4 图使用。
 *
 * 用一个临时数据目录启动应用，依次拍：
 *   empty    → 空白画布（STEP 01）
 *   overview → 示例画布全景（封面 / STEP 03）
 *   thread   → 卡片对话面板（STEP 02）
 *
 * 用法：npm run shots
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { captureUrl, findChrome, pngSize } from "../lib/xhs/capture.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "xhs-assets", "shots");
const PORT = 8792;
const BASE = `http://127.0.0.1:${PORT}`;
const WIDTH = 1200;
const HEIGHT = 1134;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitHealth(timeout = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const response = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return true;
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  return false;
}

async function main() {
  if (!findChrome()) {
    console.error("未找到 Chrome。请安装 Chrome，或设置 CHROME_PATH 后重试。");
    process.exit(1);
  }
  fs.mkdirSync(OUT, { recursive: true });

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-canvas-shots-"));
  const env = {
    ...process.env,
    PORT: String(PORT),
    CANVAS_DATA_DIR: dataDir,
    LLM_API_KEY: "",
    OPENAI_API_KEY: "",
  };
  const server = spawn("node", ["server.js"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  server.stdout.on("data", (chunk) => (logs += chunk.toString()));
  server.stderr.on("data", (chunk) => (logs += chunk.toString()));

  try {
    const ready = await waitHealth();
    if (!ready) throw new Error(`服务未启动：${logs.slice(-500)}`);

    const shots = [
      { key: "empty", scene: "empty", budget: 5000 },
      { key: "overview", scene: "overview", budget: 7000 },
    ];

    // 先拍空状态，再种入示例数据拍全景和对话面板
    for (const shot of shots) {
      const outPath = path.join(OUT, `${shot.key}.png`);
      const url = `${BASE}/?scene=${shot.scene}&capture=1`;
      const image = await captureUrl(url, outPath, {
        width: WIDTH,
        height: HEIGHT,
        budget: shot.budget,
      });
      const size = pngSize(image.buffer);
      if (!size || size.width !== WIDTH || size.height !== HEIGHT) {
        throw new Error(`${shot.key} 尺寸异常：${size?.width}×${size?.height}`);
      }
      console.log(`OK  ${shot.key}.png  ${size.width}×${size.height}  ${(image.bytes / 1024).toFixed(0)}KB`);
      await sleep(300);
    }

    const boot = await fetch(`${BASE}/api/bootstrap`).then((r) => r.json());
    await fetch(`${BASE}/api/canvas/${boot.canvas.id}/demo`, { method: "POST" });
    await sleep(400);

    const threadPath = path.join(OUT, "thread.png");
    const thread = await captureUrl(`${BASE}/?scene=thread&capture=1`, threadPath, {
      width: WIDTH,
      height: HEIGHT,
      budget: 8000,
    });
    const threadSize = pngSize(thread.buffer);
    if (!threadSize || threadSize.width !== WIDTH || threadSize.height !== HEIGHT) {
      throw new Error(`thread 尺寸异常：${threadSize?.width}×${threadSize?.height}`);
    }
    console.log(
      `OK  thread.png  ${threadSize.width}×${threadSize.height}  ${(thread.bytes / 1024).toFixed(0)}KB`
    );

    console.log(`\n截图已写入 ${path.relative(ROOT, OUT)}/`);
  } finally {
    server.kill("SIGTERM");
    await sleep(400);
    server.kill("SIGKILL");
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("截图失败：", err.message);
  process.exit(1);
});
