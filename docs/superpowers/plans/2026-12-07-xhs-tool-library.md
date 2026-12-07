# 金牛工作台实施计划

> 品牌更新：项目现名「金牛工作台」，根路径为 landing 首页，工具目录位于 `/tools/`。以下任务记录保留为集成与验证依据。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Vercel 上部署一个可搜索、可扩展的中文工具目录，并把现有浏览器工具与需要独立服务的工具源码安全地纳入同一项目。

**Architecture:** 主站使用原生 HTML、CSS、ES modules 和静态 JSON 注册表，由 Vercel 托管 `public/`。浏览器工具静态托管并通过入口壳页打开；需要长期 Node 进程、子进程或持久化的源码存入 `integrations/`，从主站透明跳转或提供自托管说明，不伪装成 Vercel Serverless 功能。

**Tech Stack:** Node.js 20+ 内置测试运行器；原生 HTML/CSS/JavaScript；Vercel 静态托管；不新增运行时依赖。

**Spec:** `docs/superpowers/specs/2026-12-07-xhs-tool-library-design.md`

## Global Constraints

- Vercel `outputDirectory` 固定为 `public`；主站不依赖数据库或 Node 常驻服务。
- 注册表固定为 `public/data/tools.json`，所有工具 `slug` 唯一，`mode` 只允许 `local`、`external`、`self-hosted`。
- 静态工具路径使用 `/tools/<slug>/`；工具原始页面置于 `/tools/<slug>/app/`。
- 不迁入 `.env`、真实 `data/`、Cookie、浏览器配置、`node_modules/`、临时下载、压缩包；仅保留霓虹斗魂既有静态构建作为运行产物。
- 本机收藏与最近使用只写 `localStorage`，储存不可用时目录仍能正常浏览和打开工具。
- 外链只允许 HTTPS；媒体下载与微信读书页面显示来源项目的个人使用、账号凭证与版权边界。

## Review Focus

- 搜索输入含空格、大小写或中文标签时应匹配对应卡片；由 Task 1 的 `filterTools` 测试覆盖。
- 分类、收藏、最近使用组合为空时应有清晰空状态并能一键清除；由 Task 2 的 DOM 状态实现和纯逻辑测试覆盖。
- 浏览器禁用 `localStorage` 时搜索和目录不应报错；由 Task 2 对安全读写封装及构建验证覆盖。
- 本地工具路径拼错或外链协议不安全时构建必须失败；由 Task 5 的注册表完整性测试覆盖。
- Vercel SPA 静态路由不得把未知资源重写到主页或 API；由 Task 5 的 `vercel.json` 检查覆盖。

---

### Task 1: 工具注册表与可测试筛选逻辑

**Files:**
- Create: `package.json`
- Create: `public/data/tools.json`
- Create: `public/assets/catalog-core.mjs`
- Create: `tests/catalog-core.test.mjs`

**Interfaces:**
- `public/data/tools.json` 导出对象 `{ "tools": Tool[] }`；每项字段为 `slug`, `name`, `summary`, `category`, `tags`, `icon`, `cover`, `mode`, `href`, `launchUrl`, `source`。
- `filterTools(tools, { query, category, view, favorites, recent }) -> Tool[]`；`view` 为 `all | recent | favorites`，`favorites` 为 Set 或数组，`recent` 是按新到旧排列的 slug 数组。
- `normalizeText(value) -> string` 用于统一大小写、首尾空格和多空格。

- [ ] **Step 1: 写筛选行为的失败测试**

测试 `filterTools`：关键词匹配名称/简介/标签且忽略大小写；分类筛选只保留对应工具；收藏视图只保留收藏项；最近视图按 `recent` 顺序返回；空匹配返回空数组。

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test tests/catalog-core.test.mjs`
Expected: FAIL，因模块或导出尚不存在。

- [ ] **Step 3: 添加最小注册表与筛选模块**

新增 7 个工具记录：思维画布、Prompt 卡片库、小满账本、语速练习、视频链接下载器、微信读书导出、霓虹斗魂。每条记录使用明确 `mode` 和本地 `href`；外部服务地址放在 HTTPS `launchUrl`，不作为页面脚本。

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test tests/catalog-core.test.mjs`
Expected: 所有筛选行为测试 PASS。

