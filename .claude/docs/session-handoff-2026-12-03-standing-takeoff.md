# 阶段 5 交接：站立起跳路线标定（2026-12-03 第二轮）

接续 `.claude/docs/session-handoff-2026-12-03-route-calibration.md`。上一份文档的离线验证体系、闭环落点、跳跃速度结论**都已保留并沿用**，本文记录本轮如何把浏览器 E2E 从「第一跳就失败」推进到**三关全通**。

---

## 零、新会话怎么开场

**当前状态**：三关两玩家全流程在 chromium 上**通过**（`1 passed (3.8m)`）。用户要求先暂停、自己上手实机体验，之后再做 E2E 稳定性收尾（连续多跑、firefox）。

**要做的**（获用户指示后）：见第七节检查清单，核心是**连续 ≥3 次全绿（chromium + firefox）**。

**上手命令**：

```bash
pnpm install
pnpm test                                          # 289 项单测应全绿
pnpm exec vitest run tests/verify-routes.test.ts   # 离线验证器 7/7，~0.6 秒
FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e
```

---

## 一、一句话结论

**三关两玩家全流程在真实浏览器里通过**：forest-01 → ice-cave-01 → fire-01 → 结算界面，deaths=0，宝石全收，出口保持。根因是「助跑起跳的起跳点受输入延迟影响」，改成**站立起跳**后消除。

---

## 二、本轮最重要的发现：起跳点受输入延迟影响是「掉到平台下方」的真因

### 2.1 上一份文档的「失败恢复」问题，根因其实是起跳方式

上一份交接把最后的问题描述为「跳跃失败后掉到平台下方，原地重试 5 次无法恢复」。本轮实测发现：**真正的失败不是恢复逻辑缺失，而是起跳本身就不稳。**

原方案是「助跑起跳」：角色在源平台上向右跑，预测位置越过 `trigger` 时按跳。但 `trigger` 距平台边缘往往只有 15–16 px（约 4 帧），而从测试进程发出按键到服务端应用要 2–5 帧。于是角色常在跳跃生效前就跑出边缘、直接坠落（日志里 `restY=626` 正是地面高度）。之后 5 次重试都从地面起跳，自然永远上不去。

**这也解释了为什么上一份文档里的 `takeoff x` 日志不可信**：那些日志用的是 `waitForPredictedX` 缓存的旧视图，不是角色真实位置。

### 2.2 修法：站立起跳

`runJump` 改成：

1. 走到固定起跳点并**停稳**（`standAt`，闭环于权威 x）；
2. **跳跃键和方向键背靠背按下**，中间不 await 任何东西 —— 两个 keydown 落在同一 60 Hz 采样里，服务端同一 tick 应用，角色在精确的起跳 x 离地；
3. 空中按阈值松手钉住落点，闭环修正。

这样起跳点**完全不受按键延迟影响**：角色已经站稳，按键在飞的时候它不会移动。

### 2.3 跳跃速度 620 → 700 px/s

站立起跳下，620 px/s 在几处最紧的跳跃上余量只有 14–19 px。实测各候选（起跳点距源平台边缘 14 px）：

| 速度 | 最差落点余量 |
|---|---|
| 620 | 14.9（ice step4→5） |
| 660 | 3.9 |
| **700** | **17.4 → 移平台后全部 ≥30** |
| 740 | 9.9（另一处反而变差） |

### 2.4 两处平台几何微调（本轮唯一改动的关卡数据）

站立起跳时 `forest-step-6→7`、`ice-step-7→8` 两跳余量不足 30 px，原因是目标平台**左缘**离落点太近。把目标平台左移 16 px：

- `forest-step-7`：x 2112 → **2096**（宽度不变 160）
- `ice-step-8`：x 2048 → **2032**（宽度不变 192）

改完后**全部 44 个跳跃落点余量 ≥30 px，宝石余量 12 px**（阈值 10）。

### 2.5 `standAt` 的三个关键约束（本轮反复踩坑后定型）

`standAt` 是「走到起跳点并停稳」的原语，它的正确性直接决定三关能否通过。三条不可省：

1. **闭环于权威 x**：松手后角色会滑行（实测右移 ~7 px、左移 ~11 px，且随帧时序抖动），开环走位会停在不确定的位置。
2. **每次走位后校验 y**：走位若滑出平台边缘，角色会掉到平台下方地面（`y=626`），之后所有跳跃都从错误层起跳。
3. **整个身体留在平台内**（`minX+4 .. maxX-BODY_WIDTH-4`）：只保证「有重叠」不够 —— 靠近左缘时向左滑行会把身体带出边缘。这是第二关最初失败的直接原因。

另外，闭环**不能追求精确到 4 px**：服务端每 tick 移动 3.67 px，松手落点按 tick 量化，浏览器里 release→落点的映射有 ±20 px 抖动。目标是「落在起跳窗口内」（窗口有几十像素宽），容差 8 px。

---

