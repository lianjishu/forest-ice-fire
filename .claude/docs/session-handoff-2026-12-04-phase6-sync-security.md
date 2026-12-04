# 阶段 6 交接：同步、安全与稳定性加固（2026-12-04）

接续 `.claude/docs/session-handoff-2026-12-04-phase5-complete.md`。本文记录阶段 6 的同步加固、安全边界、确定性弱网测试与验收结果。

---

## 零、新会话怎么开场

**当前状态**：阶段 6 实施完成，单元/集成测试全绿。真实 E2E 结果见第七节。

**当前分支**：`worktree-phase6-sync-security`（从 `dev` 合并而来；见 5.3 的基线事故）。仓库只用 `dev` + `main`。

**上手命令**：

```bash
pnpm install
pnpm -F @forest-ice-fire/shared build     # 新 worktree 必须先构建 shared
pnpm test                                 # 358 项应全绿
FIF_SERVER_PORT=3750 FIF_CLIENT_PORT=5550 pnpm test:e2e
```

**端口必须绕开 Windows 保留区间**：3000/5173 会报 `EACCES`。

---

## 一、一句话结论

**阶段 6 完成。** 修复了一个会永久卡死客户端的同步 bug（旧 epoch 快照回退 epoch → 所有输入被判 `STALE_EPOCH`），补齐了 Origin 白名单、代理 IP、控制面限流、结构化脱敏日志，并用确定性弱网/重放/恶意载荷测试覆盖了阶段 6 的退出标准。

---

## 二、客户端同步加固（`client/src/app/runtime.ts`）

### 2.1 旧 epoch 快照导致永久卡死（本轮最重要）

**根因**：`applySnapshot` 用 `local.connectionEpoch !== epoch` 判断，遇到**旧** epoch 的快照会把本地 `epoch` **回退**。此后客户端发出的每个 `player:input` 都带旧 epoch，服务端一律返回 `STALE_EPOCH`，输入永久失效。

**修法**：epoch 只在**变大**时更新；`local.connectionEpoch < epoch` 的快照直接丢弃。

**验证**：临时把 `>` 改回 `!==`，新增测试立刻失败；恢复后通过。

### 2.2 重复/乱序快照回退预测

**修法**：`isStaleSnapshot()` —— 同一 `runId + levelAttemptId` 内 `serverTick` 不递增即忽略。否则 `acknowledge` 会把已确认序号与预测历史回退。

### 2.3 迟到的旧 full-state 覆盖新状态

**修法**：同 attempt 但 epoch 更小或 tick 更小的 `game:full-state` 直接返回，不覆盖。

### 2.4 resync 响应丢失后永久不再重试

**根因**：`waitingForFullState` 只在收到 full-state 时清除；若该响应丢失，客户端此后永不重发 resync。

**修法**：收到连续快照即解除等待（数据链路已恢复）；另加 2 秒超时，超时后允许重发。缺口期间保持等待，避免每个快照都重发（放大风险）。

**测试**：`client/src/app/runtime.test.ts` 新增 3 项，均已验证「回退修复则测试失败」。

---

## 三、服务端边界加固

| 能力 | 文件 | 说明 |
| --- | --- | --- |
| Origin allowlist | `server/src/app.ts` | Engine.IO `allowRequest`：`cors.origin` 不保护纯 WebSocket 握手，必须显式校验 `Origin`。白名单为空时保持宽松默认。 |
| 代理 IP | `server/src/net/client-ip.ts` | `TRUST_PROXY=1` 时取 `x-forwarded-for` 首段（≤64 字符，异常回退）。否则 Nginx 后所有客户端共用一个限流桶。 |
| 控制面限流 | `server/src/net/handler.ts` | `sync:ping` / `resync` / `pause` / `restart` / `select-element` / `ready` / `leave` 共用每 IP 桶（30 容量，1/s 补充）。`resync` 触发全量广播，必须防放大。 |
| 结构化日志 | `server/src/net/logging.ts` | `{roomId, runId, playerId, eventSeq, event, ip, reason}`，运行时字段白名单，**永不**记录 `reconnectToken` 与完整载荷。 |

**生产限流默认值未改动**：E2E 逃生开关 `roomRateLimitScale`（`FIF_E2E=1`）保留。

---

## 四、测试覆盖

### 4.1 确定性弱网（`tests/network/`）

真实 `Room` 在模拟时间上驱动，seeded 通道丢 3%、重复、0–80 ms 抖动重排：

