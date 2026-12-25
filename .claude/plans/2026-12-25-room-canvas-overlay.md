# 房间画布垫底与 UI 叠加实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在单一 Phaser 画布上叠加房间信息与选角 UI，以森林关和动态英雄作为只读预览，并在正式开局时完整恢复原游戏界面。

**Architecture:** 保留 `RoomPreviewScene` 与 `GameplayScene` 的职责分离，前者只根据房间状态绘制固定森林关与出生点英雄，后者继续消费权威快照。把 `#room-view` 移入共用 `.stage-wrap`，由 overlay 统一控制舞台可见性；运行时增加 `screen === "game"` 的输入门槛并清理离开游戏时的按键状态。

**Tech Stack:** TypeScript、Phaser 4.2.1、Vite、原生 HTML/CSS、Vitest（node/jsdom）、Playwright、Socket.IO。

**设计依据:** `.claude/docs/2026-12-25-room-canvas-overlay-design.md`。本计划仅涉及客户端和 E2E，不修改服务端、共享协议或关卡数据。

---

## 文件结构

- 新建 `client/src/view/room-preview-players.ts`：纯函数，把房间玩家映射为固定森林关出生点的 `RenderPlayer[]`，供场景和单元测试共用。
- 新建 `client/src/view/room-preview-players.test.ts`：验证空房间、单双人、角色/元素、出生点、速度及本地标记。
- 新建 `client/src/app/test-fixtures.ts`：仅供测试使用的完整 `RoomState` 工厂，供预览、overlay 和 runtime 测试共享。
- 新建 `client/src/ui/overlay-controller.test.ts`：用最小 DOM 验证舞台、房间 UI、HUD 的互斥显示及 Phaser 刷新次数。
- 修改 `client/src/view/room-preview-scene.ts`：固定 `forest-01`，调用纯函数，不再跟随旧快照切关。
- 修改 `client/index.html`：把房间 section 移入 `.stage-wrap`，新增房间内容布局容器，不改卡片 ID 和数据属性。
- 修改 `client/src/style.css`：设置舞台高度、房间绝对叠加、可读性及角色网格内部滚动。
- 修改 `client/src/ui/lobby-view.ts`：只管理大厅与加载面板，不再查询或控制舞台。
- 修改 `client/src/ui/overlay-controller.ts`：统一管理舞台可见性和 Phaser 尺寸刷新回调。
- 修改 `client/src/app/runtime.ts`：只有 `screen === "game"` 且快照为 playing 才启动输入；离开 game 清理 sender 和 sampler。
- 修改 `client/src/app/runtime.test.ts`：增加 waiting/ready 房间快照不能发送输入、回到游戏后恢复的回归测试。
- 新建 `tests/e2e/room-overlay.spec.ts`：验证双浏览器布局、短视口滚动、复制、零移动输入和开局切换。
- 修改 `client/src/main.ts`：仅在开发环境暴露现有 `window.game`，供 E2E 检查活跃场景；不新增生产调试接口。
- 新建 `.claude/docs/session-handoff-2026-12-25-room-canvas-overlay.md`：记录实际实施、测试范围、双浏览器结果和遗留问题。
- 修改 `.claude/CLAUDE.md`：在交接文档表中加入上述新文档。

## 任务约定

- 每步使用两空格缩进、分号、ES modules、`camelCase`。
- 每个任务先运行新增测试并确认因预期原因失败，再实现；不要修改测试来掩盖实现错误。
- 提交只包含该任务文件；使用项目提交约定，并在提交信息结尾添加 `Co-Authored-By: Kimi <noreply@moonshot.cn>`。
- 不提交 `.superpowers/`、截图临时文件、测试报告、本地服务日志或其他无关文件。

### Task 1: 固定森林关的房间预览角色

**Files:**
- Create: `client/src/app/test-fixtures.ts`
- Create: `client/src/view/room-preview-players.ts`
- Create: `client/src/view/room-preview-players.test.ts`
- Modify: `client/src/view/room-preview-scene.ts`

- [ ] **Step 1: 写预览角色纯函数的失败测试**

创建 `room-preview-players.test.ts`，使用真实 `RoomState` 和 `getLevel("forest-01")`，避免自行复制出生点数值：

