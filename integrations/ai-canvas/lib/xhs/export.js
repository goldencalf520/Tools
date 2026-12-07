/** 小红书交付物：发布文案、校验报告、PNG + ZIP 打包。 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { makeZip } from "../zip.js";
import { buildPlan, countChars } from "./plan.js";
import { renderPages } from "./render.js";
import { validatePlan } from "./validate.js";
import { findChrome, pngSize, renderPagesToPng } from "./capture.js";

const PREBUILT_DIR = fileURLToPath(new URL("../../xhs-assets/publish/", import.meta.url));

/** 线上没有 Chrome 时，复用发布包里的同款预渲染 PNG（入口与标题必须一致）。 */
function loadPrebuilt(plan, pages) {
  const manifestPath = path.join(PREBUILT_DIR, "manifest.json");
  if (!fs.existsSync(manifestPath)) return null;
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch {
    return null;
  }
  if (manifest.entry !== plan.meta.entry || manifest.title !== plan.title) return null;

  const rendered = [];
  for (const page of pages) {
    const item = (manifest.files || []).find((file) => file.key === page.key);
    if (!item) return null;
    const full = path.join(PREBUILT_DIR, item.file);
    if (!fs.existsSync(full)) return null;
    const buffer = fs.readFileSync(full);
    const size = pngSize(buffer);
    if (!size || size.width !== 1080 || size.height !== 1440) return null;
    rendered.push({
      key: page.key,
      file: item.file,
      width: size.width,
      height: size.height,
      bytes: buffer.length,
      buffer,
    });
  }
  return rendered.length === pages.length ? rendered : null;
}

function stamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

export function buildCopyMarkdown(plan, validation) {
  const images = plan.images
    .map((image, index) => {
      const name = image.kind === "cover" ? "封面" : `STEP ${image.step} ${image.section}`;
      return `${index + 1}. \`${image.file}\` —— ${name}`;
    })
    .join("\n");

  const checks = [
    "配图顺序与正文步骤一致（封面 → 新建 → 延伸 → 地图）",
    `入口域名在 3 处出现：封面底部、正文、置顶评论（${plan.meta.entry}）`,
    "无二维码、无个人手机号 / 微信号",
    "标题 ≤20 字，话题 ≤10 个",
    "手机端预览过一遍，正文分段在 3 行内",
    "已勾选「原创声明」，未使用未授权素材",
  ]
    .map((item) => `- [ ] ${item}`)
    .join("\n");

  return `# 小红书发布文案

> 产品：${plan.meta.product}（${plan.meta.product_en}）
> 入口：${plan.meta.entry}
> 生成时间：${plan.meta.generated_at}
> 校验结果：${validation.ok ? "通过" : "未通过"}（${validation.passed}/${validation.total}）

## 一、标题（${countChars(plan.title)} 字）

${plan.title}

备选标题：

${plan.title_options
  .filter((option) => option.text !== plan.title)
  .map((option) => `- ${option.text}（${option.formula}，${countChars(option.text)} 字）`)
  .join("\n")}

## 二、正文

${plan.body_text}

## 三、话题标签（${plan.tags.length} 个）

${plan.tags.join(" ")}

## 四、置顶评论

${plan.pinned.split("\n").join("\n\n")}

## 五、配图与发布顺序

${images}

封面标题：${plan.cover.titleLines.join(" / ")}
封面副标题：${plan.cover.subtitle}

## 六、发布前检查

${checks}
`;
}

export function buildReport(plan, validation, { chrome = false, rendered = [], prebuilt = false } = {}) {
  const rows = validation.checks
    .map((item) => {
      const status = item.pass === true ? "通过" : item.pass === false ? "未通过" : "未校验";
      return `| ${item.label} | ${status} | ${String(item.detail || "").replace(/\|/g, "\\|") || "-"} |`;
    })
    .join("\n");

  const pngRows = rendered.length
    ? rendered
        .map(
          (image) =>
            `| ${image.file} | ${image.width}×${image.height} | ${(image.bytes / 1024).toFixed(0)} KB |`
        )
        .join("\n")
    : "| - | 未渲染 | 未找到 Chrome |";

  return `# SOP 合规校验报告

- 产品：${plan.meta.product}
- 入口：${plan.meta.entry}
- 生成时间：${plan.meta.generated_at}
- 结论：**${validation.ok ? "通过，可发布" : "未通过，禁止发布"}**
- 通过项：${validation.passed}/${validation.total}
- 出图引擎：${prebuilt ? "预渲染 Chrome 素材（1080×1440）" : chrome ? "本地 Chrome（1080×1440）" : "未找到 Chrome（仅导出 HTML）"}

## 一、逐项校验

| 检查项 | 结果 | 说明 |
| --- | --- | --- |
${rows}

## 二、配图尺寸

| 文件 | 尺寸 | 体积 |
| --- | --- | --- |
${pngRows}

## 三、风险提示

${validation.warnings.length ? validation.warnings.map((w) => `- ${w}`).join("\n") : "- 无"}

## 四、功能点实测

${plan.features
  .map((feature) => `- ${feature.verified ? "通过" : "未通过"}｜${feature.label}：${feature.evidence}`)
  .join("\n")}
`;
}

