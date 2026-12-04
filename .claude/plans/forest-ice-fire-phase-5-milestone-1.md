# 阶段 5 第一里程碑：权威玩法闭环

## Context

阶段 1–4 已完成，阶段 5 已有危险、宝石、检查点、死亡复活、出口和部分重开逻辑，但完整流程仍不可靠：

- `server/src/rooms/room.ts` 的 `levelIndex` 过关后未递增，可能重复进入森林关。
- `server/src/game/world.ts` 的出口只检查双方站立时间，没有检查双方是否收齐本人宝石；现有测试还固化了错误行为。
- 客户端缺少 `level-cleared` 状态，换关过渡期可能继续发送输入或显示错误 HUD。

目标：先闭合“宝石门禁 → 三关推进 → 最终结算 → 客户端换关处理”。实现工作采用 background subagent 分派，主线程只负责整合、审查差异和运行质量门禁，避免长程实现占满上下文。

工作区中根目录 `AGENTS.md`、`docs/`、`skills/` 删除和 `.claude/` 未跟踪内容属于既有文档迁移；不恢复、不暂存、不提交这些路径。

## 子任务分派

### 子任务 A：出口宝石门禁（共享层 + 服务端世界）

文件所有权：

- `shared/src/levels/`
- `shared/src/index.ts`
- `server/src/game/world.ts`
- `server/src/game/world.test.ts`

工作：

1. TDD 新增失败用例：任一方本人宝石未收齐时，双方站在出口超过 60 tick 仍保持 `playing`。
2. 覆盖火收齐、冰未收齐不能通关；冰补收后重新连续站立 60 tick 才通关。
3. 覆盖离开出口、死亡、暂停时出口计时清零或冻结。
4. 修改现有出口测试，先收集双方本人宝石，避免继续接受“未收宝石也能通关”。
5. 在 `shared/src/levels/` 增加纯函数 `hasAllElementGems(level, element, collectedGemIds)`，并从 `shared/src/index.ts` 导出。
6. 在 `AuthoritativeWorld.updateExitHolds()` 中把出口资格改为：存活、位于本人出口、本人宝石全部收集。`exit-armed` 仍只表示站在出口，避免无必要协议变更。

验收：

```text
pnpm exec vitest run server/src/game/world.test.ts shared/src/levels/levels.test.ts
```

### 子任务 B：三关推进与累计统计（服务端房间 + 集成测试）

文件所有权：

- `server/src/rooms/room.ts`
- `server/src/rooms/room.test.ts`
- `tests/integration/levels.test.ts`

前置依赖：子任务 A 的宝石门禁完成后再运行依赖通关的集成测试；可先编写测试和修复推进逻辑。

工作：

1. 为 `Room`/`RoomManager` 增加仅用于测试的可选关卡目录注入，默认仍使用 `LEVELS`，不增加网络入口。
2. 新增 `tests/integration/levels.test.ts`，断言严格流程：
   `forest-01 → 2 秒 level-cleared → ice-cave-01 → 2 秒 → fire-01 → completed`。
3. 断言每次换关：
   - `levelAttemptId` 变化，`runId` 不变；
   - 输入序号重置；
   - 倒计时为 180 tick；
   - 最终只发送一次 `match:completed`，`nextLevelId` 为 `null`。
4. 修复 `Room`：
   - 仅在还有下一关时递增 `levelIndex`，然后调用现有 `startLevel()`；
   - 最终关不递增、不重新加载森林；
   - 累计总用时只统计实际游玩 tick，不计倒计时、暂停和过渡；重开本关保留已游玩时间；
   - 累计总宝石统计已通关关卡，不把最后一关误当作全程；重开本关不重复累计；
   - 保持现有 `totalDeaths` 的“放弃本关时保留、最终只计一次”语义。
5. 补充死亡、重开、最终关回归测试，确保统计不重复累计。

验收：

```text
pnpm exec vitest run server/src/rooms/room.test.ts tests/integration/levels.test.ts
```

### 子任务 C：客户端换关处理与输入关闭

文件所有权：

- `client/src/app/store.ts`
- `client/src/app/screen-controller.ts`
- `client/src/app/runtime.ts`
- 对应客户端测试
- `client/src/main.ts`
- `client/src/ui/overlay-controller.ts`

工作：

1. 在 `ScreenState` 增加 `level-cleared`。
2. 在 `ScreenController` 处理 `match:level-cleared`：
   - 更新房间/快照阶段为 `level-cleared`；
   - 保存 `nextLevelId`；
   - 显示“关卡完成，即将进入下一关”；
   - 收到新 `match:started` 后恢复倒计时；
   - 收到 `game:full-state` 后按 `levelAttemptId` 变化重置镜头、预测和缓冲。
3. 在 `Runtime` 处理 `match:level-cleared`：立即停止输入发送、清空采样状态并更新内部快照阶段，避免过渡期继续发送 `player:input`。
4. 更新 `main.ts` 的场景映射和 `overlay-controller.ts` 的过渡提示；无需新增 Phaser API。
5. 补充 `screen-controller.test.ts`、`runtime.test.ts` 用例。

验收：相关客户端单测通过；双浏览器换关期间无 `INVALID_STATE` 协议错误，旧关卡 HUD 不再继续计时。

## 整合方式

1. 三个子任务使用 background subagent 并行启动，文件所有权保持不重叠。
2. 子任务 A 完成后通知主线程；子任务 B 先完成推进与统计实现，再针对 A 的最终行为运行集成测试。
3. 主线程只审查关键 diff、解决跨任务接口问题，不重复实现子任务代码。
4. 若子任务之间出现共享文件冲突，由主线程按上述所有权重新分配，不允许多个 agent 同时修改同一文件。

## 完整质量门禁

```text
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
```

浏览器测试使用项目现有 Playwright 配置，不引入无条件 sleep。

## 本里程碑之后的阶段 5 工作

1. 用实测跳跃 Reach 替换 `shared/src/levels/validation.ts` 的硬编码 `170/112`，验证三关无不可达宝石、出口或检查点。
2. 实现共享动态镜头：双人中点、死区、动态缩放、边界限制、分离提示和 reduced-motion。
3. 完成双方“已收/总数”HUD、结算统计和桌面焦点/对比度检查。
4. 灰盒试玩通过后再加入原创资产、动画、粒子、音效和轻震屏。
5. 增加 `tests/e2e/full-run.spec.ts`，用两个独立 browser context 完成真实三关全流程。
6. 补齐重开确认状态在房间状态中的可见性和客户端确认/取消 UI。
