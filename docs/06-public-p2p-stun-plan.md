# 公网在线 P2P 与自建 STUN 方案

> 本文记录 1.0.3 的 STUN-only 阶段。真实网络验证已证明部分运营商/NAT 组合无法直连，后续方案已进入[自建 TURN 接入](./07-self-hosted-turn.md)；下文“本期不做 TURN”仅代表历史阶段边界。

## 1. 目标与边界

本方案让位于不同公网网络的两台设备在双方在线时，通过浏览器直接传输文字和文件。

本期目标：

- 用户通过现有密码房间相遇，不增加账号系统。
- 继续使用 WSS 交换 WebRTC 信令。
- 使用部署在境内自有云服务器上的 STUN 发现公网映射。
- ICE 连接成功后，文字和文件仍通过现有 WebRTC DataChannel 直接传输。
- STUN、WSS 和 Node 服务均不进入文件数据链路。
- 保留局域网直连能力；STUN 不可用时不影响同网设备。

本期明确不做：

- TURN 中继。
- WebSocket 文件中转。
- OSS、网盘或其他临时文件存储。
- 离线接收、历史消息和断点跨会话恢复。
- 动态房间、账号、联系人和管理后台。
- 依赖未经厂商承诺长期开放的公共 STUN 地址。

这意味着无法承诺所有公网组合都能连通。对称 NAT、运营商 CGNAT 或严格企业防火墙可能阻止 P2P；只有真实失败率证明 STUN-only 不够时，才单独评估 TURN。

社区列表中可以找到 `stun.miwifi.com`、`stun.chat.bilibili.com`、`stun.douyucdn.cn` 等境内地址，但没有厂商面向第三方长期开放的承诺。它们只可用于临时对照测试，不进入生产配置或自动备用列表。

## 2. 当前基础与差距

现有实现已经具备：

- `https://sneezio.com/fgdx/` 页面和 `wss://sneezio.com/fgdx/ws` 信令入口。
- 基于房间 ID 和密码的跨 IP 用户分组。
- Offer、Answer 和 ICE Candidate 的 WSS 转发。
- 接收服务端下发 `RTCIceServer[]` 的协议结构。
- WebRTC DataChannel 文字与文件传输、分块、进度、确认和重传。

当前需要补齐：

1. 前端仍硬编码 `stun.l.google.com:19302`，必须移除境外依赖。
2. 生产环境没有挂载 `room_pwd.json`，因此没有可供不同公网 IP 加入的配置房间。
3. 服务器没有 STUN 服务和 `UDP 3478` 入站规则。
4. 发版手册尚未包含 coturn 镜像的一次性部署与健康验证。

配置中的字段仍沿用现有名称 `turns`，但其类型本来就是 `RTCIceServer[]`，可以合法保存 `stun:` URL。本期不为改名而修改协议。

## 3. 目标架构

```mermaid
sequenceDiagram
    participant A as "浏览器 A"
    participant S as "现有 WSS 信令服务"
    participant N as "stun.sneezio.com:3478"
    participant B as "浏览器 B"

    A->>S: 加入密码房间
    B->>S: 加入同一密码房间
    S-->>A: 在线用户与自建 STUN 配置
    S-->>B: 在线用户与自建 STUN 配置
    A->>N: STUN Binding 请求
    N-->>A: A 的公网 IP 与 UDP 映射端口
    B->>N: STUN Binding 请求
    N-->>B: B 的公网 IP 与 UDP 映射端口
    A->>S: Offer 与 ICE Candidate
    S->>B: 转发信令
    B->>S: Answer 与 ICE Candidate
    S->>A: 转发信令
    A<<->>B: 加密 DataChannel 直连
    A->>B: 文字与文件分块
```

三个服务职责固定如下：