---

### Task 2: 响应式目录界面和本地交互

**Files:**
- Create: `public/index.html`
- Create: `public/assets/catalog.css`
- Create: `public/assets/catalog.mjs`
- Modify: `public/assets/catalog-core.mjs`
- Modify: `tests/catalog-core.test.mjs`

**Interfaces:**
- 页面语义结构包含 `header`, `aside`, `main`, `nav`, 搜索输入、分类导航、卡片网格、`dialog` 接入说明。
- `catalog.mjs` 从 `/data/tools.json` 读取注册表，调用 Task 1 的 `filterTools`，渲染 `#tool-grid`。
- `localStorage` 键：`xhs-tool-library:favorites` 与 `xhs-tool-library:recent`；读写封装必须捕获异常。

- [ ] **Step 1: 补上本地存储降级与空结果测试**

测试 `filterTools` 的空过滤组合和最近记录缺失时的稳定行为；测试用纯数组数据，不依赖浏览器 DOM。

- [ ] **Step 2: 运行测试确认缺失行为**

Run: `node --test tests/catalog-core.test.mjs`
Expected: 至少一项测试 FAIL。

- [ ] **Step 3: 实现 Atlas 风格工具目录**

采用近黑背景、固定侧栏、顶部搜索、标题与工具数、筛选条和三列卡片网格；主强调色紫色，卡片封面使用固定 palette。实现 `all / recent / favorites` 导航、分类、搜索、收藏、加载/错误/空结果、`⌘K`/`Ctrl+K` 聚焦搜索，以及通过 `<dialog>` 展示添加工具指引。窄屏折叠侧栏并转为单列卡片，尊重 `prefers-reduced-motion`。

- [ ] **Step 4: 运行测试并检查页面关键结构**

Run: `node --test tests/catalog-core.test.mjs`
Expected: 所有逻辑测试 PASS；静态页面含可访问的搜索标签和主要地标。

---

### Task 3: 接入可静态运行的浏览器工具

**Files:**
- Create: `public/tools/keep-diary/index.html`
- Create: `public/tools/keep-diary/app/*`
- Create: `public/tools/prompt-cards/index.html`
- Create: `public/tools/prompt-cards/app/*`
- Create: `public/tools/voice-speed/index.html`
- Create: `public/tools/voice-speed/app/index.html`
- Create: `public/tools/neon-clash/index.html`
- Create: `public/tools/neon-clash/app/*`
- Create: `public/assets/tool-frame.css`
- Create: `tests/tool-routes.test.mjs`

**Interfaces:**
- 每个本地工具的目录 `index.html` 作为入口壳页，包含「返回工具库」和同源 iframe；原应用完整资源保持在 `app/` 下。
- 本地工具路径与注册表 `href` 一致；`iframe` 设置标题、全屏链接与最小所需权限。
- `quan-huang/dist/` 复制为霓虹斗魂运行资源；源代码与 `package-lock.json` 另存 `integrations/neon-clash/`。

- [ ] **Step 1: 写工具路由完整性测试**

