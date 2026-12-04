# 阶段 5 交接：真实三关双人 E2E（2026-12-02）

> **状态更新（2026-12-02 晚）**：本文定位的根因**已修复**，但「这一行修复后路线大概率直接通过」这一判断**不成立**——服务端实际有三处同源缺陷（不只 `startLevel()` 重置为 0），且三关 E2E 仍因**路线落点余量不足**抖动性失败，与服务端逻辑无关。后续请以 `.claude/docs/session-handoff-2026-12-02-input-sequence-fix.md` 为准，本文仅作根因分析存档。

本文记录 2026-12-02 会话在「任务 1：真实三关双人全流程 E2E」上的进展、**已定位的根因**、以及明日可直接开工的步骤。上下文受限，本文档是明天的唯一入口。

---

## 一、一句话结论

**E2E 失败不是测试驱动器的问题，而是服务端一个真实协议 bug：换关时服务端把玩家输入序号重置为 0，客户端却仍在递增，两者错位导致服务端把全部输入当作「乱序到达」缓冲起来、永不生效 —— 玩家在第二关按任何键都不动。**

这一行修复后，昨日已调通的关卡路线大概率直接通过。

---

## 二、从哪里开始（明日第一步）

按顺序执行，**不要跳步**：

### 步骤 1：修服务端输入序号重置（真正的 bug）

文件 `server/src/rooms/room.ts`，第 322–326 行（`startLevel()` 内）：

```ts
for (const member of this.orderedMembers) {
  member.sequence.reset(0);      // ← 这一行是 bug
  member.pendingInputs.clear();
  member.latestInput = null;
}
```

**问题**：`.claude/docs/protocol.md` 明确规定 `inputSeq` 在 `(roomId, playerId, connectionEpoch)` 内单调递增，而 `connectionEpoch` **只在重连时递增**。换关（`startLevel`）和双人确认重开（`startLevel(true)`）都走的这段代码。

- 服务端把追踪器重置到 0 → 期望下一条输入是 `inputSeq = 0`；
- 客户端 `client/src/input/sender.ts` 的 `inputSeq` 只在 `resetConnectionEpoch()` 里归零，而 `resetConnectionEpoch` 只在 **epoch 变化** 时调用（`client/src/app/runtime.ts:131`、`runtime.ts:171`、`runtime.ts:333`、`runtime.ts:342`、`runtime.ts:385`）。换关不改变 epoch，所以客户端计数器继续往上走；
- 结果：第一关结束时客户端已发到 `inputSeq ≈ 数百`，进入第二关服务端却等 0；
- 服务端 `InputSequenceTracker.accept()`（`shared/src/protocol/input-sequence.ts:47`）判定 `sequence > lastApplied + 1` → 记为 `buffered` 存入待处理表 → 后续序号全部同样被缓冲 → **输入永远不会被 apply**；超过 `INPUT_GAP_TIMEOUT_MS` 后升级为 `gap` 并抛 `INPUT_SEQUENCE_GAP`。

**修法（保持序号在 epoch 内单调递增，与协议文档一致）**：不要重置为 0，而是保持当前已应用序号、只清空待处理缓冲：

```ts
for (const member of this.orderedMembers) {
  member.sequence.reset(member.sequence.lastAppliedSequence);
  member.pendingInputs.clear();
  member.latestInput = null;
}
```

`InputSequenceTracker.reset(lastApplied)` 的语义就是「设 lastApplied 并清空 pending」，因此这一改既保留单调性，又丢掉上一关遗留的乱序输入。

**不要改的另一处**：`server/src/rooms/room.ts:490` 的 `member.sequence.reset(0)`（重连路径）是**正确**的 —— 重连时服务端 `connectionEpoch += 1`，客户端也会 `resetConnectionEpoch` 归零，两边一致，不要动。

**改完必须同步更新** `.claude/docs/protocol.md` 第 37 行：那句「清空确认并重置输入序号」现在只对**重连**成立，换关/重开不再重置序号。请改写为类似「清空确认与待处理输入；`inputSeq` 仅在 `connectionEpoch` 变化时归零」。

**可选加固**：在 `server/src/rooms/room.test.ts` 补一条回归测试 —— 模拟「第一关结束后发送一条 `inputSeq = 500` 的输入」，断言 `acceptInput` 不抛 `INPUT_SEQUENCE_GAP` 且 `world.snapshot.players[0].vx` 随 `axis` 变化。

### 步骤 2：清理临时调试代码（交付前必须）