```ts
import { describe, expect, it } from "vitest";
import { getLevel, type RoomState } from "@forest-ice-fire/shared";
import { createTestRoom } from "../app/test-fixtures";
import { createRoomPreviewPlayers } from "./room-preview-players";

const forest = getLevel("forest-01").level;

describe("createRoomPreviewPlayers", () => {
  it("returns no players without a room", () => {
    expect(createRoomPreviewPlayers(null, "p1")).toEqual([]);
  });

  it("uses forest spawns, selected characters, and zero velocity", () => {
    const state = createTestRoom({
      players: [
        {
          playerId: "p1", displayName: "Host", element: "fire", character: "fire-3d",
          ready: false, connectionState: "connected", connectionEpoch: 1
        },
        {
          playerId: "p2", displayName: "Guest", element: "ice", character: "ice-3d",
          ready: false, connectionState: "connected", connectionEpoch: 1
        }
      ]
    });
    expect(createRoomPreviewPlayers(state, "p2")).toEqual([
      {
        playerId: "p1", x: forest.spawns.fire.x, y: forest.spawns.fire.y,
        vx: 0, vy: 0, grounded: true, character: "fire-3d", element: "fire",
        facing: 1, alive: true, invulnerable: false, local: false
      },
      {
        playerId: "p2", x: forest.spawns.ice.x, y: forest.spawns.ice.y,
        vx: 0, vy: 0, grounded: true, character: "ice-3d", element: "ice",
        facing: 1, alive: true, invulnerable: false, local: true
      }
    ]);
  });
});
```

共享测试工厂 `client/src/app/test-fixtures.ts` 使用当前协议的完整字段，并允许测试覆盖指定字段：

```ts
import { PROTOCOL_VERSION, type RoomState } from "@forest-ice-fire/shared";

export function createTestRoom(overrides: Partial<RoomState> = {}): RoomState {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: "room",
    roomCode: "ABC234",
    revision: 1,
    phase: "waiting",
    hostPlayerId: "p1",
    levelId: null,
    players: [
      {
        playerId: "p1",
        displayName: "Host",
        element: "fire",
        character: "fire-kenney",
        ready: false,
        connectionState: "connected",
        connectionEpoch: 1
      }
    ],
    restartConfirmedPlayerIds: [],
    reconnectCountdownMs: null,
    ...overrides
  };
}
```

不使用 `as any` 或不完整房间强转。

- [ ] **Step 2: 运行测试，确认模块尚不存在**

Run: `pnpm exec vitest run client/src/view/room-preview-players.test.ts`
Expected: FAIL，错误包含无法解析 `./room-preview-players`。

- [ ] **Step 3: 实现纯函数并简化预览场景**

新建 `room-preview-players.ts`：

```ts
import { getLevel, type RoomState } from "@forest-ice-fire/shared";
import type { RenderPlayer } from "./render-state";

export function createRoomPreviewPlayers(
  room: RoomState | null,
  localPlayerId: string | null
): RenderPlayer[] {
  if (!room) return [];
  const spawns = getLevel("forest-01").level.spawns;
  return room.players.map((player) => {
    const spawn = spawns[player.element];
    return {
      playerId: player.playerId,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      grounded: true,
      character: player.character,
      element: player.element,
      facing: 1,
      alive: true,
      invulnerable: false,
      local: player.playerId === localPlayerId
    };
  });
}
```

在 `RoomPreviewScene` 中导入该函数；`create()` 保留 `getLevel("forest-01")` 绘制和现有镜头设置；`update()` 删除 `state.snapshot` 切关分支，只保留以下更新：

```ts
update(): void {
  const store = this.registry.get("store") as AppStore | undefined;
  const state = store?.getState();
  if (!state || !this.stateRenderer) return;
  this.stateRenderer.updatePlayers(
    createRoomPreviewPlayers(state.room, state.localPlayerId)
  );
}
```

删除不再使用的 `AppState`、`RenderPlayer` 导入及私有 `previewPlayers()`。保留 `drawLevel()` 的教学提示，保持与现有关卡渲染一致；不增加键盘监听、粒子或镜头巡航。

- [ ] **Step 4: 运行预览与客户端测试**

