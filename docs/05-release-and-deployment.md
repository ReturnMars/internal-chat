# 发版与生产部署手册

本文档是「发个东西」的唯一生产发版流程，供维护者和后续 AI 直接执行。除非基础设施发生变化，不另行发明部署方式。

## 1. 生产环境基线

| 项目              | 当前值                               |
| ----------------- | ------------------------------------ |
| 生产地址          | `https://sneezio.com/fgdx/`          |
| WebSocket         | `wss://sneezio.com/fgdx/ws`          |
| 服务器            | `root@47.109.195.0`                  |
| 容器架构          | `linux/amd64`                        |
| Docker 镜像       | `fgdx:<version>`                     |
| Compose 项目/容器 | `fgdx`                               |
| 容器监听          | `8081`                               |
| 主机绑定          | `127.0.0.1:18081`                    |
| 发布目录          | `/opt/fgdx/releases/<version>`       |
| 当前版本链接      | `/opt/fgdx/current`                  |
| Nginx 配置        | `/etc/nginx/conf.d/sneezio.com.conf` |
| 房间配置          | `/opt/fgdx/shared/room_pwd.json`     |
| TURN 共享密钥     | `/opt/fgdx/shared/turn.env`          |
| STUN/TURN         | `fgdx-stun:4.14.0`                   |

服务器资源和公网带宽有限，且不能稳定访问国外镜像仓库。因此采用以下固定策略：

- 检查、测试和 `linux/amd64` 镜像构建全部在本机完成。
- 服务器只执行 `docker load` 和 `docker compose up --no-build`，禁止在服务器构建镜像。
- 镜像通过 `docker save | gzip | ssh docker load` 流式传输，不在服务器保留中间压缩包。
- 正常发版只上传很小的 `compose.yaml`，不上传源码，不要求服务器安装 `rsync`。
- coturn 镜像只在安全升级时传输，普通应用发版不重建、不重传 STUN/TURN。
- 每个版本使用不可复用的 SemVer 标签，例如 Git 标签 `v1.0.3`、镜像标签 `fgdx:1.0.3`。
- 新版本通过全部验证后才更新 `/opt/fgdx/current`；至少保留上一个镜像用于回滚。

## 2. AI 执行约束

后续 AI 执行发版时必须遵守：

1. 只有用户明确要求发布具体版本时才允许发版。
2. 开始前检查工作区、当前分支、远端状态和同名标签。存在未知改动、版本已存在或分支未同步时停止并报告，不覆盖用户改动。
3. 只修改 `app/package.json` 的应用版本；根目录 `package.json` 中的包管理器版本不是应用版本。
4. 任一检查、本机构建或传输失败时停止，不带故障继续上线。
5. 已推送的 Git 标签不可移动或复用；修正发布必须增加补丁版本。
6. 正常发版不修改 Nginx、证书、端口、房间配置、TURN 密钥和 coturn 容器。
7. 不执行 `docker system prune`，不在验证前删除旧镜像或旧发布目录。
8. 不使用 `latest`，部署命令必须包含明确版本。
9. 任何线上验证失败时立即回滚容器，不尝试在服务器临时修改源码。

## 3. 发布前检查

以下命令均从仓库根目录开始。先设置本次版本，不带 `v`：

```bash
RELEASE_VERSION=1.0.3
RELEASE_HOST=root@47.109.195.0
RELEASE_PATH=/opt/fgdx/releases/$RELEASE_VERSION
```

`RELEASE_VERSION` 必须是用户明确指定的 SemVer，并且只能包含数字和点。随后检查仓库：

```bash
git status --short --branch
git fetch --tags origin
git tag --list "v$RELEASE_VERSION"
git log -3 --oneline --decorate
```

继续发布必须同时满足：

- 工作区没有未知或未提交改动。
- 当前分支是生产分支 `master`，并与 `origin/master` 同步。
- `v$RELEASE_VERSION` 在本地和远端都不存在。
- `RELEASE_VERSION` 大于当前版本。

检查服务器可用空间和当前版本，但不要清理：

```bash
ssh "$RELEASE_HOST" "df -h /opt /var/lib/docker"
ssh "$RELEASE_HOST" "docker system df"
ssh "$RELEASE_HOST" "docker inspect --format '{{.Config.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' fgdx"
ssh "$RELEASE_HOST" "docker inspect --format '{{.Config.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' fgdx-stun"
ssh "$RELEASE_HOST" "readlink /opt/fgdx/current"
ssh "$RELEASE_HOST" "test -s /opt/fgdx/shared/turn.env"
```

空间不足或 `turn.env` 缺失时停止并报告；不要自动清理或临时生成新密钥。

## 4. STUN/TURN 一次性部署与升级

coturn 与应用版本独立。首次开启 TURN、修改网络配置或 coturn 安全升级时才执行本节；普通应用发版跳过。

