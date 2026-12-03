# 阶段 5 交接：三关 E2E 路线标定（2026-12-03）

接续 `.claude/docs/session-handoff-2026-12-02-input-sequence-fix.md`。上一份文档定位的服务端输入序号 bug **已修复，不要重做**。本文记录本轮在路线标定上的实测结论、已落地的改动，以及**最后一个未解的结构性问题**。

---

## 零、新会话怎么开场

**要做的**：修 `runJump` 的失败恢复（见第四节），让三关 E2E 稳定通过。

**先读**：本文**第四节**（最后一个未解问题）。其余章节记录已完成的成果，不必重做。

**上手命令**：

```bash
pnpm install
pnpm test                                   # 289 项单测应全绿
FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e
```

**核心工具**（本轮新建，全部已验证可用）：

| 文件 | 用途 | 速度 |
|---|---|---|
| `tests/verify-routes.test.ts` | **离线路线验证器**，严格断言，7 项 | ~0.5 秒 |
| `tests/route-sim.ts` | 浏览器控制环的离线复刻（真实 world + 真实 prediction + 真实 sender + 延迟传输） | — |
| `tests/e2e/fixtures/route-policy.ts` | 浏览器与离线**共用**的路线策略 | — |
| `tests/hop-geometry.ts` | 跳跃几何分析（可达落点、余量） | — |

**改路线用 `verify-routes.test.ts` 迭代，不要跑 2 分钟的 E2E。**

---

## 一、一句话结论

**离线验证器已完全可用且 7/7 全绿；浏览器 E2E 从「第一跳就失败」推进到「三关全部跳跃落点正确」，仅剩最后一个问题：跳跃失败后角色掉到平台下方，闭环重试无法从这种状态恢复。**

---

## 二、本轮最重要的发现（根因，实测数据）

### 2.1 跳跃高度余量不足是「落点余量太小」的真正物理原因

原跳跃速度 560 px/s 对应顶点高度 **93.1 px**，而三关最紧的跳跃上升量是 **88 px**——只差 5 px。身体越过平台顶面后只有 2–3 tick 可以水平移动，落点被锁死在平台边缘 ~11 px 处。这不是路线数据能修的，是物理参数问题。

实测各候选（`jumpSpeed / riseGravity` → 最差落点余量）：

| 跳跃速度 / 上升重力 | forest | ice | fire | 结论 |
|---|---|---|---|---|
| 560 / 1600（原值） | 11.0 | 29.4 | 11.0 | 不足 |
| 580 / 1600 | 25.7 | 40.4 | 25.7 | 仍不足 |
| 600 / 1600 | 40.4 | 51.4 | 40.4 | 边缘 |
| **620 / 1600（采用）** | **51.4** | **58.7** | **51.4** | 全部 ≥30，且不改任何关卡几何 |
| 640 / 1400 | 80.7 | 68.3 | 68.3 | 冗余过大，手感变化大 |

**已采用 620 px/s**（顶点 114.7 px，余量 26.7 px）。**未改动任何平台坐标或宝石位置**——`forest-step-3` 宽度 200、`ice-step-7` 宽度 168 两处既定修复原样保留。

> 曾尝试的方案与为何否决：加宽平台左边缘（会变成上升途中的侧墙，无效）；下移平台（会连锁改变下一跳的起跳几何，改动面大）；只改水平速度（地面→第一级台阶的跳跃受上升量限制，水平速度救不了）。

### 2.2 浏览器延迟实测（两个独立偏移）

用临时诊断 spec 实测（已删除）：

| 量 | 实测值 |
|---|---|
| 阈值检测到松手的滑行（权威 x） | **25.7 – 29.3 px**，三次测量稳定 |
| 按键到服务端起跳 | 约 1 tick + 往返 |

**关键教训**：我曾把这个滑行量当成固定常数往路线数据里烘（-42 px、-29 px、逐平台 inset），**每次都被浏览器打脸**——因为它是抖动的，而且路线数据里还有别的量在动。这条路走不通，已回退。

### 2.3 「松手钉住落点」成立，但起跳点必须固定

`stepCharacter` 每 tick 直接由输入设定水平速度，**无惯性无摩擦**，所以空中松开方向键会让角色立刻停止水平移动、垂直落下——落点由松手位置决定。这一点已在离线模型和浏览器双重验证。

但**起跳点**同样关键：起跳 x 由上一段 walk 的滑行量决定，抖动 ±10 px。像 `ice-step-6→7` 这种可起跳窗口只有 [1691..1748]（57 px 宽）的跳跃，起跳点一抖就飞出窗口。**这是本轮最后一个问题的直接成因。**

