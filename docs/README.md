# 「发个东西」重构文档

本文档集记录产品能力、实际解决的问题，以及使用 Vite+、Vue、Tailwind CSS 和 shadcn-vue 完成重构的执行方案。

## 当前状态

- 旧实现已原样归档到 [`../legacy/`](../legacy/)。
- 新实现位于 [`../app/`](../app/)，旧实现未继续修改。
- 已完成安全后的 HTTP/WebSocket 服务、Vue 页面、用户发现、WebRTC 信令、文字与文件传输。
- 自动检查覆盖静态路径、身份绑定、房间鉴权、协议解析、Peer 生命周期和文件边界。
- 技术栈采用执行时的最新稳定版；初始化时使用 `latest`，提交时由锁文件固定实际版本。

## 文档目录

1. [产品功能与实际需求](./01-product-and-requirements.md)
2. [重构方案](./02-refactoring-plan.md)
3. [工程化方案](./03-engineering-plan.md)
4. [视觉系统：工具定位](./04-visual-system.md)
5. [发版与生产部署手册](./05-release-and-deployment.md)
6. [公网在线 P2P 与自建 STUN 方案](./06-public-p2p-stun-plan.md)
7. [自建 TURN 接入](./07-self-hosted-turn.md)

## 已确认的核心决策

- 保留“服务端只做在线发现和 WebRTC 信令，文字与文件尽量 P2P 传输”的产品核心。
- 新前端使用 Vue + TypeScript + Composition API。
- 使用 Vite+ 统一运行时、依赖安装、开发、检查、测试和构建命令。
- Tailwind CSS 使用官方 Vite 插件；shadcn-vue 只引入页面实际需要的组件源码。
- 首期不引入 Vue Router 和 Pinia：当前只有一个页面，状态可由页面与 composables 清晰承载。
- 先实现行为等价和安全基线，再讨论新功能。

## 官方资料

- [Vite+：Getting Started](https://viteplus.dev/guide/)
- [Vite+：Creating a Project](https://viteplus.dev/guide/create)
- [Vite+：Environment](https://viteplus.dev/guide/env)
- [Vite+：Configuration](https://viteplus.dev/config/)
- [Vue：Quick Start](https://vuejs.org/guide/quick-start.html)
- [Tailwind CSS：Installing with Vite](https://tailwindcss.com/docs/installation/using-vite)
- [shadcn-vue：Vite Installation](https://shadcn-vue.com/docs/installation/vite)
