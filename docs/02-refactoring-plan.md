# 重构方案

## 1. 重构目标

本次重构不是改变产品定位，而是把当前可用但边界混杂的原生 JavaScript 实现，迁移为可验证、可维护、可持续交付的工程。

目标按优先级排序：

1. 修复会导致配置泄露、进程崩溃、身份冒用和脚本注入的边界问题。
2. 保持现有 P2P 传输路径和用户操作不变。
3. 用 Vue 组件和 composables 拆开 UI、信令、PeerConnection、文件传输状态。
4. 用 Vite+ 统一开发、检查、测试和构建入口。
5. 使用 Tailwind CSS 和 shadcn-vue 重做可访问、响应式 UI。
6. 保持服务端轻量，不引入数据库、Web 框架或额外状态系统。

## 2. 当前实现基线

旧项目位于 [`../legacy/`](../legacy/)。

| 文件 | 当前职责 | 主要问题 |
| --- | --- | --- |
| `legacy/index.js` | HTTP 静态资源、WebSocket、房间校验、信令转发 | HTTP、协议、鉴权和生命周期集中在一个文件；边界校验不足 |
| `legacy/data.js` | 内存房间、用户注册、昵称 | ID 生成与冲突检测错误；状态结构缺少明确约束 |
| `legacy/www/index.js` | 页面状态、DOM、信令、用户列表、文字和文件 UI | 约 780 行全局脚本；状态和 DOM 更新耦合；存在不安全 HTML 拼接 |
| `legacy/www/xchatuser.js` | WebRTC 和文件分块协议 | 一个类同时负责连接、重连、消息和文件传输；状态清理路径不一致 |
| `legacy/www/style.css` | 所有页面样式 | 可复用状态与组件边界不清楚 |

当前实现应作为行为参考和回滚材料，不在 `legacy/` 内继续开发。

## 3. 目标架构

```mermaid
flowchart LR
    UI["Vue 页面与组件"] --> C1["useSignaling"]
    UI --> C2["usePeers"]
    UI --> C3["useFileTransfer"]
    C1 --> WS["WebSocket 信令"]
    C2 --> RTC["RTCPeerConnection / DataChannel"]
    C3 --> RTC
    WS --> Server["Node HTTP + ws 服务"]
    Server --> Rooms["内存房间与连接身份"]
    RTC <--> Peer["另一浏览器"]
```

约束：

- Vue 只管理视图与浏览器端状态，不把 WebRTC 细节散落到组件模板中。
- 服务端只提供生产静态文件、房间/在线状态和信令转发。
- 文字和文件不进入服务端业务数据结构。
- 房间和用户状态继续保存在内存中；进程重启后清空符合当前产品语义。
- 不增加 Router、Pinia、事件总线或后端框架，除非出现当前结构无法清晰承载的新需求。

## 4. 规划目录

实施阶段创建 `app/`，首期采用单包结构：

```text
app/
├── components.json
├── index.html
├── package.json
├── public/
│   └── favicon.ico
├── server/
│   ├── index.js
│   └── users.js
├── src/
│   ├── App.vue
│   ├── main.ts
│   ├── style.css
│   ├── components/
│   │   ├── ChatTranscript.vue
│   │   ├── MessageComposer.vue
│   │   ├── OnlineUsers.vue
│   │   ├── RecipientDialog.vue
│   │   ├── TransferProgress.vue
│   │   └── ui/
│   ├── composables/
│   │   ├── useFileTransfer.ts
│   │   ├── useNickname.ts
│   │   ├── usePeers.ts
│   │   └── useSignaling.ts
│   └── lib/
│       └── protocol.ts
└── vite.config.ts
```

说明：

- `components/ui/` 只放 shadcn-vue CLI 生成并由项目拥有的组件。
- Vite 与 Vite+ 的构建、检查、测试和任务配置统一放在 `vite.config.ts`。
- 业务组件保持按页面职责命名；当前只有一个页面，不再建立 `views/` 和路由目录。
- 测试放在被测模块附近，避免额外的测试目录和复杂 fixture 系统。
- 服务端首期保留 JavaScript，先解决行为和安全问题；只有类型收益明确时再迁移 TypeScript。