| 文件 | 位置 | 内容 |
|---|---|---|
| `tests/e2e/full-run.spec.ts` | 第 27–39 行 | TEMP DEBUG websocket 帧捕获块（注册时机在 socket 建立后，从未生效，`ws-frames.jsonl` 为空文件，可整块删除） |
| `tests/e2e/fixtures/full-run-driver.ts` | 第 230–307 行 | TEMP DEBUG recorder（`REC_LOG` / `startRecorder` / `dumpRecorder`），并删掉 `driveRoute` 里第 315 行的 `await startRecorder(page)`、第 326 行的 `await dumpRecorder(page, context)`、第 332 行 `finally` 里的 `dumpRecorder` |

### 步骤 3：跑通 E2E

```bash
# 环境前提：3000 端口被 Windows 保留（netsh 确认动态端口排除区间覆盖 2946–3245），必须换端口
FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e
```

- `tests/playwright.config.ts` 已参数化端口（`FIF_SERVER_PORT` / `FIF_CLIENT_PORT`，默认 3000/5173），**保留这个改动**。
- 5273 上的 vite 启动时若报「Found another Vite process for this project (PID 15156)」，在 `tests/playwright.config.ts` 的 client webServer command 后加 `--bypass-lock`（vite 8.4.0 支持该 flag）。**不要 kill 任何已有进程**。
- 已有进程：服务端 `127.0.0.1:3500`（PID 37844）、5173 上一个陈旧 vite（PID 15156，代理指向已死的 3000）。两者都不要杀。

### 步骤 4：跑完整质量门禁

```bash
pnpm build && pnpm typecheck && pnpm lint && pnpm format:check
pnpm test
FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e
```

---

## 三、昨日已完成的成果（不要重做）

### 1. 三个新文件（未提交）

- `tests/e2e/full-run.spec.ts` —— 真实三关双人全流程用例。结构：两个独立 browser context → 建房/加入/双准备 → 逐关断言 `levelAttemptId` 新鲜且 `runId` 恒定 → 火（主机）先跑完路线并停在出口 → 冰（访客）再跑 → HUD 宝石断言 `宝石 N/N` → 双方 `phase === "level-cleared"` → 结算页断言「双人通关」「总用时 > 0」、`#result-player-stats li` 两条且各为 `宝石 12 · 死亡 0`、`#restart-button` 可见可用、三个 `levelAttemptId` 互不相同、两页 `pageErrors`/`failedRequests` 均为空。
- `tests/e2e/fixtures/full-run-routes.ts` —— 三关 × 两元素的路径数据（触发点 / 起飞窗口 / 落点区间）。**已用真实 shared 模拟离线验证 6/6 条路线全部通过**（含 0–5 tick 跳延迟扫描）。
- `tests/e2e/fixtures/full-run-driver.ts` —— 闭环键盘驱动器。只读 `window.game` 注册表里的 store / renderFrame，只发真实键盘事件，**不注入任何游戏状态**；所有等待都是位置 / 阶段条件，没有无条件 sleep。

### 2. 驱动器调参成果（已验证有效）

`full-run-driver.ts` 顶部注释记录了完整推理，关键结论：

- 跳跃起跳 x = 按键 x + 一次「页面检测 → CDP keydown → 60 Hz 输入采样 → 网络 → 60 Hz 服务端 tick」的延迟位移（220 px/s 下约 2–18 px）。
- **按早了会被起飞窗口吸收（7 tick 跳跃缓冲），按晚了会冲出窗口导致踩空** —— 这是最容易踩的坑。
- 因此 `JUMP_PRESS_LEAD_PX = 8`：在触发点前 8 px 就按 Space。最小起飞窗口余量是 7 px（forest → forest-step-4），最大余量 20 px（forest → forest-step-7），8 px 落在所有窗口内。
- 阈值检测用页面内 `requestAnimationFrame` 轮询（`page.waitForFunction` + `polling: "raf"`），不能用 CDP 往返式轮询 —— 后者几十毫秒的延迟就足以跑出窗口。

### 3. 已验证通过的关卡进度

失败日志 `C:\Users\ASUS\.claude\jobs\e490ab85\tmp\rec.jsonl` 逐段记录显示：**forest-01 的主机（火）与访客（冰）全部 16 + 12 段路线均已完成**，宝石收集与落地判定全部通过。失败发生在 **ice-cave-01 主机第一段**，正是上面那个输入序号 bug 发作的时刻（服务端 `ax` 恒为 96、`vx` 恒为 0，而页面预测 `rx` 短暂前进后被权威快照拉回 99.7 —— 输入被缓冲、从未生效的典型特征）。

