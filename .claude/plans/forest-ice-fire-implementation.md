# Forest Ice Fire 完整首版实施计划

## Context

用户要求基于仓库现有 `.claude/` 指导、技术栈和游戏开发技能，制定从空仓库到可部署、可双人联机验收的整套实施计划。当前仓库没有 pnpm workspace、客户端、服务端、共享包或测试实现；根目录旧文档显示为删除，`.claude/` 为未跟踪目录。用户已选择“完整首版”，因此本计划覆盖联机垂直切片、三主题关卡、完整游戏流程、UI/手感、自动化测试、CI/CD 与部署，而不是只做原型。

本计划已获批准并进入实施阶段。计划文件已迁移到本项目 `.claude/plans/`，当前实施分支为 `feat/full-game-implementation`；以下阶段状态和验证记录随实施持续更新。

用户新增的持久规矩：今后所有计划文件统一维护在本项目的 `.claude/plans/` 目录中，不再放入用户全局目录 `C:\Users\ASUS\.claude\plans\`。计划获批后的第一步，是将本计划迁移到项目内 `.claude/plans/` 并以其作为后续实施、更新和验收的唯一计划来源。

## 目标

交付一个可通过浏览器私密房间码进入、两名玩家分别操控火/冰角色、完成森林/冰窟/火焰三关并看到结算的 H5 游戏。整个过程中保持服务端权威：客户端只发送输入、预测本地移动、插值远程状态和渲染，不得决定碰撞、危险、死亡、拾取或通关结果。

最终同时提供：

- 可复现的 pnpm workspace 开发、测试、类型检查和构建命令。
- 可验证的协议、房间状态机、固定步长模拟和预测校正。
- 三关完整内容、桌面浏览器 UI、键盘输入和基础游戏手感。
- 单元、协议、服务端集成、双浏览器、弱网、安全和性能测试。
- GitHub Actions、Nginx、systemd、健康检查、日志、监控和回滚流程。

## 已确认约束

- 技术栈：Vite + TypeScript + Phaser 4；Node.js + TypeScript + Fastify + Socket.IO；pnpm Workspaces + Corepack。
- 包结构：`client/`、`server/`、`shared/`、`tests/`、`deploy/`。
- 客户端和服务端通过 `workspace:*` 引用 `shared/`；消息形状、协议常量、关卡数据和确定性纯规则只在 `shared/` 定义。
- 服务端拥有房间、开始门禁、输入校验、固定步长模拟、快照、心跳、超时、限流、断线/重连和比赛结果。
- 代码规范：两空格缩进、分号、ES modules、`camelCase`；测试命名 `*.test.ts`，浏览器用例可用 `*.spec.ts`。
- 项目文档与技能使用中文；联机玩法变更需在变更说明中记录双浏览器 smoke test。
- 所有计划文件统一维护在本项目 `.claude/plans/`；实施计划只保留这一份 canonical 副本，不再使用用户全局计划目录。
- CI 使用 `pnpm install --frozen-lockfile`，只提交 `pnpm-lock.yaml`。
- 生产使用 `wss://`；Nginx 必须正确处理 WebSocket Upgrade，并以 `nginx -t` 验证。
- 不提交密码、Token、私钥、`.env`、依赖目录、构建产物或本地工具状态。

## 首版范围与默认决策

以下未决项直接采用推荐值，规划阶段不再追加问题；实施时如需变更，先记录 ADR 和影响范围。

### 包含

- 6 位无歧义字符房间码，私密建房/加入，不做公共匹配。
- 最多两名玩家；第一名选择火或冰，第二名自动获得另一元素。
- 双人准备后自动开始；第三人加入被拒绝。
- 森林、冰窟、火焰三关固定内容，不使用程序生成。
- 静态矩形平台、单向平台、元素危险、专属宝石、检查点、出口和最终结算。
- 大厅、房间、倒计时、HUD、暂停、断线重连、关卡过渡、结算和重开。
- 电脑浏览器键盘输入；不做手机版、触控、虚拟摇杆、横屏适配或移动端安全区布局。
- 双人共享动态镜头，包含死区、边界限制和角色分离提示，不做分屏。
- 客户端本地预测、服务器校正、远程插值、断线暂停与 full-state 重同步。
- 原创几何/矢量占位资产与本地生成音效，避免使用原作角色、关卡、商标和音频。

### 明确排除

- 账号、好友、排行榜、聊天、公开匹配和数据库持久化。
- 手柄、本地同屏、观战、敌人 AI、战斗、Boss、背包和合成。
- 移动平台、斜坡、可破坏地形、旋转碰撞体和程序生成关卡。
- 跨服务器重启恢复对局；服务器重启后房间作废并返回大厅。
- 国际化、动态内容下载和运行时热链第三方资产。

### 推荐技术决策

| 项目 | 推荐方案 | 原因 |
|---|---|---|
| 测试 | Vitest + Playwright | 与 Vite/TS 同生态，覆盖纯逻辑、Fastify/Socket.IO 集成和双浏览器场景 |
| 代码质量 | ESLint flat config + typescript-eslint + Prettier | 语义检查与格式化解耦 |
| 权威物理 | 共享确定性 AABB/运动学内核，固定点数、固定步长 | 当前只有静态平台，自研可控且便于逐 tick 回放 |
| 客户端碰撞 | Phaser 只渲染和绘制调试框，预测复用 shared 纯函数 | 避免 Phaser Arcade 与服务端物理行为漂移 |
| 同步 | 服务端权威完整快照 + 本地预测校正 | 两人、小状态、合作玩法下复杂度最低 |
| 快照 | 20 Hz 紧凑完整快照，不发送静态关卡 | 重连和丢包恢复简单，状态量足够小 |
| 传输 | 仅 WebSocket；HTTP 用于静态资源和健康检查 | 与项目架构一致，减少首版网络分支 |
| 调度 | 单进程全局 60 Hz 调度器驱动房间，时钟可注入 | 避免每房间定时器漂移和测试真实等待 |
| 资产 | 项目内原创几何素材 + WebAudio 合成音效 | 版权清晰、可离线打包、首版交付稳定 |
| 部署 | GitHub Actions + Linux systemd + Nginx + 发布目录软链 | 可重复部署、快速回滚，不依赖本机 Docker |

Node.js 使用当前可用的 22 LTS；pnpm 固定到已验证版本。其余依赖在阶段 1 做联合烟测后锁定精确兼容版本，不盲目追新主版本；Phaser 4 API 必须通过文档 MCP 或官方文档核验。

## 环境与 Git 基线

已检查环境：Node.js `v22.22.3`、npm `12.0.2`、Corepack `0.34.6`、pnpm `11.8.0`、Git `2.47.1.windows.2` 可用。当前 Shell 中 `nginx` 和 Docker 不可用，因此部署验收必须在目标 Linux 环境完成，不能假设本机可直接运行 Nginx 或容器。

Git 当前存在文档迁移状态：根目录 `AGENTS.md`、`docs/`、`skills/` 显示删除，`.claude/` 未跟踪。实施第一步只读复核迁移意图；在用户明确确认前，不恢复、不暂存、不提交这些现有变更。确认后以 `.claude/` 为唯一 canonical 目录，在实施分支提交迁移，不长期保留两套文档。

## 推荐目录与模块边界

以下为计划创建结构，不代表当前已存在。

```text
.
├── package.json / pnpm-workspace.yaml / pnpm-lock.yaml
├── tsconfig.base.json / eslint.config.js / prettier.config.js
├── vitest.config.ts / playwright.config.ts / .env.example
├── client/
│   └── src/{app,input,net,ui,view,assets}/
├── server/
│   └── src/{config,logging,health,net,rooms,game,reconnect}/
├── shared/
│   └── src/{protocol,schemas,simulation,tuning,levels}/
├── tests/
│   └── {unit,integration,e2e,network,security,performance,fixtures}/
├── deploy/
│   └── {nginx,systemd,env,scripts}/
└── .claude/
    ├── plans/
    │   └── forest-ice-fire-implementation.md
    └── docs/
        ├── protocol.md
        ├── game-design.md
        ├── operations.md
        └── adr/
```

关键边界：