| 服务         | 协议与地址                  | 职责                                 | 是否承载文件 |
| ------------ | --------------------------- | ------------------------------------ | ------------ |
| Nginx + Node | HTTPS/WSS `/fgdx/`          | 页面、房间鉴权、在线列表、信令转发   | 否           |
| coturn       | UDP `stun.sneezio.com:3478` | 返回浏览器的公网 IP 与 UDP 映射端口  | 否           |
| 浏览器       | ICE + DTLS + SCTP           | NAT 穿透、建立 DataChannel、传输内容 | 是           |

STUN 不是代理。它只处理建立连接时的 Binding 请求；连接成功后，文件直接从发送方网络到接收方网络。

### 3.1 网络元数据边界

公网 P2P 无法隐藏参与者地址：

- 自建 STUN 会看到客户端公网 IP、UDP 映射端口和请求时间。
- 信令服务会处理 ICE Candidate，但不得写入日志。
- 建立直连后，双方可以从 WebRTC 诊断信息中获知对方公网 IP。
- STUN 和信令服务均看不到 DataChannel 中的文字与文件内容。

如果未来要求参与者之间也不能看到公网 IP，就必须强制使用 TURN；这与本期“免费直连、服务器不承载文件”的目标冲突。

## 4. DNS 与网络设计

### 4.1 DNS

新增记录：

```text
stun.sneezio.com  A  47.109.195.0
```

上线初期 TTL 使用 `600` 秒，验证稳定后可调整为 `3600` 秒。服务器没有稳定公网 IPv6 前不添加 AAAA 记录。

### 4.2 云安全组与主机防火墙

只新增：

```text
入站 UDP 3478，来源 0.0.0.0/0
```

不开放以下端口：

- TCP 3478。
- TLS/DTLS 5349。
- TURN relay 端口段 `49152-65535`。

Nginx 不处理 STUN，也不需要修改现有 HTTPS 配置。STUN 使用独立 UDP 端口，不与 443 冲突。

## 5. coturn 最小部署

使用 coturn 的标准 `--stun-only` 模式。coturn 是独立容器，与应用容器共同由 Compose 管理，但使用独立容器名 `fgdx-stun`。

最小配置原则：

```text
listening-port=3478
stun-only
no-tcp
no-tls
no-dtls
no-multicast-peers
log-file=stdout
simple-log
pidfile=/var/lib/coturn/turnserver.pid
```

约束：

- 不配置用户、密码、realm、relay IP 或 relay 端口，因为本期不开 TURN。
- 不启用 `secure-stun`；浏览器的常规 ICE Binding 请求使用匿名 STUN。
- coturn 4.14 默认关闭 CLI，不写已经弃用并产生错误日志的 `no-cli`。
- 不启用 `log-binding`，避免记录每次 Binding 请求和放大日志压力。
- 保留 coturn 默认的无效包丢弃行为。
- 容器只映射 `3478:3478/udp`，不使用 host network。
- 容器启用只读文件系统、`no-new-privileges`、删除 Linux capabilities，并限制合理的内存和 CPU。

资源限制从 `0.25` CPU 和 `64 MiB` 内存起步；如果健康检查或真实网络测试出现 OOM、丢包，再按测量结果提高到 `128 MiB`，不预留更大的固定资源。

STUN-only 仍是一个公开 UDP 服务，域名不能构成访问控制。浏览器的常规 STUN Binding 是匿名请求，因此本期不尝试复用房间密码进行 STUN 鉴权。上线后监控 UDP 包量、容器 CPU 和出站流量；出现滥用时先关闭 UDP 3478，再根据实测增加主机级限速，不预建复杂防护系统。

服务器无法稳定拉取国外镜像，也不允许在服务器构建。因此首次部署 coturn 时必须：

1. 固定官方 `coturn/coturn:4.14.0-alpine`，不使用 `latest`。
2. 在本机构建或拉取 `linux/amd64` 镜像。
3. 重标记为本地名称 `fgdx-stun:<version>`。
4. 使用现有 `docker save | gzip | ssh docker load` 流程传到服务器。
5. Compose 使用 `fgdx-stun:<version>` 并执行 `--no-build`。

