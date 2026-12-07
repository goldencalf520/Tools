# 思维画布 · AI Canvas

把 AI 对话从「一条时间线」变成「一张会分叉的地图」。

每个想法是一张卡片，卡片里是一段**有边界**的对话；想到别处去，就从这里长出一张新卡片，两张卡片之间留下一条血缘连线。每条卡片都能独立看到属于自己的完整对话。

**线上地址：** <https://37lh2rbozpskgto3xd4.traesite.cn>（所有人可见）

---

## 快速开始

需要 Node.js 20+，无任何第三方依赖：

```bash
npm start                        # 默认 http://localhost:8000
# 或指定端口与数据目录
PORT=8000 CANVAS_DATA_DIR=./data node server.js
```

打开页面 → 点「载入示例画布」→ 双击空白新建卡片 → 在右侧面板里说话。

数据默认写入 `data/canvas.json`；目录不可写时自动降级到系统临时目录。

### 接入真实模型

没有密钥时使用**本地模拟流**（有打字节奏，但不是真模型）。接真模型只要三个环境变量，任何 OpenAI 兼容接口都行：

```bash
cp .env.example .env
LLM_API_KEY=sk-xxxx
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_MODEL=deepseek-chat
npm start
```

启动后右上角徽章会显示当前引擎状态。

---

## 一键部署（Trae FunctionWeb / Node.js 20）

部署契约已内置，不需要手动安装依赖或改任何配置：

| 文件 | 作用 |
|---|---|
| `build.sh` | 检查 Node 20、对全部 JS 做语法检查、产出 `dist/` |
| `run.sh` | 读取平台注入的 `PORT`，`exec node server.js` |
| `deploy.execution.json` | runtime `nodejs20`、build/start 脚本、输出目录、端口 8000 |
| `GET /api/health` | 部署后的存活探针与运行信息 |

一键部署链路自检：

```bash
npm run verify     # 26 项全链路断言：文件 / 构建 / 启动 / API / SSE / 落库 / 导出 / XHS
```

当前线上版本：Deployment `dep_6b040d9042bc43c361e50bfc`（v2），状态成功，FunctionWeb 运行于 Node.js v20.20.0。

> 线上实例的 `data/` 为只读打包目录，存储会自动降级到 `/tmp/ai-canvas`。实例重启后画布数据会重置，请在本地或挂载持久卷的环境保存重要内容。

---

## 小红书内容工厂

顶部工具栏点「小红书」打开工作台，流程全部在一个弹窗里完成：

1. **功能点实测**：9 个功能点各自跑 `verify()`，只把真实可用的能力写进文案；
2. **内容规划**：标题三选一、封面两行大字、正文七段、6–10 个标签、置顶评论；
3. **4 图生成**：封面 + STEP 01/02/03，1080×1440、PNG sRGB、单图 < 2MB；
4. **SOP 校验**：结构、字数、标签、标注数量、图例、入口一致性、违禁词等逐项检查；
5. **一键导出**：ZIP 内含 4 张成图、`发布文案.md`、`校验报告.md`。

命令行同样可用：

```bash
npm run xhs -- --entry https://37lh2rbozpskgto3xd4.traesite.cn --out xhs-publish
```

产物目录 `xhs-publish/`，压缩包 `xhs-publish.zip`。当前构建结果：**SOP 校验 38/38 通过，4/4 张图渲染成功**。

线上运行环境没有 Chrome，因此 `xhs-assets/publish/` 内置了同一入口与标题的预渲染成图。只要入口和标题不变，线上导出仍会返回 4 张真实 1080×1440 PNG；改动标题后会自动回退为导出 HTML，并如实标注未出图。

配图规范：珊瑚红 `#FF4D2E` / 奶油白 `#F7F2E9` / 近黑 `#151515`，PingFang SC 900，64px 安全边距；步骤图使用 4px 高亮框、10% 填充、7px 外圈、40px 编号圆与图例，每图 3–4 个标注。

---

## 怎么用

| 操作 | 结果 |
|---|---|
| 双击空白 / `N` / 「＋ 卡片」 | 新建一张卡片 |
| 单击卡片 | 右侧打开这张卡片**独立的对话** |
| 悬停 AI 回复 →「⤴ 从这句延伸」 | 以那句话为种子长出子卡片 |
| 拖动卡片右侧圆点 → 空白处 | 在落点长出新卡片（位置即语义） |
| 拖动圆点 → 另一张卡片 | 建立虚线**引用**（跨分支关联） |
| 双击卡片标题 / 面板标题 | 重命名 |
| `⌘K` / `/` | 搜索标题与对话内容 |
| 滚轮 / 拖空白 | 缩放 / 平移 |
| `Delete` | 删除选中卡片（会二次确认） |
| 顶部「小红书」 | 生成、校验、导出小红书图文 |