## 5. 状态归属

| 状态 | 唯一归属 | UI 如何使用 |
| --- | --- | --- |
| 当前临时用户、房间、WebSocket 状态 | `useSignaling` | 只读状态和显式动作 |
| 在线用户与每个 PeerConnection | `usePeers` | 渲染列表、连接状态和发送入口 |
| 当前文件、接收人、进度、取消和重传 | `useFileTransfer` | 对话框与进度组件订阅 |
| 昵称和本地持久化 | `useNickname` | 昵称对话框读写 |
| 协议类型、消息校验和控制消息常量 | `lib/protocol.ts` | composables 与测试共用 |
| 房间、WebSocket 与服务端用户 ID 的绑定 | `server/users.js` | 仅服务端访问 |

组件不得直接操作全局 WebSocket、Cookie 或 DataChannel；composable 也不直接拼接 HTML。

## 6. 必须先解决的安全与稳定性问题

这些问题在做视觉重构前处理，否则新 UI 会把旧风险一起搬过去。

### 6.1 静态文件目录越界

现状：`legacy/index.js` 对请求路径解码后直接 `path.join()`，`../` 可解析到 `www/` 外部，部署时可能暴露房间配置、源码或 Git 文件。

目标：

- 对无效 URL 编码返回 `400`，不能抛出未捕获异常。
- 生产环境只允许读取构建产物目录内的文件。
- 路径解析后必须验证仍位于静态根目录。
- 未匹配的前端路径只返回 `index.html`；不存在的静态资源返回 `404`。

### 6.2 非法 WebSocket 消息导致进程异常

现状：JSON 解析失败后仍对 `null` 解构，且 `data` 的结构没有验证。

目标：

- 解析失败、消息过大、字段缺失和未知类型都只拒绝当前消息。
- 为五类现有信令定义最小、显式的校验函数，不为此新增 schema 依赖。
- 单个客户端的异常输入不得影响其他连接和服务进程。

### 6.3 客户端可冒充其他用户

现状：服务端相信消息中的 `uid`，只检查该 ID 是否存在于房间，未检查它是否属于当前 WebSocket。

目标：

- 服务端注册时把 `currentId` 绑定到 WebSocket。
- 客户端消息不再决定来源 ID；来源永远由当前 WebSocket 推导。
- 客户端只提交 `targetId`、`type` 和对应数据。
- 昵称只能更新当前连接自己的昵称。

### 6.4 用户输入进入 `innerHTML`

现状：昵称和文件名可进入 HTML 字符串；恶意客户端可绕过正常 UI 的本地转义。

目标：

- Vue 模板默认插值展示用户文本，不使用 `v-html`。
- 文件名、昵称和消息始终作为文本或属性绑定。
- 外部链接只接受 `http:`/`https:`，并添加 `rel="noopener noreferrer"`。
- 新窗口预览不使用 `document.write()`。

### 6.5 用户 ID 冲突

现状：旧逻辑只产生很小的 ID 空间，并在错误的数据层级检查冲突；并发连接时可重复。

目标：使用 Node.js 标准库 `crypto.randomUUID()` 生成内部 ID；界面如需短标识，只截取用于展示，不作为身份主键。

### 6.6 房间和代理信任边界

目标：

- 密码错误直接拒绝房间连接，不回退到默认频道。
- 房间凭据按 bearer token 对待，不在日志中输出。
- 公网部署必须使用 HTTPS/WSS。
- 默认使用 socket 远端地址；只有明确配置可信反向代理时才读取转发头。
- TURN 用户名、密码只下发给成功进入对应房间的连接。

### 6.7 文件接收内存与元数据

现状：接收端把全部分块保存在内存，且远端声明的大小、块索引和文件名缺少上限校验。