- `harness.ts`：`LossyInputChannel` + `NetworkInvariants`（逐 tick 校验）。
- `lossy-input.test.ts`：3 个 seed × 无穿墙/每次危险接触恰好一次死亡/不误判通关；宝石门控关卡不能通关。
- `reconnect.test.ts`：1 秒断线 → 3 秒内收到 `reason: "reconnect"` 的 full-state → `match:resumed` 恰好一次 → epoch 0 输入被拒、epoch 1 被接受。

**非空跑保证**：测试先断言通道确实丢/重/抖动过、确实发生过危险接触与死亡。

### 4.2 安全（`tests/security/`）

原型污染、类型滥用（29 种）、超大/5000 深层嵌套、重复帧重放、旧 epoch 重放、伪造位置/死亡/通关、跨房归属、300 帧模糊循环。服务端进程存活（`/healthz` 200）。

---

## 五、仓库状态与事故记录

### 5.1 提交

| 提交 | 内容 |
| --- | --- |
| `1535566` | 服务端/客户端边界加固 |
| `5bb2a71` | 安全测试 |
| `3987870` | 合并 `dev`（修正基线） |

### 5.2 质量门禁

```
pnpm typecheck    ✅
pnpm lint         ✅
pnpm format:check ✅
pnpm test         ✅ 358 项（49 文件）
pnpm test:e2e     ⚠️ 11 通过 / 1 失败（见 5.3）
```

**E2E 明细**（`FIF_SERVER_PORT=3750 FIF_CLIENT_PORT=5550`）：

- `smoke` / `multiplayer` / `desktop-ui` 共 10 项，chromium + firefox **全绿**（51.3s），含双人建房/加入/移动/暂停/重连。
- `full-run` 唯一失败：chromium 与 firefox 分别报 `level-cleared` 超时与 `guest/ice forest-01 segment 10 走位滑落 (resting 1398.4,626.0)`，失败点不同 —— 即阶段 5 已确认并**明确推迟到阶段 7** 的路线余量抖动，与阶段 6 的同步/安全改动无关（本轮只改了旧快照/epoch 处理，不影响走位）。
- Origin allowlist 已在真实 E2E 服务上验证：E2E 客户端端口（5550）握手 `101`，外来源 `400`。

### 5.3 基线事故（务必记住）

**worktree 最初从 `main`（`7cbf669`）创建，缺整个阶段 5（915 行）**。表现：subagent 重写 `handler.ts` 时「丢失」`roomRateLimitScale`——其实基线里根本没有。发现后已 `git merge dev` 修正，冲突仅 `handler.ts` 三处（全部取「保留新增」），并补上 E2E 的 `CORS_ORIGINS`。

**教训**：`EnterWorktree` 默认从 `origin/<default>`（这里是 `main`）拉取。在 `dev` 上工作必须显式基于 `dev`，或创建后立即 `git merge dev` 并核对阶段 5 文件存在（`client/src/view/dynamic-state.ts` 等）。

---

## 六、给下一位的检查清单

- [ ] 阶段 7：覆盖率 ≥90%、真实 CDP 丢包、100 房间/200 玩家压测
- [ ] 阶段 7 顺带修 `full-run.spec.ts` 走位余量（`jump(860, ...)` → 845 左右）
- [ ] 阶段 8：CI/CD 与部署（Nginx 必须设 `TRUST_PROXY=1` 并正确转发 `X-Forwarded-For` 与 `Origin`）
- [ ] 清理残留分支 `worktree-agent-a8688ce848f84e44f`（需用户确认）

---

## 七、方法论提醒（本轮新增）

1. **epoch/序号类状态只能单调前进。** 任何「用收到的值覆盖本地 epoch」的写法都要先问：如果收到的是旧值会怎样？
2. **subagent 的报告不可全信。** 本轮 subagent 声称「删除了逃生开关」实为基线错误；必须自己看 diff、跑门禁。
3. **worktree 的 base 分支要当场核对。** 缺失整阶段代码时，先 `git log` 确认 base，再动手。
4. **Origin 白名单会改变 E2E 端口契约。** 新增 allowlist 后，Playwright 必须把本次客户端端口写进 `CORS_ORIGINS`，否则 `.env` 的固定端口会拒绝其它端口。
5. **「进程存活」和「socket 保持连接」是两回事。** 超过 `MAX_SCHEMA_ERRORS` 的客户端**应当**被断开；模糊测试应断言进程健康，而非滥用连接仍在线。