Run: `pnpm exec vitest run client/src/view/room-preview-players.test.ts client/src/app`
Expected: 新测试通过，既有 app 测试不回归。

Run: `pnpm -F @forest-ice-fire/client typecheck`
Expected: 0 errors。

- [ ] **Step 5: 提交**

```bash
git add client/src/app/test-fixtures.ts client/src/view/room-preview-players.ts client/src/view/room-preview-players.test.ts client/src/view/room-preview-scene.ts
git commit -m "feat(client): fix room preview to the forest level"
```

### Task 2: 房间阶段输入隔离与状态清理

**Files:**
- Modify: `client/src/app/runtime.ts`
- Modify: `client/src/app/runtime.test.ts`

- [ ] **Step 1: 写 waiting 阶段不能启动输入的失败测试**

利用现有 `runtime.test.ts` 的 `setup()` 和 `fullState()`，新增测试。先让 `setup()` 的 `store`、`emit`、`tick` 可用，再写：

```ts
it("does not send movement from a waiting room with a stale playing snapshot", () => {
  const { store, emit, runtime, tick, advance } = setup();
  store.setState({ screen: "room", room: createTestRoom() });
  runtime.applyServerEvent("game:snapshot", fullState({ serverTick: 121, phase: "playing" }));
  advance(100);
  tick();
  const inputs = emit.mock.calls.filter(([event]) => event === "player:input");
  expect(inputs).toEqual([]);
});
```

在文件顶部加入 `import { createTestRoom } from "./test-fixtures";`，使用 Task 1 创建的完整房间工厂，不复制或强转不完整 `RoomState`。

另加回归：

```ts
it("resumes input only after returning to the game screen", () => {
  const { store, emit, runtime, tick, advance } = setup();
  store.setState({ screen: "room" });
  runtime.applyServerEvent("game:snapshot", fullState({ serverTick: 121, phase: "playing" }));
  advance(100);
  tick();
  store.setState({ screen: "game" });
  advance(100);
  tick();
  expect(emit.mock.calls.some(([event]) => event === "player:input")).toBe(true);
});
```

- [ ] **Step 2: 运行并确认旧实现错误地发送了输入**

Run: `pnpm exec vitest run client/src/app/runtime.test.ts`
Expected: 第一条新测试 FAIL，旧实现仅凭 playing 快照启动 sender；第二条用于验证修复不阻止正式输入。

- [ ] **Step 3: 增加 screen 门槛和采样清理**

在 `runtime.ts` 修改 `startSender()`：

```ts
function startSender(): void {
  const state = deps.store.getState();
  if (
    state.connection !== "connected" ||
    state.screen !== "game" ||
    state.snapshot?.phase !== "playing"
  ) {
    return;
  }
  deps.sender.start(() => deps.sender.current);
}
```

在 store 订阅中修改离开 game 的分支：

```ts
if (state.screen !== "game") {
  deps.sender.clear();
  deps.sampler.clear();
}
```

不改 `predictionTick()` 已有条件，不新增 waiting 专用网络协议，不把 `snapshot.phase` 改成 waiting。

- [ ] **Step 4: 运行运行时与输入测试**

Run: `pnpm exec vitest run client/src/app/runtime.test.ts client/src/input`
Expected: 全部 PASS；新 waiting 测试零输入，回 game 测试有输入。

Run: `pnpm -F @forest-ice-fire/client typecheck`
Expected: 0 errors。

- [ ] **Step 5: 提交**

```bash
git add client/src/app/runtime.ts client/src/app/runtime.test.ts
git commit -m "fix(client): block movement input outside gameplay"
```

### Task 3: 统一舞台可见性并建立叠加 DOM

**Files:**
- Create: `client/src/ui/overlay-controller.test.ts`
- Modify: `client/src/ui/overlay-controller.ts`
- Modify: `client/src/ui/lobby-view.ts`
- Modify: `client/index.html`
- Modify: `client/src/main.ts`（仅在本任务确有需要时移动 `onStageVisibilityChange` 实参位置）

- [ ] **Step 1: 写 overlay 显示状态和刷新次数测试**

新建 `overlay-controller.test.ts`，使用 `@vitest-environment jsdom`。DOM 必须包含 controller 查询的全部 ID，但角色卡可为空数组；准备/离开/房间码等元素不能省略，因为 `createRoomView()` 会绑定它们。