目标：

- 校验文件大小、分块数、索引、单块大小和文件名长度。
- 接收前展示文件名和大小，并允许拒绝。
- 设置可配置的接收上限；默认值通过目标设备实测决定，不在文档阶段臆定。
- 接收完成或移除消息时调用 `URL.revokeObjectURL()`。
- 浏览器通用流式落盘不作为首期要求；当大文件成为真实瓶颈时，再评估 File System Access API 与兼容降级。

## 7. 迁移策略

采用纵向切片，每个阶段都留下可运行版本，不一次性重写全部代码。

### 阶段 0：锁定行为和安全基线

- 为静态路径、消息解析、连接身份、ID 唯一性建立最小服务端测试。
- 记录两个浏览器的文字、文件、房间和断线重连手工验收步骤。
- 不改 UI。

完成条件：安全问题有失败测试，旧版核心流程有明确验收清单。

### 阶段 1：初始化 Vue 外壳

- 按工程化文档用 Vite+ 创建 `app/`。
- 配置 Tailwind CSS、shadcn-vue、路径别名和 WebSocket 开发代理。
- 只实现与旧版等价的响应式页面骨架。

完成条件：`vp check`、`vp test`、`vp build` 通过，页面布局在桌面和移动端可用。

### 阶段 2：迁移安全后的服务端

- 把 HTTP/WebSocket 和用户状态迁入 `app/server/`。
- 保持同端口生产部署和 `/ws` 协议入口。
- 保留 `legacy/` 服务用于对照，不共享运行状态。

完成条件：阶段 0 的服务端测试全部通过。

### 阶段 3：迁移用户发现与信令

- 实现 `useSignaling`、`usePeers` 和协议类型。
- 完成加入、离开、在线列表、Offer/Answer、ICE Candidate 和状态展示。
- 一次只迁移一条信令路径并验证。

完成条件：两个浏览器可以稳定看到对方并建立 DataChannel。

### 阶段 4：迁移文字与昵称

- 迁移文字广播、复制、链接识别和昵称持久化。
- 所有远端内容通过安全文本渲染。

完成条件：文本、中文、换行、特殊字符和链接验收通过，无 HTML 注入入口。

### 阶段 5：迁移文件传输

- 先实现单接收方小文件。
- 再实现进度、取消、重传、多人同时通知与独立传输、拖放和粘贴图片。
- 每次只增加一个状态分支和对应检查。

完成条件：空文件、普通文件、中文文件名、图片、取消、超时和缺块流程通过。

### 阶段 6：部署切换

- 生产服务改为提供 Vite 构建产物。
- 验证 HTTPS/WSS、Nginx、房间与 TURN。
- 更新部署文档和回滚步骤。

完成条件：新版本完成一次真实环境发布，并可在一个命令内回滚到 `legacy/`。

## 8. 验收矩阵

| 场景 | 自动检查 | 浏览器验收 |
| --- | --- | --- |
| HTTP 静态文件与目录越界 | 必须 | 首页与深层房间 URL |
| WebSocket 消息解析与身份 | 必须 | 多用户在线、离线 |
| 房间密码与 TURN 下发 | 必须 | 正确/错误密码、TURN 环境 |
| Offer/Answer/ICE | 协议函数必须 | Chrome/Firefox 或 Safari 两端 |
| 文本与昵称安全渲染 | 必须 | 中英文、特殊字符、链接 |
| 文件状态机 | 必须 | 空文件、小文件、图片、大文件 |
| 响应式 UI | 不做快照测试 | 桌面与窄屏手机 |
| 生产构建 | 必须 | 构建产物由同一服务提供 |

## 9. 旧项目退出条件

满足以下条件后，才讨论删除 `legacy/`：

- 新实现覆盖本文档的首期必须功能。
- 新实现在真实局域网和至少一个 TURN 环境完成验收。
- 新版本稳定运行一个发布周期。
- 已保留可追溯 Git 标签或发布包，不再需要目录级回滚。
