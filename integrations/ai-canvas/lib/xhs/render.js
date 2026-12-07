/**
 * 小红书配图渲染：4 张 1080×1440（3:4）HTML。
 *
 * 版式与视觉规范对齐 SOP 第 6 节：
 * 珊瑚红 #FF4D2E / 奶油白 #F7F2E9 / 近黑 #151515，
 * PingFang SC 900 字重标题，左右 64px 安全边距，
 * 步骤图 4px 高亮框 + 10% 填充 + 7px 外圈 + 40px 编号圆 + 图例。
 */
import fs from "node:fs";
import path from "node:path";

import { ROOT } from "../store.js";
import { THEME, imageOrder } from "./plan.js";

const SHOT_DIR = path.join(ROOT, "xhs-assets", "shots");
const SHOT_FILES = {
  empty: "empty.png",
  thread: "thread.png",
  overview: "overview.png",
};

const BASE_CSS = `
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1080px;height:1440px;overflow:hidden}
body{
  font-family:${THEME.font};
  background:${THEME.cream};color:${THEME.ink};
  -webkit-font-smoothing:antialiased;text-rendering:geometricPrecision;
}
.page{position:relative;width:1080px;height:1440px;padding:64px;display:flex;flex-direction:column;overflow:hidden}
.page::before{content:"";position:absolute;right:-170px;top:-180px;width:520px;height:520px;border-radius:50%;
  background:rgba(255,77,46,.075)}
.page::after{content:"";position:absolute;left:-220px;bottom:-220px;width:520px;height:520px;border-radius:50%;
  background:rgba(255,77,46,.045)}
.brand-row{display:flex;align-items:center;gap:14px;position:relative;z-index:2}
.logo{width:46px;height:46px;border-radius:14px;background:${THEME.coral};display:grid;place-items:center;
  box-shadow:0 10px 24px rgba(255,77,46,.28);flex:0 0 auto}
.logo i{display:block;width:15px;height:15px;border-radius:50%;background:${THEME.cream}}
.brand-name{font-size:26px;font-weight:800;letter-spacing:.2px;line-height:1.15}
.brand-en{font-size:11px;letter-spacing:2.6px;color:rgba(21,21,21,.42);font-weight:800;margin-top:3px}
.brand-pills{margin-left:auto;display:flex;gap:10px}
.bpill{font-size:19px;font-weight:600;padding:8px 17px;border-radius:999px;border:1.5px solid rgba(21,21,21,.15);
  color:rgba(21,21,21,.6);background:rgba(255,255,255,.55);white-space:nowrap}
.bpill.coral{border-color:${THEME.coral};color:${THEME.coral};background:rgba(255,77,46,.06)}
.step-head{display:flex;align-items:center;gap:13px;position:relative;z-index:2}
.step-pill{background:${THEME.coral};color:${THEME.cream};font-size:23px;font-weight:800;letter-spacing:1px;
  padding:8px 19px;border-radius:999px;box-shadow:0 8px 18px rgba(255,77,46,.22)}
.step-section{font-size:27px;font-weight:800;letter-spacing:.5px}
.step-brand{margin-left:auto;font-size:19px;letter-spacing:1.4px;color:rgba(21,21,21,.42);font-weight:600}
.step-title{margin-top:26px;font-size:58px;font-weight:900;line-height:1.16;letter-spacing:-.6px;position:relative;z-index:2}
.step-sub{margin-top:10px;font-size:26px;line-height:1.45;color:rgba(21,21,21,.62);position:relative;z-index:2}
.shot-wrap{margin-top:26px;position:relative;width:952px;height:900px;z-index:2;overflow:visible}
.shot-frame{width:100%;height:100%;border-radius:28px;overflow:hidden;background:#fff;
  border:1px solid rgba(21,21,21,.12);box-shadow:0 26px 60px rgba(21,21,21,.16)}
.shot-frame img{width:100%;height:100%;object-fit:cover;object-position:center top;display:block}
.legend{margin-top:16px;display:flex;align-items:center;gap:26px;position:relative;z-index:2}
.lg{display:flex;align-items:center;gap:9px;font-size:23px;font-weight:600;color:rgba(21,21,21,.78);white-space:nowrap}
.lg i{width:29px;height:29px;border-radius:50%;background:${THEME.coral};color:${THEME.cream};
  font-style:normal;font-size:16px;font-weight:800;display:grid;place-items:center;flex:0 0 auto}
.step-foot{margin-top:auto;padding-top:14px;border-top:1px solid rgba(21,21,21,.1);display:flex;
  align-items:center;justify-content:space-between;font-size:19px;color:rgba(21,21,21,.46);
  letter-spacing:.4px;position:relative;z-index:2}
.step-foot b{font-weight:700;color:rgba(21,21,21,.7)}
.anno{position:absolute;border:4px solid ${THEME.coral};background:rgba(255,77,46,.10);border-radius:12px;
  box-shadow:0 0 0 7px rgba(255,77,46,.10);z-index:3}
.anno .num{position:absolute;left:-4px;top:50%;transform:translate(-100%,-50%);width:40px;height:40px;
  border-radius:50%;background:${THEME.coral};border:3px solid #fff;color:${THEME.cream};
  font-size:18px;font-weight:800;display:grid;place-items:center;box-shadow:0 6px 16px rgba(255,77,46,.35)}
.anno .tag{position:absolute;left:50%;top:-16px;transform:translate(-50%,-100%);background:${THEME.ink};
  color:${THEME.cream};font-size:22px;font-weight:600;padding:8px 15px;border-radius:999px;
  white-space:nowrap;box-shadow:0 10px 24px rgba(21,21,21,.22);z-index:4}
.anno .tag::after{content:"";position:absolute;left:50%;bottom:-8px;transform:translateX(-50%);
  border-left:9px solid transparent;border-right:9px solid transparent;border-top:9px solid ${THEME.ink}}
.anno.below .tag{top:auto;bottom:-16px;transform:translate(-50%,100%)}
.anno.below .tag::after{top:-8px;bottom:auto;border-top:0;border-bottom:9px solid ${THEME.ink}}
.anno.edge-right .tag{left:auto;right:0;transform:translateY(-100%)}
.anno.edge-right.below .tag{transform:translateY(100%)}
.anno.edge-left .tag{left:0;transform:translateY(-100%)}
.anno.edge-left.below .tag{transform:translateY(100%)}
.anno.tag-left .tag{left:auto;right:100%;top:50%;transform:translate(-14px,-50%)}
.anno.tag-left .tag::after{left:auto;right:-9px;top:50%;bottom:auto;transform:translateY(-50%);
  border:0;border-top:9px solid transparent;border-bottom:9px solid transparent;border-left:9px solid ${THEME.ink}}
.anno.tag-right .tag{left:100%;right:auto;top:50%;transform:translate(14px,-50%)}
.anno.tag-right .tag::after{left:-9px;right:auto;top:50%;bottom:auto;transform:translateY(-50%);
  border:0;border-top:9px solid transparent;border-bottom:9px solid transparent;border-right:9px solid ${THEME.ink}}
.entry{margin-top:auto;height:82px;background:${THEME.ink};color:${THEME.cream};border-radius:20px;
  display:flex;align-items:center;gap:14px;padding:0 26px;position:relative;z-index:3;
  box-shadow:0 18px 38px rgba(21,21,21,.18)}
.entry .lead{font-size:22px;font-weight:800;color:${THEME.coral};white-space:nowrap}
.entry .url{flex:1;font-size:22px;font-weight:700;letter-spacing:.2px;white-space:nowrap;overflow:hidden;
  text-overflow:ellipsis;min-width:0}
.entry .hint{font-size:18px;color:rgba(247,242,233,.55);white-space:nowrap}
.cover-prefix{margin-top:46px;font-size:25px;letter-spacing:3.2px;color:${THEME.coral};font-weight:700;
  position:relative;z-index:2}
.cover-title{margin-top:16px;font-size:158px;line-height:1;font-weight:900;letter-spacing:-2px;
  position:relative;z-index:2}
.cover-title span{display:block}
.cover-sub{margin-top:18px;font-size:30px;line-height:1.4;color:rgba(21,21,21,.66);position:relative;z-index:2}
.cover-pills{margin-top:24px;display:flex;gap:12px;position:relative;z-index:2}
.cpill{display:flex;align-items:center;gap:10px;background:rgba(255,255,255,.72);border:1.5px solid rgba(21,21,21,.1);
  border-radius:999px;padding:11px 21px;font-size:23px;font-weight:600;color:rgba(21,21,21,.78);white-space:nowrap}
.cpill b{width:9px;height:9px;border-radius:50%;background:${THEME.coral};display:block}
.window{margin-top:30px;width:952px;height:500px;border-radius:26px;background:#fff;overflow:hidden;
  border:1px solid rgba(21,21,21,.13);box-shadow:0 30px 70px rgba(21,21,21,.16);position:relative;z-index:2}
.window-bar{height:46px;display:flex;align-items:center;gap:8px;padding:0 18px;border-bottom:1px solid rgba(21,21,21,.08)}
.window-dot{width:10px;height:10px;border-radius:50%;background:${THEME.coral};opacity:.85}
.window-dot:nth-child(2){opacity:.5}
.window-dot:nth-child(3){opacity:.28}
.window-url{flex:1;margin-left:8px;height:26px;border-radius:8px;background:rgba(21,21,21,.05);
  display:flex;align-items:center;padding:0 12px;font-size:14px;color:rgba(21,21,21,.45);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.window-shot{height:454px;overflow:hidden;position:relative}
.window-shot img{width:100%;height:100%;object-fit:cover;object-position:center 26%;display:block}
.sticker{position:absolute;right:26px;top:64px;width:128px;height:128px;border-radius:50%;
  background:${THEME.coral};border:5px solid ${THEME.cream};color:${THEME.cream};transform:rotate(-8deg);
  display:grid;place-items:center;font-size:30px;font-weight:900;line-height:1.06;text-align:center;
  box-shadow:0 16px 34px rgba(255,77,46,.32);z-index:4}
`;