```ts
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore } from "../app/store";
import { createTestRoom } from "../app/test-fixtures";
import { createOverlayController } from "./overlay-controller";
import type { UiCommands } from "./types";

const noop = vi.fn();
const commands: UiCommands = {
  createRoom: noop, joinRoom: noop, selectCharacter: noop,
  setReady: noop, leaveRoom: noop, togglePause: noop,
  restart: noop, confirmRestart: noop, cancelRestart: noop
};

beforeEach(() => {
  document.body.innerHTML = `
    <main class="app-shell">
      <div id="connection-status"></div>
      <section id="lobby-view"><form id="lobby-form">
        <input id="display-name" /><input id="room-code" />
        <button id="create-room"></button><button id="join-room"></button>
      </form></section>
      <div class="loader"></div>
      <section class="stage-wrap">
        <section id="room-view"><strong id="room-code-display"></strong>
          <article id="seat-0"><span data-name></span><span data-element></span><small data-role></small><small data-stats></small></article>
          <article id="seat-1"><span data-name></span><span data-element></span><small data-role></small><small data-stats></small></article>
          <button id="ready-button"></button><button id="leave-button"></button>
          <p id="hero-prompt"></p>
        </section>
        <section id="hud-view"><strong id="hud-room-code"></strong><span id="hud-checkpoint"></span>
          <span id="hud-exit"></span><div id="hud-players"></div><button id="pause-button"></button>
        </section>
        <div id="countdown-view"><span class="eyebrow"></span><strong id="countdown-value"></strong><p></p></div>
        <section id="pause-view"><p id="pause-reason"></p><button id="resume-button"></button></section>
        <section id="reconnect-view"><p id="reconnect-countdown"></p></section>
        <section id="result-view"><h2 id="result-title"></h2><p id="result-summary"></p>
          <ul id="result-player-stats"></ul><button id="restart-button"></button><button id="result-leave"></button>
        </section>
      </section>
      <section id="error-view"><p id="error-message"></p></section>
    </main>`;
  localStorage.clear();
});

it("shows the stage in a room and hides all room UI on countdown", () => {
  const refresh = vi.fn();
  const store = createAppStore({ connection: "connected", screen: "lobby" });
  createOverlayController(document.querySelector("main")!, store, commands, {
    onStageVisibilityChange: refresh
  });
  const stage = document.querySelector<HTMLElement>(".stage-wrap")!;
  expect(stage.hidden).toBe(true);
  store.setState({ screen: "room", room: createTestRoom() });
  expect(stage.hidden).toBe(false);
  expect(document.querySelector<HTMLElement>("#room-view")!.hidden).toBe(false);
  expect(document.querySelector<HTMLElement>("#hud-view")!.hidden).toBe(true);
  store.setState({ screen: "countdown" });
  expect(document.querySelector<HTMLElement>("#room-view")!.hidden).toBe(true);
  expect(refresh).toHaveBeenCalledTimes(1);
});
```

再写 `result` 和 `game` 状态下 `#room-view.hidden === true` 的断言，以及返回 lobby 后第二次 refresh 的断言。该测试已导入 Task 1 的 `createTestRoom()`，进入 room 时同时设置 `{ screen: "room", room: createTestRoom() }`，不得只改 screen 导致 room-view 因无 room 而继续隐藏。

- [ ] **Step 2: 运行测试并确认舞台职责尚未统一**

Run: `pnpm exec vitest run client/src/ui/overlay-controller.test.ts`
Expected: FAIL；room 状态不会显示舞台，因为旧逻辑只在 lobby-view 内依据非 lobby 显示，且回调归属未统一。若偶然通过可见性断言，则用初始/返回 lobby 的精确 refresh 次数暴露旧职责差异。

- [ ] **Step 3: 移动 DOM，统一舞台控制**

把 `client/index.html` 中整个 `<section id="room-view">…</section>` 移到 `.stage-wrap` 内，放在 `#game` 后、`#hud-view` 前。为 room 内直接子内容增加单一包装：