- `shared/src/protocol/`：事件名、信封、常量、版本和序号规则。
- `shared/src/schemas/`：Zod 运行时 schema；TypeScript 类型和 Socket.IO 映射由其推导。
- `shared/src/simulation/`：无 Phaser 依赖的固定点数、AABB、扫掠和角色控制器纯函数。
- `shared/src/levels/`：关卡 schema、三关数据、关卡 hash 和启动期校验。
- `server/src/rooms/`：房间生命周期、成员、准备、暂停、重连和清理。
- `server/src/game/`：权威世界、规则、快照投影和事件序列；不信任客户端结果。
- `client/src/net/`：连接、快照缓冲、预测、重放、校正和 resync。
- `client/src/view/`：只负责把权威/预测状态渲染为 Phaser 对象、镜头和反馈。
- `tests/`：纯逻辑用 `*.test.ts`，浏览器用例用 `*.spec.ts`。

## 协议、房间与同步设计

### 事件目录

| 方向 | 事件 | 用途 |
|---|---|---|
| C→S | `room:create` / `room:join` / `room:leave` | 房间生命周期 |
| C→S | `room:select-element` / `room:ready` | 元素与准备 |
| C→S | `player:input` | 输入意图和序号 |
| C→S | `pause:request` | 暂停或恢复 |
| C→S | `match:restart-request` | 请求重开当前关 |
| C→S | `sync:ping` / `sync:resync-request` | RTT 采样和全量重同步 |
| S→C | `room:state` / `match:started` | 房间与开局 |
| S→C | `game:snapshot` | 20 Hz 紧凑完整快照 |
| S→C | `game:event` | 死亡、拾取、检查点、出口等可靠事件 |
| S→C | `game:full-state` | 加入、重连、换关和 resync |
| S→C | `match:paused` / `match:resumed` | 暂停状态 |
| S→C | `match:level-cleared` / `match:completed` / `match:aborted` | 流程结果 |
| S→C | `protocol:error` / `sync:pong` | 校验错误、版本错误和心跳响应 |

服务端 handler 从事件 allowlist 派生，所有 payload 经 strict Zod schema 校验；未知字段、非法数值、超范围序号和超大载荷一律拒绝。

### 序号与作用域

- `inputSeq`：在 `(roomId, playerId, connectionEpoch)` 内单调递增。
- `connectionEpoch`：每次新连接递增，重连后序号从 0 重新开始。
- `runId`：新对局或整局重开时变化。
- `levelAttemptId`：进入或重开当前关时变化。
- `serverTick`：房间对局内单调递增。
- `eventSeq`：可靠事件专用；快照携带 `lastEventSeq` 用于发现缺口。
- 跳跃按下沿使用 `jumpPressId`，服务器对每个 ID 只消费一次。

不依赖客户端时间戳去重。快照包含每玩家 `ackInputSeq` 和 `connectionEpoch`：

- `seq === lastApplied + 1`：接受。
- `seq <= lastApplied`：仅确认，不重复执行。
- `seq > lastApplied + 1`：进入最多 8 帧等待缓冲。
- 缺口超过 250 ms：请求 full-state 并重置本地预测。
- 旧 epoch 输入：拒绝。

### 房间状态机

主状态：

```text
waiting → ready → countdown → playing ↔ paused
playing → level-cleared → countdown
level-cleared → completed
playing → aborted
completed → countdown（双方确认重开）
```

连接状态与房间状态分离：`connected`、`reconnecting`、`disconnected`。死亡/复活是玩家状态，不改变房间主状态。

### 起始网络参数

| 参数 | 起始值 |
|---|---:|
| 权威 tick | 60 Hz |
| 输入发送 | 30 Hz，状态变化立即发送 |
| 完整快照 | 20 Hz |
| 远程插值延迟 | 100 ms |
| 快照缓冲 | 至少 6 个，目标 200–300 ms |
| 快照过期 | 500 ms |
| 单快照目标 | < 2 KiB |
| 最大补帧 | 每轮 5 tick |
| 落后保护阈值 | 250 ms |
| 断线重连宽限 | 15 秒 |
| 重连恢复倒计时 | 3 秒 |
| Socket.IO 心跳 | 10 秒 interval / 5 秒 timeout |
| 最大 Socket.IO 载荷 | 16 KiB |
| 单条输入 | < 2 KiB |
| 房间请求 | < 512 B |
| 输入限流 | 60 条/秒，bucket 90 |
| 建房/加入限流 | 2 / 10 次每分钟每 IP |
| 单 IP 连接/房间上限 | 4 / 2 |
| 连续 schema 错误 | 10 秒内 5 次断开 |

快照包含协议版本、`runId`、`levelAttemptId`、tick、阶段、两名玩家状态、宝石/检查点位图、出口状态、输入 ack 和 `lastEventSeq`。静态平台和装饰不随快照发送，客户端按 `levelId + levelHash` 加载 shared 数据。

### 预测与校正

- 只预测本地玩家的移动和静态平台碰撞；危险、拾取、死亡、检查点和通关只接受服务端结果。
- 收到快照后以服务端状态为基准，丢弃 `inputSeq <= ackInputSeq` 的历史，仅重放未确认输入；无法对齐时进入硬校正。
- 误差 ≤ 12 px：逻辑状态保持预测，仅渲染位置在约 80 ms 内平滑追赶。
- 误差 > 24 px，或发生死亡、复活、换关、传送、暂停恢复、重连、full-state：硬校正并清空预测历史。
- 远程玩家使用约 100 ms 快照插值，不做远程预测，快照过期不外推权威结果。
- 死亡、复活、换关、暂停恢复和重连时清空输入缓冲和预测历史。
- 服务器卡顿超过阈值时丢弃累积时间并发送 full-state，禁止死亡螺旋。

## 权威物理与关卡规则

### 确定性物理

- 坐标使用 `1/256 px` 固定点数；速度、重力按 60 Hz 预计算整数增量。
- 先解析 X 轴，再解析 Y 轴；使用扫掠 AABB 或分步移动防穿透。
- 静态碰撞体合并相邻矩形，避免瓷砖接缝卡住；broadphase 使用 128 px 空间网格。
- 角色碰撞体建议 22×30 px，逻辑 tile 32 px。
- 起始参数：水平速度 220 px/s、起跳速度 560 px/s、上升重力 1600 px/s²、下降重力 2800 px/s²、最大下降 720 px/s、土狼时间 6 tick、跳跃缓冲 7 tick、松开跳跃速度倍率 0.5。
- 上述参数是调优起点；阶段 5 必须用实测 apex、滞空和水平 Reach 校准关卡。

### 关卡数据

每关包含：`id`、主题、版本、hash、世界尺寸、出生点、平台、危险物、宝石、检查点、出口、装饰、教学提示和建议节奏。启动时校验 schema、ID 唯一性、边界、最小尺寸、出生点/检查点安全性、宝石和出口不可埋入实体，并做平台图可达性检查。关键路径间距不超过实测 Reach 的 70%，挑战路线不超过 95%。

### 玩法规则

| 规则 | 行为 |
|---|---|
| 火元素 | 免疫岩浆，接触水潭死亡 |
| 冰元素 | 免疫水潭，接触岩浆死亡 |
| 宝石 | 火只收红宝石，冰只收蓝宝石；错误元素不收集 |
| 死亡 | 1 秒后在最近检查点复活，无生命数限制 |
| 死亡代价 | 死亡数加 1，已收集宝石保留 |
| 检查点 | 触碰己方检查点激活，更新复活点 |
| 复活保护 | 1 秒无敌，避免危险区连锁死亡 |
| 出口 | 收齐本人宝石并站在本人出口 |
| 通关 | 两人同时在各自出口持续 0.5 秒 |
| 暂停 | 任意一方可暂停/恢复，冻结全部游戏计时 |
| 重开 | 重开当前关需双方确认，重置本关宝石、检查点和位置 |
| 关卡过渡 | 过关展示 2 秒，再进入 3 秒倒计时 |
| 结算 | 显示总用时、总死亡数、收集数和重开按钮 |
| 超时 | 首版不设失败倒计时 |

三关结构：森林关教学移动、跳跃、危险、宝石和出口；冰窟关组合路线分工、等待和检查点；火焰关综合危险、宝石路线、检查点和明确终点。灰盒先验证可达性与双人试玩，再替换正式表现资产。

## 实施进度

更新日期：2026-12-02。

