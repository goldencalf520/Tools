# YouTube 视频下载器（Vercel 版）

粘贴 YouTube 链接，下载 **MP4 视频** 或 **MP3 音频**。原生 Node.js Serverless 函数 + 纯静态前端，无数据库、无框架依赖，可直接部署到 Vercel。

> 仅用于个人学习与内容备份，请遵守 YouTube 服务条款与版权规定，勿用于商业传播。

---

## 目录

- [功能特性](#功能特性)
- [技术架构](#技术架构)
- [目录结构](#目录结构)
- [本地开发与测试](#本地开发与测试)
- [部署到 Vercel](#部署到-vercel)
- [环境变量说明](#环境变量说明)
- [获取 YouTube Cookie（推荐）](#获取-youtube-cookie推荐)
- [API 说明](#api-说明)
- [平台限制与行为](#平台限制与行为)
- [常见问题排查](#常见问题排查)
- [安全与合规](#安全与合规)

---

## 功能特性

- **MP4 视频**：仅选择 H.264 视频轨 + AAC 音频，兼容性最好；服务端用 ffmpeg 合并音视频并流式输出，常见最高 1080p。
- **MP3 音频**：支持 320 / 192 / 128 kbps，ffmpeg 实时转码，不落盘。
- **链接兼容**：`youtube.com/watch`、`youtu.be` 短链、`/shorts/`、`/live/` 回放、`/embed/`、`music.youtube.com`。
- **体验细节**：解析后展示封面、标题、作者、时长、各清晰度预估大小；支持粘贴板一键读取。
- **稳定性**：解析结果与直链进程内缓存、IP 限流、单实例并发限制、结构化中文错误提示、`/api/health` 健康检查。
- **流式传输**：下载响应边处理边输出，不受 Vercel 非流式响应 4.5 MB 限制。
- **可配置**：Cookie、代理、yt-dlp 版本、播放器客户端、限流参数均可通过环境变量调整。

## 技术架构

```
浏览器（public/ 静态页）
        │  GET /api/info       解析视频信息
        │  HEAD /api/download  下载预检（提前暴露错误）
        │  GET  /api/download  流式下载
        ▼
Vercel Serverless Functions（Node.js 20+）
        │
        ├─ yt-dlp   解析页面 / 获取带签名的媒体直链
        └─ ffmpeg   合并 MP4 音视频 / 转码 MP3
                     │
                     ▼
              HTTP 流式响应 → 浏览器
```

关键设计：

1. **构建期准备二进制**：`scripts/setup-binaries.mjs` 在 `npm install` 时按平台下载 yt-dlp 与 ffmpeg 到 `bin/`，`vercel.json` 通过 `includeFiles: "bin/**"` 将整个目录打包进函数；项目本身没有 npm 运行时依赖。
2. **不落盘**：MP4 合并与 MP3 转码都把 ffmpeg 的 `stdout` 直接写入 HTTP 响应，避免 Serverless 临时磁盘与冷启动开销。
3. **首字节后再发响应头**：ffmpeg 在产出第一段数据前失败时，仍能返回 JSON 错误而不是损坏的文件。
4. **直链由 yt-dlp 解析**：签名、n-sig、CDN 线路都由 yt-dlp 处理，兼容性优于手写解析。
5. **预检接口**：前端先发 `HEAD` 请求完成解析与校验，成功后再触发浏览器原生下载，避免把错误 JSON 当文件下载。

## 目录结构

```
youtube-downloader-vercel/
├── api/
│   ├── info.js               # 解析视频信息与可选格式
│   ├── download.js           # 下载预检 + 流式下载
│   └── health.js             # 引擎健康检查
├── lib/
│   ├── errors.js             # 统一异常与 yt-dlp 报错映射
│   ├── formats.js            # 格式整理、清晰度选择器、体积估算
│   ├── rate-limit.js         # IP 限流与并发限制
│   ├── stream.js             # HTTP 流式输出（直连代理 / ffmpeg）
│   ├── ytdlp.js              # yt-dlp 定位、参数、缓存、Cookie
│   └── youtube.js            # 链接校验与归一化
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── scripts/
│   ├── setup-binaries.mjs    # 构建期下载 yt-dlp 与 ffmpeg
│   └── dev-server.mjs        # 零依赖本地开发服务器
├── bin/                      # 构建时生成 yt-dlp / ffmpeg（已 gitignore）
├── .env.example
├── .vercelignore
├── package.json
├── vercel.json
└── README.md
```

## 本地开发与测试

### 1. 环境要求

- Node.js **20 或更高版本**（`node -v` 检查）
- 可访问 GitHub 与 YouTube 的网络

### 2. 安装依赖

```bash
cd youtube-downloader-vercel
npm install
```

安装过程会自动执行 `postinstall`，从 GitHub 下载当前平台的 yt-dlp（约 30 MB）和 ffmpeg（约 70 MB）到 `bin/`。项目没有 npm 运行时依赖，检查 `bin/` 下是否出现 `yt-dlp` 与 `ffmpeg` 两个文件即可。

如果下载失败或网络较慢：

```bash
# 固定版本后重试（推荐生产环境固定，避免上游更新导致行为变化）
YTDLP_VERSION=2026.10.26 FFMPEG_RELEASE=b6.1.1 npm install

# 使用镜像或自定义下载地址（值必须是完整 URL）
YTDLP_DOWNLOAD_URL=https://your-mirror/yt-dlp_macos \
FFMPEG_DOWNLOAD_URL=https://your-mirror/ffmpeg-darwin-arm64.gz \
npm install

# 或手动下载对应平台二进制，放到 bin/ 并赋予执行权限
# yt-dlp:  https://github.com/yt-dlp/yt-dlp/releases
# ffmpeg:  https://github.com/eugeneware/ffmpeg-static/releases
chmod 755 bin/yt-dlp bin/ffmpeg
```

macOS 如果提示「无法验证开发者」：

```bash
xattr -d com.apple.quarantine bin/yt-dlp bin/ffmpeg 2>/dev/null || true
```

> macOS 首次执行新下载的二进制会触发系统安全校验，可能等待数十秒，属于正常现象；构建脚本已把校验超时放宽到 120 秒。

### 3. 配置环境变量（可选）

```bash
cp .env.example .env.local
```

按需填写 Cookie / 代理；不配置也可以直接跑通公开视频。

### 4. 启动本地服务器

```bash
npm run dev
```

打开 <http://localhost:3000>。

本地脚本同时托管静态页面与 `api/` 函数，行为与 Vercel 基本一致，无需安装 Vercel CLI。若想完全模拟 Vercel 运行时：

```bash
npx vercel dev
```

### 5. 验证

```bash
# 引擎健康检查：应返回 ok: true，并显示 yt-dlp / ffmpeg 版本
curl -s http://localhost:3000/api/health

# 解析视频
curl -s "http://localhost:3000/api/info?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ"

# 下载 MP3（保存到文件）
curl -L "http://localhost:3000/api/download?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ&format=mp3&bitrate=192" -o test.mp3

# 下载 MP4
curl -L "http://localhost:3000/api/download?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ&format=mp4&quality=720" -o test.mp4
```

然后用 `ffprobe test.mp3` / `ffprobe test.mp4` 检查文件是否完整。

## 部署到 Vercel

### 方式一：Git 仓库导入（推荐）

1. 将本项目推送到 GitHub / GitLab / Bitbucket：

   ```bash
   git init
   git add .
   git commit -m "feat: youtube downloader for vercel"
   git remote add origin <你的仓库地址>
   git push -u origin main
   ```

   `bin/`、`node_modules/` 已在 `.gitignore` 中，不需要提交。

2. 打开 [Vercel Dashboard](https://vercel.com/new)，导入该仓库。

3. 配置：

   | 配置项 | 值 |
   | --- | --- |
   | Framework Preset | **Other** |
   | Root Directory | 若仓库根目录就是本项目，保持默认；若是子目录，选择 `youtube-downloader-vercel` |
   | Build Command | 留空（默认会执行 `npm run build`，再次确认二进制就绪） |
   | Output Directory | 留空（`public/` 会被自动托管） |
   | Install Command | 默认 `npm install` |

4. 在 **Environment Variables** 中按需添加变量（至少建议配置 `YOUTUBE_COOKIES_BASE64`，见下文）。

5. 点击 **Deploy**。构建日志中应能看到：

   ```
   [setup] yt-dlp xxxx.xx.xx 已就绪：bin/yt-dlp
   [setup] ffmpeg x.x.x 已就绪：bin/ffmpeg
   ```

6. 部署完成后访问：

   - 首页：`https://<你的域名>/`
   - 健康检查：`https://<你的域名>/api/health`

   当 `/api/health` 返回 `ok: true` 且 `engines.ytdlp`、`engines.ffmpeg` 都有值时，即可正常下载。

> 修改环境变量后需要 **Redeploy** 才会生效。

### 方式二：Vercel CLI

```bash
npm i -g vercel
vercel login

cd youtube-downloader-vercel
vercel          # 部署预览环境
vercel --prod   # 部署生产环境
```

CLI 部署同样会在云端执行 `npm install` → `postinstall` 下载 Linux 版 yt-dlp 与 ffmpeg，因此本地的 `bin/` 不需要上传（`.vercelignore` 已排除）。

### 构建与打包说明

- `vercel.json` 中 `functions["api/*.js"]` 配置了：
  - `memory: 1024`：ffmpeg 合并/转码需要一定内存。
  - `maxDuration: 300`：Hobby 计划允许的最大执行时长。
  - `includeFiles: "bin/**"`：确保构建期下载的 `bin/yt-dlp` 与 `bin/ffmpeg` 被打进函数包。
- Vercel 单个函数解压后上限约 250 MB；本项目的 yt-dlp（约 30 MB）+ ffmpeg（约 70 MB）约 100 MB，在此范围内。
- 构建阶段需要能访问 `github.com` 下载二进制；若构建环境网络受限，请设置 `YTDLP_DOWNLOAD_URL` / `FFMPEG_DOWNLOAD_URL` 指向镜像。
- 首次请求会冷启动并初始化引擎，通常需要 1–5 秒。

## 环境变量说明

在 Vercel 项目 **Settings → Environment Variables** 中配置；本地写入 `.env.local`。

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `YOUTUBE_COOKIES_BASE64` | 建议 | 空 | 登录后 `cookies.txt` 的 Base64。云端 IP 被要求验证登录时必配，详见下一节 |
| `YOUTUBE_COOKIES_FILE` | 否 | 空 | 本地调试用的 cookies.txt 绝对路径（Vercel 上不可用） |
| `YTDLP_PROXY` | 否 | 空 | yt-dlp 代理，如 `http://127.0.0.1:7890`、`socks5://user:pass@host:port` |
| `YTDLP_VERSION` | 否 | `latest` | 构建时下载的 yt-dlp 版本，建议生产环境固定版本避免上游变更 |
| `YTDLP_PATH` | 否 | 空 | 自定义 yt-dlp 可执行文件路径 |
| `FFMPEG_RELEASE` | 否 | `b6.1.1` | 构建时下载的 ffmpeg release 标签 |
| `FFMPEG_PATH` | 否 | 空 | 自定义 ffmpeg 路径（默认使用构建期下载的 `bin/ffmpeg`） |
| `YTDLP_DOWNLOAD_URL` | 否 | 空 | 覆盖 yt-dlp 二进制下载地址（GitHub 受限时用镜像） |
| `FFMPEG_DOWNLOAD_URL` | 否 | 空 | 覆盖 ffmpeg 二进制下载地址（GitHub 受限时用镜像） |
| `YOUTUBE_PLAYER_CLIENTS` | 否 | 空 | yt-dlp 的 `player_client`，如 `default,android_vr,web_safari`；解析异常时可尝试切换 |
| `JS_RUNTIME` | 否 | `node` | yt-dlp 解析 YouTube 签名所用的 JS 运行时；设为 `off` 可关闭 |
| `MAX_CONCURRENT_DOWNLOADS` | 否 | `2` | 单个函数实例允许同时进行的下载数 |
| `DOWNLOAD_RATE_LIMIT` | 否 | `20` | 每个 IP 在限流窗口内允许的下载请求数（HEAD + GET 都计数） |
| `DOWNLOAD_RATE_WINDOW_MS` | 否 | `600000` | 下载限流窗口（毫秒），默认 10 分钟 |
| `INFO_RATE_LIMIT` | 否 | `40` | 每个 IP 每分钟允许的解析请求数 |
| `YTDLP_INFO_TIMEOUT_MS` | 否 | `60000` | 解析视频信息超时 |
| `YTDLP_STREAM_TIMEOUT_MS` | 否 | `60000` | 获取媒体直链超时 |
| `FFMPEG_START_TIMEOUT_MS` | 否 | `30000` | ffmpeg 首字节超时 |
| `DEBUG_YTDLP` | 否 | 空 | 设为 `1` 时，错误响应与日志会附带 yt-dlp / ffmpeg 原始报错（排障用，生产注意关闭） |

## 获取 YouTube Cookie（推荐）

Vercel 的机房 IP 很容易触发 YouTube 的「Sign in to confirm you're not a bot」。配置一个已登录账号的 Cookie 通常可以解决。

1. 用 Chrome / Edge 登录 YouTube。
2. 安装浏览器扩展 **Get cookies.txt LOCALLY**（或同类可导出 Netscape 格式的扩展）。
3. 打开 `https://www.youtube.com`，导出 `cookies.txt`（Netscape 格式）。
4. 转成 Base64 单行字符串：

   ```bash
   # macOS / Linux
   base64 -i cookies.txt | tr -d '\n'

   # Windows PowerShell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("cookies.txt"))
   ```

5. 在 Vercel 中添加环境变量 `YOUTUBE_COOKIES_BASE64`，值为上一步输出。
6. **Redeploy** 使变量生效。

注意事项：

- 建议使用小号，Cookie 泄露等同于账号登录态泄露。
- Cookie 会过期，失效后重新导出并更新变量。
- Cookie 只写入函数实例的 `/tmp`（权限 600），不会出现在日志或响应中。

## API 说明

### `GET /api/info?url=<视频链接>`

返回视频元信息与可下载选项。

```json
{
  "ok": true,
  "video": {
    "id": "dQw4w9WgXcQ",
    "title": "视频标题",
    "author": "频道名",
    "duration": 213,
    "durationText": "3:33",
    "thumbnail": "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    "isLive": false
  },
  "options": {
    "mp4": [
      { "height": 1080, "label": "1080p", "size": 85234176, "sizeText": "81.3 MB", "needsMux": true, "recommended": true },
      { "height": 720, "label": "720p", "size": 42123456, "sizeText": "40.2 MB", "needsMux": true }
    ],
    "mp3": [
      { "bitrate": 320, "label": "320 kbps", "size": 8520000, "sizeText": "8.1 MB" },
      { "bitrate": 192, "label": "192 kbps", "size": 5112000, "sizeText": "4.9 MB", "recommended": true },
      { "bitrate": 128, "label": "128 kbps", "size": 3408000, "sizeText": "3.3 MB" }
    ]
  }
}
```

### `HEAD|GET /api/download`

| 参数 | 说明 |
| --- | --- |
| `url` | 必填，YouTube 视频链接 |
| `format` | `mp4`（默认）或 `mp3` |
| `quality` | MP4 清晰度，如 `1080`、`720`；不传则默认不超过 1080p 的最高可用值 |
| `bitrate` | MP3 比特率，`320` / `192` / `128`，默认 `192` |

- `HEAD`：只做解析与校验，成功返回 `200` 与下载响应头，不传输文件，供前端预检。
- `GET`：流式返回媒体文件，响应带 `Content-Disposition: attachment`。

错误响应统一为：

```json
{
  "ok": false,
  "code": "YOUTUBE_BOT_CHECK",
  "message": "YouTube 要求验证登录状态，暂时无法解析该视频",
  "hint": "请在 Vercel 环境变量中配置 YOUTUBE_COOKIES_BASE64 ..."
}
```

常见错误码：

| 错误码 | HTTP | 含义 |
| --- | --- | --- |
| `EMPTY_URL` / `INVALID_URL` / `INVALID_VIDEO_ID` | 400 | 链接为空或无法识别 |
| `UNSUPPORTED_SITE` | 400 | 非 YouTube 链接 |
| `PLAYLIST_UNSUPPORTED` | 400 | 播放列表链接 |
| `LIVE_UNSUPPORTED` | 400 | 直播 / 即将开始 |
| `NO_MP4_FORMAT` | 415 | 该视频没有 H.264 编码的 MP4，可改用 MP3 |
| `VIDEO_UNAVAILABLE` | 404 | 视频删除、私密或不可用 |
| `MEMBERS_ONLY` / `AGE_RESTRICTED` / `GEO_BLOCKED` | 403 | 会员 / 年龄 / 地区限制 |
| `YOUTUBE_BOT_CHECK` | 502 | 云端 IP 被要求登录验证，配置 Cookie 可解决 |
| `RATE_LIMITED` / `TOO_MANY_STREAMS` | 429 | 触发限流或并发上限 |
| `UPSTREAM_TIMEOUT` / `ENGINE_TIMEOUT` / `FFMPEG_TIMEOUT` | 504 | 解析或处理超时 |
| `ENGINE_MISSING` / `FFMPEG_MISSING` | 503 | 二进制未打包成功 |
| `MEDIA_URL_EXPIRED` | 502 | 媒体直链过期，重新解析即可 |

### `GET /api/health`

```json
{
  "ok": true,
  "engines": { "ytdlp": "2026.10.26", "ffmpeg": "8.1.2" },
  "runtime": "v20.x.x",
  "region": "hkg1",
  "timestamp": "2026-11-23T00:00:00.000Z"
}
```

## 平台限制与行为

| 限制 | 说明 | 对本项目的影响 |
| --- | --- | --- |
| 非流式响应 4.5 MB | Vercel 的限制只针对非流式响应；流式响应不受此限制 | 下载走流式输出，可传输大文件 |
| 函数最长 300 秒 | Hobby / Pro 默认均为 300 秒 | 超长视频或极慢网络可能超时，建议降低清晰度 |
| 函数包 250 MB（解压） | 包含 Node 运行时与依赖 | yt-dlp + ffmpeg 约 100 MB，满足要求 |
| 无持久磁盘 | `/tmp` 仅实例内临时可用 | 下载全程不落盘 |
| 机房 IP 风控 | YouTube 可能要求登录验证 | 配置 `YOUTUBE_COOKIES_BASE64` 或 `YTDLP_PROXY` |
| 实例级缓存与限流 | 多实例之间不共享 | 限流为近似保护，非精确全局配额 |
| MP4 兼容格式 | 为保证可播放性，仅选择 H.264 视频轨 | 常见最高 1080p；更高分辨率通常只有 VP9/AV1，不会出现在 MP4 选项中 |

## 常见问题排查

### 1. 解析提示「YouTube 要求验证登录状态」

说明 Vercel 出口 IP 触发了风控。按 [获取 YouTube Cookie](#获取-youtube-cookie推荐) 配置 `YOUTUBE_COOKIES_BASE64`，重新部署后再试。若仍失败，可尝试：

- 设置 `YOUTUBE_PLAYER_CLIENTS=default,android_vr,web_safari`
- 设置 `YTDLP_PROXY` 使用住宅代理
- 更换 Vercel 区域（Function Region）

### 2. `/api/health` 返回 503 或 `ytdlp: null`

说明 yt-dlp 未成功打包。检查：

1. Vercel 构建日志中是否有 `[setup] yt-dlp ... 已就绪`。
2. 构建环境是否能访问 `github.com`；可设置 `YTDLP_VERSION` 固定版本重试。
3. `vercel.json` 的 `includeFiles` 是否被修改。
4. 也可手动把 Linux 版 yt-dlp 放到 `bin/yt-dlp`，从 `.gitignore` / `.vercelignore` 中移除 `bin/` 后重新部署。

### 3. `/api/health` 返回 `ffmpeg: null`

构建期 ffmpeg 未下载成功或未被打包。检查：

1. Vercel 构建日志中是否有 `[setup] ffmpeg ... 已就绪`。
2. 构建环境能否访问 `github.com`；可设置 `FFMPEG_DOWNLOAD_URL` 指向镜像后重新部署。
3. `vercel.json` 的 `includeFiles` 是否仍为 `bin/**`。
4. 也可手动把 Linux 版 ffmpeg 放到 `bin/ffmpeg`，从 `.gitignore` / `.vercelignore` 中移除 `bin/` 后重新部署。

### 4. 点击下载没有反应

- 浏览器可能拦截了自动下载，检查地址栏右侧的下载拦截提示。
- 打开开发者工具 Network，查看 `HEAD /api/download` 的状态码与响应 JSON。
- 若返回 429，等待限流窗口结束或调大 `DOWNLOAD_RATE_LIMIT`。

### 5. 下载到一半中断 / 文件无法播放

- 函数达到 300 秒上限会被终止，长视频请选择更低清晰度或改用 MP3。
- 部分老旧播放器不支持流式（fragmented）MP4，可尝试 VLC / PotPlayer / 系统自带播放器。
- 网络抖动可能导致中断，重新下载即可。

### 6. MP3 下载开始得比较慢

MP3 是实时转码（边转边传），首字节需要等待几秒属于正常现象；视频越长等待越久。

### 7. 某些视频没有 MP4 选项

可能只提供 VP9 / AV1 编码。为保证下载后能正常播放，页面不展示这类 MP4；可改选 MP3，或换一个视频。

### 8. 返回 `FUNCTION_PAYLOAD_TOO_LARGE` / 413

本项目下载接口使用流式响应，不应触发该限制。若出现，请确认没有在中间层（如自定义网关、CDN 规则）缓冲响应体；`/api/info` 的 JSON 体积很小。

### 9. 本地 `npm install` 下载二进制失败

- 检查网络 / 代理；`HTTPS_PROXY=http://127.0.0.1:7890 npm install`。
- 先用 `curl -I` 确认 GitHub release 地址可达，再通过 `YTDLP_DOWNLOAD_URL` / `FFMPEG_DOWNLOAD_URL` 指定镜像。
- 或手动下载对应平台二进制到 `bin/yt-dlp`、`bin/ffmpeg` 并 `chmod 755`。
- 若构建期完全跳过（`npm install --ignore-scripts`），可单独执行 `node scripts/setup-binaries.mjs`。
- 运行时若 yt-dlp 缺失，会尝试下载到 `/tmp` 作为兜底，但首次请求会明显变慢。

### 10. 修改环境变量后没有生效

Vercel 环境变量在部署时注入，修改后必须 **Redeploy**；仅刷新页面无效。

### 11. 部署后页面正常，但所有视频都解析失败

1. 访问 `/api/health` 确认引擎状态。
2. 用 `DEBUG_YTDLP=1` 重新部署，查看错误响应中的 `debug` 字段。
3. 在 Vercel → Functions → 日志中查看具体 yt-dlp 报错。
4. 常见原因：机房 IP 风控、yt-dlp 版本过旧、地区限制。

## 安全与合规

- 只接受 YouTube 域名并强制重建标准播放页 URL，避免 SSRF。
- Cookie 仅写入函数临时目录，权限 600，不落日志、不返回给前端。
- 内置 IP 限流与并发限制，降低滥用风险。
- 请勿将本站用于批量抓取、二次分发或商业用途；下载内容版权归原作者所有。

## License

MIT