---

## 四、其它未完成项（明日/后续，按优先级）

### 优先级 2：应用 Vite chunk 拆分（已测量，随时可落地）

方案已验证可行、产物已实测，只差写进正式配置：

- 临时文件 `client/vite.config.chunk.ts`（Agent 产出，**内容已验证正确**）。
- 做法：把该文件的 `build.rollupOptions.output.manualChunks` 段合并进 `client/vite.config.ts`，然后删除临时文件。
- 实测收益：index chunk 1562.58 kB / gzip 414.24 kB → **63.06 kB / gzip 20.01 kB（−96%）**；vendor 131.83 / 38.12；phaser 1366.97 / 356.87；CSS 8.51 kB 不变。
- 剩余的 >500 kB 提示来自 Phaser 自带预打包单文件，**不要**调高 `chunkSizeWarningLimit` 来掩盖。
- **应用时机**：必须等 E2E 跑完、无 vite dev server 在运行时再改 `client/vite.config.ts` —— 改配置文件会让 vite dev 重启。

### 优先级 3：原创几何资产、动画、粒子、本地合成音效、轻震屏

灰盒试玩通过后加入，属纯客户端表现层：

- 只动 `client/`，不碰服务端权威逻辑。
- 保持文字对比度 ≥ 4.5:1、尊重 `prefers-reduced-motion`、仅桌面（不做移动端 / 触控）。
- 参考项目内技能：`.claude/skills/game-feel/SKILL.md`（trauma 震屏、hit-stop、缓动 tween）、`.claude/skills/phaser-core/SKILL.md`（Phaser 4 API，注意与 Phaser 3 不兼容）。

### 优先级 4：换关后 `runId` / `levelAttemptId` 与统计的额外断言

昨日 E2E 已断言 `runId` 恒定、`levelAttemptId` 每关新鲜。结算页的总用时/总死亡断言已在 spec 内。剩余可选加强：断言 `game:full-state` 的 `reason` 依次为 `level-start`，以及断线重连不打断当前关。

---

## 五、当前仓库状态（未提交，勿误提交）

已修改：

- `shared/src/levels/data.ts` —— **两处真实关卡可达性 bug 修复，务必保留，不要回滚**：
  - `forest-step-3` 宽度 160 → 200（缺口 128 → 88 px）
  - `ice-step-7` 宽度 160 → 168（缺口 96 → 88 px）
  - 依据：实测跳跃 apex 93.125 px、水平 reach 132.046875 px、滞空 35 tick，关键路径极限按 reach × 70% ≈ 92.43 px 计算。
  - ⚠️ 改完需确认 `shared/src/levels` 的 hash 断言是否需要同步更新（昨日未跑 shared 单测）。
- `tests/playwright.config.ts` —— 端口参数化（保留）。

未跟踪新文件：

- `tests/e2e/full-run.spec.ts`
- `tests/e2e/fixtures/full-run-driver.ts`
- `tests/e2e/fixtures/full-run-routes.ts`
- `client/vite.config.chunk.ts`（应用后删除）

**保持原状、不要恢复/暂存/提交**：仓库根目录既有的文档迁移删除（`AGENTS.md`、`docs/technical-stack.md`、`docs/参考.md`、`skills/**` 等一批 `D` 状态条目）—— 那是早前的目录迁移产物，与本次任务无关。

**未获用户指示前不要 git commit / push。**

---

## 六、昨日的中断原因

子代理连续被上游 API 配额（HTTP 429）中断两次，最终一次在写入前耗尽上下文。本文档因此把「已定位的根因 + 精确改动点」固化下来，避免明早重新走一遍调试。

## 七、给明天的检查清单

- [ ] `server/src/rooms/room.ts:323` 输入序号重置已修正
- [ ] `shared/src/rooms/room.test.ts`（或 `room.test.ts`）补了换关后输入不丢的回归测试
- [ ] `.claude/docs/protocol.md` 序号作用域描述已与实现一致
- [ ] 两处 TEMP DEBUG 代码已删除
- [ ] `shared/src/levels/data.ts` 的 hash 断言 / shared 单测通过
- [ ] `FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e` 两个浏览器全绿
- [ ] `pnpm build / typecheck / lint / format:check / test` 全绿
- [ ] （若排期允许）`client/vite.config.chunk.ts` 已并入 `client/vite.config.ts` 并删除临时文件
- [ ] 根目录既有文档迁移删除仍保持原状
