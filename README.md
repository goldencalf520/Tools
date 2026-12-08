# 金牛工作台

一个可部署到 Vercel 的中文创作工具工作台。主站采用原生 HTML、CSS 与 JavaScript，工具清单由 `public/data/tools.json` 管理；所有工具都提供可直接打开的网页界面。浏览器端工具完全在主站运行，需要独立后端服务的项目则把原前端嵌入工作台，同时保留后端源码并标注运行边界。

## 页面结构

- `/`：金牛工作台 landing 首页，介绍工作台并进入工具目录。
- `/tools/`：完整工具目录，支持搜索、分类、收藏和最近使用。
- `/tools/<slug>/`：工具运行入口或独立服务说明页。
- `integrations/`：工具的后端与原始前端源码，供独立部署或重新构建使用。

整体采用石白、墨绿和克制金色的明亮主题。浏览器内工具保留各自原来的界面风格，外层导航和说明页统一使用工作台主题。

## 当前工具

| 工具 | 入口 | 主站状态 | 数据与运行方式 |
| --- | --- | --- | --- |
| 思维画布 | `/tools/ai-canvas/` | 独立服务界面 | 前端嵌入工作台，画布与对话由 `integrations/ai-canvas/` 的 Node 服务保存 |
| Prompt 卡片库 | `/tools/prompt-cards/` | 浏览器可用 | 卡片保存在本机浏览器 |
| 小满账本 | `/tools/keep-diary/` | 浏览器可用 | 账本保存在本机浏览器 |
| 语速练习 | `/tools/voice-speed/` | 浏览器可用 | 内置朗读素材离线可用，在线素材源为可选项 |
| 视频链接下载器 | `/tools/video-downloader/` | 独立服务界面 | 前端嵌入工作台，下载由 `integrations/` 中的独立 Node 服务执行 |
| 微信读书导出 | `/tools/weread-export/` | 独立服务界面 | 前端嵌入工作台，抓取与导出由 `integrations/weread-web-node/` 的 Node 服务执行 |
| 霓虹斗魂 | `/tools/neon-clash/` | 浏览器可用 | 运行 Vite 静态构建，源码与锁文件保存在 `integrations/neon-clash/` |

## 本地验证

需要 Node.js 20 或更高版本。项目没有运行时第三方依赖：

```bash
npm test
npm run build
```

`npm run build` 会检查工具字段、唯一 slug、HTTPS 外链、本地入口、源码路径和 `integrations/` 中是否误带凭证、数据、依赖、二进制或压缩包。

需要本机预览时，可用 Python 标准库托管静态目录：

```bash
python3 -m http.server 4173 --directory public
# 首页 http://localhost:4173
# 工具目录 http://localhost:4173/tools/
```

## 部署到 Vercel

1. 将项目推送到自己的 Git 仓库，然后在 Vercel 中导入。
2. Framework Preset 选择 **Other**。
3. Install Command 使用 `npm install`，Build Command 使用 `npm run build`。
4. Output Directory 使用 `public`。该值已写在 `vercel.json` 中。
5. 主站不需要数据库、环境变量或 Serverless API。外部工具的在线地址由各自独立服务维护。

主站仅将 `public/` 作为发布产物。`integrations/` 中 AI Canvas、视频下载器与微信读书的后端源码不会作为网站静态页面公开；三个工具的前端副本已放在 `public/tools/<slug>/app/`，可直接在工作台中打开界面，但实际功能需要后端服务，请按其目录内 README 配置并自行处理认证、持久化和平台条款。

## 添加工具

进入 `/tools/` 后，右上角「添加工具」可查看注册表示例。完整步骤、`mode`、封面配色和路径校验要求见 [`docs/TOOL-ADDING.md`](docs/TOOL-ADDING.md)。每次变更后运行 `npm test && npm run build`。

## 数据与使用边界

- 收藏与最近使用保存在当前浏览器的 `localStorage`，不会跨设备同步。
- 本地工具都运行在同一站点 origin。`localStorage` 不会上传，但同源脚本可读取共享存储；不要在这些工具中保管密码、Cookie、API Key 或其他敏感数据。
- 小满账本、Prompt 卡片和语速练习的数据不会上传到目录主站。
- 思维画布与视频下载器的独立地址可能变更；请只下载你有权保存的内容并遵守平台条款与版权规则。
- 微信读书导出会处理 Cookie 和书籍内容，只导出本人合法拥有阅读权限的书籍；独立服务必须设置 `WEREAD_ACCESS_PASSWORD`，且不得公开暴露。
- 项目迁入时没有复制 `.env`、真实 `data/`、浏览器配置、`node_modules/`、下载二进制或生成压缩包。
