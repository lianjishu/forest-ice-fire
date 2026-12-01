# 阶段 5 第二里程碑：可达性、共享镜头与桌面体验 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用真实模拟派生跳跃指标校验三关可达性，并完成双人共享镜头、宝石/结算 HUD、桌面可访问性和双方重开确认。

**Architecture:** 保持服务端权威不变。可达性指标由 shared 确定性角色模拟动态产生；镜头是纯客户端表现状态，不进入协议；HUD 只消费现有快照和结算数据；重开确认通过现有请求事件和新增的 `room:state` 投影完成。

**Tech Stack:** TypeScript、Vitest、Phaser 4、Socket.IO、Playwright、pnpm workspace。

---

## 全局约束

- 工作区已有阶段 5 第一里程碑的未提交改动；所有 agent 必须基于当前工作区修改，不得 restore、stash 或覆盖既有变更。
- 根目录 `AGENTS.md`、`docs/`、`skills/` 的删除和 `.claude/` 的未跟踪内容属于既有文档迁移，不恢复、不暂存、不提交。
- 不做手机/触控布局；只验收桌面浏览器。
- 每个任务先写失败测试，再实现，最后运行该任务的精确验收命令。
- 不提交、不推送；由主线程在全部整合后运行完整质量门禁。
- 文件所有权互不重叠；需要跨域修改时报告主线程，不自行扩大范围。

## 文件所有权

| Agent | 独占文件 |
|---|---|
| A 可达性 | `shared/src/simulation/jump-metrics.ts`、`shared/src/simulation/jump-metrics.test.ts`、`shared/src/simulation/index.ts`、`shared/src/index.ts`、`shared/src/levels/validation.ts`、`shared/src/levels/levels.test.ts`；仅在实测证明关卡不可达时修改 `shared/src/levels/data.ts` |
| B 镜头 | `client/src/view/shared-camera.ts`、`client/src/view/shared-camera.test.ts`、`client/src/view/separation-indicator-renderer.ts`、`client/src/view/gameplay-scene.ts` |
| C HUD/可访问性 | `client/index.html`、`client/src/ui/hud-view.ts`、`client/src/ui/hud-stats.ts`、`client/src/ui/hud-stats.test.ts`、`client/src/ui/result-view.ts`、`client/src/ui/result-stats.ts`、`client/src/ui/result-stats.test.ts`、`client/src/ui/overlay-controller.ts`、`client/src/ui/contrast.ts`、`client/src/ui/contrast.test.ts`、`client/src/style.css`、`tests/e2e/desktop-ui.spec.ts` |
| D 重开确认 | `shared/src/schemas/server-events.ts`、`shared/src/protocol/constants.ts`、`.claude/docs/protocol.md`、`server/src/rooms/room.ts`、`server/src/rooms/room.test.ts`、`tests/multiplayer.test.ts`、`client/src/app/screen-controller.ts`、`client/src/app/screen-controller.test.ts`、`client/src/ui/types.ts`、`client/src/main.ts` |
| 主线程 | `tests/e2e/multiplayer.spec.ts`、canonical 计划、最终整合与全量验证 |

C 的 `result-view.ts` 只负责渲染和调用既有 `commands.restart()`；D 的 `main.ts` 负责让该命令在 completed 状态发送确认请求。双方不修改对方文件。

---

### Task A：实测跳跃 Reach 与三关可达性

**Files:**
- Create: `shared/src/simulation/jump-metrics.ts`
- Create: `shared/src/simulation/jump-metrics.test.ts`
- Modify: `shared/src/simulation/index.ts`, `shared/src/index.ts`
- Modify: `shared/src/levels/validation.ts`, `shared/src/levels/levels.test.ts`
- Conditional: `shared/src/levels/data.ts`

- [x] **Step 1: 写跳跃指标失败测试**

在 `jump-metrics.test.ts` 覆盖：held jump 的 apex/reach/airtime 为正且最终 grounded；tapped jump 小于 held jump；提高 `jumpSpeedPerTick` 会提高指标；相同输入逐次结果完全一致；模拟在固定 tick 预算内结束。

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run shared/src/simulation/jump-metrics.test.ts`
Expected: 因模块/导出不存在而失败。

- [x] **Step 3: 实现动态指标**

新增纯函数，签名保持如下：

```ts
export interface JumpMetrics {
  apexPx: number;
  horizontalReachPx: number;
  airtimeTicks: number;
}

