/**
 * SOP 合规校验。
 *
 * 硬规则（error）不通过不允许导出；建议项（warn）只提示。
 * 覆盖：标题 ≤20 字、正文七段、标签 ≤10、违禁词、入口一致性、
 * 配图数量与尺寸、安全边距、每图 3–4 个标注、图例数量、视觉 token。
 */
import { countChars, isLocalEntry } from "./plan.js";
import { shotStatus } from "./render.js";

const FORBIDDEN = [
  "破解",
  "无水印",
  "去水印",
  "白嫖",
  "会员视频",
  "代下",
  "免费会员",
  "YouTube",
  "搬运",
  "爬虫下载",
];

const REQUIRED_TOKENS = ["#FF4D2E", "#F7F2E9", "#151515", "PingFang SC", "font-weight:900"];

function check(id, label, pass, detail = "", level = "error") {
  return { id, label, pass: pass === null ? null : Boolean(pass), detail, level };
}

export function validatePlan(plan, { pages = null, rendered = null } = {}) {
  const checks = [];
  const titleChars = countChars(plan.title);

  checks.push(check("title.length", "标题 ≤ 20 字", titleChars <= 20, `当前 ${titleChars} 字`));
  checks.push(check("title.unique", "标题含结果承诺", /地图|树|画布|思考/.test(plan.title), plan.title));

  const coverLines = plan.cover.titleLines || [];
  const coverOk =
    coverLines.length === 2 && coverLines.every((line) => countChars(line) <= 6);
  checks.push(
    check("cover.title", "封面标题 2 行 × ≤6 字", coverOk, coverLines.map((l) => `${l}(${countChars(l)})`).join(" / "))
  );

  checks.push(
    check(
      "images.count",
      "配图 = 4 张（封面 + 3 步骤）",
      plan.images.length === 4,
      `当前 ${plan.images.length} 张`
    )
  );

  for (const step of plan.images.filter((image) => image.kind === "step")) {
    const count = step.annotations.length;
    checks.push(
      check(
        `anno.count.${step.key}`,
        `${step.section}：标注 3–4 个`,
        count >= 3 && count <= 4,
        `当前 ${count} 个`
      )
    );
    checks.push(
      check(
        `anno.legend.${step.key}`,
        `${step.section}：图例与标注一一对应`,
        step.legend.length === count,
        `${step.legend.length} 条图例 / ${count} 个标注`
      )
    );
    const inBounds = step.annotations.every(
      (a) => a.x >= 0 && a.y >= 0 && a.x + a.w <= 100 && a.y + a.h <= 100
    );
    checks.push(
      check(`anno.bounds.${step.key}`, `${step.section}：标注不越界`, inBounds)
    );
  }

  const tags = plan.tags || [];
  checks.push(check("tags.count", "话题标签 6–10 个", tags.length >= 6 && tags.length <= 10, `${tags.length} 个`));
  checks.push(check("tags.format", "标签以 # 开头", tags.every((tag) => tag.startsWith("#")), tags.join(" ")));

  const body = plan.body || {};
  const sections = [
    ["hook", "钩子"],
    ["solution", "解决方案"],
    ["benefits", "核心优势"],
    ["deploy", "部署步骤"],
    ["usage", "使用步骤"],
    ["notes", "注意事项"],
    ["cta", "互动 CTA"],
  ];
  for (const [key, label] of sections) {
    const value = body[key];
    const present = Array.isArray(value) ? value.length > 0 : Boolean(String(value || "").trim());
    checks.push(check(`body.${key}`, `正文含「${label}」`, present));
  }

  checks.push(
    check("body.length", "正文 ≤ 1000 字（小红书上限）", countChars(plan.body_text) <= 1000, `当前 ${countChars(plan.body_text)} 字`)
  );

  const longText = [plan.title, plan.body_text, plan.pinned, tags.join(" ")].join("\n");
  const hit = FORBIDDEN.filter((word) => longText.includes(word));
  checks.push(check("copy.forbidden", "无平台违禁 / 风险词", hit.length === 0, hit.join("、") || "未命中"));

  checks.push(
    check(
      "copy.entry.body",
      "正文包含入口地址",
      plan.body_text.includes(plan.meta.entry),
      plan.meta.entry
    )
  );
  checks.push(
    check(
      "copy.entry.pinned",
      "置顶评论包含入口地址",
      plan.pinned.includes(plan.meta.entry),
      plan.meta.entry
    )
  );
  checks.push(
    check(
      "copy.entry.public",
      "入口为公开地址（发布前）",
      !isLocalEntry(plan.meta.entry),
      plan.meta.entry,
      "warn"
    )
  );

  checks.push(
    check(
      "copy.privacy",
      "含隐私 / 授权提示",
      body.notes.some((note) => /隐私|授权|自己的内容/.test(note)),
      body.notes.join(" | ")
    )
  );

  if (pages && pages.length) {
    for (const page of pages) {
      const missing = REQUIRED_TOKENS.filter((token) => !page.html.includes(token));
      checks.push(
        check(
          `style.${page.key}`,
          `${page.label}：视觉规范 token 齐全`,
          missing.length === 0,
          missing.join("、") || "PingFang SC / 900 / 三色齐全"
        )
      );
      const usesMock = page.html.includes('<div class="ui-mock">');
      checks.push(
        check(
          `shot.${page.key}`,
          `${page.label}：使用真实 UI 截图`,
          usesMock ? null : true,
          usesMock ? "未找到截图，已用高保真界面兜底" : "真实截图",
          "warn"
        )
      );
    }
  }

  if (rendered && rendered.length) {
    checks.push(
      check(
        "png.dimensions",
        "PNG 尺寸 1080×1440",
        rendered.every((image) => image.width === 1080 && image.height === 1440),
        rendered.map((image) => `${image.file} ${image.width}×${image.height}`).join("；")
      )
    );
    checks.push(
      check(
        "png.bytes",
        "单张 PNG < 2MB",
        rendered.every((image) => image.bytes < 2 * 1024 * 1024),
        rendered.map((image) => `${image.file} ${(image.bytes / 1024).toFixed(0)}KB`).join("；")
      )
    );
  } else {
    checks.push(
      check("png.dimensions", "PNG 尺寸 1080×1440（导出时校验）", null, "预览模式未渲染", "warn")
    );
  }

  const shots = shotStatus();
  const missingShots = Object.entries(shots)
    .filter(([, value]) => !value.ready)
    .map(([key]) => key);
  if (missingShots.length) {
    checks.push(
      check(
        "assets.shots",
        "真实 UI 截图素材齐备",
        null,
        `缺少：${missingShots.join("、")}（运行 npm run shots 采集）`,
        "warn"
      )
    );
  }

  const errors = checks.filter((item) => item.level === "error" && item.pass === false);
  const warnings = [
    ...plan.warnings,
    ...checks
      .filter((item) => item.level === "warn" && item.pass !== true)
      .map((item) => `${item.label}：${item.detail || "待确认"}`),
  ];
  const passed = checks.filter((item) => item.pass === true).length;

  return {
    ok: errors.length === 0,
    passed,
    total: checks.filter((item) => item.pass !== null).length,
    errors: errors.map((item) => `${item.label}：${item.detail || "未通过"}`),
    warnings: [...new Set(warnings)],
    checks,
  };
}