固定版本并在本机拉取官方 Alpine 镜像，再构建项目本地镜像：

```bash
STUN_VERSION=4.14.0
docker pull --platform linux/amd64 "coturn/coturn:$STUN_VERSION-alpine"
docker build --platform linux/amd64 -f app/deploy/stun.Dockerfile -t "fgdx-stun:$STUN_VERSION" app
docker image inspect --platform linux/amd64 "fgdx-stun:$STUN_VERSION" --format '{{.Architecture}} {{.Os}} {{.Size}}'
```

派生镜像仅复制 `turnserver` 二进制以移除官方镜像中不需要的文件 capability，使容器能在 `cap_drop: ALL` 下运行；不安装额外软件。

服务器上只创建稳定配置目录，不在发布目录保存生产密码。先由用户准备不入 Git 的 `room_pwd.json`，其中密码必须为至少 128 bit 随机值的 MD5。首次部署 TURN 时在服务器生成共享密钥，已有 `turn.env` 时绝不覆盖：

```bash
ssh "$RELEASE_HOST" "mkdir -p /opt/fgdx/shared"
scp room_pwd.json "$RELEASE_HOST:/opt/fgdx/shared/room_pwd.json"
scp app/deploy/turnserver.conf "$RELEASE_HOST:/opt/fgdx/shared/turnserver.conf"
ssh "$RELEASE_HOST" "test -e /opt/fgdx/shared/turn.env || (umask 077; printf 'TURN_SHARED_SECRET=%s\n' \"\$(openssl rand -hex 32)\" > /opt/fgdx/shared/turn.env)"
ssh "$RELEASE_HOST" "chmod 600 /opt/fgdx/shared/turn.env"
```

传输镜像和当前 Compose，只启动 `stun` 服务，不重建或替换应用容器：

```bash
docker save --platform linux/amd64 "fgdx-stun:$STUN_VERSION" | gzip | ssh "$RELEASE_HOST" "docker load"
scp app/compose.yaml "$RELEASE_HOST:/opt/fgdx/current/compose.yaml"
ssh "$RELEASE_HOST" "STUN_IMAGE_TAG=$STUN_VERSION docker compose -f /opt/fgdx/current/compose.yaml --project-directory /opt/fgdx/current up -d stun --no-build"
```

必须在云安全组开放入站 `UDP 3478`、`TCP 3478` 和 `UDP 49160-49200`；不开放 5349、TCP relay 端口段或管理端口。Nginx 不需要修改。验证容器、监听和公网 Binding：

```bash
ssh "$RELEASE_HOST" "docker inspect --format '{{.Config.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' fgdx-stun"
ssh "$RELEASE_HOST" "ss -luntp | grep ':3478'"
docker run --rm "fgdx-stun:$STUN_VERSION" turnutils_stunclient -p 3478 47.109.195.0
dig @223.5.5.5 +short A stun.sneezio.com
```

最后一条必须输出 `47.109.195.0`。随后按[自建 TURN 接入](./07-self-hosted-turn.md)执行真实跨网络 relay 验证；DNS、端口、Binding 或 relay 任一未通过时不切换线上版本。

## 5. 更新版本并完成质量门禁

只把 `app/package.json` 顶层的 `version` 改为 `$RELEASE_VERSION`。不要修改锁文件里的 pnpm 版本。

在 `app/` 下依次执行：

```bash
vp check
vp test --run
APP_BASE_PATH=/fgdx/ vp build
docker build --platform linux/amd64 -t "fgdx:$RELEASE_VERSION" .
```

构建必须继续使用 `/fgdx/` 作为基础路径。完成后确认镜像标签和架构：

```bash
docker image inspect "fgdx:$RELEASE_VERSION" --format '{{.RepoTags}} {{.Architecture}} {{.Size}}'
```

只有上述步骤全部成功，才创建发布提交和标签：

```bash
git add app/package.json
git diff --cached --check
git commit -m "chore: release $RELEASE_VERSION"
git tag -a "v$RELEASE_VERSION" -m "Release $RELEASE_VERSION"
git push origin master "v$RELEASE_VERSION"
```

## 6. 传输并部署

先记录当前线上版本，供失败时回滚：

```bash
PREVIOUS_RELEASE=$(ssh "$RELEASE_HOST" "readlink /opt/fgdx/current")
PREVIOUS_VERSION=${PREVIOUS_RELEASE##*/}
```

创建独立发布目录并只上传 Compose 文件：

```bash
ssh "$RELEASE_HOST" "mkdir -p '$RELEASE_PATH'"
scp app/compose.yaml "$RELEASE_HOST:$RELEASE_PATH/compose.yaml"
```

流式传输本机已构建的镜像：