export function measureJumpMetrics(
  tuning: CharacterTuning = DEFAULT_CHARACTER_TUNING,
): JumpMetrics;
```

实现必须调用 `createCharacterState`、`stepCharacter` 和真实 collider 路径：从 grounded 状态开始，仅第 0 tick `jumpPressed`，随后 `jumpHeld: true`，水平方向固定为 1，记录相对起点的最高点和最终落地水平距离。单位转换复用 `fromFixedPoint`，不得写死 93.125/132.047 等实测值。设置明确 tick 上限并在未落地时抛出错误，避免启动期无限循环。

- [x] **Step 4: 让 validation 消费指标**

移除 `KEY_ROUTE_MAX_GAP = 170` 和 `KEY_ROUTE_MAX_RISE = 112`。使用 `measureJumpMetrics()` 的派生值加显式、注释说明的保守裕量；继续支持向下路线和非对称上升/下降重力。保留 `validateLevel(level)` 的公开签名和 `LevelValidationIssue` 形状。access/spawn 容差也应命名并说明，不能保留无解释魔法数。

- [x] **Step 5: 写三关与边界失败测试**

参数化三个真实关卡，断言没有 `UNREACHABLE_CONTENT`，并显式覆盖每个 gem、checkpoint、exit。增加合成平台用例：实测 gap/rise 边界内可通过，刚超过边界报告目标对象 ID；one-way 目标平台和向下路线保持可通过。增加每关一个“把宝石移到实测包络之外”的变异测试。

- [x] **Step 6: 运行任务测试**

Run: `pnpm exec vitest run shared/src/simulation/jump-metrics.test.ts shared/src/levels/levels.test.ts`
Expected: 全部通过。若真实关卡因更严格校验失败，先定位具体对象；只有确属布局不可达时才调整 `data.ts`，不得为通过测试放宽阈值。若改布局，更新稳定 hash 期望并记录原因。

---

### Task B：双人共享动态镜头

**Files:**
- Create: `client/src/view/shared-camera.ts`
- Create: `client/src/view/shared-camera.test.ts`
- Create: `client/src/view/separation-indicator-renderer.ts`
- Modify: `client/src/view/gameplay-scene.ts`

- [x] **Step 1: 定义纯镜头接口并写失败测试**

核心接口：

```ts
export interface SharedCameraViewport {
  width: number;
  height: number;
}

export interface SharedCameraState {
  x: number;
  y: number;
  zoom: number;
  separation: {
    visible: boolean;
    directionX: number;
    directionY: number;
    distance: number;
    edgeX: number;
    edgeY: number;
  };
}

export interface SharedCameraController {
  reset(players: readonly RenderPlayer[], level: Level): void;
  update(
    players: readonly RenderPlayer[],
    level: Level,
    viewport: SharedCameraViewport,
    dtSeconds: number,
  ): SharedCameraState;
}
```

测试覆盖：两人中点与数组顺序/本地身份无关；死区内不移动、越界只移动超出量；30 FPS 与 144 FPS 收敛一致；距离增大时 zoom 增大并遵守 min/max；四角与 zoom 极值不越界；世界小于视口时居中；一人死亡/重合；分离阈值、四方向与斜向、屏幕边缘锚点；reduced motion 不做缓动；reset 后不会从旧关卡弹回。

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run client/src/view/shared-camera.test.ts`
Expected: 模块不存在导致失败。

- [x] **Step 3: 实现纯镜头状态**

使用两名玩家身体中心 `(x + 11, y + 15)` 的中点。死区采用盒模型；平滑使用 `1 - Math.exp(-rate * dtSeconds)`，不能按帧固定 lerp。zoom 由带 padding 的玩家包围盒和视口计算并 clamp。边界 clamp 必须使用 `viewport / (2 * zoom)` 的实际可见半宽/半高。reduced motion 直接定位并直接设置 clamp 后 zoom。

- [x] **Step 4: 实现 Phaser 适配**