---

## 三、已落地的改动（全部已验证）

### 3.1 跳跃物理参数

`shared/src/tuning/character.ts`：`CHARACTER_JUMP_SPEED_PER_TICK` 560 → **620 px/s**，附完整理由注释。
`shared/src/simulation/character.test.ts`：固定值断言 2389 → 2645。

### 3.2 离线验证体系（新建）

- **`tests/route-sim.ts`** — 浏览器控制环的忠实复刻：真实 `AuthoritativeWorld` + 真实 `PredictionController` + 真实 `createInputSender` + 可配置延迟传输（`TRANSPORT_ENVELOPE` 5 档，1–3 tick）。同时提供同步与异步两套 `waitFor*`。
  - 修过一个关键 bug：采样器原先读**上一帧**的按键状态，导致「按下沿有、held 为 false」，跳跃被 jump-cut 减半（只升 22 px 而非 93 px）。真实 `ActionSampler` 在 keydown 里同步更新 held，已对齐。
- **`tests/hop-geometry.ts`** — `simulateHop` / `reachableLandings`（从飞行弧精确导出全部可达落点，比 (takeoff, release) 全扫描快两个数量级）/ `landingMargin`。
- **`tests/route-solver.ts`** — 整条路线求值器 `evaluateRoute`，**采样每个 tick** 记录宝石最深重叠，断言最差落点余量、最差宝石余量、出口 hold。
- **`tests/e2e/fixtures/route-policy.ts`** — 浏览器与离线**共用**的策略：`walkTo` / `runJump`（闭环）/ `runDrop` / `standOnExit` / `expectOnLandingZone`。

### 3.3 路线数据

`tests/e2e/fixtures/full-run-routes.ts` 全部重写为 `RouteSegment` 结构（`trigger` + `releaseX` + `landing` + `gemId`），三关 × 两元素共 6 条路线，每条都经过离线整条验证。

### 3.4 `runJump` 改为闭环（本轮核心改动）

不再依赖固定的「松手阈值」猜落点，而是：

1. **每次尝试都先走到固定的 line-up 点**（trigger 前 60 px），保证起跳 x 与上一段无关；
2. 按住方向键跑到 trigger，按跳，等真正离地；
3. 到 `aim + releaseOffset` 松开方向键，等权威落地；
4. **落到目标平台 → 成功**；
5. **落到正确高度但位置偏了** → 按实测误差修正 `releaseOffset` 重试；
6. **落到目标高度以下（掉到平台下方地面）** → 修正起跳点重试。

`aim` 取平台中心，但**受 `releaseX` 钳制**——有些跳跃飞行弧够不到中心，瞄准够不到的点永远不收敛。

`standOnExit` 也修了两个真 bug：修正公式方向写反（越修越远，2381→2420→…→2581 掉下平台），以及角色已在出口右侧时仍往右走。

---

## 四、最后一个未解问题（下一步要做的）

### 4.1 症状

三关的**所有跳跃落点都已正确**（host/fire 的 forest-01 完整通过，deaths=0）。剩余失败集中在一种情形：

```
host/fire forest-01 segment 4 (jump): could not land on forest-step-2 after 5 attempts
  (resting (817.5,626.0), zone [736..896] top 480, need y 450.0)
```

注意 `restY = 626` 而 `need y = 450`：角色落在了**平台下方的地面**上，x 甚至就在平台正下方。

### 4.2 根因

跳跃失败后角色掉到平台下方地面（例如从 step-1 下方 x=546, y=626 起跳）。从地面往平台方向跳，**上升量不够翻越平台边缘**，于是 5 次重试全部失败——每次都在平台下面原地打转，`triggerOffset` 的修正完全无效，因为失败原因不是起跳太早或太晚，而是**站错了层**。

日志证据（同一段连续 5 次尝试）：

```
takeoff attempt 0: x=546.0 y=626.0    ← 在地面
attempt 0: landed=false restX=824.8 restY=626.0
takeoff attempt 1: x=524.0 y=626.0
attempt 1: landed=false restX=817.5 restY=626.0
... 五次全部 restY=626
```

### 4.3 为什么离线验证器没发现

离线验证器里闭环**第一次就成功**（落点余量 50–90 px），从不进入「掉下平台」分支。也就是说：**离线模型比浏览器更准**，而浏览器偶尔的失败会把角色丢到一个离线模型从未产生过的状态。这是模型与现实的边界，不是模型的错误。

