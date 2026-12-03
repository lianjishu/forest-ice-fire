# Forest Ice Fire

森林冰火人玩法的双人合作 H5 平台跳跃游戏。两名玩家用 6 位私密房间码进入同一房间，分别操控火人与冰女，利用元素免疫、分工路线、检查点和双人同时出口机制，依次完成森林、冰窟、火焰三关。

**核心不变量：服务端权威。** 客户端只发送输入、预测本地移动、插值远端状态并渲染；碰撞、危险、死亡、拾取、检查点和通关结果全部由服务端计算。

## 技术栈

| 层             | 技术                                              | 版本            |
| -------------- | ------------------------------------------------- | --------------- |
| 客户端渲染     | Phaser                                            | 4.2.1           |
| 客户端构建     | Vite + TypeScript                                 | 8.4.0 / 5.9.3   |
| 客户端网络     | socket.io-client                                  | 4.8.4           |
| 服务端 HTTP    | Fastify                                           | 5.12.8          |
| 服务端实时通信 | Socket.IO（仅 WebSocket 传输）                    | 4.8.4           |
| 运行时         | Node.js                                           | `>=22.12.0 <23` |
| 包管理         | pnpm Workspaces + Corepack                        | pnpm 11.8.0     |
| 数据校验       | Zod                                               | 4.6.7           |
| 单元/集成测试  | Vitest                                            | 5.1.2           |
| 浏览器测试     | Playwright（Chromium + Firefox）                  | 1.65.1          |
| 代码质量       | ESLint flat config + typescript-eslint + Prettier | —               |

关键设计取舍：

- **共享确定性物理内核**：`shared/` 提供无 Phaser 依赖的定点数 AABB 运动学实现，服务端模拟与客户端预测复用同一套纯函数，避免两套碰撞公式漂移。
- **完整快照同步**：服务端以 20 Hz 下发紧凑完整快照，不重复发送静态关卡（客户端按 `levelId + levelHash` 从 shared 加载）；重连、换关和丢包恢复使用 `game:full-state`。
- **单一固定步长调度器**：进程内一个 60 Hz 调度器驱动所有房间，时钟可注入，测试无需真实等待。

## 架构

```mermaid
flowchart TB
  subgraph Browser["浏览器"]
    UI["HUD / 大厅 / 房间 / 结算"]
    Input["输入采集<br/>30 Hz 发送"]
    Scene["Phaser 渲染 + 镜头"]
    Predict["本地预测 / 远端插值<br/>快照缓冲 / 校正"]
  end

  Nginx["Nginx<br/>静态资源 + WebSocket 反向代理"]

  subgraph Server["Node.js 服务端"]
    Net["网络边界<br/>事件白名单 + Zod 校验 + 限流"]
    Rooms["RoomManager<br/>房间状态机 / 准备门禁 / 重连"]
    Sched["FixedStepScheduler<br/>60 Hz"]
    World["AuthoritativeWorld<br/>碰撞 / 危险 / 宝石 / 检查点 / 出口"]
  end

  subgraph Shared["@forest-ice-fire/shared"]
    Proto["协议类型 + Zod schema"]
    Levels["关卡数据 + 校验 + hash"]
    Sim["定点数 AABB 模拟内核"]
  end

  UI --> Input
  Input -- "player:input" --> Nginx
  Nginx -- "WSS" --> Net
  Net -- "room:state / game:snapshot<br/>game:event / game:full-state" --> Nginx
  Nginx --> Scene
  Nginx --> Predict
  Predict --> Scene
  Net --> Rooms
  Rooms --> Sched
  Sched --> World
  World --> Net
  Proto -. 双端复用 .-> Net
  Proto -. 双端复用 .-> Predict
  Levels -. 关卡 .-> World
  Levels -. 关卡 .-> Scene
  Sim -. 同一物理 .-> World
  Sim -. 同一物理 .-> Predict
```

服务端单帧流程：

1. `net/handler.ts` 校验事件名、载荷、协议版本与速率，再交给房间。
2. `RoomManager` 按 `inputSeq` / `connectionEpoch` 记账，判定输入是否可应用。
3. `FixedStepScheduler` 以 60 Hz 推进 `AuthoritativeWorld`；每 3 tick（20 Hz）产出快照。
4. 可靠事件（死亡、复活、拾取、检查点、出口）单独编号，快照通过 `lastEventSeq` 暴露缺口。

房间主状态机：`waiting → ready → countdown → playing ↔ paused`，另有关卡过渡、`completed` 与 `aborted`。断线提供 15 秒重连宽限与 3 秒恢复倒计时；暂停冻结模拟、出口保持与比赛计时；重开当前关需两名玩家确认。

## 目录结构