export function shotStatus() {
  return Object.fromEntries(
    Object.entries(SHOT_FILES).map(([key, file]) => {
      const full = path.join(SHOT_DIR, file);
      try {
        const stat = fs.statSync(full);
        return [key, { ready: stat.size > 0, file, bytes: stat.size }];
      } catch {
        return [key, { ready: false, file, bytes: 0 }];
      }
    })
  );
}

function shotUri(key) {
  const file = SHOT_FILES[key];
  if (!file) return null;
  try {
    const full = path.join(SHOT_DIR, file);
    if (!fs.existsSync(full)) return null;
    return `data:image/png;base64,${fs.readFileSync(full).toString("base64")}`;
  } catch {
    return null;
  }
}

function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[m]));
}

function pageShell(title, body, extraCss = "") {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=1080" />
<title>${esc(title)}</title>
<style>${BASE_CSS}${MOCK_CSS}${extraCss}</style>
</head>
<body>${body}</body>
</html>`;
}

function renderCover(plan) {
  const cover = plan.cover;
  const uri = shotUri(cover.shot) || null;
  const visual = uri
    ? `<img src="${uri}" alt="" />`
    : uiMock("overview");

  const brandPills = cover.brandPills
    .map((text, index) => `<span class="bpill${index === 0 ? " coral" : ""}">${esc(text)}</span>`)
    .join("");
  const pills = cover.pills
    .map((text) => `<span class="cpill"><b></b>${esc(text)}</span>`)
    .join("");

  const html = `
<div class="page cover-page">
  <div class="brand-row">
    <span class="logo"><i></i></span>
    <div>
      <div class="brand-name">${esc(cover.brand)}</div>
      <div class="brand-en">${esc(cover.brandEn)}</div>
    </div>
    <div class="brand-pills">${brandPills}</div>
  </div>

  <div class="cover-prefix">${esc(cover.prefix)}</div>
  <h1 class="cover-title">${cover.titleLines.map((line) => `<span>${esc(line)}</span>`).join("")}</h1>
  <p class="cover-sub">${esc(cover.subtitle)}</p>
  <div class="cover-pills">${pills}</div>

  <div class="window">
    <div class="window-bar">
      <span class="window-dot"></span><span class="window-dot"></span><span class="window-dot"></span>
      <span class="window-url">${esc(plan.meta.entry_host)} · ${esc(plan.meta.product)}</span>
    </div>
    <div class="window-shot">${visual}</div>
    <div class="sticker">${cover.sticker.map(esc).join("<br>")}</div>
  </div>

  <div class="entry">
    <span class="lead">👉 入口</span>
    <span class="url">${esc(plan.meta.entry)}</span>
    <span class="hint">复制到浏览器打开</span>
  </div>
</div>`;

  return pageShell("思维画布 · 封面", html);
}

function annotationHtml(annotation) {
  const cls = [
    "anno",
    annotation.tag === "below" ? "below" : "",
    annotation.tag === "left" ? "tag-left" : "",
    annotation.tag === "right" ? "tag-right" : "",
    annotation.x + annotation.w > 94 ? "edge-right" : "",
    annotation.x < 3 ? "edge-left" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return `<div class="${cls}" style="left:${annotation.x}%;top:${annotation.y}%;width:${annotation.w}%;height:${annotation.h}%">
    <span class="num">${annotation.n}</span>
    <span class="tag">${esc(annotation.label)}</span>
  </div>`;
}

function renderStep(plan, image, index) {
  const uri = shotUri(image.shot) || null;
  const visual = uri
    ? `<img src="${uri}" alt="" />`
    : uiMock(image.shot);

  const annotations = image.annotations.map(annotationHtml).join("");
  const legend = image.legend
    .map((text, i) => `<span class="lg"><i>${i + 1}</i>${esc(text)}</span>`)
    .join("");

  const page = String(index + 1).padStart(2, "0");
  const total = String(plan.images.length).padStart(2, "0");

  const html = `
<div class="page">
  <div class="step-head">
    <span class="step-pill">STEP ${esc(image.step)}</span>
    <span class="step-section">${esc(image.section)}</span>
    <span class="step-brand">${esc(plan.meta.product)} · 使用教程</span>
  </div>

  <h1 class="step-title">${esc(image.title)}</h1>
  <p class="step-sub">${esc(image.subtitle)}</p>

  <div class="shot-wrap">
    <div class="shot-frame">${visual}</div>
    ${annotations}
  </div>

  <div class="legend">${legend}</div>

  <div class="step-foot">
    <span><b>${esc(plan.meta.product)}</b> · 从一句话长出一张地图</span>
    <span>👉 入口见评论区 · ${page} / ${total}</span>
  </div>
</div>`;

  return pageShell(`${plan.meta.product} · ${image.section}`, html);
}

export function renderPages(plan) {
  const ordered = imageOrder(plan);
  return ordered.map((image, index) => ({
    key: image.key,
    file: image.file,
    label: image.kind === "cover" ? "封面" : `STEP ${image.step} ${image.section}`,
    page: index + 1,
    html: image.kind === "cover" ? renderCover(plan) : renderStep(plan, image, index),
  }));
}

// ------------------------------------------------------------------ 截图缺失时的高保真兜底
function uiMock(kind) {
  const card = (title, x, y, w, msgs, accent = false) => `
    <div class="m-card${accent ? " child" : ""}" style="left:${x}%;top:${y}%">
      <div class="m-title">${esc(title)}</div>
      ${msgs.map((m, i) => `<div class="m-mini ${i ? "ai" : "user"}">${esc(m)}</div>`).join("")}
    </div>`;

  if (kind === "empty") {
    return `<div class="ui-mock"><div class="m-grid"></div>
      <div class="m-top"><span class="m-dot"></span><span class="m-canvas">我的思考画布</span>
        <span class="m-badge">引擎就绪 · 模拟</span></div>
      <div class="m-empty">
        <div class="m-logo"></div>
        <h3>想法不该只有一条线</h3>
        <p>每张卡片装一件事。想到别处去，就从这里长一张新的。</p>
        <div class="m-actions"><span class="m-primary">写下第一个想法</span><span class="m-ghost">载入示例画布</span></div>
        <div class="m-tip">双击空白处也可以新建卡片</div>
      </div>
      <div class="m-zoom"><span class="m-wide">＋ 卡片</span><span>−</span><span>100%</span><span>＋</span></div>
    </div>`;
  }

  if (kind === "thread") {
    return `<div class="ui-mock"><div class="m-grid"></div>
      <div class="m-top"><span class="m-dot"></span><span class="m-canvas">我的思考画布</span>
        <span class="m-badge">引擎就绪 · 模拟</span></div>
      <div class="m-canvas-area">
        <div class="m-card" style="left:4%;top:16%;width:30%">
          <div class="m-title">卡片 = 一段可独立生长的对话</div>
          <div class="m-mini user">为什么一定要卡片？</div>
          <div class="m-mini ai">因为边界本身就是上下文。一张卡片只装一件事。</div>
        </div>
        <div class="m-handle">+</div>
      </div>
      <div class="m-panel">
        <div class="m-crumb">AI 沉浸式对话画布 › 卡片 = 一段可独立生长的对话</div>
        <div class="m-ptitle">卡片 = 一段可独立生长的对话</div>
        <div class="m-pmeta"><span>4 条对话</span><span class="m-pill">1 个分支</span><span class="m-pill teal">分支卡片</span></div>
        <div class="m-msgs">
          <div class="m-user"><div>为什么一定要卡片？不能就在一个长对话里开分支吗？</div></div>
          <div class="m-ai"><div>因为边界本身就是上下文。<br><br>一张卡片只装一件事，AI 的注意力就不会被无关分支稀释；用户回看时，也只需要读一屏。</div>
            <div class="m-act">⤴ 从这句延伸</div></div>
          <div class="m-user"><div>那子卡片要继承全部上下文吗？</div></div>
        </div>
        <div class="m-composer">在这张卡片里继续想…<span class="m-send">发送</span></div>
      </div>
    </div>`;
  }

  return `<div class="ui-mock"><div class="m-grid"></div>
    <div class="m-top"><span class="m-dot"></span><span class="m-canvas">我的思考画布</span>
      <span class="m-badge">引擎就绪 · 模拟</span><span class="m-icons">⌕ ⇩</span></div>
    <svg class="m-edges" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path d="M 30 34 C 40 34, 40 62, 52 62" fill="none" stroke="rgba(124,140,255,.55)" stroke-width=".35"/>
      <path d="M 30 40 C 40 40, 40 78, 52 78" fill="none" stroke="rgba(124,140,255,.55)" stroke-width=".35"/>
      <path d="M 52 66 C 62 66, 62 48, 72 48" fill="none" stroke="rgba(124,140,255,.55)" stroke-width=".35"/>
      <path d="M 52 82 C 62 82, 62 88, 72 88" fill="none" stroke="rgba(255,255,255,.18)" stroke-width=".3" stroke-dasharray="1 1.4"/>
    </svg>
    ${card("AI 沉浸式对话画布", 6, 24, 24, ["我想做一个产品：对话发生在画布上的卡片里…"], true)}
    ${card("卡片 = 一段可独立生长的对话", 52, 52, 24, ["因为边界本身就是上下文。", "一张卡片只装一件事。"], true)}
    ${card("连线 = 想法的血缘", 52, 70, 24, ["不是记录说了什么，而是记录为什么从这里长出来。"], true)}
    ${card("上下文如何继承？", 76, 38, 22, ["父卡片摘要常驻，细节按需展开。"], true)}
    <div class="m-zoom"><span class="m-wide">＋ 卡片</span><span>−</span><span>96%</span><span>＋</span></div>
  </div>`;
}

export const MOCK_CSS = `
.ui-mock{position:relative;width:100%;height:100%;background:#08090d;color:#e9ebf2;overflow:hidden;
  font-family:${THEME.font};font-size:13px}
.m-grid{position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,.075) 1px,transparent 1px);
  background-size:24px 24px}