## 三、已落地的改动（全部已验证）

| 文件 | 改动 |
|---|---|
| `shared/src/tuning/character.ts` | 跳跃速度 700 px/s，附完整理由注释 |
| `shared/src/levels/data.ts` | `forest-step-7` / `ice-step-8` 左移 16 px |
| `shared/src/simulation/character.test.ts` | 固定值断言 2645 → 2987 |
| `shared/src/simulation/jump-metrics.test.ts` | 「更强速度」基准从 640 改为 800（默认已 700） |
| `tests/e2e/fixtures/route-policy.ts` | `runJump` 改站立起跳；新增 `standAt`（双向逼近、平台内约束）；`walkTo` 方向按实际位置决定；`landingAim` 不再钳到不可达点；新增 `waitForSynced` |
| `tests/e2e/fixtures/full-run-routes.ts` | 全部 44 个跳跃的 `trigger`/`releaseX` 按站立起跳重新求解 |
| `tests/e2e/fixtures/full-run-driver.ts` | 实现 `predictedX` / `refresh` / `waitForSynced`；起跳平台注入 |
| `tests/route-sim.ts` | 实现 `refresh` / `waitForSynced` |

`tests/verify-routes.test.ts` 的 7 项严格断言全部通过，覆盖 5 档传输时序。

---

## 四、为什么上一份文档的「失败恢复」不再是问题

站立起跳后，起跳点稳定在起跳窗口中央，落点余量 ≥30 px，**离线验证器和浏览器都是第一次尝试就成功**，不再进入「掉到平台下方」的分支。原来的恢复分支（死亡 → 等待重生 → 重试）仍然保留作为兜底，但正常路线不会触发。

---

## 五、质量门禁现状

```
pnpm typecheck    ✅ 通过（shared / server / client）
pnpm lint         ✅ 通过（全仓库）
pnpm format:check ✅ 通过（全仓库）
pnpm test         ✅ 289 项全绿（36 个文件）
tests/verify-routes.test.ts  ✅ 7/7 全绿，~0.6 秒
pnpm test:e2e     ✅ 三关全通（chromium，3.8 分钟，单次）
```

端口仍需绕开 Windows 保留区间：

```bash
FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e
```

---

## 六、仓库状态

### 6.1 本轮修改的文件

见第三节表格。

### 6.2 保持原状、不要提交

仓库根目录的既有文档迁移删除（`AGENTS.md`、`docs/`、`skills/**` 等一批 `D` 状态条目）与本次任务无关：**不恢复、不暂存、不提交**。

`client/vite.config.chunk.ts` 仍未应用。**应用时机：E2E 连续多次全绿之后**（改配置会重启 vite dev server）。

**未获用户指示前不要 `git commit` / `git push`。**

### 6.3 必须保留的既有成果（不要回滚）

- `shared/src/levels/data.ts`：`forest-step-3` 宽度 160→200、`ice-step-7` 宽度 160→168
- `shared/src/levels/data.ts`：本轮新增的 `forest-step-7` x=2096、`ice-step-8` x=2032
- `tests/playwright.config.ts`：`FIF_SERVER_PORT` / `FIF_CLIENT_PORT` 端口参数化与 `--bypass-lock`

---

## 七、给下一位的检查清单

- [ ] `FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e` **连续 ≥3 次全绿**（chromium + firefox）
- [ ] E2E 稳定后应用 `client/vite.config.chunk.ts` 的 chunk 拆分
- [ ] 更新 `.claude/plans/forest-ice-fire-implementation.md` 的 phase-5 阻塞描述（已可标记完成）
- [ ] 根目录既有文档迁移删除保持原状
- [ ] 按 `docs/commit-conventions.md` 提交，变更说明里附两浏览器冒烟测试结果

---

## 八、方法论提醒（本轮新增）

1. **位置阈值必须用实时视图。** 浏览器驱动的 `waitFor*` 会缓存视图；日志和断言若不先 `refresh` 就会读到上一段的位置，本轮上一份文档的误判正源于此。
2. **站立起跳消除了起跳点对输入延迟的依赖。** 只要角色在按下跳跃前已经停稳，按键在飞的时候它不会移动 —— 这是把「偶发掉下平台」变成「可复现」的关键。
3. **闭环要容忍量化误差。** 服务端每 tick 移动 3.67 px，松手落点按 tick 量化；要求闭环收敛到 4 px 以内会来回震荡。目标是「落在窗口内」。
4. **优先用离线验证器迭代**（0.6 秒），浏览器 E2E 每轮 1.5–4 分钟且受 HMR 干扰 —— 运行 E2E 期间**不要改源码**，否则会触发 vite 热重载、页面上下文销毁，产生「Execution context was destroyed」的假失败。
5. **走位必须整身留在平台内。** 「有重叠即支撑」在物理上成立，但松手后的滑行会让贴边的身体滑出边缘；给走位留出 ≥ 滑行量的边界余量。
