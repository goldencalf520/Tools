#!/usr/bin/env node
/**
 * 生成小红书交付物：xhs-publish/（4 张 1080×1440 PNG + 文案 + 校验报告 + ZIP）
 *
 * 用法：
 *   node scripts/xhs-build.mjs --entry https://your-domain.com
 *   node scripts/xhs-build.mjs --entry ... --no-render
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildAndWrite } from "../lib/xhs/export.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { entry: process.env.PUBLIC_URL || "http://localhost:8000", out: "xhs-publish", render: true, variant: 0 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--entry") args.entry = argv[++i];
    else if (arg === "--out") args.out = argv[++i];
    else if (arg === "--variant") args.variant = Number(argv[++i]) || 0;
    else if (arg === "--no-render") args.render = false;
    else if (arg === "--help" || arg === "-h") args.help = true;
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("用法：node scripts/xhs-build.mjs --entry https://your-domain.com [--out xhs-publish] [--variant 0] [--no-render]");
    return;
  }

  const outDir = path.resolve(ROOT, args.out);
  if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true, force: true });

  const result = await buildAndWrite({
    outDir,
    entry: args.entry,
    variant: args.variant,
    render: args.render,
  });

  const { plan, validation, rendered } = result;
  console.log(`\n产品：${plan.meta.product}  入口：${plan.meta.entry}`);
  console.log(`标题：${plan.title}（${plan.title_chars} 字）`);
  console.log(`校验：${validation.ok ? "通过" : "未通过"} ${validation.passed}/${validation.total}`);
  if (validation.errors.length) {
    for (const error of validation.errors) console.log(`  ✗ ${error}`);
  }
  for (const warning of validation.warnings) console.log(`  ! ${warning}`);
  console.log(`出图：${rendered.length}/4 ${rendered.length === 4 ? "（1080×1440）" : "（未渲染 PNG）"}`);
  console.log(`输出：${path.relative(ROOT, outDir)}/  ${result.zipPath ? `+ ${path.relative(ROOT, result.zipPath)}` : ""}`);

  if (!validation.ok) process.exit(1);
  if (args.render && rendered.length !== 4) {
    console.error("PNG 未全部生成，请检查 Chrome / CHROME_PATH。");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("生成失败：", err.stack || err.message);
  process.exit(1);
});
