# 阶段 4 实施交接文档

更新日期：2026-12-01

## 1. 新会话先读什么

本交接对应唯一 canonical 实施计划：

- `.claude/plans/forest-ice-fire-implementation.md`：阶段状态、任务 4.1–4.12、验收命令。
- `.claude/docs/phase-4-client-design.md`：已批准的详细设计、模块边界、状态机、预测与校正规则。
- `.claude/docs/session-handoff-2026-12-01-phase-4.md`：阶段 4 之前的原始交接与历史基线。

当前状态：**阶段 4 已实施完成并验收通过（2026-12-01）**。最终结果见 `.claude/docs/session-handoff-2026-12-01-phase-4-verification.md` 和 canonical 计划阶段 4“实施结果”；下方代码基线等内容为实施前历史记录，不再代表当前状态。

## 2. 仓库与操作约束

- 工作目录：`E:\Projects\projects\gamedev-workspace\forest-ice-fire`
- 当前分支：`feat/full-game-implementation`
- 根目录 `AGENTS.md`、`docs/`、`skills/` 的大量删除是用户既有文档迁移状态；**不要恢复、暂存、提交或清理这些删除**。
- `.claude/`、客户端、服务端、共享包和测试目录当前为未跟踪状态；本次只修改计划/设计文档，没有提交或推送。
- 本阶段不提交、不推送，除非用户之后明确要求。
- 不提交密码、token、私钥、`.env`、依赖目录、构建产物或本地工具状态。
- `.claude/` 被 `.prettierignore` 排除，`pnpm format:check` 不会检查这些 Markdown 文档。

## 3. 范围已经冻结

- 目标平台：**电脑浏览器**。
- 不做手机版、触控按钮、虚拟摇杆、横屏适配、移动端安全区或手机专用 UI。
- 用户已选择大厅/房间 **A：单页控制台**；房间采用 **A2：顶部双人栏 + 下方完整 16:9 场景**。
- `.superpowers/brainstorm/1600-1796116970/content/gameplay-controls.html` 是已被用户否决的触控方案，不要作为实施依据。
- 本阶段只做联机与预测垂直切片，不提前做阶段 5 的三关正式资产、完整玩法表现或阶段 6–9 的加固/部署。

## 4. 已核实的代码基线

### 客户端仍是骨架

- `client/src/main.ts` 使用未泛型化的 `Socket`，只显示连接状态并渲染 `BootScene`。
- 当前 `disconnect()` 会执行 `game.destroy(true)`；实施时必须改为普通断线保留 Phaser 实例。
- Phaser 配置为 960×540、`Phaser.Scale.FIT`、`Phaser.Scale.CENTER_BOTH`。
- `client/index.html` 只有品牌、连接状态、连接/断开按钮和游戏画布，没有大厅/房间/HUD 等 overlay。
- 不要同时创建 `client/src/scenes/` 和 `client/src/view/`；唯一场景目录是 `client/src/view/`。

### 协议已经存在，直接复用

- `shared/src/protocol/server-events.ts`：`ServerToClientEvents`、`parseServerEvent`。
- `shared/src/protocol/client-events.ts`：`ClientToServerEvents`、`parseClientEvent`。
- Socket 类型顺序：`Socket<ServerToClientEvents, ClientToServerEvents>`。
- 仅使用 WebSocket transport。
- 固定参数：60 Hz 权威 tick、20 Hz 快照、30 Hz 输入、100 ms 远程插值、250 ms 快照缓冲目标、500 ms 快照过期、15 秒重连宽限、3 秒恢复倒计时。
- 坐标是 `1/256 px` 固定点数；只在最终渲染时转像素。
- `shared/src/simulation/character.ts` 的 `stepCharacter` 与 `collision.ts` 的 `StaticCollider/ColliderSource` 供本地预测复用。

### 服务端事件顺序已经核实

依据 `server/src/net/handler.ts`：

1. 初次建房/非重连加入：先发 `room:credentials`；若房间 active，再发 `game:full-state`；最后广播 `room:state`。
2. 带 token 重连：**不会发新的 credentials**。客户端必须复用已保存身份/token，以 `room:reconnected` 和 `game:full-state` 判断成功。
3. `room:ready` 可能同步触发 `match:started`，不能假设 ready 后只会收到一个 `room:state`。
4. 初始 resync 使用 `game:full-state` reason `"join"`，其他 resync 使用 `"resync"`。