`separation-indicator-renderer.ts` 用 `setScrollFactor(0)` 的 Graphics 绘制箭头和形状/文字类非颜色线索，避免被世界 zoom 缩放。`gameplay-scene.ts` 每帧从 registry 取 `RenderFrame`，调用纯控制器，再 `cameras.main.centerOn(...)` 和 `setZoom(...)`。监听 resize 与 `matchMedia("(prefers-reduced-motion: reduce)")`；关卡、attempt、复活、重连或传送导致不连续时 reset。保留 `StateRenderer` 既有 bounds 设置和 RoomPreview 行为。

- [x] **Step 5: 运行任务测试与客户端类型检查**

Run: `pnpm exec vitest run client/src/view/shared-camera.test.ts`
Run: `pnpm -F @forest-ice-fire/client typecheck`
Expected: 均通过。

---

### Task C：双方 HUD、结算统计与桌面可访问性

**Files:**
- Modify: `client/index.html`, `client/src/style.css`
- Modify/Create: `client/src/ui/hud-view.ts`, `hud-stats.ts`, `hud-stats.test.ts`
- Modify/Create: `client/src/ui/result-view.ts`, `result-stats.ts`, `result-stats.test.ts`
- Modify: `client/src/ui/overlay-controller.ts`
- Create: `client/src/ui/contrast.ts`, `contrast.test.ts`
- Create: `tests/e2e/desktop-ui.spec.ts`

- [x] **Step 1: 写纯统计失败测试**

HUD 测试覆盖：火/冰各自 collected/total；零、部分、全部收集；ID 含 `ice-fire-gem-1` 时仍按玩家 element 精确过滤，不使用字符串包含猜测。结算测试覆盖：tuple 按 `room.players` 插入顺序映射，与本地玩家是火还是冰无关；aborted 原因保留；elapsed 为全局值。

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run client/src/ui/hud-stats.test.ts client/src/ui/result-stats.test.ts`
Expected: 模块不存在导致失败。

- [x] **Step 3: 实现纯统计 helper**

HUD 总数来自 `getLevel(snapshot.levelId).level.gems`，按每个 room player 的 element 过滤后与 `snapshot.collectedGemIds` 求交。结算直接使用 `MatchCompleted.collectedGems[index]` 和 `totalDeaths[index]`，通过 `room.players[index]` 映射姓名/元素。不得新增协议字段，不得由客户端累计权威结果。

- [x] **Step 4: 更新 HUD 与结果 DOM/视图**

在 HUD 增加两个玩家状态组，显示姓名、元素、`已收/总数` 和死亡数。结果页显示总用时和每行玩家统计；completed 才启用重开，aborted 保留原因与离开操作。所有动态文本继续使用 `textContent`。

- [x] **Step 5: 写对比度失败测试并修正 token**

实现 WCAG 相对亮度纯函数，测试正文、卡片、HUD、footer、divider、versus、placeholder 和 focus ring 的实际 surface 组合达到 4.5:1。HUD 背景改为不透明或足够深，不能依赖 `#07130fbb` 在明亮物体上的偶然合成结果。修正报告中发现低于 4.5:1 的现有 token，不引入移动端布局。

- [x] **Step 6: 实现覆盖层焦点管理**

在 `overlay-controller.ts` 仅在可见性变化时：pause 打开聚焦 `#resume-button` 并 trap Tab；关闭恢复到 `#pause-button`；result 打开聚焦 enabled 重开或 `#result-leave` 并 trap；reconnect/countdown 将焦点移到非交互状态目标。pause/result markup 增加 `role="dialog"`、`aria-modal` 和可访问名称。不要每次 store 更新都抢焦点。

- [x] **Step 7: 写桌面浏览器测试**

`tests/e2e/desktop-ui.spec.ts` 使用现有双人 fixture，覆盖：HUD 两组玩家宝石/死亡；Escape 打开 pause 后初始焦点；Tab 不离开 dialog；resume 后焦点回 pause；result 的玩家统计行；1280×720 与 1920×1080 无关键遮挡。等待基于 UI 状态，不使用无条件 sleep。

- [x] **Step 8: 运行任务测试**

Run: `pnpm exec vitest run client/src/ui/hud-stats.test.ts client/src/ui/result-stats.test.ts client/src/ui/contrast.test.ts client/src/app/screen-controller.test.ts`
Run: `pnpm -F @forest-ice-fire/client typecheck`
Expected: 均通过。浏览器用例由主线程在整合后统一运行。

---

### Task D：双方重开确认与整局重开