.m-top{position:absolute;left:14px;top:13px;display:flex;align-items:center;gap:8px;z-index:4;
  background:rgba(14,16,22,.8);border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:5px 9px}
.m-dot{width:8px;height:8px;border-radius:50%;background:#7c8cff;box-shadow:0 0 10px rgba(124,140,255,.8)}
.m-canvas{font-size:12px;font-weight:600;letter-spacing:.2px}
.m-badge{font-size:9px;padding:2px 7px;border-radius:20px;background:rgba(255,171,64,.1);color:#ffb95e;
  border:1px solid rgba(255,171,64,.2)}
.m-icons{margin-left:auto;color:#8b91a5;letter-spacing:8px;font-size:12px}
.m-card{position:absolute;width:24%;background:linear-gradient(180deg,#171a22,#101319);
  border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:9px 9px 7px;z-index:2;
  box-shadow:0 12px 28px rgba(0,0,0,.4)}
.m-card.child{border-color:rgba(124,140,255,.22)}
.m-title{font-size:11px;font-weight:600;color:#e9ebf2;line-height:1.4;margin-bottom:5px}
.m-mini{font-size:7.5px;line-height:1.45;border-radius:5px;padding:3px 5px;margin-top:3px;
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.m-mini.user{background:rgba(124,140,255,.14);color:#c8ceff}
.m-mini.ai{background:rgba(255,255,255,.04);color:#98a0b4}
.m-edges{position:absolute;inset:0;width:100%;height:100%;z-index:1}
.m-handle{position:absolute;left:34%;top:28%;width:13px;height:13px;border-radius:50%;background:#1b2030;
  border:1px solid rgba(124,140,255,.55);color:#a9b3ff;font-size:9px;display:grid;place-items:center;z-index:3}
.m-zoom{position:absolute;right:14px;bottom:13px;display:flex;align-items:center;gap:2px;padding:3px;
  border-radius:8px;background:rgba(16,18,25,.9);border:1px solid rgba(255,255,255,.08);color:#8b91a5;
  font-size:9px;z-index:4}
.m-zoom span{height:20px;min-width:20px;display:grid;place-items:center;border-radius:5px}
.m-wide{width:auto!important;padding:0 7px;color:#a9b3ff;border:1px solid rgba(124,140,255,.18)!important}
.m-empty{position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);width:37%;text-align:center;
  padding:24px 22px;border-radius:16px;background:rgba(16,18,25,.72);border:1px solid rgba(255,255,255,.08);
  backdrop-filter:blur(10px)}
.m-logo{width:28px;height:28px;border-radius:9px;margin:0 auto 10px;
  background:linear-gradient(135deg,#7c8cff,#4fd1c5)}
.m-empty h3{font-size:14px;font-weight:600;margin-bottom:6px}
.m-empty p{font-size:9.5px;line-height:1.7;color:#8b91a5;margin-bottom:12px}
.m-actions{display:flex;gap:6px;justify-content:center}
.m-primary{font-size:9.5px;font-weight:600;background:#7c8cff;color:#0a0b10;padding:6px 12px;border-radius:7px}
.m-ghost{font-size:9.5px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);
  color:#c3c8d6;padding:6px 12px;border-radius:7px}
.m-tip{margin-top:10px;font-size:8px;color:#5f6578}
.m-canvas-area{position:absolute;inset:0}
.m-panel{position:absolute;right:0;top:0;width:35.3%;height:100%;background:rgba(12,14,19,.97);
  border-left:1px solid rgba(255,255,255,.08);padding:12px 12px 10px;display:flex;flex-direction:column;z-index:5}
.m-crumb{font-size:7px;color:#5f6578;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:8px}
.m-ptitle{font-size:12px;font-weight:600;line-height:1.4;margin-bottom:6px}
.m-pmeta{display:flex;gap:5px;align-items:center;font-size:7px;color:#5f6578;margin-bottom:9px}
.m-pill{font-size:7px;padding:1px 5px;border-radius:20px;background:rgba(124,140,255,.14);color:#9aa5ff;
  border:1px solid rgba(124,140,255,.2)}
.m-pill.teal{background:rgba(79,209,197,.1);color:#6fd3c7;border-color:rgba(79,209,197,.2)}
.m-msgs{flex:1;display:flex;flex-direction:column;gap:7px;overflow:hidden}
.m-user{display:flex;justify-content:flex-end}
.m-user div{max-width:88%;background:rgba(124,140,255,.15);border:1px solid rgba(124,140,255,.16);
  color:#d3d8ff;font-size:8px;line-height:1.6;padding:5px 7px;border-radius:8px 8px 2px 8px}
.m-ai div{max-width:96%;background:rgba(255,255,255,.035);color:#a8afc2;font-size:8px;line-height:1.65;
  padding:6px 7px;border-radius:8px}
.m-act{display:inline-block;margin-top:4px;font-size:7px;color:#a9b3ff;border:1px solid rgba(124,140,255,.3);
  border-radius:20px;padding:2px 6px}
.m-composer{margin-top:8px;border:1px solid rgba(255,255,255,.09);background:rgba(255,255,255,.04);
  border-radius:8px;padding:7px 8px;font-size:8px;color:#5f6578;display:flex;justify-content:space-between}
.m-send{color:#0a0b10;background:#7c8cff;border-radius:5px;padding:2px 7px;font-size:7px;font-weight:600}
`;