coturn 版本只在安全升级时变化，不随每个应用版本重复传输。

## 6. 房间与配置管理

不同公网 IP 的用户必须进入同一配置房间。继续使用现有 URL 形式：

```text
https://sneezio.com/fgdx/<roomId>
```

生产房间配置放在服务器稳定路径：

```text
/opt/fgdx/shared/room_pwd.json
```

它由 Compose 只读挂载到应用容器，并通过 `ROOM_CONFIG` 指定。文件不放入 Git、不复制进版本发布目录，升级应用时保持不变。

配置结构沿用现有格式：

```json
[
  {
    "roomId": "team",
    "pwd": "<强随机密码的 MD5>",
    "turns": [{ "urls": "stun:stun.sneezio.com:3478" }]
  }
]
```

房间密码要求：

- 使用至少 128 bit 的随机值，不使用可猜测单词或短数字。
- 只把明文密码发给需要互传的用户。
- Git 和日志中只允许出现示例值，不允许出现生产密码。
- MD5 仅作为现有配置兼容格式；强随机密码使离线穷举不可行，传输过程由 WSS 保护。

本期保留静态房间。动态创建、自动过期和邀请链接携带密钥都不属于当前目标。

## 7. 应用改动范围

### 7.1 信令配置

`useSignaling` 不再内置 Google STUN：

- 初始 `iceServers` 为空数组。
- 收到 `registered` 后，完整采用服务端下发的 `message.turns`。
- 默认频道或未配置 STUN 的房间仍依靠 host candidate 完成局域网连接。
- 配置了自建 STUN 的房间会同时产生 host candidate 和 server-reflexive candidate。

不增加 ICE Server 选择器、自动测速、公共节点轮询或多供应商故障转移。

### 7.2 协议与服务端

现有 `registered.turns: RTCIceServer[]`、房间解析和信令转发已经满足要求，不新增消息类型。

服务端只需确保生产房间配置被正确加载，并把配置中的 STUN URL 原样下发。字段改名为 `iceServers` 会扩大兼容改动，本期不做。

### 7.3 连接失败体验

连接成功时继续使用现有状态展示。连接进入 `failed` 时，文案应明确为：

```text
无法建立 P2P 直连，请更换网络后重试
```

本期不自行实现额外连接超时，使用浏览器 `RTCPeerConnection.connectionState` 的标准状态机。

## 8. 测试策略

### 8.1 自动检查

只增加最靠近行为的检查：

1. `useSignaling` 收到 STUN 配置后，`iceServers` 与服务端值完全一致，不再混入 Google STUN。
2. 未下发 ICE Server 时，`iceServers` 保持空数组。
3. 房间配置继续接受合法 `stun:` URL，并拒绝结构错误的数据。
4. 现有 `vp check`、全部单元测试和 `/fgdx/` 生产构建通过。

coturn 和真实 NAT 穿透无法由 jsdom 单元测试证明，不增加假的 WebRTC mock 来模拟公网成功。

### 8.2 部署验证

上线前后依次验证：

1. `stun.sneezio.com` 在境内 DNS 解析为 `47.109.195.0`。
2. STUN 服务在云安全组和服务器监听中只开放 `UDP 3478`。
3. coturn 容器持续运行且无启动错误。
4. 浏览器 ICE Candidate 中出现 `typ srflx`，其公网地址与客户端出口一致。
5. 两个不同公网 IP 的浏览器能进入同一密码房间并互相看到。
6. Wi-Fi 与手机流量之间可以建立 `connected` 状态并互发文字。
7. 发送一个小文件和一个至少 100 MB 的文件，校验名称、大小、完成状态和下载内容。
8. 传输期间 `fgdx` 与 `fgdx-stun` 容器网络流量不随文件大小增长，证明文件没有经过服务器。
9. 暂停 coturn 后，同一局域网设备仍可通过 host candidate 互传。
10. 恢复 coturn 后，公网设备重新连接并再次出现 `srflx` candidate。

