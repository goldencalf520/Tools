/**
 * 无头 Chrome 截图 / 渲图工具（零依赖）。
 * 只在出图的那台机器上需要 Chrome；线上服务没有 Chrome 时自动降级。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const MAC_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
];

const LINUX_CANDIDATES = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/snap/bin/chromium",
];

export function findChrome() {
  const explicit = (process.env.CHROME_PATH || "").trim();
  if (explicit && fs.existsSync(explicit)) return explicit;
  const candidates =
    process.platform === "darwin"
      ? MAC_CANDIDATES
      : process.platform === "win32"
        ? [
            "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
            "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          ]
        : LINUX_CANDIDATES;
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

export function pngSize(buffer) {
  if (!buffer || buffer.length < 24) return null;
  const signature = buffer.subarray(0, 8).toString("hex");
  if (signature !== "89504e470d0a1a0a") return null;
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function runChrome(chrome, args, timeoutMs = 40000) {
  return new Promise((resolve, reject) => {
    const child = spawn(chrome, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Chrome 渲染超时"));
    }, timeoutMs);
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Chrome 退出码 ${code}：${stderr.split("\n").slice(-3).join(" ")}`));
    });
  });
}

async function shoot(args, outPath) {
  const chrome = findChrome();
  if (!chrome) throw new Error("未找到 Chrome，可通过 CHROME_PATH 指定");
  try {
    await runChrome(chrome, args);
  } catch (err) {
    // 新旧 headless 参数兼容：去掉 =new 再试一次
    const fallback = args.map((arg) => (arg === "--headless=new" ? "--headless" : arg));
    if (fallback.join(" ") !== args.join(" ")) await runChrome(chrome, fallback);
    else throw err;
  }
  if (!fs.existsSync(outPath)) throw new Error("Chrome 未生成截图文件");
  return fs.readFileSync(outPath);
}

function baseArgs({ width, height, budget, profile, outPath }) {
  return [
    "--headless=new",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--no-sandbox",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--force-device-scale-factor=1",
    "--run-all-compositor-stages-before-draw",
    `--window-size=${width},${height}`,
    `--virtual-time-budget=${budget}`,
    `--user-data-dir=${profile}`,
    `--screenshot=${outPath}`,
  ];
}

export async function captureUrl(url, outPath, { width = 1200, height = 1134, budget = 6000 } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ai-canvas-chrome-"));
  try {
    const args = baseArgs({ width, height, budget, profile, outPath });
    args.push(url);
    const buffer = await shoot(args, outPath);
    return { buffer, ...(pngSize(buffer) || { width: 0, height: 0 }), bytes: buffer.length };
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

export async function renderHtmlToPng(html, outPath, { width = 1080, height = 1440, budget = 2200 } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "ai-canvas-xhs-"));
  const htmlPath = path.join(work, "page.html");
  fs.writeFileSync(htmlPath, html);
  const profile = path.join(work, "profile");
  fs.mkdirSync(profile, { recursive: true });
  try {
    const args = baseArgs({ width, height, budget, profile, outPath });
    args.push(`file://${htmlPath}`);
    let buffer = await shoot(args, outPath);
    let size = pngSize(buffer);
    // 字体 / 图片还没绘制完时补一次更长的等待
    if (!size || size.width !== width || size.height !== height) {
      const retryArgs = baseArgs({ width, height, budget: Math.max(budget * 2, 4500), profile, outPath });
      retryArgs.push(`file://${htmlPath}`);
      buffer = await shoot(retryArgs, outPath);
      size = pngSize(buffer);
    }
    if (!size) throw new Error("截图不是合法 PNG");
    return { buffer, width: size.width, height: size.height, bytes: buffer.length };
  } finally {
    if (!process.env.KEEP_XHS_TEMP) fs.rmSync(work, { recursive: true, force: true });
  }
}

export async function renderPagesToPng(pages, outDir) {
  if (!findChrome()) {
    return { rendered: [], chrome: false, reason: "未找到 Chrome" };
  }
  fs.mkdirSync(outDir, { recursive: true });
  const rendered = [];
  for (const page of pages) {
    const outPath = path.join(outDir, page.file);
    const image = await renderHtmlToPng(page.html, outPath, { width: 1080, height: 1440 });
    rendered.push({
      key: page.key,
      file: page.file,
      width: image.width,
      height: image.height,
      bytes: image.bytes,
      buffer: image.buffer,
    });
  }
  return { rendered, chrome: true };
}