```html
<section id="room-view" class="room-view" hidden aria-label="联机房间">
  <div class="room-content">
    <!-- 原 room-header、player-strip、hero-prompt、character-panel 保持原顺序 -->
  </div>
</section>
```

不要修改角色卡、按钮、席位和提示的 ID/data 属性。更新舞台注释为「大厅隐藏；房间和对局共用」。

在 `overlay-controller.ts` 查询 `.stage-wrap`，缓存上次隐藏值，并在每次 `update()` 最前面执行：

```ts
const stage = root.querySelector<HTMLElement>(".stage-wrap")!;
let stageHidden: boolean | null = null;
// Inside update(), before views update:
const nextStageHidden = state.screen === "lobby" && !state.fatal;
if (stageHidden !== nextStageHidden) {
  stage.hidden = nextStageHidden;
  stageHidden = nextStageHidden;
  options.onStageVisibilityChange?.(!nextStageHidden);
}
```

在 `lobby-view.ts` 删除 `LobbyViewOptions`、`options` 参数、`stage`、`stageHidden` 和舞台更新代码；函数签名改为 `createLobbyView(root, commands)`，loader 仍随 lobby 隐藏。`overlay-controller.ts` 创建 lobby-view 时不再传 options。`main.ts` 保留传给 `createOverlayController()` 的 `game.scale.refresh()` 回调，确保由隐藏恢复时刷新 FIT。

- [ ] **Step 4: 运行 overlay 和相关 UI 测试**

Run: `pnpm exec vitest run client/src/ui client/src/app/screen-controller.test.ts`
Expected: 全部 PASS；舞台只在 lobby 隐藏，room/countdown/game/result 的房间可见性符合现有状态机，重复状态更新不重复刷新 Phaser。

Run: `pnpm -F @forest-ice-fire/client typecheck`
Expected: 0 errors。

- [ ] **Step 5: 提交**

```bash
git add client/index.html client/src/ui/overlay-controller.ts client/src/ui/overlay-controller.test.ts client/src/ui/lobby-view.ts client/src/main.ts
git commit -m "feat(client): layer the room UI over the game stage"
```

如 `main.ts` 实际未改，提交前用 `git diff -- client/src/main.ts` 确认并从 add 列表删除，不制造空改动。

### Task 4: 16:9 舞台、短视口滚动和可读性

**Files:**
- Modify: `client/src/style.css`
- Modify: `tests/e2e/desktop-ui.spec.ts`

- [ ] **Step 1: 写布局几何失败测试**

在 `desktop-ui.spec.ts` 新增独立测试，先 `createRoom()` 和 `joinRoom()`，再设置 `1280×720`：

```ts
test("room controls overlay the 16:9 canvas and cards scroll in short viewports", async ({
  twoPlayers
}) => {
  const { host, guest } = twoPlayers;
  await host.setViewportSize({ width: 1280, height: 720 });
  await guest.setViewportSize({ width: 1280, height: 720 });
  const code = await createRoom(host, "Host");
  await joinRoom(guest, code, "Guest");

  const stage = await host.locator(".stage-wrap").boundingBox();
  const panel = await host.locator("#character-panel").boundingBox();
  expect(stage).not.toBeNull();
  expect(panel).not.toBeNull();
  expect(stage!.width / stage!.height).toBeCloseTo(16 / 9, 1);
  expect(panel!.y).toBeGreaterThanOrEqual(stage!.y);
  expect(panel!.y + panel!.height).toBeLessThanOrEqual(stage!.y + stage!.height + 1);
  expect(await host.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
  await expect(host.locator("#hud-view")).toBeHidden();
});
```

在卡片区域添加仅滚动容器的断言：

```ts
const overflow = await host.locator(".character-grid").evaluate((grid) => ({
  clientHeight: grid.clientHeight,
  scrollHeight: grid.scrollHeight,
  overflowY: getComputedStyle(grid).overflowY
}));
expect(overflow.overflowY).toBe("auto");
expect(overflow.scrollHeight).toBeGreaterThanOrEqual(overflow.clientHeight);
```

此断言只要求使用正确的滚动容器；`1280×720` 若自然容纳六卡，则不强制出现滚动条。再设 `960×600` 作为短视口边界，要求 `scrollHeight > clientHeight` 且通过 `locator.scrollIntoViewIfNeeded()` 点击本人最后一张可选卡。测试点击后检查 `aria-pressed="true"`，不能只测 CSS。