测试四个本地入口文件存在，KeepDiary/PROMPT/语速脚本与样式齐全，霓虹斗魂 `index.html` 引用的 JS/CSS/封面资源均存在。

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test tests/tool-routes.test.mjs`
Expected: FAIL，因工具文件尚未迁入。

- [ ] **Step 3: 迁入浏览器工具代码与构建资源**

KeepDiary、PromptCards、voice-speed 仅复制必要静态入口和配套资源；霓虹斗魂复制源码、锁文件与已构建静态资源。排除 `.screenshots/`、`.trae-html-share-packages/`、`node_modules/`、真实数据和压缩包。增加统一入口壳页与返回链接。

- [ ] **Step 4: 运行路由测试确认通过**

Run: `node --test tests/tool-routes.test.mjs`
Expected: 四个工具本地入口和所有构建引用通过。

---

### Task 4: 收纳服务端工具源码并增加透明说明页

**Files:**
- Create: `integrations/ai-canvas/**`
- Create: `integrations/video-link-downloader/**`
- Create: `integrations/weread-web-node/**`
- Create: `public/tools/ai-canvas/index.html`
- Create: `public/tools/video-downloader/index.html`
- Create: `public/tools/weread-export/index.html`
- Create: `integrations/README.md`
- Modify: `public/data/tools.json`
- Modify: `tests/tool-routes.test.mjs`

**Interfaces:**
- 三张说明页都能从首页 `href` 打开；外部服务页提供显式 HTTPS 按钮，自托管页提供运行条件、密码和数据风险提示。
- `integrations/README.md` 记录原始路径、排除内容、运行时需求和独立部署边界。

- [ ] **Step 1: 补上服务型工具说明路由测试**

测试三条说明路由存在；`ai-canvas` 和视频页含外部跳转及独立服务提示；微信读书页含自托管、密码与 Cookie 提示。

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test tests/tool-routes.test.mjs`
Expected: 新增的说明页测试 FAIL。

- [ ] **Step 3: 迁入服务端源码并写工具边界页面**

将 AI Canvas 的 `server.js/lib/web/scripts`、Demo 与其 Vercel 子项目、WeRead 的 `server.js/lib/public/tests` 纳入 `integrations/`。明确排除 `.env`、真实 `data/`、`node_modules/`、`dist/`（非静态游戏）、浏览器配置和大体积 zip/二进制。页面分别展示现有在线版或自托管条件，不调用主站不存在的 API。

- [ ] **Step 4: 运行路由测试确认通过**

Run: `node --test tests/tool-routes.test.mjs`
Expected: 服务型工具入口、说明内容和 HTTPS 外部链接通过。

---

### Task 5: Vercel 配置、完整性校验与添加工具文档

**Files:**
- Create: `vercel.json`
- Create: `scripts/validate-catalog.mjs`
- Create: `tests/catalog-integrity.test.mjs`
- Create: `README.md`
- Create: `docs/TOOL-ADDING.md`
- Create: `.gitignore`
- Modify: `package.json`
- Modify: `tests/tool-routes.test.mjs`

**Interfaces:**
- `scripts/validate-catalog.mjs` 读取工具注册表，校验唯一 slug、允许的 `mode`/`cover`、必要字段、HTTPS 外链和全部本地 `href`。
- `npm test` 使用 Node 内置测试运行器执行 `tests/*.test.mjs`。
- `npm run build` 执行完整性校验；Vercel `outputDirectory` 是 `public`，不设置全站 catch-all rewrite。

- [ ] **Step 1: 写目录完整性失败测试**

测试 slug 唯一、mode/cover 值在 allowlist、外链仅 HTTPS、本地 href 对应存在页面、`integrations/` 不包含 `.env` 或 `node_modules`。

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test tests/catalog-integrity.test.mjs`
Expected: FAIL，因校验器、项目配置或集成文件尚未完成。

- [ ] **Step 3: 实现校验器、Vercel 配置与文档**

使用 `framework: null`, `outputDirectory: "public"`, `cleanUrls: false`；不声明服务端路由、不增加 API rewrite。文档写明 Vercel 导入步骤、当前外部工具的独立运行要求、数据隐私边界和最小新增工具流程。

- [ ] **Step 4: 运行全量测试和构建**

Run: `npm test && npm run build`
Expected: 所有测试 PASS，构建校验通过。

- [ ] **Step 5: 复核新增工具流程**

按 `docs/TOOL-ADDING.md` 在测试夹具中新增一个临时注册记录并运行验证，确认不改目录组件即可新增卡片；移除测试夹具并再次运行 `npm test && npm run build`。

---

## 实施后人工复核

- 桌面侧栏不挤压主内容，窄屏不出现横向滚动。
- 卡片链接、外链 `rel="noopener noreferrer"`、键盘搜索和 `<dialog>` 关闭行为可用。
- 游戏在嵌入壳页内仍可启动；账本和 Prompt 数据保存在各自唯一 localStorage key。
- 页面不显示任何未迁入工具的虚假在线状态或示例统计。
- Vercel 发布配置不包含 catch-all rewrite，不会把静态工具路径送到错误的 API。

> 当前工作区不是预先初始化的 Git 仓库；不在本任务中自动初始化或提交 Git 历史。
