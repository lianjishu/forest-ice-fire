# 技术选型与架构决策

- 日期：2026-12-01
- 状态：已确定
- 项目：森林冰火人双人联机游戏

## 1. 总体决策

项目采用 **JS/TS 全栈统一** 路线：

- 客户端：H5 + TypeScript + Phaser 4
- 服务端：Node.js + TypeScript
- 通信方式：Socket.IO WebSocket
- 前端部署：Nginx
- 服务端部署：ECS 云服务器
- 包管理：pnpm + pnpm Workspaces

服务端从原项目约定中的 Python 调整为 Node.js，仓库中的 `.claude/AGENTS.md` 已同步更新，避免项目规范与技术决策不一致。

## 2. 推荐架构

```text
浏览器 H5 客户端（TypeScript）
          │
          ▼
         Nginx
    ┌─────┴─────┐
    │           │
静态资源       WebSocket / WSS
    │           │
    ▼           ▼
Vite 构建产物   Node.js 游戏服务器
```

职责划分：

- Nginx：托管前端静态资源，反向代理 WebSocket/WSS 请求。
- Node.js 服务端：负责房间管理、双玩家连接校验、游戏循环、输入校验、状态同步和断线处理。
- 客户端：发送玩家输入，渲染服务端下发的游戏状态，不直接决定碰撞、死亡或通关结果。

## 3. 目录结构

```text
.
├── .claude/                  # Agent 指南、项目文档与技能
│   ├── AGENTS.md
│   ├── CLAUDE.md
│   ├── docs/                 # 架构和协议文档
│   └── skills/               # 项目开发技能
├── package.json              # 根 Workspace 脚本与依赖声明
├── pnpm-workspace.yaml       # Workspace 包路径
├── pnpm-lock.yaml            # 统一依赖锁文件
├── client/                   # Vite + TypeScript + Phaser 4 H5 游戏
├── server/                   # Node.js + TypeScript 游戏服务器
├── shared/                   # 消息类型、协议常量、校验逻辑
├── tests/                    # 协议测试、双人联机测试
└── deploy/                   # Nginx 配置
```

## 4. 服务端方案对比

| 方案 | 优点 | 缺点 | 适用性 |
| --- | --- | --- | --- |
| Fastify + Socket.IO | 房间、广播、确认消息、重连成熟；开发快 | 不是专门的游戏框架 | 当前项目最推荐 |
| Colyseus | 专为多人游戏设计，房间状态同步方便 | 学习成本更高，框架约束较多 | 后续玩法复杂时考虑 |
| Fastify + ws | 原生 WebSocket，控制最彻底 | 房间、重连、广播都要自己实现 | 不建议首选 |

## 5. 最终技术选型

```text
前端：Vite + TypeScript + Phaser 4
服务端：Node.js + TypeScript + Fastify + Socket.IO
通信：Socket.IO WebSocket 传输
共享：shared 中维护消息类型和协议常量
包管理：pnpm Workspaces，统一依赖安装与锁文件
部署：Nginx 静态托管 + WebSocket 反向代理
```

选择 Socket.IO 的原因：

- 内置房间管理，适合“两个玩家进入同一房间后才能开始”的需求。
- 支持服务端广播、消息确认和事件机制，减少基础通信代码。
- 支持断线重连，便于实现连接恢复。
- 与 TypeScript 和前端 JavaScript 技术栈统一。

Socket.IO 默认可以同时使用 WebSocket 和 HTTP 长轮询：

- 如果要求严格只走 WebSocket，可配置为仅启用 `websocket` 传输。
- 如果更重视弱网稳定性，可保留 HTTP 长轮询作为降级方案。
- 生产环境应使用 `wss://`，并由 Nginx 正确代理 WebSocket 升级请求。

## 6. 前端渲染引擎

客户端采用 **Phaser 4**，原因：

- 内置 Scene、资源加载、输入、摄像机和动画能力。
- Arcade Physics 适合火人/冰女这类 2D 平台跳跃玩法。
- 相比 PixiJS，减少自建场景、物理和输入层的工作量。
- 支持 TypeScript，可与 Node.js 服务端统一语言。

联机项目中，Phaser 只负责客户端渲染、输入和可选的本地预测；碰撞、死亡、通关等权威状态仍由 Node.js 服务端计算。

## 7. pnpm Workspaces 约定

项目使用 pnpm Workspaces 统一管理 `client`、`server` 和 `shared`，避免 `shared` 代码复制以及客户端/服务端依赖版本漂移。

### Workspace 包

- `@forest-ice-fire/client`
- `@forest-ice-fire/server`
- `@forest-ice-fire/shared`

`pnpm-workspace.yaml`：

```yaml
packages:
  - client
  - server
  - shared
```

### 根目录脚本

根 `package.json` 建议提供统一脚本：

```json
{
  "private": true,
  "scripts": {
    "dev": "pnpm --parallel -F @forest-ice-fire/client -F @forest-ice-fire/server dev",
    "build": "pnpm -r build",
    "test": "pnpm -r test",
    "typecheck": "pnpm -r typecheck"
  }
}
```

同时在 `packageManager` 字段中固定 pnpm 版本，团队和 CI 统一使用 Corepack 调用。

### 常用命令

```bash
corepack enable
pnpm install
pnpm dev
pnpm build
pnpm test
pnpm typecheck
```

单独运行客户端或服务端：

```bash
pnpm -F @forest-ice-fire/client dev
pnpm -F @forest-ice-fire/server dev
```

### 依赖管理约束

- 只提交 `pnpm-lock.yaml`，不再生成 `package-lock.json`、`yarn.lock`。
- CI 使用 `pnpm install --frozen-lockfile`。
- `shared` 通过 `workspace:*` 被客户端和服务端引用。
- 可选：在仓库根目录运行 `pnpm create @phaserjs/game@latest client` 初始化客户端，生成后再将 `client/` 纳入 pnpm Workspaces。

## 8. 后续实施事项

1. 初始化 pnpm Workspaces，以及 `client/`、`server/`、`shared/` 等包目录。
2. 定义客户端与服务端共享的 Socket.IO 消息类型。
3. 实现双玩家房间、开始门槛和服务端权威游戏循环。
4. 实现序号、心跳、超时、断线重连和状态快照机制。
5. 配置 Nginx 静态托管与 WebSocket 反向代理。
6. 完成 2～3 个关卡及双人联机测试。