- [ ] **Step 2: 运行并确认旧纵向布局失败**

Run: `pnpm -F @forest-ice-fire/tests test:e2e -- e2e/desktop-ui.spec.ts --project=chromium`
Expected: 新测试 FAIL；旧 `.stage-wrap` 位于房间之后，panel 不在 stage 内，且无网格滚动。

- [ ] **Step 3: 实现舞台约束和房间浮层样式**

用下面的结构作为实现基线，数值可在截图验收时小幅调整，但不能改变布局契约：

```css
.stage-wrap {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  width: 100%;
  height: min(calc((100vw - 72px) * 9 / 16), calc(100dvh - 110px));
  max-height: calc(1180px * 9 / 16);
  aspect-ratio: 16 / 9;
  border: 1px solid #345448;
  border-radius: 12px;
  background: #081713;
  box-shadow: 0 28px 80px #0006;
}

.game-frame {
  position: absolute;
  inset: 0;
  aspect-ratio: auto;
}

.game-frame canvas {
  display: block;
}

.room-view {
  position: absolute;
  z-index: 1;
  inset: 0;
  padding: 18px;
  pointer-events: none;
}

.room-content {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 10px;
}

.room-view button,
.room-view [role="button"],
.room-view input,
.character-panel {
  pointer-events: auto;
}

.room-header,
.player-strip,
.hero-prompt,
.character-panel-head {
  flex-shrink: 0;
}

.room-header {
  padding: 8px 12px;
  border-radius: 10px;
  background: #eff9f2e8;
}

.player-seat {
  background: #f8fffaed;
}

.hero-prompt {
  margin: 0;
}

.character-panel {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  margin-top: 0;
  overflow: hidden;
  background: #0d1d19ed;
}

.character-grid {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}
```

`height` 公式必须结合 `.app-shell` 真实顶栏高度校准；以 `getBoundingClientRect()` 的 16:9 与页面无整体滚动为准，不盲信公式。内容宽度当前为 `min(1180px, calc(100% - 72px))`，因此 `960px` 最小桌面宽度下使用 `calc((100vw - 72px) * 9 / 16)`。保留现有 stage/hud 样式，删除冲突的旧 `.room-view { padding: 22px 0 18px; }` 和 `.game-frame { aspect-ratio: 16/9; }`。

对席位卡按当前 padding 设局部浅色底；房间头部只在自身区域加底，不给整幅画布加不透明遮罩。保留选中、禁用、hover、focus-visible 和房间码复制提示，内部滚动不能裁掉焦点框。

- [ ] **Step 4: 运行布局 E2E 并截图检查**

Run: `pnpm -F @forest-ice-fire/tests test:e2e -- e2e/desktop-ui.spec.ts --project=chromium`
Expected: 全部 PASS。

使用 Playwright 对房主和客人分别在 1280×720 与 1920×1080 截图，确认：文字无裁切、六卡可操作、面板在画布内部、画布保持比例、页面无整体纵向滚动。截图保存在被 gitignore 的 `.claude/local/room-overlay/`，提交说明记录文件名，不纳入版本库。

- [ ] **Step 5: 提交**

```bash
git add client/src/style.css tests/e2e/desktop-ui.spec.ts
git commit -m "feat(client): fit the room overlay into desktop viewports"
```

### Task 5: 双浏览器预览、复制、零输入与开局验收

**Files:**
- Create: `tests/e2e/room-overlay.spec.ts`
- Modify: `client/src/main.ts`

- [ ] **Step 1: 写活跃预览场景和零输入的 E2E**

在 `room-overlay.spec.ts` 导入现有双人 fixture。通过 Page 的 WebSocket `framesent` 事件捕获客户端实际发出的 Socket.IO 包，监听在创建房间前注册，不修改生产协议或 fixture：

