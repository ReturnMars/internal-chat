# 新版应用

Vue 前端、Node.js 静态资源与 WebSocket 信令服务位于同一个包内。文字和文件由浏览器间的 WebRTC DataChannel 传输，Node 服务不保存聊天内容和文件。

## 本地开发

要求 Node.js 22.18+，并已安装 Vite+ 的 `vp` 命令。

```bash
vp install
```

分别启动信令服务与前端开发服务器：

```bash
vp run dev:server
vp dev
```

前端开发服务器会把 `/ws` 代理到 `127.0.0.1:8081`。

## 检查与构建

```bash
vp check
vp test --run
vp build
```

## 生产运行

先构建，再由 Node.js 同端口提供 `dist/` 与 `/ws`：

```bash
vp build
vp run start -- 8081
```

默认端口是 `8081`。也可以通过 `PORT` 指定端口；只有部署在可信反向代理之后时才设置 `TRUST_PROXY=1`。公网必须在网关启用 HTTPS/WSS。

### Docker 部署到 `/fgdx/`

仓库中的 `compose.yaml` 会把容器端口绑定到服务器本机 `127.0.0.1:18081`，由 Nginx 提供 `https://sneezio.com/fgdx/`：

```bash
IMAGE_TAG=1.0.3 docker compose up -d app --no-build
```

生产服务器资源有限，禁止在服务器构建镜像。完整的版本、检查、本机构建、流式传输、验证和回滚流程见[发版与生产部署手册](../docs/05-release-and-deployment.md)。对应的 Nginx 配置在 `deploy/sneezio.com.conf`，STUN-only 配置在 `deploy/turnserver.conf`。前端基础路径在镜像构建时通过 `APP_BASE_PATH=/fgdx/` 固定，浏览器连接的 WebSocket 地址为 `/fgdx/ws`。

## 房间配置

将 `room_pwd.example.json` 复制为运行目录下的 `room_pwd.json`，或者用 `ROOM_CONFIG` 指定绝对路径。生产 Compose 固定读取 `/opt/fgdx/shared/room_pwd.json`，该文件不随版本发布覆盖。示例里的 MD5 是密码 `123456`，部署前必须替换；保留 MD5 仅为兼容旧配置，传输安全依赖 HTTPS/WSS。

配置中 `roomId` 最长 32 个字符，`pwd` 是 32 位 MD5 十六进制摘要，`turns` 使用浏览器 `RTCIceServer` 格式。无配置文件时只启用默认频道。

## 自建 TURN

密码房间保留 `room_pwd.json` 中的自建 STUN，并追加服务端生成的 coturn 24 小时短期凭证；公开默认频道不下发 TURN。生产 Compose 从 `/opt/fgdx/shared/turn.env` 读取 `TURN_SHARED_SECRET`，该文件不得提交 Git。

完整端口、部署和验证步骤见 [自建 TURN 接入](../docs/07-self-hosted-turn.md)。