| 阶段 | 状态 | 当前结果 |
|---|---|---|
| 0 计划归位与范围冻结 | 待迁移确认 | 项目内 canonical 计划、核心架构/房间重连/资产策略 ADR、游戏设计冻结和计划位置规矩已建立；旧文档迁移仍保持用户工作区原状，未暂存或提交，等待用户确认迁移意图。 |
| 1 Workspace 与质量工具 | 完成 | 四个 workspace 包、根命令、锁文件、健康检查、WebSocket hello 和 Phaser 骨架已建立；`build/typecheck/lint/test/format:check` 及 Chromium/Firefox 浏览器烟测均通过。 |
| 2 共享协议、关卡与物理内核 | 完成 | Zod 严格事件载荷、序号追踪、三关启动校验和稳定 hash、固定点数/扫掠 AABB/单向平台/角色控制器已实现；共享包根导出已接通。 |
| 3 服务端权威垂直切片 | 完成 | Fastify/Socket.IO、双人房间、60 Hz 权威模拟、20 Hz 快照、输入序号与乱序缓冲、限流、断线暂停/token 重连、死亡统计和 owner 生命周期清理已实现；真实 Socket.IO 边界与双客户端集成测试通过。 |
| 4 客户端联机与预测垂直切片 | 实施完成，验收通过 | 桌面浏览器 A 单页控制台 / A2 顶部双人栏、typed 连接、会话恢复、预测校正、远程插值与双人 Playwright smoke 已实现；时钟锚定、同 epoch resync 序号保持和暂停时钟冻结已修复并补回归测试。最终 `build/typecheck/lint/test/format:check` 通过（29 个测试文件、140 项测试），Chromium/Firefox E2E 各 3 项通过。 |
| 5 完整玩法、三关与表现层 | 进行中：第一、二里程碑完成 | 权威玩法闭环（出口宝石门禁、三关推进与累计统计、客户端换关处理）与可达性/共享镜头/HUD 可访问性/双人重开确认（协议 v2）已实现并通过质量门禁，详见“阶段 5 实施进展”；三关真实全流程 e2e 与正式资产尚未开始。 |
| 6–9 | 未开始 | 在阶段 5 验收后继续。 |

### 阶段 4 启动前历史基线（2026-12-01，非阶段 4 实施结果）

```text
pnpm build      通过（Phaser 主包体积提示待后续代码拆分优化）
pnpm typecheck  通过
pnpm lint       通过
pnpm format:check 通过
pnpm test       通过（14 个测试文件，97 项测试）
pnpm test:e2e   通过（Chromium 与 Firefox 共 2 项浏览器烟测）
```

### 实施中记录的问题

- pnpm 11 默认阻止依赖构建脚本；仅批准 `esbuild` 后安装完成，未开放其他依赖脚本。
- 服务端构建最初通过源码 paths 引用 shared，触发 `rootDir` 错误；改为先构建 shared，再通过 workspace 包声明引用。
- ESLint 最初扫描项目自带技能脚本并报错；已将 `.claude/skills/**` 排除在代码 lint 范围外。
- Playwright 配置最初放在根目录，包内运行时无法解析测试依赖且误收集 Vitest 用例；配置已移至 `tests/playwright.config.ts`。
- 根目录 Prettier 检查包含用户既有中文文档与锁文件；已通过 `.prettierignore` 排除 `.claude/`、锁文件和生成产物，避免批量改写既有迁移内容。
- 早期误生成的 `shared/src/*.js`、`*.d.ts` 已清理，源码目录只保留 TypeScript。

## 分阶段实施任务

每一阶段先写测试或可重复验收步骤，再实现；只有退出条件满足后才进入下一阶段。网络层稳定前不铺开大量内容。

### 阶段 0：计划归位、迁移确认与范围冻结

- 开始其他实施任务前，将当前计划从 `C:\Users\ASUS\.claude\plans\claude-glittery-clover.md` 移至项目内 `.claude/plans/forest-ice-fire-implementation.md`；校验内容完整后删除全局副本，后续实施、进度更新和验收只使用项目内文件。
- 只读核对 `git status`、HEAD 文件树和远端，保留无关用户改动。
- 用户确认文档迁移后，以 `.claude/` 为 canonical，在实施分支提交文档迁移，并把“计划文件统一放在 `.claude/plans/`”写入项目指导；确认前不 restore、stage 或 commit 现有文档迁移。
- 建立 ADR：权威物理、快照/预测、房间/暂停/重连、资产策略。
- 将本计划拆成带测试和提交边界的任务。

交付：项目内唯一计划文件、ADR、范围冻结记录、任务列表、实施分支。退出：计划已归位，迁移意图明确，包含/排除项书面化，旧目录和全局计划副本不会误恢复或继续使用。

### 阶段 1：Workspace 与质量工具

- 初始化根 `package.json`、`pnpm-workspace.yaml`、TypeScript、ESM、ESLint、Prettier、Vitest、Playwright。
- 建立 `client`、`server`、`shared`、`tests` 包和 `workspace:*` 引用。
- 提供 `pnpm dev/build/test/test:e2e/typecheck/lint`。
- 建立 `.env.example`、包级 README 和单测试过滤命令。
- 做 Node 22、Phaser 4、Vite、Vitest、Socket.IO 联合烟测，锁定精确兼容版本。

关键文件：`package.json`、`pnpm-workspace.yaml`、`tsconfig.base.json`、`eslint.config.js`、`vitest.config.ts`、`playwright.config.ts`、各包 `package.json`。

退出：根命令成功，frozen lockfile 安装成功，CI 不依赖本地全局包。

### 阶段 2：共享协议、关卡 schema 与确定性内核

- 定义协议常量、事件表、信封、版本和序号规则。
- 用 Zod 定义客户端/服务端事件和关卡 schema，并推导类型。
- 实现固定点数、AABB、扫掠、角色控制器和共享调参。
- 实现三关数据骨架与启动期关卡校验。
- 添加 schema、固定点数、AABB、控制器、关卡校验测试。

关键文件：`shared/src/protocol/`、`shared/src/schemas/`、`shared/src/simulation/`、`shared/src/tuning/`、`shared/src/levels/`。

退出：无重复事件 interface；非法载荷被拒绝；相同输入序列逐 tick 产生相同结果。

### 阶段 3：服务端权威垂直切片

- Fastify 启动、健康检查、Socket.IO WebSocket-only 挂载。
- 房间创建/加入、元素选择、准备、开始门禁和第三人拒绝。
- 全局 60 Hz 调度器、输入队列、序号 ack、静态平台碰撞。
- 20 Hz 完整快照、可靠事件序列、心跳、限流、断线暂停和重连 token。
- 增加房间状态机、输入、快照和重连集成测试。

关键文件：`server/src/app.ts`、`server/src/net/`、`server/src/rooms/`、`server/src/game/`、`tests/integration/`。

退出：两个真实 Socket.IO 客户端可同房移动；客户端不能提交位置、死亡或通关结果；重复输入不重复执行；重连可恢复完整状态。

阶段 3 收尾结果（2026-12-01）：

- 重开或换关前保留当前尝试死亡，最终结算将保留死亡与最后一次尝试死亡且只统计一次。
- 房间 tick 返回是否仍有成员；重连超时后调度器移除空房并同步释放 owner 配额，服务器清理时清空会话、连接和 owner 状态。
- 真实 Socket.IO 测试覆盖双方初始凭证、伪造位置/死亡/通关字段、未知事件、非法与超大载荷、乱序重放、重复输入、旧 epoch、跳号恢复、无效 token、输入/schema 限流和 owner 配额释放。
- `tests/network-boundary.test.ts` 与既有 `tests/multiplayer.test.ts`、`server/src/rooms/room.test.ts` 共 20 项通过；完整验证为 14 个测试文件、97 项测试，Chromium/Firefox 外壳烟测各 1 项通过。

### 阶段 4：客户端联机与预测垂直切片

状态：**实施完成，验收通过（2026-12-01）**。范围只覆盖**电脑浏览器**，遵循 `.claude/docs/phase-4-client-design.md`。以下任务是实施拆解记录；最终验证结果见本节“阶段 4 实施结果”。本阶段不包含提交或推送步骤。

统一约束：

