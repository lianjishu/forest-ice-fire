# 阶段 4 实施与验收交接

更新日期：2026-12-01

## 1. 当前状态

阶段 4 **实施完成，验收通过**。

唯一 canonical 计划：

- `.claude/plans/forest-ice-fire-implementation.md`：阶段状态、任务 4.1–4.12、最终验收结果。

相关文档：

- `.claude/docs/phase-4-client-design.md`：已批准的详细设计；实施中发现并验证的时钟对齐规则已回写第 5.2 节。
- `.claude/docs/session-handoff-2026-12-01-phase-4-implementation.md`：实施前历史交接；开头已更新为指向最终验收结果。

当前分支：`feat/full-game-implementation`。本阶段没有提交或推送。根目录 `AGENTS.md`、`docs/`、`skills/` 的大量删除是用户既有文档迁移状态，**不要恢复、暂存、提交或清理**。

## 2. 已交付内容

- `client/src/app/store.ts`：单一 AppStore 与订阅。
- `client/src/app/session.ts`：localStorage 偏好、sessionStorage 房间凭证。
- `client/src/app/screen-controller.ts`：大厅、房间、倒计时、游戏、结算、错误与重连页面状态。
- `client/src/app/runtime.ts`：输入发送、预测、快照缓冲、校正、远端插值、resync、暂停时钟和渲染帧。
- `client/src/net/connection.ts`：typed Socket.IO、入站 schema 校验、协议错误处理。
- `client/src/net/clock.ts`、`snapshot-buffer.ts`、`prediction.ts`、`correction.ts`、`interpolation.ts`、`resync.ts`。
- `client/src/input/actions.ts`、`sampler.ts`、`sender.ts`。
- `client/src/view/lobby-scene.ts`、`room-preview-scene.ts`、`gameplay-scene.ts`、`state-renderer.ts`、`render-state.ts`。
- `client/src/ui/`：大厅、房间、HUD、暂停、重连、错误、结算和 overlay controller。
- `client/src/main.ts`：单 Phaser.Game、三个 Scene、typed connection、runtime 和 UI 装配。
- `tests/e2e/fixtures/two-players.ts`、`tests/e2e/multiplayer.spec.ts`：双独立 context 的联机验收。
- `tests/e2e/smoke.spec.ts`：保留并调整后的外壳 smoke。

场景目录统一为 `client/src/view/*-scene.ts`，不要另建 `client/src/scenes/`。

## 3. 验收中修复的真实问题

### 3.1 刷新后没有自动重连

`createTypedConnection()` 的 connect handler 只更新连接状态，没有调用 `ScreenController.onConnected()`。现已在连接成功后依次调用屏幕协调和 runtime 重连逻辑，并覆盖 close 后停止回调的回归测试。

### 3.2 重连昵称/元素被重置

刷新后 `pendingPreferences` 为空，原实现发送默认昵称和火元素，与服务端保存的凭证不匹配。现使用 `initialPreferences` 恢复昵称与元素。

### 3.3 绝对时间与相对 tick 混用

客户端把绝对 Unix 时间与从 0 开始的相对 `serverTick` 比较，快照持续被判过期。每次 full-state 都重置输入序号，诊断中因此看到 `inputSeq` 恒为 0、服务端位置不动。

现 `Clock.anchor()` 以权威 full-state 的 `serverTick` 锚定对局相对时间；RTT offset 只细化同一相对原点。这是移动测试不稳定的根因，**不是键盘焦点问题**。

### 3.4 同 epoch resync 错误重置输入序号

`applyFullState()` 原无条件调用 `resetConnectionEpoch()`。普通 `sync:resync-request` 只发送 full-state，服务端不会重置 `InputSequenceTracker`；客户端从 0 重发会被当成 duplicate 丢弃，直到序号重新超过原值。

现仅 `connectionEpoch` 真正变化时重置发送序号。同 epoch、同关卡且仍在 playing 的 full-state 使用 `PredictionController.resynchronize()` 对齐权威状态并重放未确认输入；换关、暂停、死亡或 epoch 变化仍执行硬重置。

### 3.5 暂停导致恢复后必然误判快照过期

服务端暂停时 `world.tick()` 不增加 `serverTick`，客户端相对时钟却继续按真实时间推进。暂停超过 500 ms 后，恢复首个 playing 渲染会请求 expired-snapshot resync。

现 `match:paused` 冻结相对时钟，`match:resumed` 按权威 tick 重新锚定；`ScreenController` 同步暂停/恢复的 snapshot 与房间阶段。

## 4. 最终验证结果

| 命令 | 结果 |
|---|---|
| `pnpm build` | 通过；主 JS 约 1.55 MB，gzip 411.20 kB，有非阻塞 chunk 大小提示 |
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm test` | 通过：29 个测试文件、140 项测试 |
| `pnpm format:check` | 通过 |
| `pnpm test:e2e` | 通过：Chromium 3/3、Firefox 3/3，共 6/6 |

浏览器环境：

- Playwright 1.65.1。
- Chromium 159.0.8154.6。
- Firefox 159.0。

双人用例覆盖：建房、加入、准备、倒计时、host 权威位置移动、guest 观察远端 host 移动、暂停/恢复、host 刷新后恢复原房间，以及错误房间码、元素已占和昵称纯文本显示。测试已删除全部临时诊断日志、事件采集和固定 `waitForTimeout`，键盘输入前调用 `host.bringToFront()`，等待基于 UI/Socket 状态。

独立复核确认上述 resync 序号与暂停时钟问题已关闭，未发现新的 confirmed/plausible 代码问题。

## 5. 非阻塞事项与下一步

- Vite chunk 大小提示留待后续代码拆分优化。
- 长暂停恢复后的输入连续性由单元测试覆盖；浏览器 pause smoke 未专门等待超过 500 ms，后续可增加确定性长暂停 E2E。
- `.superpowers/brainstorm/` 是本地原型生成物，已加入 `.prettierignore`，避免格式门禁改写历史 HTML。
- 阶段 5–9 尚未开始；后续从 canonical 计划的阶段 5 继续。
- 本阶段未提交、未推送。除非用户明确要求，不要自动提交。

## 6. 持续约束

- 服务端权威：客户端不得决定碰撞、危险、死亡、拾取或通关。
- 坐标是 `1/256 px` 固定点数，只在最终渲染时转像素。
- 远端玩家只插值，不预测；本地预测必须接受服务端校正。
- `connectionEpoch` 变化时重置 inputSeq、ack、预测和插值历史；`jumpPressId` 保持单调。同 epoch resync 不重置发送序号。
- 昵称等用户文本只能使用 `textContent`，不得使用 `innerHTML`。
- 房间 token 只放 sessionStorage，不写 URL、日志或持久化存储。
- 仅桌面浏览器，不做手机、触控、虚拟摇杆或横屏布局。
- Phaser 4 API 若不确定，使用 Phaser docs MCP 核验，不能套用 Phaser 3 API。
- 所有计划只放 `.claude/plans/`，不要创建第二份 canonical 计划。