---

## 三个核心设计

**1. 血缘是树，引用是图，分开存**
`cards.parent_id` 构成唯一的父子关系；`edges.type='ref'` 表达任意关联。合成一个字段，后面做「分支合并」会很难改。

**2. 边界就是上下文**
一张卡片只装一件事。所以 AI 的注意力不会被无关分支稀释，回看也只需要读一屏。代价是卡片会变多 —— 因此标题由首轮输入自动生成，用户只在需要时改写。

**3. 上下文选择性继承**
子卡片不继承父卡片的全部历史。系统只把祖先的「标题 + 起点 + 结论」压成摘要注入 system prompt（见 `lib/context.js`），细节留在各自卡片里。否则深度到第五层，每张卡片都背着整个家族的记忆，成本指数爆炸。

---

## 目录结构

```
ai-canvas/
├── server.js            Node 20 HTTP 服务：API + SSE + 静态资源 + XHS 路由
├── lib/
│   ├── store.js         JSON 持久层（canvas / cards / messages / edges）
│   ├── context.js       上下文拼装：血缘摘要 + 种子 + 当前 thread
│   ├── llm.js           OpenAI 兼容流式 + 本地模拟降级
│   ├── canvas-export.js 按血缘树导出 Markdown
│   ├── zip.js           零依赖 ZIP（store 模式 + CRC32）
│   └── xhs/             功能点实测 / 内容规划 / HTML 渲染 / SOP 校验 / 导出
├── web/                 前端：画布、卡片、连线、面板、小红书工作台
├── scripts/             验证、截图、XHS 构建脚本
├── xhs-assets/shots/    真实 UI 截图（空状态 / 总览 / 对话）
├── xhs-publish/         最终小红书交付物（4 图 + 文案 + 报告）
├── build.sh / run.sh / deploy.execution.json
└── data/                本地 JSON 数据（自动生成，已 gitignore）
```

## 数据模型

```
canvas  id, title
card    id, canvas_id, parent_id, title, x, y, origin_quote
message id, card_id, role(user|assistant), content, seq, ts
edge    id, canvas_id, from_card, to_card, type(branch|ref)
```

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 存活探针：版本、Node、运行时、存储、模型 |
| GET | `/api/bootstrap` | 画布 + 卡片 + 连线 + 模型状态 |
| GET | `/api/canvas/{id}` | 画布全量 |
| PATCH | `/api/canvas/{id}` | 重命名 |
| GET | `/api/canvas/{id}/export` | 导出 Markdown（按血缘树） |
| POST | `/api/canvas/{id}/demo` | 载入示例画布 |
| POST | `/api/cards` | 新建卡片（带 parent 时自动建 branch 边） |
| PATCH | `/api/cards/{id}` | 改标题 / 坐标 |
| DELETE | `/api/cards/{id}` | 删除（子卡片保留，血缘断开） |
| GET | `/api/cards/{id}/thread` | 该卡片全部消息 + 血缘路径 |
| POST | `/api/cards/{id}/messages` | 发消息，返回 SSE 流 |
| POST | `/api/edges` | 建引用连线 |
| GET | `/api/search?canvas_id=&q=` | 搜索（标题优先） |
| GET | `/api/xhs/status` | XHS 素材与渲染能力状态 |
| GET | `/api/xhs/plan` | 当前内容规划预览 |
| POST | `/api/xhs/preview` | 4 页 HTML + SOP 校验 |
| POST | `/api/xhs/validate` | 仅校验 |
| POST | `/api/xhs/export` | 渲染 4 图并导出 ZIP |

SSE 事件：`start` → `delta`(可多次) → `done` / `error`。

---

## 验收记录

- `npm run verify`：**26/26 通过**（文件契约、构建、启动、health、首页、bootstrap、建卡、SSE、落库、分支、连线、搜索、Markdown、XHS status/preview/export）。
- `npm run xhs`：**SOP 校验 38/38 通过**，4 张 1080×1440 PNG，封面 228KB / 步骤图 147–269KB，均 < 2MB。
- 线上：`/api/health` 返回 200（Node v20.20.0），首页 200，`/api/xhs/preview` 36/36 通过；`/api/xhs/export` 返回 200、ZIP 916KB，内含 4 张 1080×1440 PNG 与两份 Markdown，校验 38/38。

## 已知边界

- **单画布**：目前只有一个默认画布，多画布切换未做。
- **无鉴权**：公网链接可访问但无账号体系，请勿放入敏感内容。
- **线上存储为临时目录**：实例重启会重置，重要内容请导出 Markdown。
- **同时只能生成一条回复**：切换卡片时旧流继续跑，但新卡片要等它结束。
- **删除无撤销**：只有二次确认。
- **大规模**：几百张卡片 DOM 渲染无压力；上千张需要换 Canvas/WebGL 渲染。