```text
.
├── client/          # Vite + Phaser 4 客户端
│   └── src/
│       ├── app/     # 运行时、界面切换、会话、状态仓库
│       ├── input/   # 输入采样、动作映射、发送
│       ├── net/     # 连接、时钟、预测、校正、插值、快照缓冲、重同步
│       ├── ui/      # 大厅、房间、HUD、暂停、重连、结算
│       └── view/    # Phaser 场景、共享镜头、状态渲染
├── server/          # Fastify + Socket.IO 权威服务器
│   └── src/
│       ├── game/    # 固定步长调度器、权威世界
│       ├── net/     # 事件处理、限流
│       └── rooms/   # 房间状态机、重连、比赛流程
├── shared/          # 双端共享：协议、schema、关卡、模拟内核
├── tests/           # 协议/双人集成测试 + Playwright E2E
├── deploy/          # 部署配置（Nginx）
└── .claude/         # 项目文档、计划、开发技能
```

## 快速开始

```bash
corepack enable
pnpm install
pnpm dev
```

`pnpm dev` 先构建 `shared`，再并行启动服务端与客户端：

- 客户端：<http://127.0.0.1:5273>
- 服务端健康检查：<http://127.0.0.1:3500/healthz>

端口来自根目录 `.env`（一个文件同时配置两个包，`HOST` / `PORT` / `CORS_ORIGINS` / `LOG_LEVEL` / `CLIENT_PORT` / `VITE_SERVER_URL`）；不提供 `.env` 时回退到 Vite 与服务端的默认 3000 / 5173。Windows 保留 2946–3245 动态端口区间，本仓库的 `.env` 因此使用 3500 / 5273。

### 双人本地测试

同一浏览器开两个标签页（推荐无痕窗口或两个浏览器），一侧创建房间并记下 6 位房间码，另一侧输入房间码加入；双方选择**不同元素**、点击准备后自动进入 3 秒倒计时。详细步骤见 `.claude/docs/how-to-test-multiplayer.md`。

操作：`A` / `D` 或方向键移动，`空格`跳跃，`Esc` 暂停。

## 常用命令

| 命令                | 说明                                            |
| ------------------- | ----------------------------------------------- |
| `pnpm dev`          | 构建 shared，并行启动 client 与 server          |
| `pnpm build`        | 构建所有包                                      |
| `pnpm test`         | Vitest 单元与集成测试                           |
| `pnpm test:e2e`     | Playwright 浏览器测试（自动拉起服务端与客户端） |
| `pnpm typecheck`    | 全仓库严格 TypeScript 检查                      |
| `pnpm lint`         | ESLint                                          |
| `pnpm format:check` | Prettier 格式检查                               |

单独运行某个包：

```bash
pnpm -F @forest-ice-fire/client dev
pnpm -F @forest-ice-fire/server dev
pnpm -F @forest-ice-fire/shared build
pnpm -F @forest-ice-fire/shared test
```

E2E 默认端口为 3000 / 5173，可用环境变量覆盖：

```bash
FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e
```

首次运行浏览器测试需安装浏览器：`pnpm exec playwright install chromium firefox`。

## 网络协议要点

- 仅使用 WebSocket 传输；HTTP 仅提供 `/healthz`、`/readyz` 与静态资源。
- 所有载荷携带 `protocolVersion: 2`；单 Socket.IO 载荷上限 16 KiB。
- 事件目录、序号作用域、快照与恢复规则见 `.claude/docs/protocol.md`。
- 输入序号 `inputSeq` 在换关与重开当前关时**不重置**，仅 `connectionEpoch` 变化时归零。

主要事件：

| 方向 | 事件                                                                                                                                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| C→S  | `room:create` `room:join` `room:leave` `room:select-element` `room:ready` `player:input` `pause:request` `match:restart-request` `sync:ping` `sync:resync-request`                                                                                     |
| S→C  | `protocol:hello` `protocol:error` `room:state` `room:credentials` `room:reconnected` `match:started` `game:snapshot` `game:event` `game:full-state` `match:paused` `match:resumed` `match:level-cleared` `match:completed` `match:aborted` `sync:pong` |

## 部署

生产使用 `wss://`。Nginx 托管 `client` 的 Vite 构建产物，并将 WebSocket Upgrade 请求反向代理到 Node.js 服务；服务端暴露 `/healthz`、`/readyz` 供健康检查。`deploy/` 用于放置 Nginx 配置，修改后以 `nginx -t` 验证。

## 项目文档

| 文档                                      | 内容                   |
| ----------------------------------------- | ---------------------- |
| `.claude/docs/technical-stack.md`         | 技术选型与架构决策     |
| `.claude/docs/protocol.md`                | 事件、序号、快照与恢复 |
| `.claude/docs/game-design.md`             | 首版玩法与范围冻结     |
| `.claude/docs/adr/`                       | 架构决策记录           |
| `.claude/plans/`                          | 实施计划与阶段状态     |
| `.claude/docs/how-to-test-multiplayer.md` | 双人联机测试方法       |