**Files:**
- Modify: `shared/src/schemas/server-events.ts`, `shared/src/protocol/constants.ts`
- Modify: `.claude/docs/protocol.md`
- Modify: `server/src/rooms/room.ts`, `server/src/rooms/room.test.ts`
- Modify: `tests/multiplayer.test.ts`
- Modify: `client/src/app/screen-controller.ts`, `client/src/app/screen-controller.test.ts`
- Modify: `client/src/ui/types.ts`, `client/src/main.ts`

- [x] **Step 1: 写服务端失败测试**

覆盖：playing/paused 首次确认广播包含该玩家的 `room:state`；取消广播空集合；重复确认幂等；第二个不同玩家确认才重开；completed 首次确认保留结果，第二次确认开始新 run；waiting/ready/countdown/aborted 拒绝；非成员 ID 不能计数；断线清除该成员确认并广播；重开保留本关死亡/时间但不累计放弃 attempt 宝石；整局重开 `runId` 变化且统计清零。

- [x] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run server/src/rooms/room.test.ts`
Expected: 新状态投影/行为断言失败。

- [x] **Step 3: 扩展共享房间状态**

在 `RoomStateSchema` 增加：

```ts
restartConfirmedPlayerIds: z.array(PlayerIdSchema).max(2)
```

用 Zod refine 拒绝重复 ID。提升 `PROTOCOL_VERSION`，同步协议文档和所有 fixtures。C→S `match:restart-request` 的 `{ confirm: boolean }` 形状不变。

- [x] **Step 4: 实现权威确认投影**

`Room.state()` 按 `orderedMembers` 顺序投影确认集合。每次有效确认/取消/断线清理都广播 `room:state`。`requestRestart()` 校验调用者是已连接成员。playing/paused 第二次确认调用 `startLevel(true)`；completed 第二次确认调用新 run 初始化路径，生成新 `runId`、清空累计统计并从 forest 开始；aborted 不支持重开。`startLevel()` 和 disconnect 清理确认集合。

- [x] **Step 5: 写真实双客户端失败测试**

在 `tests/multiplayer.test.ts` 覆盖双方看到首次确认、发起方取消、任意一方再次确认、第二次确认后新 attempt、输入序号重置，以及 completed 后双方确认开始新 run。断言旧客户端不能提交确认结果，只能发送请求。

- [x] **Step 6: 运行服务端与集成测试**

Run: `pnpm exec vitest run server/src/rooms/room.test.ts tests/multiplayer.test.ts`
Expected: 全部通过。

- [x] **Step 7: 实现客户端命令与事件处理**

在 `UiCommands` 增加 `confirmRestart()` / `cancelRestart()`，由 `ScreenController` 发送 `match:restart-request` 的 `confirm: true/false`。`main.ts` 将既有 `restart` 命令接到确认请求；HUD/结果页仍调用 `commands.restart()`。客户端只从 `state.room.restartConfirmedPlayerIds` 读取确认，不乐观修改。断线或非 playing/paused/completed 时禁用请求。

- [x] **Step 8: 写客户端失败测试并运行**

测试 stale room revision 不覆盖新确认集合、confirm/cancel 发出正确布尔值、completed 请求不会被客户端当作已开局。Run: `pnpm exec vitest run client/src/app/screen-controller.test.ts`
Expected: 通过。

---

## 整合与完整验收

- [x] 主线程审查四个域的 diff 和文件所有权，确认没有覆盖既有改动。
- [x] 在 `tests/e2e/multiplayer.spec.ts` 增加最小镜头断言：双方靠近/分离/靠边时 camera zoom 与边界符合纯逻辑测试；不重复 C 的 focus 测试。
- [x] 依次运行：

```text
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
git diff --check
```

- [x] 更新 `.claude/plans/forest-ice-fire-implementation.md` 的阶段 5 状态和本里程碑实际结果。
- [x] 记录 Chromium/Firefox 实际测试数量、桌面分辨率结果和任何非阻塞问题。

## 本里程碑之后

1. 增加 `tests/e2e/full-run.spec.ts`，用两个独立 context 完成真实三关全流程。
2. 灰盒试玩通过后再加入原创几何资产、动画、粒子、本地合成音效和轻震屏。
3. 处理 Vite 非阻塞 chunk 大小提示。