function safeName(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, "-");
}

async function materialize({
  entry,
  variant = 0,
  features = null,
  render = true,
  outDir = null,
  provider = null,
}) {
  const plan = buildPlan({ entry, variant, featureIds: features, provider });
  const pages = renderPages(plan);
  let structural = validatePlan(plan, { pages });

  if (!structural.ok) {
    return { plan, pages, rendered: [], validation: structural, chrome: false, prebuilt: false, outDir: null };
  }
  if (!render) {
    return { plan, pages, rendered: [], validation: structural, chrome: false, prebuilt: false, outDir: null };
  }

  const workDir =
    outDir || fs.mkdtempSync(path.join(os.tmpdir(), "ai-canvas-xhs-export-"));
  let rendered = [];
  let chrome = false;
  let prebuilt = false;
  try {
    if (!findChrome()) {
      const cached = loadPrebuilt(plan, pages);
      if (cached) {
        rendered = cached;
        prebuilt = true;
      }
    }
    if (!rendered.length) {
      const result = await renderPagesToPng(pages, workDir);
      chrome = result.chrome;
      rendered = result.rendered;
    }
  } catch (err) {
    structural.warnings.push(`出图失败：${err.message}`);
  }

  const validation = validatePlan(plan, { pages, rendered: rendered.length ? rendered : null });
  return { plan, pages, rendered, validation, chrome, prebuilt, outDir: workDir };
}

export async function buildBundle(options = {}) {
  const bundle = await materialize(options);
  const { plan, pages, rendered, validation } = bundle;
  const tempDir = bundle.outDir && !options.outDir ? bundle.outDir : null;

  if (!validation.ok) {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
    return {
      ...bundle,
      zip: null,
      filename: null,
      copyMarkdown: buildCopyMarkdown(plan, validation),
      report: buildReport(plan, validation, { chrome: bundle.chrome, rendered, prebuilt: bundle.prebuilt }),
    };
  }

  const copyMarkdown = buildCopyMarkdown(plan, validation);
  const report = buildReport(plan, validation, {
    chrome: bundle.chrome,
    rendered,
    prebuilt: bundle.prebuilt,
  });
  const files = [];

  if (rendered.length) {
    for (const image of rendered) {
      files.push({ name: `xhs-publish/${image.file}`, data: image.buffer });
    }
  } else {
    for (const page of pages) {
      files.push({ name: `xhs-publish/${safeName(page.file.replace(/\.png$/, ".html"))}`, data: page.html });
    }
  }

  files.push({ name: "xhs-publish/发布文案.md", data: copyMarkdown });
  files.push({ name: "xhs-publish/校验报告.md", data: report });

  const zip = makeZip(files);
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  return {
    ...bundle,
    zip,
    filename: `思维画布-小红书素材-${stamp()}.zip`,
    copyMarkdown,
    report,
  };
}

export async function buildAndWrite({ outDir, render = true, ...options }) {
  fs.mkdirSync(outDir, { recursive: true });
  const bundle = await buildBundle({ ...options, render, outDir });
  const { plan, pages, rendered, validation } = bundle;

  for (const page of pages) {
    fs.writeFileSync(path.join(outDir, safeName(page.file.replace(/\.png$/, ".html"))), page.html);
  }
  for (const image of rendered) {
    fs.writeFileSync(path.join(outDir, image.file), image.buffer);
  }

  const copyPath = path.join(outDir, "发布文案.md");
  const reportPath = path.join(outDir, "校验报告.md");
  fs.writeFileSync(copyPath, bundle.copyMarkdown || "");
  fs.writeFileSync(reportPath, bundle.report || "");
  if (bundle.zip) {
    const zipPath = path.join(path.dirname(outDir), "xhs-publish.zip");
    fs.writeFileSync(zipPath, bundle.zip);
    return { ...bundle, outDir, copyPath, reportPath, zipPath };
  }
  return { ...bundle, outDir, copyPath, reportPath, zipPath: null };
}
