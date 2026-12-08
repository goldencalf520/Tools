# 集成源码目录

本目录保存工具的后端与原始前端源码，供独立部署或重新构建使用。Vercel 主站只输出 `public/` 静态文件，不会自动启动这里的 Express/Node 服务；三个服务类工具的前端副本已放入 `public/tools/<slug>/app/`，可在工作台中直接打开界面，但不会暴露这里的后端源码。

## 来源与运行边界

| 目录 | 来源 | 主要内容 | 单独运行要求 |
| --- | --- | --- | --- |
| `ai-canvas/` | `/Users/nitai/Documents/Xiaohongshu/ai-canvas` | Node 20 服务、思维画布前端、SSE/LLM/XHS 模块 | Node 20；可选 OpenAI 兼容模型变量；本地 JSON 存储。公开使用前需要鉴权和持久化 |
| `video-link-downloader/` | `/Users/nitai/Documents/Xiaohongshu/Demo` | 小红书、B 站与 YouTube 下载器服务及静态前端 | Node 20；yt-dlp/ffmpeg；临时文件与长下载任务 |
| `video-link-downloader/youtube-downloader-vercel/` | `Demo/youtube-downloader-vercel` | 单独的 YouTube Serverless 前端、函数、二进制准备脚本 | 必须按其 README 单独部署；构建会准备 yt-dlp/ffmpeg；不能作为主站的默认 API |
| `weread-web-node/` | `/Users/nitai/Documents/Xiaohongshu/weread-web-node` | Express、Playwright 抓取、任务队列、书籍导出 | Node 20、Chromium、长时间任务、持久文件和强访问密码；前端已嵌入工作台，后端需独立部署 |
| `neon-clash/` | `/Users/nitai/Documents/Xiaohongshu/quan-huang` | 霓虹斗魂 React/Vite 源码、锁文件与构建脚本；`HashRouter` 支持嵌套静态路径 | 在此目录单独执行 `npm install` / `npm run build`，再将 `dist/` 复制到 `public/tools/neon-clash/app/`；主站不安装这套依赖 |

## 安全与隐私处理

迁入时仅复制源码、项目文档和静态运行所需的游戏构建产物；排除了 `node_modules/`、实际 `.env`、真实 `data/`、Chromium 配置、下载文件、构建截图和压缩包。`.env.example` 仅作为空值配置模板保留。

- AI Canvas 的本地画布数据没有迁入，避免把对话和个人笔记放入公开部署目录。
- 微信读书的 Cookie、任务数据和书籍文件没有迁入。
- 视频下载器的 yt-dlp/ffmpeg 可执行文件没有迁入；Vercel 版本保留了构建期准备脚本，部署时须单独按它自己的说明配置。
- KeepDiary 与 PromptCards 的页面代码放在 `public/tools/<slug>/app/`，用户记录仍只保存在浏览器，不会作为服务器数据发布。

## 添加工具源码

- 可独立静态运行的 HTML/CSS/JS：将入口与资源放到 `public/tools/<slug>/app/`，入口壳页放在 `public/tools/<slug>/index.html`，然后更新 `public/data/tools.json`。
- 需要 Node、浏览器自动化、子进程或持久存储的项目：把后端与原始前端源码放在 `integrations/<slug>/`，将前端副本（HTML/CSS/JS，路径改为相对引用）放到 `public/tools/<slug>/app/`，创建 `public/tools/<slug>/index.html` iframe 壳页，并在壳页标注后端服务边界。工具记录用 `local` 模式，`source` 指向 `integrations/<slug>/`，卡片状态会显示为「独立服务界面」。
- 不要在 `public/`、工具清单或页面中写入 API Key、账号 Cookie 或用户个人数据。