- 使用一个 `Phaser.Game`，场景为 `LobbyScene`、`RoomPreviewScene`、`GameplayScene`；普通断线不销毁游戏。
- UI 采用 A 单页控制台和 A2 顶部双人栏 + 下方 16:9 场景。
- 客户端只发送输入与操作请求，不发送位置、死亡、拾取、检查点或通关结果。
- `app/`、`net/`、`input/` 不依赖 Phaser；`view/` 不直接访问 Socket.IO；用户文本只用 `textContent`。
- 使用 `exactOptionalPropertyTypes`，可选字段不存在时不要显式赋 `undefined`。
- 每项完成后运行相关测试与 `pnpm -F @forest-ice-fire/client typecheck`；最终统一执行全部验收命令。

#### 4.1 应用 store、偏好与标签页会话

**文件：** 创建 `client/src/app/store.ts`、`client/src/app/session.ts`、`client/src/app/store.test.ts`、`client/src/app/session.test.ts`。

- [x] 先写 store 测试：初始页面为 `lobby`、连接为 `connecting`；`setState({ room })` 对同一 roomId 按 revision 拒绝旧房间状态；`setConnection` 保留 room/current match；`setFatal` 进入阻断错误。
- [x] 运行 `pnpm -F @forest-ice-fire/client test client/src/app`，预期因模块缺失失败。
- [x] 实现订阅式 store，固定公开接口：

```ts
type ConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected" | "fatal";
type ScreenState = "lobby" | "room" | "countdown" | "game" | "result";
interface AppState {
  connection: ConnectionState;
  screen: ScreenState;
  room: RoomState | null;
  localPlayerId: string | null;
  snapshot: GameSnapshot | null;
  events: readonly GameEvent[];
  result: MatchCompleted | MatchAborted | null;
  error: ProtocolError | null;
}
export function createAppStore(initial?: Partial<AppState>): {
  getState(): Readonly<AppState>;
  setState(patch: Partial<AppState>): void;
  subscribe(listener: () => void): () => void;
};
```

- [x] 先写 session 测试：昵称/元素进 `localStorage`；房间码/token 只进当前标签页 `sessionStorage`；坏 JSON 被忽略；`clearRoom` 不移除昵称偏好。
- [x] 实现 `readPreferences`、`savePreferences`、`readRoomSession`、`saveRoomSession`、`clearRoomSession`；房间会话接口为 `{ roomCode, reconnectToken }`，不把 token 放入 URL、日志或错误对象。
- [x] 运行 `pnpm -F @forest-ice-fire/client test client/src/app`，预期全部通过。

#### 4.2 Typed Socket.IO 连接、入站校验与恢复

**文件：** 创建 `client/src/net/connection.ts`、`client/src/net/connection.test.ts`；修改 `client/src/main.ts`。

- [x] 先写测试：仅 WebSocket；入站事件先调用 `parseServerEvent`；版本不匹配进入 `fatal` 且停止自动重连；普通 disconnect 进入 `reconnecting` 并保留 Phaser 实例。
- [x] 实现 `createTypedConnection(store, deps)`，socket 类型固定为 `Socket<ServerToClientEvents, ClientToServerEvents>`；`deps` 注入 `io`、`onServerEvent`、`onDisconnect`，便于测试。
- [x] 出站统一经类型化包装 `emit`；禁止发送权威结果字段。所有入站先 parse，再分发到 store/游戏协调器。
- [x] 修改 `main.ts` 删除普通断开时的 `game.destroy(true)`；仅在真实页面卸载时清理。
- [x] 运行连接测试及 `pnpm -F @forest-ice-fire/client typecheck`，预期通过。

#### 4.3 房间事件顺序、凭证恢复与重连协调

**文件：** 创建 `client/src/app/screen-controller.ts`、`client/src/app/screen-controller.test.ts`。

- [x] 先写以下顺序测试，全部使用假事件源验证：
  1. 初次建房/加入：`room:credentials` 保存身份/token，随后可能收到 active 房间的 `game:full-state`，最后 `room:state` 进入房间。
  2. token 重连：直接发送带旧 token 的 `room:join`，不等待新的 `room:credentials`；以 `room:reconnected` 加 `game:full-state` 为成功条件。
  3. `room:ready` 后允许同步到来 `match:started`，不能假设只有 `room:state` 一个后续事件。
  4. `protocol:hello` 版本不符或凭证失效时停止恢复并显示对应错误；`ROOM_NOT_FOUND` 清房间会话并回大厅。
- [x] 实现 `ScreenController.applyServerEvent(event)`；连接成功后若存在标签页房间会话则自动 `room:join`，否则显示大厅。
- [x] 主动退房先 `room:leave`，清标签页凭证并回大厅；断线仅停止输入/预测，不换页、不销毁游戏。
- [x] 运行 `pnpm -F @forest-ice-fire/client test client/src/app`，预期通过。

#### 4.4 时钟、快照缓冲与缺口检测

**文件：** 创建 `client/src/net/clock.ts`、`client/src/net/snapshot-buffer.ts`、`client/src/net/clock.test.ts`、`client/src/net/snapshot-buffer.test.ts`。

- [x] 先写时钟测试：`sync:ping` 携带 client sent 时间，收到 `sync:pong` 后按 `offset = serverTime + rtt / 2 - receivedAt` 计算，RTT 使用共享常量校验。
- [x] 实现 `Clock.sample(now, pong)` 与 `Clock.toServerTime(now)`；时钟只用于历史映射，不决定重复、碰撞或结束。
- [x] 先写缓冲测试：按 `serverTick` 排序；目标 250 ms；重复 tick 忽略；缺 tick 或超过 500 ms 无可用快照返回 resync 需求；`runId/levelAttemptId` 变化清空缓冲。
- [x] 实现 `SnapshotBuffer.push/getInterpolationPair/clear`；仅接受当前 epoch/run/attempt 的快照。
- [x] 运行 `pnpm -F @forest-ice-fire/client test client/src/net`，预期通过。

#### 4.5 命名键盘动作与 30 Hz 发送

**文件：** 创建 `client/src/input/actions.ts`、`client/src/input/sampler.ts`、`client/src/input/sender.ts`、`client/src/input/actions.test.ts`、`client/src/input/sampler.test.ts`、`client/src/input/sender.test.ts`。

- [x] 先写动作测试：`A/←` 与 `D/→` 同时按下为 0；`Space/W/↑` 只在按下沿产生一次 `jumpPressed`，持续按住不重复；输入框聚焦时屏蔽游戏动作；Space 不触发聚焦 HTML 按钮；仅 playing 且无覆盖层时 Esc 发暂停请求。
- [x] 实现 `NamedActions`、`NamedAction` 与 `createActionSampler`，固定纯逻辑输入形状：

```ts
interface NamedAction {
  axis: -1 | 0 | 1;
  jumpHeld: boolean;
  jumpPressed: boolean;
}
```

采样器不向游戏暴露原始键码。
- [x] 先写发送器测试：33.3 ms 节流；动作变化可立即发送；暂停/断线/死亡/复活/换关时停止并清 held；重连后 inputSeq 从 0 开始而 jumpPressId 继续递增。
- [x] 实现 `InputSender.start/stop/resetConnectionEpoch/dispatch`；发送 `player:input` 使用 shared 类型和 `PROTOCOL_VERSION`，服务端保留最新输入，因此同一输入包在下一包前持续生效。
- [x] 运行 `pnpm -F @forest-ice-fire/client test client/src/input`，预期通过。

#### 4.6 60 Hz 本地预测与 ack 重放

**文件：** 创建 `client/src/net/prediction.ts`、`client/src/net/prediction.test.ts`。

- [x] 先写测试：以 shared `stepCharacter` 推进本地状态；静态 collider 由 `levelId + levelHash` 校验；ack 后丢弃 `inputSeq <= ackInputSeq` 历史，仅重放未确认输入；隐藏字段按可见权威状态近似重建；不预测危险、死亡、拾取或通关。
- [x] 实现以下固定接口，逻辑状态保留 `CharacterState` 与 `PredictionFrame[]`：

```ts
interface PredictionFrame {
  inputSeq: number;
  action: NamedAction;
  state: CharacterState;
}
interface PredictionController {
  reset(snapshot: SnapshotPlayer, colliders: ColliderSource): void;
  queue(action: NamedAction, inputSeq: number): void;
  step(): CharacterState;
  acknowledge(ackInputSeq: number, authoritative: SnapshotPlayer): void;
}
```

