# AstrBot WebChat

[中文](#中文) | [English](#english)

\---

## 纯玩具勿喷

## 

## 中文

### 项目简介

AstrBot WebChat 是一个自托管的 AstrBot 网页聊天前端，附带可选的 Android WebView 壳。

它直接以 OneBot v11 反向 WebSocket 客户端身份连接 AstrBot，实现快捷私聊。

### 功能

* 多会话、手机聊天风格的界面（每个会话独立配置 self_id、反向 WebSocket 地址与 token）
* 浅色/深色模式
* 文字、图片、表情、引用、@、合并转发
* 每条消息独立气泡，不合并
* 长按消息：复制、选择文字、引用、撤回（1 分钟内）、删除、多选
* SQLite 聊天记录
* 网页访问密码（PBKDF2 存储，首次部署随机初始密码并强制修改）
* 应用层加密：API 与 WebSocket 走 X25519 + ChaCha20-Poly1305 信封（仅防被动窃听，见下文）
* 自定义聊天背景、机器人头像、我的头像
* 每个会话独立的机器人显示名与对端昵称
* Android WebView 壳：首次启动填写服务器地址、相册选图、返回键、断网重试、深色状态栏同步

### 架构

&#x20;   Browser  <-- HTTP / WebSocket -->  WebChat server  <-- OneBot v11 reverse WS -->  AstrBot:6199/ws
                                             |
                                             +-- SQLite history / uploaded images


WebChat server 作为 OneBot v11 客户端：

* 使用 X-Self-ID 和 X-Client-Role: universal 连接 AstrBot
* 向 AstrBot 发送私聊消息事件
* 响应 AstrBot 的 send\_private\_msg 和 send\_msg 调用
* 保存消息并广播给浏览器

### 项目结构

&#x20;   astrbot-webchat/
    ├── README.md
    ├── LICENSE
    ├── .gitignore
    ├── .dockerignore
    ├── .env.example
    ├── docker-compose.yml
    ├── server/
    │   ├── Dockerfile
    │   ├── requirements.txt
    │   └── app/
    ├── web/
    │   ├── package.json
    │   ├── vite.config.js
    │   ├── tailwind.config.js
    │   └── src/
    └── android/
        ├── AndroidManifest.xml
        ├── build.ps1
        ├── res/
        └── src/


### 快速开始

1. 解压或克隆项目，进入目录。
2. 创建配置文件：

cp .env.example .env


3. 修改 .env，至少修改网页密码：

WEBCHAT\_PASSWORD=change-me


   还可以设置 SELF\_ID、USER\_ID、USER\_NAME、BOT\_NAME 等。

4. 启动：

docker compose up -d --build


5. 打开 AstrBot WebUI，启用 aiocqhttp 平台，配置反向 WebSocket：

host: 0.0.0.0
       port: 6199
       token: 与 ONEBOT\_ACCESS\_TOKEN 一致


6. 打开网页聊天：

http://YOUR\_SERVER\_IP:8090


   使用 .env 中设置的密码登录。

   > 默认地址是明文 **HTTP**，只建议在内网或本机使用；对公网开放前请先按下方「安全建议」套上 HTTPS。

### 配置项

|变量|默认值|说明|
|-|-|-|
|WEBCHAT\_PORT|8090|网页对外端口|
|WEBCHAT\_PASSWORD|change-me|网页登录密码|
|SELF\_ID|10000|OneBot 事件中的机器人 ID|
|USER\_ID|10001|网页用户 ID|
|USER\_NAME|网页用户|网页用户昵称|
|BOT\_NAME|AstrBot|默认机器人显示名|
|ONEBOT\_WS\_URL|ws://astrbot:6199/ws|AstrBot OneBot 地址|
|ONEBOT\_ACCESS\_TOKEN|空|反向 WebSocket token|
|PUBLIC\_BASE\_URL|http://webchat:8090|AstrBot 拉取上传图片的地址|
|ASTRBOT\_DATA\_DIR|/astrbot-data|挂载的 AstrBot 数据目录|
|WEBCHAT\_E2E|1|应用层加密开关；设为 0 可整体关闭（排障用，重启生效）|

环境变量只在**首次启动**时用于创建默认会话；之后所有会话都可以在网页里增删改（点顶部标题），保存后立即重连。换网段时只改会话的地址即可。

### Docker 镜像

Dockerfile 使用 soulter/astrbot:latest 作为运行基础，并直接复制已构建的 server/app/static。镜像构建不会运行 Node 或 pip。

修改前端后需要重新构建并复制静态文件：

&#x20;   cd web
    npm ci
    npm run build
    rm -rf ../server/app/static/\*
    cp -r dist/\* ../server/app/static/
    cd ..
    docker compose up -d --build webchat


### 使用已有 AstrBot

默认 compose 会同时启动 AstrBot 和 WebChat。如果已经有 AstrBot：

1. 删除 docker-compose.yml 中的 astrbot 服务。
2. 设置 ONEBOT\_WS\_URL 指向你的 AstrBot，例如：

ONEBOT\_WS\_URL=ws://192.168.1.10:6199/ws


3. 确保 WebChat 容器能访问该地址。
4. 把 PUBLIC\_BASE\_URL 设置为 AstrBot 能访问的地址，例如：

PUBLIC\_BASE\_URL=http://YOUR\_SERVER\_IP:8090


5. 如果需要显示 AstrBot 本地图片，挂载 AstrBot 数据目录：

volumes:
         - /path/to/astrbot/data:/astrbot-data:ro


### 本地开发

后端：

&#x20;   python -m venv .venv
    . .venv/bin/activate
    pip install -r server/requirements.txt
    cd web
    npm ci
    npm run build
    cd ../server
    STATIC\_DIR=../web/dist python -m app.main


前端：

&#x20;   cd web
    npm ci
    npm run dev


Vite 会把 /api、/ws、/theme、/uploads 和 /astrbot-media 代理到 http://127.0.0.1:8090。

修改前端后重新构建，并复制到 server/app/static：

&#x20;   npm run build
    rm -rf ../server/app/static/\*
    cp -r dist/\* ../server/app/static/


### Android 壳

Android 目录是可选的 WebView 壳。仓库的 release/chat.apk 提供通用安装包，首次启动会要求输入服务器地址，不会内置任何人的服务器。

1. 安装 release/chat.apk。
2. 首次启动填写主机、端口（默认 8090）和路径（一般留空），例如：

       https://chat.example.com/
       http://192.168.1.10:8090/

3. 连接失败时可以点“修改服务器地址”；已经连接成功但想换地址时，清除应用数据或重装即可。
4. **App 内置前端**：APK 里打包了一份 `web/dist`，WebView 会拦截同源请求、优先使用内置资源（API 仍走服务器）。因此修改网页后，需要重新构建 APK 才能让 App 用上新界面；「设置 → 关于」会显示内置资源版本，与服务器不一致时会提示更新。
4. 自己构建：

       cd android
       $env:ANDROID_SDK_ROOT = "C:\Android\Sdk"
       $env:JAVA_HOME = "C:\Program Files\Java\jdk-17"
       $env:KEYSTORE_PASSWORD = "replace-with-a-strong-password"
       .\build.ps1

   输出为 android/chat.apk。首次构建会生成 chat-release.keystore；以后更新必须使用同一个 keystore。

### 安全建议

> **⚠️ HTTP 本身不安全。**
> 本项目默认跑在**明文 HTTP** 上。HTTP 不提供任何传输层保护：同一网络里的其他人可以嗅探流量、篡改响应、往页面里注入脚本；Cookie 没有 `Secure` 标记，登录态也可能被截获。
>
> 内置的[应用层加密](#传输加密)只能提高**被动窃听**的门槛——抓包看不到消息明文；它**不能**替代 HTTPS：能改包的人可以顺手改掉页面里的 JS，加密就形同虚设，而且图片、静态资源、`/healthz` 仍然是明文。
>
> **对公网开放时请务必套一层 HTTPS**（Caddy、Nginx、Cloudflare Tunnel 等）。这是唯一能真正解决明文问题的做法。

* 部署前务必修改 WEBCHAT\_PASSWORD（首次部署会生成随机密码并要求立即修改）。
* 默认 compose 使用 HTTP。对公网开放时请放在 HTTPS 后面，例如 Caddy、Nginx 或 Cloudflare Tunnel。
* Android 壳默认允许 HTTP 明文访问。生产环境请改成 HTTPS，并移除 usesCleartextTraffic。
* 任何拿到网页密码的人都能以配置的 USER\_ID 向 AstrBot 发消息，请保管好密码。
* 别把 6199（OneBot 反向 WS）和 6185（AstrBot 面板）直接暴露到公网；6199 请绑定回环并设置 token。
* 上传图片受登录 Cookie 保护；AstrBot 通过签名 URL 拉取图片（当前签名不携带时效，泄漏后长期有效）。

### 传输加密

从 1.2.0 起，浏览器与 WebChat 服务端之间的 API 与 WebSocket 默认做应用层加密：

* 每个标签页生成临时 **X25519** 密钥对，与服务器握手后经 **HKDF-SHA256** 派生两把 **ChaCha20-Poly1305** 会话密钥（上下行各一把）。
* 请求体、响应体、WebSocket 帧都封装成 `{sid, n, ct}` 信封，登录密码也在信封内；`n` 递增，服务端拒绝重放帧。
* 覆盖范围：`/api/*` 的 JSON 数据、WebSocket 全部帧。
* **不覆盖**：图片上传/下载（`/uploads`、`/theme`、`/astrbot-media`）、`/static/*`、`/healthz`。
* 关闭方式：设置 `WEBCHAT_E2E=0` 并重启容器；前端会探测 `/api/crypto` 自动降级。

它和 HTTPS 的能力差别：

| | 应用层加密 | HTTPS |
|-|-|-|
| 被动抓包看不到消息内容 | ✅ | ✅ |
| 防主动中间人篡改 | ❌ | ✅ |
| 保护 Cookie / 登录态 | ❌ | ✅ |
| 保护图片与静态资源 | ❌ | ✅ |
| 需要域名或证书 | 不需要 | 需要 |

**结论：应用层加密是"没条件上 HTTPS"时的补充，不是替代品。**

### License

MIT。详见 LICENSE。

\---

## English

### Overview

AstrBot WebChat is a self-hosted web chat frontend for AstrBot, with an optional Android WebView shell.

It connects directly to AstrBot as a OneBot v11 reverse WebSocket client, enabling quick private chats.

### Features

* Multi-session, mobile-chat-inspired UI (each session has its own self_id, reverse-WebSocket endpoint and token)
* Light and dark mode
* Text, images, emoji, reply, @ and merged-forward messages
* One bubble per message, no grouping
* Long-press a message: copy, select text, quote, recall (within 1 minute), delete, multi-select
* SQLite chat history
* Password-protected web access (PBKDF2 hashes; a random initial password is generated on first start and must be changed)
* Application-layer encryption: API and WebSocket payloads use X25519 + ChaCha20-Poly1305 envelopes (passive eavesdropping only — see below)
* Custom chat background, bot avatar and user avatar
* Per-session bot display name and peer nickname
* Android shell with first-launch server setup, image picker, back navigation, offline retry and dark status bar

### Architecture

&#x20;   Browser  <-- HTTP / WebSocket -->  WebChat server  <-- OneBot v11 reverse WS -->  AstrBot:6199/ws
                                             |
                                             +-- SQLite history / uploaded images


The WebChat server acts as the OneBot v11 client:

* connects with X-Self-ID and X-Client-Role: universal
* sends private message events to AstrBot
* answers AstrBot's send\_private\_msg and send\_msg API calls
* stores messages and broadcasts them to browsers

### Project Layout

&#x20;   astrbot-webchat/
    ├── README.md
    ├── LICENSE
    ├── .gitignore
    ├── .dockerignore
    ├── .env.example
    ├── docker-compose.yml
    ├── server/
    │   ├── Dockerfile
    │   ├── requirements.txt
    │   └── app/
    ├── web/
    │   ├── package.json
    │   ├── vite.config.js
    │   ├── tailwind.config.js
    │   └── src/
    └── android/
        ├── AndroidManifest.xml
        ├── build.ps1
        ├── res/
        └── src/


### Quick Start

1. Extract or clone the repository and enter the directory.
2. Create the environment file:

cp .env.example .env


3. Edit .env and change at least the web password:

WEBCHAT\_PASSWORD=change-me


   You can also set SELF\_ID, USER\_ID, USER\_NAME, BOT\_NAME, etc.

4. Start the stack:

docker compose up -d --build


5. Open AstrBot's WebUI, enable the aiocqhttp platform, and configure a reverse WebSocket server:

host: 0.0.0.0
       port: 6199
       token: must match ONEBOT\_ACCESS\_TOKEN


6. Open the chat:

http://YOUR\_SERVER\_IP:8090


   Log in with the password from .env.

   > The default URL is plain **HTTP**, which is fine for a LAN or localhost only. Put it behind HTTPS before exposing it to the internet (see Security Notes).

### Configuration

|Variable|Default|Description|
|-|-|-|
|WEBCHAT\_PORT|8090|Published web port|
|WEBCHAT\_PASSWORD|change-me|Web login password|
|SELF\_ID|10000|Bot ID used in OneBot events|
|USER\_ID|10001|Web user ID|
|USER\_NAME|网页用户|Web user nickname|
|BOT\_NAME|AstrBot|Default bot display name|
|ONEBOT\_WS\_URL|ws://astrbot:6199/ws|AstrBot OneBot endpoint|
|ONEBOT\_ACCESS\_TOKEN|empty|Reverse WebSocket token|
|PUBLIC\_BASE\_URL|http://webchat:8090|URL AstrBot uses to fetch uploaded images|
|ASTRBOT\_DATA\_DIR|/astrbot-data|Mounted AstrBot data directory|
|WEBCHAT\_E2E|1|Application-layer encryption switch; set to 0 to disable (troubleshooting, restart required)|

Environment variables are only used on the **first start** to create the default session. After that, every session can be added, edited or deleted in the web UI (tap the title bar); changes reconnect immediately and do not need a container rebuild. When the network segment changes, just edit the session address.

### Docker Image

The Dockerfile uses soulter/astrbot:latest as the runtime base and copies the prebuilt server/app/static directory. The image build does not run Node or pip.

After changing the frontend, rebuild and copy the static files:

&#x20;   cd web
    npm ci
    npm run build
    rm -rf ../server/app/static/\*
    cp -r dist/\* ../server/app/static/
    cd ..
    docker compose up -d --build webchat


### Using an Existing AstrBot

The bundled compose file starts both AstrBot and WebChat. If AstrBot is already running elsewhere:

1. Remove the astrbot service from docker-compose.yml.
2. Set ONEBOT\_WS\_URL to your AstrBot endpoint, for example:

ONEBOT\_WS\_URL=ws://192.168.1.10:6199/ws


3. Make sure the WebChat container can reach that address.
4. Set PUBLIC\_BASE\_URL to an address AstrBot can reach, for example:

PUBLIC\_BASE\_URL=http://YOUR\_SERVER\_IP:8090


5. Mount AstrBot's data directory if you want local AstrBot images to be displayed:

volumes:
         - /path/to/astrbot/data:/astrbot-data:ro


### Local Development

Backend:

&#x20;   python -m venv .venv
    . .venv/bin/activate
    pip install -r server/requirements.txt
    cd web
    npm ci
    npm run build
    cd ../server
    STATIC\_DIR=../web/dist python -m app.main


Frontend:

&#x20;   cd web
    npm ci
    npm run dev


Vite proxies /api, /ws, /theme, /uploads and /astrbot-media to http://127.0.0.1:8090.

After changing the frontend, rebuild and copy it into server/app/static:

&#x20;   npm run build
    rm -rf ../server/app/static/\*
    cp -r dist/\* ../server/app/static/


### Android Shell

The android directory is an optional WebView wrapper. The repository provides a generic release/chat.apk whose first launch asks for a server address; no server address is compiled in.

1. Install release/chat.apk.
2. On first launch enter host, port (default 8090) and path (usually empty), for example:

       https://chat.example.com/
       http://192.168.1.10:8090/

3. If the server is unreachable, use the "修改服务器地址" button. To change a working install, clear the app data or reinstall.
4. **Bundled UI**: the APK ships a copy of `web/dist`; the WebView serves same-origin page/static requests from those assets (API calls still go to the server). Rebuild the APK after changing the web UI — Settings → About shows the bundled asset version and warns when it drifts from the server.
4. Build it yourself:

       cd android
       $env:ANDROID_SDK_ROOT = "C:\Android\Sdk"
       $env:JAVA_HOME = "C:\Program Files\Java\jdk-17"
       $env:KEYSTORE_PASSWORD = "replace-with-a-strong-password"
       .\build.ps1

   The output is android/chat.apk. The first build creates chat-release.keystore; future versions must use the same keystore.

### Security Notes

> **⚠️ Plain HTTP is not secure.**
> This project runs on **plain HTTP** by default. HTTP offers no transport protection at all: anyone on the same network can sniff traffic, tamper with responses and inject scripts into the page; cookies carry no `Secure` flag, so a session can be stolen.
>
> The built-in [application-layer encryption](#transport-encryption) only raises the bar for **passive eavesdropping** — a packet capture no longer shows message plaintext. It is **not** a replacement for HTTPS: whoever can modify packets can also modify the JavaScript that ships the crypto, and images, static assets and `/healthz` stay in plaintext.
>
> **Always put it behind HTTPS** when exposed to the internet (Caddy, Nginx, Cloudflare Tunnel, ...). That is the only real fix for plaintext transport.

* Change WEBCHAT\_PASSWORD before exposing the service (a random initial password is generated on first start and must be changed on first login).
* The default compose uses HTTP. Put it behind HTTPS (Caddy, Nginx, Cloudflare Tunnel, etc.) for internet-facing deployments.
* The Android shell allows cleartext HTTP by default. Switch to HTTPS and remove usesCleartextTraffic for production.
* Anyone with the web password can send messages as the configured USER\_ID. Keep the password private.
* Do not expose 6199 (OneBot reverse WS) or 6185 (AstrBot panel) to the internet; bind 6199 to loopback and set a token.
* Uploaded images are protected by the login cookie. AstrBot fetches them through signed URLs (the current signature has no expiry, so a leaked URL stays valid).

### Transport Encryption

Since 1.2.0 the API and WebSocket traffic between the browser and the WebChat server is encrypted at the application layer:

* Every tab generates an ephemeral **X25519** key pair and performs a handshake; **HKDF-SHA256** derives two **ChaCha20-Poly1305** session keys (one per direction).
* Request bodies, responses and WebSocket frames are wrapped in `{sid, n, ct}` envelopes — the login password included. `n` increments and the server rejects replayed frames.
* Covered: JSON data under `/api/*` and all WebSocket frames.
* **Not covered**: image upload/download (`/uploads`, `/theme`, `/astrbot-media`), `/static/*`, `/healthz`.
* Disable with `WEBCHAT_E2E=0` and a restart; the client probes `/api/crypto` and falls back automatically.

How it compares with HTTPS:

| | App-layer encryption | HTTPS |
|-|-|-|
| Passive sniffing cannot read messages | ✅ | ✅ |
| Protects against active MITM tampering | ❌ | ✅ |
| Protects cookies / session | ❌ | ✅ |
| Protects images and static assets | ❌ | ✅ |
| Requires a domain or certificate | No | Yes |

**In short: app-layer encryption is a stopgap when HTTPS is not available — not a substitute.**

### License

MIT. See LICENSE.

