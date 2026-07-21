# 自建 TURN 接入

## 1. 目标架构

- 密码房间先使用 `stun:stun.sneezio.com:3478` 尝试 P2P。
- 直连失败时，浏览器自动使用同一台 coturn 的 TURN relay。
- Node 通过 coturn REST 规范，用共享密钥生成 24 小时 HMAC-SHA1 短期凭证。
- 共享密钥只存在服务器；公开默认频道不下发 TURN。
- 文件一旦走 TURN，就经过 `47.109.195.0`，总速度受服务器 2 Mbps 带宽限制。

## 2. 固定配置

| 项目 | 值 |
| --- | --- |
| STUN/TURN 地址 | `stun.sneezio.com:3478` |
| 客户端传输 | UDP 3478，失败后尝试 TCP 3478 |
| UDP relay 端口 | `49160-49200` |
| 同时 relay allocation 上限 | 40 |
| 单用户 allocation 上限 | 8 |
| 单 allocation 上限 | 200,000 B/s，约 1.6 Mbps |
| TLS/DTLS TURN | 不启用；443 已由 Nginx 使用 |

41 个 relay 端口足够当前小规模使用。只有日志出现端口耗尽并且确有更多并发需求时才扩大端口段。

不设置 coturn `bps-capacity`：它按 allocation 预留容量，并不适合限制这台机器的实际总流量；总吞吐由服务器 2 Mbps 物理出口限制。coturn 使用 host network，并通过 `47.109.195.0/172.27.155.243` 声明云公网/私网映射，避免 Docker 为 relay 端口创建大量 `docker-proxy` 进程。服务器网卡地址变化时必须同步修改 `turnserver.conf`。

## 3. 云安全组

必须开放以下入站规则，来源均为 `0.0.0.0/0`：

- UDP `3478`
- TCP `3478`
- UDP `49160-49200`

不开放 TCP relay 端口段、5349 或额外管理端口。Nginx 不需要修改。

## 4. 共享密钥

生产密钥位于 `/opt/fgdx/shared/turn.env`：

```dotenv
TURN_SHARED_SECRET=<64 位随机十六进制值>
```

首次生成：

```bash
ssh root@47.109.195.0 'umask 077; printf "TURN_SHARED_SECRET=%s\n" "$(openssl rand -hex 32)" > /opt/fgdx/shared/turn.env'
```

文件权限必须是 `600 root:root`。不要把密钥写入 `room_pwd.json`、Git、日志、截图或聊天；应用容器和 coturn 容器必须读取同一份密钥。

## 5. 验证

部署基础设施后依次确认：

1. `fgdx-stun` 为 `running healthy`，日志包含 relay 端口初始化成功且没有凭证鉴权错误；拒绝浏览器私网 host candidate 的日志是预期安全行为。
2. 主机监听 UDP/TCP 3478 与 UDP 49160-49200。
3. 外部 STUN Binding 仍返回客户端公网映射。
4. 密码房间收到自建 STUN 以及带短期 `username`、`credential` 的 TURN；公开频道不应收到 TURN。
5. 手机流量与 Wi-Fi 关闭代理后进入同一房间，选中的 ICE candidate pair 出现 `relay`。
6. 小文件传输完成后再测较大文件；relay 时预期约 200 KB/s，不按 P2P 速度判断故障。
7. coturn 使用 host network，`docker stats` 不统计其 NetIO；通过云监控或 `ip -s link show eth0` 观察 relay 流量增长，同时应用容器流量不随文件大小增长。

## 6. 安全与回滚

coturn 拒绝环回、私网、CGNAT、链路本地和组播 peer 地址，限制用户数、总 allocation 与总带宽。凭证仅发给通过房间密码认证的用户。

TURN 异常时先回滚应用和 coturn Compose/配置；自建 STUN 和 WSS 应继续可用。共享密钥轮换需要同时重建应用与 coturn 容器，旧连接结束后再删除旧密钥。

## 7. 官方资料

- [coturn 官方仓库](https://github.com/coturn/coturn)
- [coturn TURN REST API 与服务端参数](https://github.com/coturn/coturn/blob/master/README.turnserver)
- [coturn Docker 部署说明](https://github.com/coturn/coturn/blob/master/docker/coturn/README.md)