依据 `server/src/game/world.ts`：服务端保留最新输入包，因此本地预测在下一输入包到达前应持续使用当前动作；jump press 通过单调 `jumpPressId` 只消费一次。

### 当前浏览器测试

- `tests/playwright.config.ts` 已配置 Chromium 与 Firefox 两个桌面项目、串行 worker、client/server webServer。
- 当前仅存在 `tests/e2e/smoke.spec.ts`，检查品牌、连接状态和 canvas。
- 当前没有双人联机 e2e；任务 4.12 要新建 `multiplayer.spec.ts` 与双 context fixture，并调整旧外壳用例。

## 5. 客户端模块与职责

```text
client/src/
  app/
    store.ts                 单一应用状态与订阅
    session.ts               localStorage 偏好、sessionStorage 房间凭证
    screen-controller.ts     页面状态、初次加入与 token 重连
    runtime.ts               输入/预测/校正/渲染主循环
  net/
    connection.ts            typed Socket.IO、入站 schema 校验
    clock.ts                 RTT 与服务端时钟映射
    snapshot-buffer.ts       排序、缺口、过期与缓冲重置
    prediction.ts            shared stepCharacter、ack 后重放
    correction.ts            软/硬校正与历史重置
    interpolation.ts         远端约 100 ms 插值
    resync.ts                full-state 请求与应用
  input/
    actions.ts               命名动作定义
    sampler.ts               键盘 held 与 jump press edge
    sender.ts                30 Hz 发送、epoch 与 jumpPressId 管理
  view/
    state-renderer.ts        固定点到像素的渲染投影
    lobby-scene.ts
    room-preview-scene.ts
    gameplay-scene.ts
  ui/
    overlay-controller.ts
    lobby-view.ts
    room-view.ts
    hud-view.ts
    pause-view.ts
    reconnect-view.ts
    error-view.ts
    result-view.ts
```

硬约束：

- `app/`、`net/`、`input/` 不依赖 Phaser，必须能用 Vitest 单测。
- `view/` 不发送网络请求、不修改权威状态。
- `ui/` 不直接访问 Socket.IO，通过 store/命令接口交互。
- 一个 `Phaser.Game`，三个 Scene；断线/重连不销毁游戏。
- 昵称等用户文本只使用 `textContent`，不使用 `innerHTML`。
- 可选属性遵循 `exactOptionalPropertyTypes`，不要显式赋 `undefined`。

## 6. 输入、预测与校正的关键规则

键盘：

- 左：`A` / `←`；右：`D` / `→`；左右同时按下为 0。
- 跳跃：`Space` / `W` / `↑`，同时记录 held 与 press edge；持续按住不重复产生 press edge。
- `Esc` 仅在 playing 且无其他覆盖层时发送暂停/恢复请求。
- 输入框聚焦时屏蔽游戏动作；Space 不穿透触发聚焦 HTML 按钮。

输入与重连：

- 30 Hz 发送，60 Hz 预测。
- 每次重连 `connectionEpoch` 变化，inputSeq、ack、预测与插值历史重置。
- `jumpPressId` 跨重连保持单调，不重置。
- 断线时立即停止发送输入与推进预测。
- 暂停、死亡、复活、换关、重连时清空输入缓冲与 held 状态。

预测与校正：

- 只预测本地移动、速度和静态平台碰撞。
- 不预测危险、死亡、宝石、检查点、出口或通关。
- 快照没有的 `coyoteTicksRemaining`、`jumpBufferTicksRemaining`、`jumpCutApplied` 根据权威可见状态重建近似值，最终必须接受快照校正。
- ack 后丢弃 `inputSeq <= ackInputSeq` 历史，仅重放未确认输入。
- 误差 ≤ 12 px：**逻辑状态保持预测**，仅渲染位置约 80 ms 平滑追赶。
- 误差 > 24 px：直接对齐服务端位置。
- 死亡、复活、换关、传送、重连、full-state、暂停恢复：硬校正并清历史。
- 快照或事件序号无法补齐：请求 `sync:resync-request`，等待 full-state。

