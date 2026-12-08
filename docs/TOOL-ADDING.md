# 添加与扩展工具

金牛工作台的 `/` 是 landing 首页，`/tools/` 是工具目录。工具目录不依赖硬编码卡片：所有目录卡片都由 `public/data/tools.json` 驱动，页面从字段自动生成导航、搜索项、封面、状态和操作链接。

首页目前精选思维画布、Prompt 卡片库和霓虹斗魂三张卡片。新增工具会自动出现在 `/tools/` 目录；如果要让新工具登上 landing 首页，复制 `public/index.html` 中的 `data-tool-card` 结构，并把 `data-tool-card` 改成新工具的 slug。

## 最小字段

```json
{
  "slug": "my-tool",
  "name": "新工具",
  "summary": "一句话说明它能做什么。",
  "category": "内容创作",
  "tags": ["写作", "小红书"],
  "icon": "新",
  "cover": "violet",
  "mode": "local",
  "href": "/tools/my-tool/",
  "launchUrl": null,
  "source": "public/tools/my-tool/app"
}
```

必填值由 `scripts/catalog-validation.mjs` 校验；`slug` 仅使用小写字母、数字和连字符，并且唯一。`href` 固定在 `/tools/` 下，`source` 必须是项目内相对路径。

## 选择运行模式

### `local`

适用于不需要服务器的 HTML/CSS/JavaScript 工具。放置原应用资源：

```text
public/tools/my-tool/
├── index.html       # 工具壳页，包含返回目录链接
└── app/
    ├── index.html   # 原应用入口
    └── ...          # CSS、脚本和静态资源
```

壳页可复用 `public/assets/tool-frame.css`。如果工具使用本机存储，写清楚数据只保存在浏览器且不会同步。

本地工具通过同源 iframe 运行，且不使用 sandbox，因为多数原应用依赖 `localStorage`。因此仅接入你信任的源码：同源工具可以读取同一站点存储并访问嵌入页面。对不受信任的工具，请部署到独立 origin 并使用 `external` 模式，不要直接放进 `public/tools/`。

### `local`（含独立服务界面）

适用于纯浏览器工具，也适用于前端可嵌入、但需要独立后端才能完成实际操作的工具。两种情况都把应用资源放到 `public/tools/<slug>/app/`，壳页用 iframe 加载 `./app/index.html`。

对于需要独立后端的项目，原前端副本来自 `integrations/<slug>/`，需要把绝对路径改为相对路径（例如 `/styles.css` → `./styles.css`）。工具记录的 `mode` 用 `local`，`launchUrl` 为 `null`，`source` 指向 `integrations/<slug>/`；目录卡片会显示「独立服务界面」。壳页保留一条简短提示说明后端依赖与凭据风险，但不要再放整段安装命令。

### `external`

适用于只提供外链、不嵌入界面的服务。`href` 指向本仓库中的说明页，`launchUrl` 指向外部工具并且必须为 HTTPS。说明页应写明服务是否有账号、数据存储在哪里、当前链接失效时如何更新；主站不会替外部服务提供 API 或存储。

## 配色与测试

`cover` 只接受：`violet`、`teal`、`amber`、`coral`、`cobalt`、`mint`、`rose`。如需新增配色，先在 `catalog-core.mjs` 的 allowlist 与 `catalog.css` 中添加，再增加相应测试。

添加完卡片和页面后运行：

```bash
npm test
npm run build
```

完整性校验会失败并指出缺失的本地入口、源码路径、非法 URL 或意外迁入的 `.env`、`data/`、`node_modules/`、`bin/`、压缩包。