- [x] `step()` 使用 60 Hz 固定步长；收到 ack 时以权威可见状态为基准重放未确认帧；字段无法可靠重建时返回硬校正需求，不继续猜测。
- [x] 运行 `pnpm -F @forest-ice-fire/client test client/src/net/prediction`，预期通过。

#### 4.7 软/硬校正与状态重置

**文件：** 创建 `client/src/net/correction.ts`、`client/src/net/correction.test.ts`。

- [x] 先写测试：误差 ≤ 12 px 保持预测逻辑状态并启动约 80 ms 渲染追赶；误差 > 24 px 直接对齐；死亡、复活、换关、传送、重连、full-state、暂停恢复均硬校正并清历史；快照/事件序号不可补齐触发 resync。
- [x] 实现 `CorrectionController.apply(snapshot, predicted)` 返回 `{ kind: "none" | "soft" | "hard"; renderFrom; renderTo; durationMs }`，以及 `reset`。
- [x] 校正只改变本地预测/渲染，不回写服务端状态；暂停恢复后等待新按键，避免 held 卡住。
- [x] 运行 `pnpm -F @forest-ice-fire/client test client/src/net/correction`，预期通过。

#### 4.8 远程插值与重同步

**文件：** 创建 `client/src/net/interpolation.ts`、`client/src/net/resync.ts`、`client/src/net/interpolation.test.ts`、`client/src/net/resync.test.ts`。

- [x] 先写插值测试：两个可用快照间按服务器时间插值，目标延迟约 100 ms；不足两个快照时保持最近状态；过期快照不外推。
- [x] 实现 `interpolateRemote(before, after, alpha)`，只产生远端渲染状态，不修改权威状态。
- [x] 先写 resync 测试：初始请求 reason 为 `initial`；输入序号缺口、快照过期和事件序号缺口分别使用共享 enum 中的 `input-gap`、`expired-snapshot`、`event-gap`；收到 full-state 后清快照、输入、ack 与预测历史。
- [x] 实现 `ResyncController.request(reason)` 和 `applyFullState(fullState)`；重连时使用 `connectionEpoch` 重置序号与历史，但保留单调 jumpPressId。
- [x] 运行 `pnpm -F @forest-ice-fire/client test client/src/net`，预期通过。

#### 4.9 HTML 单页控制台与覆盖层

**文件：** 创建 `client/src/ui/overlay-controller.ts`、`lobby-view.ts`、`room-view.ts`、`hud-view.ts`、`pause-view.ts`、`reconnect-view.ts`、`error-view.ts`、`result-view.ts`；修改 `client/index.html`、`client/src/style.css`、`client/src/main.ts`。

- [x] 先写 store 驱动渲染测试或 Playwright 外壳测试：大厅含昵称、火/冰、建房、6 位码加入、连接状态；提交时禁重复操作。
- [x] 实现大厅，昵称/元素偏好写 localStorage；错误可重试时留当前页，房间失效回大厅。
- [x] 实现 A2 房间页：顶部房间码、两个席位、主机/准备/连接标记、元素切换、准备/取消、离开；下方完整 16:9 场景。
- [x] 实现 HUD：房间码、双方元素/昵称/宝石/死亡、本地检查点、出口提示和暂停按钮；倒计时只由 `match:started` 驱动，收到 playing 快照后关闭。
- [x] 实现暂停/重连/错误/结果覆盖层；重连显示服务端剩余宽限时间，不提示手动刷新；结果操作由服务端状态决定。
- [x] 所有动态用户文本用 `textContent`；桌面布局不得引入触控按钮、虚拟摇杆、手机安全区或横屏适配。
- [x] 运行 `pnpm -F @forest-ice-fire/client typecheck` 与相关测试，预期通过。

#### 4.10 Phaser 场景与权威状态渲染

**文件：** 创建 `client/src/view/state-renderer.ts`、`lobby-scene.ts`、`room-preview-scene.ts`、`gameplay-scene.ts`。

- [x] 先写渲染状态测试：shared 固定点坐标仅在渲染边界转像素；本地用校正后状态，远端用插值状态；快照缺失时保留最后有效表现，不伪造权威结果。
- [x] 实现 `StateRenderer` 绘制平台、角色和权威 HUD 状态；不调用 Arcade Physics 判定碰撞或危险。
- [x] 实现三个 Scene，由 store 页面状态切换；`RoomPreviewScene` 加载当前 shared 关卡；`GameplayScene` 校验 `levelHash` 并消费本地/远端渲染状态。
- [x] `main.ts` 只创建一个 Phaser 实例，以 `Phaser.Scale.FIT` 保持桌面 16:9 画布；连接重连不切走或销毁游戏。
- [x] 运行 `pnpm -F @forest-ice-fire/client typecheck` 与 `pnpm build`，预期通过。

#### 4.11 联机主循环与客户端纯逻辑覆盖

**文件：** 创建 `client/src/app/runtime.ts`、`client/src/app/runtime.test.ts`；按需修改 `client/src/main.ts`。

- [x] 先写运行时测试：30 Hz 发送与 60 Hz 预测使用独立节拍；断线/暂停/死亡/复活/换关/重连停止或重置正确环节；先应用 full-state 再恢复预测；普通重连保留 Scene。
- [x] 实现 `createRuntime(store, connection, screenController, inputSender, prediction, correction, interpolation, resync)`，统一注册/注销事件和计时器。
- [x] 预测 history 只保存服务端 ack 之后的未确认输入；收到可靠事件先校验序号，发现无法补齐缺口即请求 full-state。
- [x] 汇总确认 `client/src/**/*.test.ts` 覆盖设计第 8.1 节全部场景；不允许用浏览器测试替代纯逻辑测试。
- [x] 运行 `pnpm test`，预期既有 97 项与新增客户端测试全部通过。

#### 4.12 双浏览器 smoke 与阶段验收

**文件：** 创建 `tests/e2e/multiplayer.spec.ts`、`tests/e2e/fixtures/two-players.ts`；按新 DOM 调整现有 `tests/e2e/smoke.spec.ts`。当前只有检查品牌、连接状态和 canvas 的外壳用例，没有双人联机用例。

- [x] 使用两个独立 browser context/page，不用同一页面模拟两人；等待条件必须基于 UI/Socket 状态，禁止无条件 sleep。
- [x] 编写并运行完整 smoke：建房 → 第二人加入 → 火/冰准备 → 倒计时 → playing → 键盘移动且另一端看到位置变化 → 一方暂停且双方可见 → 任一方恢复 → 刷新后 token 恢复原房间与原位置。
- [x] 增加错误用例：元素已占、房间不存在、协议错误可见；昵称含 HTML 字符时按纯文本显示，不执行脚本。
- [x] 收集控制台 page error、失败资源请求和截图；Chromium 与 Firefox 均执行。
- [x] 依次运行：

```text
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
```

- [x] 把实际测试数量、浏览器版本、smoke 结果与已知问题记录到本阶段“实施结果”；未执行不得写通过。只有全部退出条件满足才把状态改为完成。

退出：本地移动无明显等待感；远程无 20 Hz 台阶感；软/硬校正符合已批准阈值，校正后 200 ms 内一致；断线与刷新可恢复；双浏览器 smoke 通过且控制台无 page error、无失败资源请求。阶段 4 不验收阶段 5 的三关完整玩法、正式资产或手机布局。

### 阶段 4 实施结果

截至 2026-12-01：阶段 4 **实施完成，验收通过**。已实现应用 store、标签页会话、typed Socket.IO 连接、房间/重连协调、时钟与快照缓冲、命名输入、本地预测与校正、远程插值、resync、HTML 覆盖层、Phaser 场景及双浏览器双人 smoke。

验收过程中定位并修复的真实问题：

- Socket connect 未调用应用重连协调，刷新后不会自动发送带 token 的 `room:join`。
- 刷新重连未恢复已保存的昵称/元素，服务端以无效重连凭证拒绝。
- 客户端将绝对 Unix 时间与从 0 开始的相对 `serverTick` 比较，持续误判快照过期并反复 full-state/resync，导致输入序号反复归零、权威位置不移动。现以 full-state 锚定时钟。
- 同 `connectionEpoch` 的普通 resync 不应重置输入序号；现仅 epoch 变化时重置，同 epoch、同关卡且 playing 的 full-state 保留未确认历史并重放。
- 服务端暂停时冻结 `serverTick`；客户端现同步冻结相对时钟，并在恢复时按权威 tick 重新锚定，避免长暂停后必然触发过期 resync。