```ts
import type { Page } from "@playwright/test";
import {
  collectErrors, createRoom, expect, joinRoom, test
} from "./fixtures/two-players";

function capturePlayerInputs(page: Page): string[] {
  const frames: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framesent", (frame) => {
      if (frame.payload.includes('"player:input"')) frames.push(frame.payload);
    });
  });
  return frames;
}

function activeScenes(page: Page): Promise<string[] | undefined> {
  return page.evaluate(() =>
    window.game?.scene.getScenes(true).map((scene) => scene.scene.key)
  );
}

test("forest preview is read-only and gameplay restores input", async ({ twoPlayers }) => {
  const { host, guest } = twoPlayers;
  const hostInputs = capturePlayerInputs(host);
  const guestInputs = capturePlayerInputs(guest);
  const code = await createRoom(host, "Host");
  await joinRoom(guest, code, "Guest");
  await expect(host.locator("#game canvas")).toBeVisible();
  await expect(host.locator("#room-view")).toBeVisible();
  await expect(host.locator("#hud-view")).toBeHidden();
  await expect.poll(() => activeScenes(host)).toEqual(["room-preview"]);

  for (const page of [host, guest]) {
    await page.keyboard.down("ArrowRight");
    await page.keyboard.down("Space");
    await page.waitForTimeout(300);
    await page.keyboard.up("Space");
    await page.keyboard.up("ArrowRight");
  }
  await host.waitForTimeout(300);
  expect(hostInputs).toEqual([]);
  expect(guestInputs).toEqual([]);
  expect(await activeScenes(host)).toEqual(["room-preview"]);

  await expect(host.locator("#seat-1 [data-name]")).toHaveText("Guest");
  await host.locator("#ready-button").click();
  await guest.locator("#ready-button").click();
  // Assert before readyAndStart(): that helper waits for playing/HUD, which is too late to
  // prove the room UI disappears at the start of countdown.
  await expect(host.locator("#countdown-view")).toBeVisible({ timeout: 10_000 });
  await expect(host.locator("#room-view")).toBeHidden();
  await expect(guest.locator("#room-view")).toBeHidden();
  await expect.poll(() => activeScenes(host)).toEqual(["gameplay"]);
  await expect(host.locator("#hud-view")).toBeVisible({ timeout: 10_000 });
  await expect(guest.locator("#hud-view")).toBeVisible({ timeout: 10_000 });
  await expect(host.locator("#countdown-view")).toBeHidden({ timeout: 10_000 });
  await host.keyboard.down("ArrowRight");
  await expect.poll(() => hostInputs.length).toBeGreaterThan(0);
  await host.keyboard.up("ArrowRight");
});
```

将 `main.ts` 的全局暴露改为 `if (import.meta.env.DEV) window.game = game;`，`pagehide` 仍 `delete window.game`。E2E 使用 Vite dev，因此只读检查活跃场景有效。出生点、英雄和零速度由 Task 1 纯函数测试直接保证；E2E 不访问私有 `stateRenderer`，不新增调试快照。

- [ ] **Step 2: 完成复制和开局隐藏测试**

同一 E2E 文件新增复制测试。Playwright context 通过 `await host.context().grantPermissions(["clipboard-read", "clipboard-write"]);` 授权；建房后 hover `#room-code-display`，断言 `title="点击复制房间码"`，点击后断言 `data-copied="true"` 和 `navigator.clipboard.readText()` 等于房间码。再按 Enter 复制一次，并等待 `data-copied` 属性消失，确认提示能够恢复。

测试末尾保留 `collectErrors()`，分别断言两名玩家 `{ pageErrors: [], failedRequests: [] }`。开局断言已在 Step 1 覆盖 room UI 隐藏、双方 HUD 显示、gameplay 场景和正式移动输入恢复，不在 Step 2 重复。

- [ ] **Step 3: 运行新 E2E，验证失败点再实施最小修正**

Run: `pnpm -F @forest-ice-fire/tests test:e2e -- e2e/room-overlay.spec.ts --project=chromium`
Expected: 新测试在缺少对应布局/输入/切换行为时 FAIL；若直接 PASS，保留并记录这是已有行为覆盖，不故意破坏实现制造红灯。Task 1–4 已提供核心实现，本任务只允许修复由测试证实的问题，不扩大协议或视觉范围。

本任务不修改 `tests/e2e/fixtures/two-players.ts`：现有 `twoPlayers` fixture 返回 Page 后、建房前注册监听即可，此时尚未开始游戏或发送输入。