建议至少覆盖以下真实网络组合：

- 家庭宽带 Wi-Fi ↔ 手机 4G/5G。
- 两个不同运营商的手机网络。
- 两个不同家庭宽带。
- 公司或校园网络仅作为失败边界测试，不承诺 STUN-only 必然成功。

### 8.3 隐私验证

- coturn 不记录 Binding 明细。
- Node 日志不记录密码、SDP、ICE Candidate、文字或文件名。
- `chrome://webrtc-internals` 或同类浏览器诊断中只出现自建 STUN，不出现境外 STUN。
- 生产构建中不包含 `stun.l.google.com`。

## 9. 上线顺序

按以下纵向切片执行，不并行扩大范围：

### 阶段 1：基础设施

1. 创建 `stun.sneezio.com` DNS A 记录。
2. 本机准备固定版本的 coturn `linux/amd64` 镜像。
3. 把镜像流式传到服务器。
4. 部署 STUN-only 容器。
5. 开放 UDP 3478 并验证 Binding 响应。

此阶段不改应用，失败时不会影响当前生产服务。

### 阶段 2：房间与前端

1. 添加生产房间配置的只读挂载。
2. 移除硬编码 Google STUN。
3. 让房间完整采用服务端下发的自建 STUN 配置。
4. 添加最小行为测试和失败文案。
5. 执行完整质量门禁并按发版手册发布。

### 阶段 3：真实网络验收

按测试矩阵执行跨网络互传，记录每组网络的：

- 是否出现 `srflx` candidate。
- ICE 最终状态。
- 建连耗时。
- 小文件和 100 MB 文件是否完成。

不记录用户 IP、密码、文字内容或文件名。只保留网络类型、结果和耗时。

## 10. 回滚

应用发布失败时，按现有发版手册回滚到上一个应用镜像。旧版本仍使用 Google STUN，因此回滚不依赖新 coturn 配置。

STUN 基础设施回滚顺序：

1. 停止 `fgdx-stun` 容器。
2. 关闭云安全组 UDP 3478。
3. DNS 记录可保留到问题定位结束，再由用户决定是否删除。

不要在回滚时删除 coturn 镜像或生产房间配置；确认不再需要后再单独清理。

## 11. 完成标准

同时满足以下条件才算完成：

- 生产构建不再依赖任何境外 STUN 地址。
- 自建 STUN 只开放 UDP 3478，TURN 功能和 relay 端口均未启用。
- 两个不同公网 IP 能通过密码房间相遇。
- 至少三个真实公网组合完成 P2P 文字和文件传输。
- 传输大文件时服务器不承载对应文件流量。
- 局域网传输在 STUN 停止时仍可工作。
- 无法直连时明确失败，不静默改走服务器中转。
- 发版与回滚文档已同步 STUN 容器的操作步骤。

## 12. 后续决策门槛

本方案不预设 TURN。完成真实网络验收后，只有满足以下任一条件才重新讨论：

- 目标网络组合中出现可重复的 P2P 失败。
- 失败比例已经影响主要使用场景。
- 用户明确要求在严格公司网络或对称 NAT 下也必须成功。

届时优先在现有 coturn 上受限开启 TURN，并明确 2 Mbps 带宽上限；不因此引入云存储或第二套文件协议。

## 13. 参考资料

- [RFC 8445：ICE](https://www.rfc-editor.org/info/rfc8445/)
- [RFC 8489：STUN](https://www.rfc-editor.org/info/rfc8489/)
- [RFC 8831：WebRTC Data Channels](https://www.rfc-editor.org/info/rfc8831/)
- [coturn 官方仓库](https://github.com/coturn/coturn)
- [coturn `turnserver` 参数说明](https://github.com/coturn/coturn/blob/master/README.turnserver)
- [社区维护的境内外 STUN 可用性列表](https://ip.skk.moe/stun)