### 4.4 建议方案（按优先级）

1. **失败即重来整段（推荐）**。跳跃失败且角色落到平台下方时，不要在原地重试。改为：先走到本关起点（或最近的安全平台），再完整重跑这一段。`RouteWorld` 需要新增一个「回到安全位置」的原语。
2. **用检查点复位**。三关都配置了 checkpoint（`forest-fire-checkpoint` 等），死亡/失误后从 checkpoint 恢复比重走更快。但需要确认 checkpoint 的激活条件。
3. **把失败判定提前**。在按下跳跃之前就检查「当前是否站在预期的起跳平台上」（比较 `authoritativeY` 与 `segment.landing` 反推的源平台高度），不满足就先回退，避免无效的 5 次重试。

**不建议**继续调路线数据的常数——2.2 节已经证明这条路反复失败。

---

## 五、质量门禁现状

```
pnpm typecheck    ✅ 通过
pnpm lint         ✅ 通过
pnpm format:check ✅ 通过
pnpm test         ✅ 289 项全绿（36 个文件）
tests/verify-routes.test.ts  ✅ 7/7 全绿，~0.5 秒
pnpm test:e2e     ❌ 未通过，见第四节
```

端口仍需绕开 Windows 保留区间：

```bash
FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e
```

---

## 六、仓库状态

### 6.1 本轮修改的文件

```
M shared/src/tuning/character.ts              跳跃速度 560 → 620
M shared/src/simulation/character.test.ts     固定值断言同步
M tests/verify-routes.test.ts                 重写：严格断言（原为诊断报告）
M tests/e2e/fixtures/full-run-routes.ts       重写：新 RouteSegment 结构
M tests/e2e/fixtures/full-run-driver.ts       重写：绑定共用策略
?? tests/route-sim.ts                         新增：离线复刻
?? tests/route-solver.ts                      新增：整条路线求值器
?? tests/hop-geometry.ts                      新增：跳跃几何
?? tests/e2e/fixtures/route-policy.ts         新增：浏览器/离线共用策略
```

### 6.2 保持原状、不要提交

仓库根目录的既有文档迁移删除（`AGENTS.md`、`docs/`、`skills/**` 等一批 `D` 状态条目）与本次任务无关：**不恢复、不暂存、不提交**。

`client/vite.config.chunk.ts` 仍未应用。**应用时机：E2E 稳定之后**（改配置会重启 vite dev server）。

**未获用户指示前不要 `git commit` / `git push`。**

### 6.3 必须保留的既有成果（不要回滚）

- `shared/src/levels/data.ts`：`forest-step-3` 宽度 160→200、`ice-step-7` 宽度 160→168
- `tests/playwright.config.ts`：`FIF_SERVER_PORT` / `FIF_CLIENT_PORT` 端口参数化与 `--bypass-lock`

---

## 七、给下一位的检查清单

- [ ] 修 `runJump` 的失败恢复：落到平台下方时回到安全位置再重跑，而不是原地重试 5 次（见 4.4）
- [ ] `FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e` 连续 ≥3 次全绿（chromium + firefox）
- [ ] E2E 稳定后应用 `client/vite.config.chunk.ts` 的 chunk 拆分
- [ ] 更新 `.claude/plans/forest-ice-fire-implementation.md` 的 phase-5 阻塞描述（仍写着「阻塞于服务端输入序号 bug」，已过时）
- [ ] 根目录既有文档迁移删除保持原状

---

## 八、给下一位的方法论提醒（本轮踩坑总结）

1. **不要往路线数据里烘固定延迟常数。** 实测滑行 25–29 px 且抖动，任何常数都会在某一跳失效。要么闭环反馈，要么不依赖。
2. **不要在浏览器里逐点试错。** 每轮 E2E 2 分钟且不可复现。先用 `verify-routes.test.ts`（0.5 秒）跑到绿，再验证浏览器。
3. **离线模型与浏览器不一致时，先怀疑模型。** 本轮发现的两个离线模型 bug（采样器按键状态滞后、起跳窗口漏算 coyote 区间）都曾让模型报出浏览器不会发生的失败。
4. **落点余量必须 ≥30 px、宝石余量 ≥10 px。** 宝石拾取窗口只有 22 px 宽，平台落点离边缘太近时一次网络抖动就失败。
5. **整体求解，不要逐点贪心。** 改一个 walk 目标会连锁改变后续所有起跳点与落点（见上一份文档 4.5 节）。任何单点改动都要用**整条路线**验证。
