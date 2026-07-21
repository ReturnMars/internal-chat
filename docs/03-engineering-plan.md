# 工程化方案

## 1. 范围与状态

本文档既记录初始化方案，也作为当前工程的维护约束。应用已按下述原则落在 `app/`，实际依赖版本由 `app/pnpm-lock.yaml` 固定。

目标技术栈：

- Vite+：统一 Node.js、包管理、开发服务器、检查、测试和构建入口。
- Vue 最新稳定版：Composition API、`<script setup>`、TypeScript。
- Tailwind CSS 最新稳定版：通过官方 `@tailwindcss/vite` 插件接入。
- shadcn-vue 最新稳定版：CLI 复制组件源码，项目自行维护。
- `ws`：继续作为服务端唯一必要的 WebSocket 运行时依赖。

不同时保留 ESLint/Prettier 与 Vite+ 的 Oxlint/Oxfmt，避免两套规则和两套命令。

## 2. 初始化步骤

### 2.1 安装 Vite+

按 [Vite+ 官方安装说明](https://viteplus.dev/guide/) 安装全局 `vp`，然后打开新终端：

```bash
vp help
```

安装脚本本身属于开发机环境变更，应由开发者确认后执行，不写入仓库脚本。

### 2.2 创建项目

在仓库根目录执行：

```bash
vp create vue --directory app --no-git --no-agent --no-editor --package-manager pnpm
```

交互选项固定为：

| 选项 | 选择 | 原因 |
| --- | --- | --- |
| TypeScript | Yes | 协议和状态流需要明确类型 |
| JSX | No | 当前 UI 用 SFC 模板即可 |
| Vue Router | No | 当前只有单页；房间 ID 来自 URL 路径 |
| Pinia | No | 状态由页面和 composables 足够承载 |
| Vitest | Yes | Vite+ 原生测试流程，覆盖关键状态流 |
| E2E | No | 首期先用最小单元/集成检查与手工双浏览器验收 |
| ESLint | No | 使用 Vite+ 的 Oxlint |
| Prettier | No | 使用 Vite+ 的 Oxfmt |
| Vue DevTools | No | 非运行时必需，开发者可用浏览器扩展 |

创建后进入应用目录并安装依赖：

```bash
cd app
vp install
```

Node.js 版本范围声明在 `package.json#engines`；Vite+ 会把项目实际使用的包管理器和版本写入项目元数据，锁文件必须提交。

### 2.3 Tailwind CSS

按 [Tailwind CSS 官方 Vite 方案](https://tailwindcss.com/docs/installation/using-vite) 安装：

```bash
vp add -D tailwindcss @tailwindcss/vite
```

实施时只做两项配置：

- 在统一的 `vite.config.ts` 注册 `tailwindcss()` 插件。
- 在全局样式文件中使用 `@import "tailwindcss";`。

不创建旧版 `tailwind.config.js`，除非实际插件或设计需求要求它。

### 2.4 shadcn-vue

先配置 `@/` 指向 `src/`，再按 [shadcn-vue 官方 Vite 方案](https://shadcn-vue.com/docs/installation/vite) 初始化：

```bash
vp add -D @types/node
vp dlx shadcn-vue@latest init
```

建议初始化选项：

- TypeScript：开启。
- Base color：Neutral。
- CSS variables：开启。
- 全局 CSS：`src/style.css`。
- Components alias：`@/components`。
- Utils alias：`@/lib/utils`。

首期只加入实际使用的组件：

```bash
vp dlx shadcn-vue@latest add button checkbox dialog input progress scroll-area textarea tooltip
```

连接状态圆点、聊天气泡和布局用 Vue + Tailwind 实现，不为它们再造一层通用组件库。

## 3. 版本策略

- `@latest` 只用于首次初始化或明确升级，不用于 CI 的日常安装。
- `package.json` 声明允许范围，`pnpm-lock.yaml` 固定交付版本。
- CI 使用 `vp install --frozen-lockfile`，禁止静默更新锁文件。
- 升级前运行 `vp outdated`，一次升级一个相关工具组并完成检查。
- 不在文档里长期写死 Vue、Tailwind 或 shadcn-vue 的数字版本；实际版本以锁文件为准。
- Node.js 使用 `vp env pin lts` 记录的项目运行时，不依赖开发机碰巧安装的版本。

## 4. 开发命令

统一使用 Vite+ 命令：

| 命令 | 用途 |
| --- | --- |
| `vp install` | 按锁文件安装依赖 |
| `vp dev` | 启动 Vue 开发服务器 |
| `vp run dev:server` | 启动 Node 信令服务并监听变更 |
| `vp check` | 格式化检查、Lint、TypeScript 检查 |
| `vp test` | 运行最近的 Vitest/Node 测试 |
| `vp build` | 构建 Vue 生产资源 |
| `vp run start` | 运行生产信令与静态资源服务 |

Vite+ 的项目配置统一放在 `vite.config.ts`，使用 `vite-plus` 导出的 `defineConfig`。`dev:server` 和 `start` 优先声明为 `run.tasks`；同时开启 `lint.options.typeAware` 与 `lint.options.typeCheck`，让 `vp check` 包含 TypeScript 检查。`package.json` 只保留依赖、包元数据和确实需要兼容普通包管理器的脚本，不为同一条命令增加多个别名。

## 5. 本地开发拓扑

开发时拆成两个进程：

```mermaid
flowchart LR
    Browser["浏览器"] -->|"HTTP / HMR"| Vite["Vite+ dev server"]
    Browser -->|"/ws"| Proxy["Vite proxy"]
    Proxy --> Server["Node signaling server"]
```

- Vue 开发服务器使用默认开发端口。
- Node 服务使用独立本地端口。
- `vite.config.ts` 只代理 `/ws`，保持浏览器与生产相同的 URL。
- 房间 URL 由前端开发服务器回退到 `index.html`。
- 不启用 CORS；开发和生产都使用同源入口。

生产时合并为一个 Node 进程：

```mermaid
flowchart LR
    Browser["浏览器"] --> Node["Node HTTP + WebSocket"]
    Node --> Dist["Vite dist 静态资源"]
    Node --> Signal["在线状态与信令"]
    Browser <-.->|"WebRTC DataChannel"| Peer["另一浏览器"]
```

## 6. 依赖原则

### 运行时依赖

- `vue`：前端渲染与响应式状态。
- `ws`：Node WebSocket 服务。
- shadcn-vue CLI 按组件实际写入的依赖。

### 开发依赖

- Vite+ / Vite / Vue 插件和 TypeScript。
- Tailwind CSS 与 `@tailwindcss/vite`。
- Vitest 与 Vue 官方测试工具，仅在实际组件行为需要时加入。

### 明确不引入

- Axios：当前没有 HTTP API，原生 WebSocket 和浏览器 API 足够。
- Pinia：没有跨页面共享状态。
- Vue Router：没有多页面导航。
- WebRTC 包装库：原生 API 已覆盖现有能力，引入包装层只会隐藏必要状态。
- 后端 Web 框架：`node:http` + `ws` 足以承载当前服务。
- 通用 schema 库：信令类型很少，手写边界校验更小且更清楚。

当实际需求使上述判断失效时，再用可观察问题作为引入依据。

## 7. 测试策略

### 7.1 开发纪律

行为、分支、解析、状态流和数据处理采用最小 TDD 切片：

1. 从公开接口写一个会失败的行为检查。
2. 确认失败原因与目标问题一致。
3. 写最少实现使其通过。
4. 只在通过后清理真实重复。

不建立新测试框架、fixture 工厂或测试专用 API。

### 7.2 服务端必须覆盖

- 静态路径留在允许目录内；编码错误和目录越界被拒绝。
- 房间成功、密码失败、默认频道分组。
- 无效 JSON、超大消息、缺字段和未知类型不会抛出。
- 来源 ID 由 WebSocket 决定，不能冒用其他用户。
- 关闭和错误事件重复触发时只移除一次。
- 生成的用户 ID 在测试样本内唯一。

服务端通过真实公开函数或启动在随机本地端口的服务测试，不 mock 内部模块。

### 7.3 浏览器端必须覆盖

- 协议消息解析和未知消息忽略。
- 在线列表增删时保留正确 Peer 状态。
- 文件传输状态：开始、确认、分块、完成、缺块、取消、超时。
- 链接仅允许 HTTP/HTTPS，昵称和文件名按文本渲染。
- Object URL 在生命周期结束后释放。

WebSocket、RTCPeerConnection、时间和文件读取属于系统边界，可使用最小 fake；composable 之间不互相 mock。

### 7.4 手工浏览器验收

首期保留一份短清单：

- 两个 Chrome 窗口完成文字和文件。
- Chrome 与 Firefox 或 Safari 互传。
- 桌面与手机窄屏布局。
- 正确/错误房间密码。
- 直连和 TURN 各一次。
- 发送中关闭一端、取消、恢复连接。

当该清单稳定且频繁回归成为成本时，再引入 Playwright 双上下文 E2E。

## 8. CI 质量门禁

首期只需要一个 Linux Job：

```bash
vp install --frozen-lockfile
vp check
vp test
vp build
```

规则：

- 任一命令失败则禁止合并。
- 不先建立多 Node、多操作系统矩阵；浏览器和可执行文件兼容性在对应发布需求出现时增加。
- 不在 CI 中访问真实 TURN 服务；TURN 使用部署前手工验收。
- 提交钩子不是首期阻塞项；CI 稳定后可用 Vite+ hooks 复用同一检查。

## 9. 构建与部署

### 开发构建

- `vp build` 只生成带内容哈希的前端资源。
- Node 服务从构建目录提供静态资源，并继续处理 `/ws` Upgrade。
- `index.html` 不做长期缓存；带哈希资源可长期缓存。

### 生产运行

- 继续支持 `node server/index.js [port]` 这一简单入口，或由 `vp run start -- [port]` 调用。
- Nginx/网关终止 HTTPS，并正确转发 WebSocket Upgrade。
- 只在显式可信代理配置下接受 `X-Forwarded-For`。
- 房间配置放在运行目录或明确配置路径，不进入前端构建产物。
- 日志记录连接、断开、房间 ID 和错误类别，不记录密码、信令正文、文字或文件名。

### 二进制发布

先完成 Node 源码部署的功能等价和稳定发布，再恢复跨平台单文件打包。打包工具、目标 Node 和系统矩阵以实施时仍受维护的方案重新评估，不直接照搬旧配置。

## 10. 可观测性

首期使用结构化控制台日志即可：

- 时间、事件、连接 ID、房间 ID、来源地址、结果、错误代码。
- 每次连接生成关联 ID，便于串联加入、信令和断开。
- 不接入日志 SDK、指标平台或追踪系统。
- 出现无法定位的真实生产故障后，再增加对应指标，而不是预建整套平台。

## 11. Definition of Done

每个迁移切片完成时必须满足：

- 请求行为由最小测试或明确手工步骤覆盖。
- 最近相关测试通过。
- `vp check` 通过。
- 涉及构建或依赖时，`vp build` 通过且锁文件已提交。
- 没有在 `legacy/` 中继续叠加新实现。
- 变更没有引入未被当前功能使用的依赖或抽象。