```bash
docker save "fgdx:$RELEASE_VERSION" | gzip | ssh "$RELEASE_HOST" "docker load"
```

确认远端镜像存在，再替换容器：

```bash
ssh "$RELEASE_HOST" "docker image inspect 'fgdx:$RELEASE_VERSION' --format '{{.RepoTags}} {{.Architecture}} {{.Size}}'"
ssh "$RELEASE_HOST" "IMAGE_TAG=$RELEASE_VERSION docker compose -f '$RELEASE_PATH/compose.yaml' --project-directory '$RELEASE_PATH' up -d app --no-build"
```

这里必须保留 `--no-build`。如果远端提示镜像不存在，应重新传输镜像，不得改为服务器构建。

## 7. 上线验证

先检查容器；健康状态短暂显示 `starting` 属于正常现象，可在 60 秒内短间隔重查：

```bash
ssh "$RELEASE_HOST" "docker inspect --format '{{.Config.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' fgdx"
ssh "$RELEASE_HOST" "docker inspect --format '{{.Config.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' fgdx-stun"
ssh "$RELEASE_HOST" "docker logs --tail 100 fgdx"
```

两个容器必须最终显示 `running healthy`，应用日志中不能出现启动错误。随后验证内部和外部 HTTP：

```bash
ssh "$RELEASE_HOST" "curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18081/"
curl -fsS -o /dev/null -w '%{http_code} %{content_type}\n' https://sneezio.com/fgdx/
```

两处都必须返回 `200`。在 `app/` 下复用已安装的 `ws` 包验证 WSS 注册和用户列表：

```bash
node --input-type=module -e 'import WebSocket from "ws"; const ws=new WebSocket("wss://sneezio.com/fgdx/ws"); const seen=[]; const timer=setTimeout(()=>{console.error("timeout",seen);process.exit(1)},5000); ws.on("open",()=>ws.send(JSON.stringify({type:"join",roomId:null,password:""}))); ws.on("message",data=>{const type=JSON.parse(data).type; seen.push(type); if(seen.includes("registered")&&seen.includes("users")){clearTimeout(timer); console.log(seen.join(",")); ws.close()}}); ws.on("error",error=>{clearTimeout(timer);console.error(error.message);process.exit(1)})'
```

输出必须包含 `registered,users`。涉及 WebRTC、文件传输或交互流程的版本，还要用两个真实浏览器完成对应的最小冒烟验证。

全部验证通过后才切换当前版本链接：

```bash
ssh "$RELEASE_HOST" "ln -sfn '$RELEASE_PATH' /opt/fgdx/current"
ssh "$RELEASE_HOST" "readlink /opt/fgdx/current"
```

最终输出必须是 `/opt/fgdx/releases/$RELEASE_VERSION`。

## 8. 失败回滚

新容器未达到 `healthy`、HTTP 非 `200`、WSS 失败或核心冒烟失败时，使用发布前记录的版本回滚：

```bash
ssh "$RELEASE_HOST" "IMAGE_TAG=$PREVIOUS_VERSION docker compose -f '$PREVIOUS_RELEASE/compose.yaml' --project-directory '$PREVIOUS_RELEASE' up -d app --no-build"
ssh "$RELEASE_HOST" "docker inspect --format '{{.Config.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' fgdx"
ssh "$RELEASE_HOST" "ln -sfn '$PREVIOUS_RELEASE' /opt/fgdx/current"
```

回滚后重新执行 HTTP 和 WSS 验证。若旧镜像不存在，停止操作并从本机重新传输已知正常的旧镜像；不得在服务器构建。

回滚只改变线上运行版本，不删除已经推送的发布提交或标签。问题修复后使用新的补丁版本重新发布。

## 9. 发布后清理

发布稳定后可以查看镜像占用：

```bash
ssh "$RELEASE_HOST" "docker images fgdx"
ssh "$RELEASE_HOST" "docker system df"
```

默认保留当前版本和至少一个上一版本。删除更老镜像或发布目录属于破坏性操作，必须先列出明确目标并获得用户确认；发布流程本身不执行清理。

当前镜像压缩后通过 2 Mbps 公网链路的实际传输约为几十秒，因此暂不引入额外工具。只有镜像传输持续超过 2–3 分钟时，才评估同地域 ACR 内网拉取，或在磁盘允许时使用未压缩镜像包配合 `rsync` 增量同步。

## 10. 发布完成报告

每次发版结束后，向用户报告以下信息：

- 发布版本、Git 提交和 Git 标签。
- 线上镜像名与容器健康状态。
- STUN/TURN 容器健康、3478 监听、relay 端口与 DNS 状态。
- `vp check`、测试数量、生产构建、HTTPS 和 WSS 结果。
- `/opt/fgdx/current` 的实际目标。
- 若发生回滚，明确当前恢复到的版本和失败原因。