- [ ] **Step 4: 运行相关 Chromium 回归**

Run: `pnpm -F @forest-ice-fire/tests test:e2e -- e2e/room-overlay.spec.ts e2e/character-selection.spec.ts e2e/multiplayer.spec.ts e2e/desktop-ui.spec.ts e2e/full-run.spec.ts --project=chromium`
Expected: 全部 PASS。full-run 的三关路线若出现已知的落地滑行抖动，记录实际失败路线与重试结果，不将其伪报为稳定通过。

- [ ] **Step 5: 提交**

```bash
git add client/src/main.ts tests/e2e/room-overlay.spec.ts
git commit -m "test(client): verify the layered room and input isolation"
```

只 add 上述两个文件；若 Step 1 已通过现有 `window.game` 完成场景断言而无需改 `main.ts`，从 add 列表移除它，不做无意义改动。

### Task 6: 全量质量检查、双浏览器实测与交接

**Files:**
- Create: `.claude/docs/session-handoff-2026-12-25-room-canvas-overlay.md`
- Modify: `.claude/CLAUDE.md`

- [ ] **Step 1: 运行客户端和全仓质量门槛**

Run: `pnpm -F @forest-ice-fire/client test`
Expected: 全部客户端单元/集成测试通过。

Run: `pnpm typecheck`
Expected: 0 errors。

Run: `pnpm lint`
Expected: 0 errors。

Run: `pnpm format:check`
Expected: 通过。若只有已知预存 README 格式问题，必须列出文件名，并使用 `npx prettier --check` 检查所有本次变更文件，分别报告两者结果。

- [ ] **Step 2: 跑完整 Chromium E2E 和可用的 Firefox 回归**

Run: `pnpm test:e2e -- --project=chromium`
Expected: 全部 PASS；若环境或既有问题失败，保存准确测试名、错误摘要、是否重跑，不能用 Task 5 的局部结果替代全量结论。

Run: `pnpm test:e2e -- --project=firefox`
Expected: 若 Firefox 已安装则全部 PASS；若浏览器未安装/系统依赖不足，明确记为未运行或环境阻塞，不声称跨浏览器通过。

- [ ] **Step 3: 双浏览器人工冒烟与截图**

启动 `pnpm dev`，使用两个独立浏览器上下文分别创建/加入同一房间。逐项验证：

1. 房主火、客人冰；森林关背景和双方待机英雄显示。
2. 房间码 hover、点击复制、键盘复制正常。
3. 两人换角、准备、取消准备、离开可用。
4. 房间中按 A/D/方向键/空格不移动，双方准备后倒计时隐藏全部房间 UI。
5. 正式游戏移动、跳跃、暂停、重连正常。
6. 1280×720 与 1920×1080 截图各至少一张房主房间页和一张双人对局页。

结果写入提交说明和交接文档；不能使用单元测试替代真实双浏览器结果。

- [ ] **Step 4: 写交接文档并更新索引**

新交接文档包含：目标、改动文件、关键设计（单 Phaser 实例、房间预览固定森林关、screen 输入门槛）、实际命令和结果、双浏览器冒烟、截图位置、失败/未运行项、下一步清单。

在 `.claude/CLAUDE.md` 的交接表首行加入：

```md
| `.claude/docs/session-handoff-2026-12-25-room-canvas-overlay.md` | 房间画布垫底、房间信息与选角 UI 叠加；森林关只读动态英雄预览；短视口内部滚动与房间零移动输入 |
```

若实施对设计有任何偏差，同时更新 `.claude/docs/2026-12-25-room-canvas-overlay-design.md` 的对应段落，避免文档和代码相互矛盾。

- [ ] **Step 5: 最终检查并提交文档**

Run: `git diff --check && git status --short`
Expected: 无 whitespace errors；仅包含本任务文档及已确认的实现文件，没有报告、临时截图、依赖锁文件或本地配置。

```bash
git add .claude/docs/session-handoff-2026-12-25-room-canvas-overlay.md .claude/CLAUDE.md
git commit -m "docs(claude): record the room overlay verification"
git status --short
```

Expected: 最后工作区 clean。最终汇报实际提交列表、测试数量、E2E 范围、双浏览器结果和任何遗留问题。