最终验证：

| 命令 | 结果 |
|---|---|
| `pnpm build` | 通过；Vite 主包约 1.55 MB（gzip 411.20 kB），仍有非阻塞 chunk 大小提示 |
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm test` | 通过：29 个测试文件、140 项测试 |
| `pnpm format:check` | 通过；`.superpowers/brainstorm/` 作为本地原型生成物加入 `.prettierignore` |
| `pnpm test:e2e` | 通过：Chromium 3/3、Firefox 3/3，共 6/6 |

浏览器环境：Playwright 1.65.1；Chromium 159.0.8154.6；Firefox 159.0。双人用例覆盖建房、加入、准备、倒计时、主机权威移动与远端观察、暂停/恢复、刷新 token 重连、错误提示和昵称纯文本渲染；测试无固定 sleep，失败时收集 page error、失败请求和截图。独立复核确认原时钟/resync 两项问题已关闭，未发现新的 confirmed/plausible 代码问题。

已知非阻塞事项：Vite chunk 大小提示留待后续代码拆分优化；长暂停恢复后的移动连续性由单元测试覆盖，浏览器 pause smoke 未专门等待超过 500 ms。阶段 5–9 尚未开始。本阶段未提交、未推送，根目录既有文档迁移删除保持原状。

### 阶段 5：完整玩法、三关与表现层

状态：**进行中——第一、二里程碑完成（2026-12-02）**。实测数据与验收记录见下方“阶段 5 实施进展”。

- 服务端实现危险、宝石、检查点、死亡复活、出口、暂停、换关、结算和重开。
- 制作三关灰盒，用实测 Reach 验证关键路径和软锁。
- 双人试玩灰盒后加入原创角色/场景几何资产、动画、粒子、音效和震动。
- 完成共享镜头、边界、动态缩放、角色分离提示和 reduced-motion。
- 完成桌面浏览器 HUD、键盘焦点管理和 4.5:1 文本对比度。
- 添加玩法单测和三关完整通关集成测试。

关键文件：`server/src/game/rules/`、`shared/src/levels/`、`client/src/view/`、`client/src/assets/`、`tests/integration/levels.test.ts`、`tests/e2e/full-run.spec.ts`。

退出：两人从第一关到结算无需改代码或后台干预；三关均无不可达宝石、出口或危险检查点；1280×720、1920×1080 无关键遮挡。

### 阶段 5 实施进展（截至 2026-12-02）

状态：**进行中——第一、二里程碑完成，未提交**。实现按里程碑计划（`.claude/plans/forest-ice-fire-phase-5-milestone-1.md`、`forest-ice-fire-phase-5-milestone-2.md`）以 background subagent 分派，主线程整合并运行质量门禁。

第一里程碑（权威玩法闭环）：

- 出口资格改为存活、位于本人出口且本人宝石收齐（`hasAllElementGems` + `AuthoritativeWorld.updateExitHolds()`）。
- 三关严格推进 `forest-01 → ice-cave-01 → fire-01 → completed`；换关 `levelAttemptId` 变化、`runId` 不变、输入序号重置、180 tick 倒计时；累计用时/宝石/死亡不重复累计。
- 客户端新增 `level-cleared` 页面状态，过渡期停止输入发送，按 `levelAttemptId` 变化重置镜头、预测和缓冲。

第二里程碑（四个并行域，2026-12-02 完成）：

- A 可达性：`shared/src/simulation/jump-metrics.ts` 用真实 `stepCharacter` 派生指标，`validation.ts` 移除硬编码 170/112。实测 apex 93.125 px、水平 reach 132.046875 px、滞空 35 tick。据此修复三处真实不可达平台：forest-step-1 y→568、forest-step-4 x→1264、fire-step-1 y→568（`shared/src/levels/data.ts`）。
- B 共享镜头：`client/src/view/shared-camera.ts` 纯逻辑（双人中点、盒式死区、`1 - exp(-rate·dt)` 平滑、动态缩放、边界 clamp、reduced-motion、reset）+ `separation-indicator-renderer.ts`（`setScrollFactor(0)`，形状/文字非颜色线索）+ `gameplay-scene.ts` 适配；22 项单测通过。
- C HUD/可访问性：`hud-stats.ts`/`result-stats.ts` 按玩家 element 精确过滤宝石；`contrast.ts` WCAG 相对亮度，38 项对比度测试全部 ≥4.5:1；pause/result `role="dialog"` 焦点陷阱与恢复；`tests/e2e/desktop-ui.spec.ts` 覆盖双分辨率；域内 60 项单测通过。
- D 双人重开确认：协议升级 **v2**，`RoomState.restartConfirmedPlayerIds`（唯一、≤2）；playing/paused 双人确认重开本关，completed 双人确认开新 run（新 `runId`、清累计统计），aborted 拒绝；断线清除该成员确认并广播；客户端只读投影、不乐观修改；33 项相关测试通过。

验收中定位并修复的问题：

- E2E 镜头断言误用 `game.scene.get("gameplay")`（非 Phaser API），Chromium/Firefox 首轮各失败 1 项；改为 `SceneManager.getScene("gameplay")`（经 Phaser docs MCP 核验）并以 `expect.poll` 等待场景就绪，复跑通过。修复后对 `client/src` 与 `tests/` 的全部 Phaser API 调用做只读审计（对照已安装 Phaser 4.2.1 类型与官方文档），未发现其他不存在或 Phaser 3 专用 API；`\.scene\.get\(` 在源码中零命中。

最终验证（2026-12-02）：

| 命令 | 结果 |
|---|---|
| `pnpm build` | 通过；Vite 主包 1562.58 kB（gzip 414.24 kB），仍有非阻塞 chunk >500 kB 提示 |
| `pnpm typecheck` | 通过（shared/client/server 全部） |
| `pnpm lint` | 通过 |
| `pnpm format:check` | 通过 |
| `pnpm test` | 通过：35 个测试文件、281/281 项 |
| `pnpm test:e2e` | 通过：Chromium 5/5、Firefox 5/5，共 10/10（multiplayer 2、desktop-ui 2、smoke 1 每浏览器） |
| `git diff --check` | 通过（仅 LF/CRLF 提示，无空白错误） |

浏览器环境：Playwright 1.65.1；Chromium 159.0.8154.6；Firefox 159.0。desktop-ui 用例在 1280×720 与 1920×1080 双视口对主客两页断言 HUD、玩家行、宝石/死亡计数与 `.stage-wrap` 包围盒无关键遮挡；结算 dialog 在 1280×720 验证。仅桌面设备 profile，无移动/触控模拟。失败产物已清空，`tests/test-results/.last-run.json` 为 passed，HTML 报告在 `tests/playwright-report/index.html`。

已知非阻塞与后续（阶段 5 仍进行中）：

- `tests/e2e/full-run.spec.ts` 真实三关双人全流程已实现（两个独立 browser context、真实键盘输入、逐关断言 `levelAttemptId` 新鲜且 `runId` 恒定、结算页双人统计），路线数据已用真实 shared 模拟离线验证 6/6 通过；当前阻塞于一个服务端输入序号 bug（换关时 `startLevel()` 把 `inputSeq` 追踪器重置为 0，而客户端仅在 `connectionEpoch` 变化时归零，导致换关后输入被当作乱序缓冲、玩家无法移动）。修复方案与完整交接见 `.claude/docs/session-handoff-2026-12-02-phase-5-full-run.md`。
- 原创几何资产、动画、粒子、本地合成音效、轻震屏在灰盒试玩通过后加入。
- Vite chunk 代码拆分方案已实测可行（index chunk −96%），待 E2E 跑完后并入 `client/vite.config.ts`。

本阶段未提交、未推送；根目录既有文档迁移删除保持原状。

#### 阶段 5 续：服务端输入序号修复与三关 E2E 路线标定（2026-12-02）

上一条记录的「阻塞于服务端输入序号 bug」已修复。该缺陷有三处同源问题，全部在服务端，客户端序号语义（`connectionEpoch` 内单调递增）未改：

- `Room.startLevel()` 曾把 `inputSeq` 追踪器重置为 0，换关后服务端等待一个永不到来的序号，此后所有输入被判乱序而永久缓冲，玩家按任何键都不动；
- `Room.acceptInput()` 的阶段检查在序号记账之前，过渡期被拒的输入不记账但客户端计数照常前进，产生同样的错位；
- `InputSequenceTracker` 的三处缺口恢复用 `reset(sequence - 1)`，比客户端永远少一，无法自愈。

另修：世界重建时玩家 `ackInputSeq` 归零，与客户端 epoch 内不归零的语义冲突，导致预测历史裁剪误判。已让 ack 延续客户端已确认的序号。

验证（2026-12-02）：

| 命令 | 结果 |
|---|---|
| `pnpm build` | 通过 |
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm format:check` | 通过 |
| `pnpm test` | 通过：36 个测试文件、283/283 项 |
| `pnpm test:e2e` | **未全绿**：`full-run` 三关真实键盘用例抖动性失败（连续三次运行失败点各不相同），其余用例通过 |

`full-run` 的失败与游戏逻辑无关：自动化脚本按精确坐标走位，而路线落点余量不足（部分跳跃落点在平台边缘甚至平台外），且浏览器比离线模型多一段「按键释放后服务端继续移动」的网络往返滑行。手动双开两个标签页的联机玩法已实测正常。新增 `tests/verify-routes.test.ts` 作为离线路线验证器（真实 shared 模拟，毫秒级、可复现），用于重新标定路线。

完整交接见 `.claude/docs/session-handoff-2026-12-02-input-sequence-fix.md`；联机测试方法见 `.claude/docs/how-to-test-multiplayer.md`。

路线标定注意：路线参数互相耦合（改一处 walk 会连锁改变后续所有跳跃落点），**必须整体求解并迭代到收敛**，逐点贪心会互相破坏——详见交接文档 4.5 节。

### 阶段 5 验收结果（2026-12-04）

**基础 E2E 连续 3 轮全绿**，chromium + firefox 双浏览器，每轮 10 项：

```
轮次 1: 10 passed (55.6s)
轮次 2: 10 passed (53.8s)
轮次 3: 10 passed (52.7s)
```

覆盖 `smoke.spec.ts`（大厅与连接）、`multiplayer.spec.ts`（建房/加入/移动/暂停/重连）、`desktop-ui.spec.ts`（双分辨率 HUD 与焦点管理）。

**完整三关通关 `full-run.spec.ts` 仍不稳定**（2 次运行 2 次失败，失败点不同）：

- 第 1 次：冰角色在 `forest-step-2` 走位时滑落，`resting (898.2, 591.3)`，超出平台右缘 896；
- 第 2 次：15 秒内未进入 `level-cleared`。

**判定为既有问题，与 2026-12-03/04 的美术与网络改动无关**：

| 证据 | 结论 |
| --- | --- |
| 路线数据提交 `0284ac7` 早于美术提交 `e488fa0` | 非本轮引入 |
| `tests/verify-routes.test.ts` 7/7 通过 | 路线数据在离线模型下数学正确 |
| 两次失败点不同 | 运行时时序抖动，非确定性缺陷 |

根因是走位余量不足：`forest-step-2` 为 x 736–896 的单向平台，路线要求站到 x=860 起跳，距右缘仅 14 px，而 `standAt` 闭环有 ±20 px 抖动。

**决策（用户确认，2026-12-04）**：阶段 5 以基础 E2E 三轮全绿为退出依据；`full-run` 的路线余量修复留到阶段 7 的自动化测试与性能验收一并处理。

**本轮质量门禁**：

```
pnpm typecheck    ✅
pnpm lint         ✅
pnpm format:check ✅
pnpm test         ✅ 305 项（38 个文件）
```

### 阶段 6：同步、安全与稳定性加固

- 处理快照乱序、重复、过期、`runId`/`levelAttemptId` 变化和 eventSeq 缺口。
- 处理旧 epoch、序号重置、重连旧消息和 resync。
- 完成 token bucket、IP 连接/建房限制、载荷大小、strict schema 和 origin allowlist。
- 增加结构化日志、`roomId/runId/playerId/eventSeq` 关联和敏感信息脱敏。
- 完成恶意载荷、重放、弱网、断网和服务器卡顿测试。

关键文件：`server/src/net/`、`server/src/game/snapshot.ts`、`server/src/reconnect.ts`、`client/src/net/prediction.ts`、`client/src/net/correction.ts`、`client/src/net/interpolation.ts`、`client/src/net/resync.ts`、`tests/security/`、`tests/network/`。

退出：3% 丢包、80 ms 抖动下无穿墙、重复死亡或错误通关；1 秒断网 3 秒内恢复；超大载荷、伪造位置和旧 epoch 输入被拒绝；卡顿不会无限追帧。

#### 阶段 6 实施进展（2026-12-04）

**已实现**：

- 客户端快照/epoch/attempt 同步加固（`client/src/app/runtime.ts`）：丢弃旧 epoch、重复和乱序快照，epoch 只增不减；迟到旧 full-state 不覆盖；resync 2 秒超时后允许重发。修复了「旧 epoch 快照把 epoch 回退 → 所有输入被判 STALE_EPOCH 永久卡死」。
- 服务端边界加固（`server/src/app.ts`、`server/src/net/`）：Engine.IO `allowRequest` Origin allowlist（纯 WebSocket 握手不再可被任意来源连接）；`TRUST_PROXY` 下的 `x-forwarded-for` 客户端 IP；控制面令牌桶（防 resync 放大）；结构化关联日志（运行时字段白名单，永不记录 token 与完整载荷）。
- 确定性弱网测试（`tests/network/`）：真实 `Room` 在模拟时间上驱动，seeded 丢包/重复/重排/抖动通道，逐 tick 断言无穿墙、每次危险接触恰好一次死亡、通关前置条件成立；1 秒断线 3 秒内恢复 full-state 并恢复。
- 恶意载荷与重放测试（`tests/security/`）：原型污染、类型滥用、超大/深层嵌套、重复帧重放、旧 epoch 重放、伪造位置/死亡/通关、300 帧模糊循环。

**测试结果**：`pnpm test` 358 项全绿（49 文件）；`typecheck` / `lint` / `format:check` 全绿。E2E：基础三套件（smoke/multiplayer/desktop-ui）10 项双浏览器全绿；`full-run` 仍有阶段 5 已推迟到阶段 7 的走位抖动（失败点逐次不同）。

**已知与边界**：

- 超过 16 KiB 的帧由 Engine.IO 在传输层断开（`transport close`），不会返回 `PAYLOAD_TOO_LARGE`；2–16 KiB 区间仍由处理器字节校验拦截。深层嵌套帧由 `JSON.parse` 拒绝，进程存活。
- 阶段 6 的弱网验证使用确定性模型（模拟通道），真实 CDP 丢包与 100 房间压测留待阶段 7。
- 该 worktree 最初从 `main`（`7cbf669`）创建，缺整个阶段 5；已合并 `dev` 修正基线。

### 阶段 7：自动化测试与性能验收

- 补齐 shared/server/client 纯逻辑测试，使用手动时钟和可注入 tick。
- 建立双浏览器、双上下文 fixtures 和弱网代理。
- 执行 Chromium + Firefox 完整 smoke、三关通关、死亡、检查点、暂停和重连。
- 执行 100 房间/200 玩家压测，记录 tick、FPS、快照大小、带宽和内存基线。
- 修复 flaky test，禁止无条件 sleep。

关键文件：`tests/unit/`、`tests/integration/`、`tests/e2e/`、`tests/network/`、`tests/performance/`、`tests/fixtures/`。

退出：核心协议与玩法覆盖率 ≥ 90%；CI 连续 10 次无随机失败；达到下方性能门槛。

### 阶段 8：CI/CD 与预发布部署

- GitHub Actions PR：frozen install、lint、typecheck、test、build、Playwright 双浏览器 smoke 和失败产物上传。
- `main` 自动部署 staging；`v*` tag 经 environment approval 部署 production；concurrency 防旧部署覆盖新部署。
- 编写 Nginx 静态托管/WSS 反代、systemd unit、环境变量和发布/回滚脚本。
- 配置 Let’s Encrypt 续期、journald、健康检查、基础告警和 previous release 回滚。
- staging 执行真实桌面双浏览器与 WSS 检查。

关键文件：`.github/workflows/ci.yml`、`.github/workflows/deploy.yml`、`deploy/nginx/`、`deploy/systemd/`、`deploy/scripts/`、`.claude/docs/operations.md`。

退出：CI frozen install 成功；`nginx -t` 成功；WSS、静态缓存和健康检查正确；回滚演练 5 分钟内恢复。

### 阶段 9：发布与运营移交

- 冻结版本、资产清单和验收报告，备份配置与上一 release。
- 发布前停止接受新房间，等待现有房间结束或提示维护。
- 部署 production，执行健康检查和双浏览器 smoke。
- 观察 24 小时错误率、重连率、CPU、内存和带宽。
- 完成故障处理、回滚、证书续期和日志查询手册；新需求只进入 backlog。

退出：最终验收清单全部通过，无 P0/P1 缺陷。

## 测试矩阵与验收门槛

| 层级 | 工具 | 必测内容 |
|---|---|---|
| shared 单元 | Vitest | schema、固定点数、AABB、控制器、关卡校验 |
| server 单元 | Vitest | 状态机、规则、序号、限流、快照投影 |
| server 集成 | Vitest + Socket.IO 客户端 | 双人房间、输入、快照、暂停、重连 |
| client 纯逻辑 | Vitest | 输入采样、快照缓冲、插值、校正 |
| 浏览器 e2e | Playwright | 大厅、HUD、键盘操作、三关、重连 |
| 弱网 | 协议测试 + TCP 代理/CDP | 延迟、抖动、丢包、乱序、断网 |
| 性能 | Node 机器人 + 浏览器 trace | tick、FPS、带宽、内存 |
| 安全 | Vitest 模糊测试 | 非法 payload、重放、超限、origin |

| 指标 | 门槛 |
|---|---|
| 正常网络 RTT 80 ms | 输入到服务端确认 p95 ≤ 150 ms |
| 3% 丢包、80 ms 抖动 | 无穿墙、重复死亡、错误通关 |
| 1 秒断网 | 3 秒内恢复完整状态 |
| 快照 resync | 500 ms 内恢复可玩 |
| 单房间 tick | p95 < 2 ms，p99 < 5 ms |
| 100 房间/200 玩家 | Node CPU < 60%，内存 < 512 MB |
| 单客户端快照带宽 | < 50 KB/s |
| 桌面参考设备 | 稳定 55–60 FPS |
| 常规 4G 首屏可玩 | < 5 秒 |
| 初始传输量 | < 2 MB |

双浏览器 smoke 必须覆盖：建房/加入、第三人拒绝、元素/准备、倒计时、移动跳跃同步、宝石、危险、死亡、检查点、暂停/恢复、断网暂停、刷新重连、双人出口、三关结算、键盘操作，以及控制台无 page error、无失败资源请求。

## CI/CD 与部署要点

- ECS 发布布局：`/opt/forest-ice-fire/releases/<release-id>/`，`current` 软链指向当前版本。
- 服务监听 `127.0.0.1:3000`，Nginx 对外 443；systemd 使用非 root 用户、`Restart=on-failure`、`NoNewPrivileges`、`PrivateTmp`、`ProtectSystem=strict`。
- 环境文件 `/etc/forest-ice-fire.env` 权限 600；秘密只存 GitHub environment secret 或服务器环境文件。
- Nginx：`index.html` no-cache，hash 资源 immutable，SPA fallback，`/socket.io/` 反代并配置 HTTP/1.1、Upgrade、Connection、转发头和 75 秒 read timeout。
- 日志使用 Pino JSON → journald；不记录 resumeToken、完整 payload 或敏感信息。
- 健康检查：`/healthz`、`/readyz`；`/metrics` 不直接暴露公网。
- 回滚：停止新房间 → `current` 指回 previous release → 重启 systemd → `nginx -t` 后 reload → 健康检查和双浏览器 smoke。
- 证书：Let’s Encrypt + certbot timer，续期后 `nginx -t` 并 reload，临期 14 天告警。

## 风险登记

| 风险 | 等级 | 缓解 |
|---|---|---|
| 客户端预测与服务端漂移 | 高 | 共享确定性内核、固定点数、ack 重放、逐 tick 回放测试 |
| Phaser 与服务器碰撞不一致 | 高 | Phaser 不做权威物理，只共享几何和调试框 |
| 弱网导致快照/事件缺口 | 高 | eventSeq、full-state、resync、插值缓冲 |
| 重连旧消息污染新状态 | 高 | connectionEpoch + inputSeq + jumpPressId |
| 单房间卡顿拖垮进程 | 高 | 补帧上限、空间网格、tick 预算、100 房间压测 |
| 三关软锁或不可达 | 高 | 灰盒优先、实测 Reach、可达性测试、双人试玩 |
| 资产版权不清 | 高 | 原创几何资产；外部资产需来源、许可证和 hash 清单 |
| 范围蔓延 | 高 | 冻结排除项，新需求只进 backlog |
| 文档迁移误操作 | 中高 | 用户确认前不 restore、stage 或 commit |
| WSS 配置错误 | 中高 | staging 真实证书、`nginx -t`、双浏览器 smoke |
| 恶意连接和载荷 | 中高 | strict schema、限流、大小限制、origin allowlist |
| 服务器重启丢房间 | 中 | 首版明确不支持跨重启恢复，写入公告和运维手册 |
| 测试 flaky | 中 | 手动时钟、可注入 tick、禁止无条件 sleep、连续运行验证 |

## 最终验收清单

### 工程与仓库

- [ ] 计划已移至 `.claude/plans/forest-ice-fire-implementation.md`，全局副本已删除，后续只维护项目内版本。
- [ ] “计划文件统一放在 `.claude/plans/`”已写入项目指导。
- [ ] 文档迁移意图已确认，无误恢复或无关暂存。
- [ ] `pnpm install --frozen-lockfile` 成功。
- [ ] `pnpm dev/build/test/test:e2e/typecheck/lint` 成功。
- [ ] `shared` 使用 `workspace:*`，协议和物理常量无重复定义。
- [ ] 测试命名符合 `*.test.ts` / `*.spec.ts`。

### 联机与权威

- [ ] 最多两人，第三人被拒绝，双人准备后才开始。
- [ ] 客户端无法提交位置、死亡、拾取或通关结果。
- [ ] 60 Hz tick、20 Hz 快照、30 Hz 输入工作正常。
- [ ] 重复、乱序、跳号、旧 epoch 输入处理正确。
- [ ] 断线暂停、15 秒重连、full-state 恢复正确。
- [ ] 服务器卡顿不会死亡螺旋。

### 玩法与内容

- [ ] 三关均可双人完整通关。
- [ ] 元素免疫、相反危险、宝石、检查点、复活保护和同时出口规则正确。
- [ ] 死亡保留宝石，无生命数限制；暂停冻结全部计时；重开需双方确认。
- [ ] 无可达性软锁、出生点卡死或出口误判。
- [ ] 资产来源和许可证完整。

### UI 与设备

- [ ] 大厅、准备、倒计时、HUD、暂停、重连、结算完整。
- [ ] 桌面键盘可操作；1280×720、1920×1080 无关键遮挡。
- [ ] 共享镜头不越界，角色分离有提示。
- [ ] 支持 reduced motion / reduce flashing，文本对比度 ≥ 4.5:1。

### 测试与性能

- [ ] 核心协议与玩法覆盖率 ≥ 90%。
- [ ] Chromium + Firefox 双浏览器 smoke 通过。
- [ ] 三关 e2e 自动通关通过。
- [ ] 弱网、重连、安全模糊测试通过。
- [ ] 100 房间压测达到 CPU、内存和 tick 门槛。
- [ ] CI 连续 10 次无随机失败，控制台无 page error 或失败资源请求。

### 部署与运维

- [ ] GitHub Actions 全流程通过，staging/production 部署成功。
- [ ] `nginx -t` 通过，WSS 升级正常。
- [ ] systemd 非 root 运行，环境文件权限正确。
- [ ] 日志、健康检查、告警和证书续期正常。
- [ ] 回滚演练成功，发布后 24 小时无 P0/P1 问题。

## 实施后的最终验证命令

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

部署环境额外执行：

```bash
nginx -t
curl -fsS http://127.0.0.1:3000/healthz
curl -fsS http://127.0.0.1:3000/readyz
```

最后在两个独立浏览器会话完成双人建房、三关通关、暂停、断网重连和结算 smoke，并将结果记录在变更说明或验收报告中。