远端插值：

- 不做远端预测。
- 约 100 ms 插值延迟，快照缓冲目标约 250 ms。
- 超过约 500 ms 无可用快照请求 resync。
- 快照过期不外推权威结果。

## 7. 会话与 UI 规则

- 昵称和元素偏好保存到 `localStorage`。
- `roomCode + reconnectToken` 只保存到当前标签页 `sessionStorage`。
- token 不写 URL、日志、持久化存储或错误上报。
- 页面刷新后自动带旧 token 发送 `room:join`。
- `ROOM_NOT_FOUND`、房间结束或凭证失效：清房间会话，回大厅并说明原因。
- 重连覆盖层显示服务端提供的剩余宽限时间，不自行判定房间仍有效，不提示手动刷新。
- 大厅提交期间禁重复操作；可重试错误留在当前页。
- 倒计时由 `match:started` 驱动，收到 playing 快照后关闭，客户端不自行决定开始。
- 暂停可由任一方恢复；覆盖层打开时停止本地输入/预测，恢复后等待新按键。

## 8. 实施顺序

严格按 canonical 计划推进：

1. **4.1** store、偏好与标签页会话。
2. **4.2** typed Socket.IO、入站校验、保留 Phaser 生命周期。
3. **4.3** credentials/room state/full-state 顺序与 token 重连。
4. **4.4** 时钟与快照缓冲。
5. **4.5** 命名键盘输入与 30 Hz 发送。
6. **4.6** 60 Hz 预测与 ack 重放。
7. **4.7** 软/硬校正与重置。
8. **4.8** 远端插值与 resync。
9. **4.9** HTML 大厅、A2 房间页、HUD 和覆盖层。
10. **4.10** 三个 Phaser Scene 与状态渲染。
11. **4.11** runtime 主循环与纯逻辑覆盖。
12. **4.12** 双浏览器 smoke 与全量验收。

每项先写失败测试，再最小实现，再运行相关测试和 `pnpm -F @forest-ice-fire/client typecheck`。不得跳过纯逻辑测试直接堆 UI。

## 9. 历史基线与验收命令

以下是阶段 3 收尾时的历史记录，**不是阶段 4 实施后的结果**：

```text
pnpm build       通过（Phaser 主包约 1.52 MB，gzip 约 400 KB，存在大 chunk 提示）
pnpm typecheck   通过
pnpm lint        通过
pnpm format:check 通过
pnpm test        14 个测试文件、97 项通过
pnpm test:e2e    Chromium 1 项、Firefox 1 项通过
```

阶段 4 完成后必须重新执行并记录真实结果：

```text
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
```

双浏览器 smoke 至少覆盖：第一人建房、第二人加入、火/冰准备、倒计时、playing、键盘移动同步、暂停/恢复、刷新 token 恢复原房间与原位置、元素已占/房间不存在错误、昵称纯文本渲染、控制台无 page error 和失败资源请求。

只有真实 smoke 完成后，才可把 canonical 计划中的阶段 4 状态改为“完成”。

## 10. 本地视觉伴侣进程

上一会话启动过本地 brainstorm visual companion，继承的后台任务名为 `bwvif931d`。如果新会话确认它仍在运行，**不要重复启动**；只有先停止旧任务才可重启。它只服务于已完成的设计讨论，不是阶段 4 实施依赖。

## 11. 交接完成度自查

- 历史记录：本交接完成时，阶段 4 状态曾从“进行中”改为“设计完成，待实施”；该状态已被 2026-12-01 最终验收更新为“实施完成，验收通过”。
- canonical 计划已加入 4.1–4.12 文件、测试、命令、预期结果和退出条件。
- 已统一 `view/*-scene.ts` 命名，删除 `scenes/` 与 `reconciliation.ts` 的旧引用。
- 已修正软校正描述为“保持预测逻辑状态，仅平滑渲染”。
- 已移除 canonical 计划中的手机/触控范围，仅保留明确的桌面排除说明。
- 未写阶段 4 客户端实现，未提交、未推送，未触碰既有文档迁移删除。
