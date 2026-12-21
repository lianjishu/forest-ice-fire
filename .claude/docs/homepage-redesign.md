# 首页（大厅）重写设计提案

日期：2026-12-08
状态：**方向已定，具体细节待下一轮讨论**。本文只是设计文档，未改动任何代码。

已确认的决策（2026-12-08）：

| 项 | 决策 |
|---|---|
| Q1 画布 | 画布保留但不再绘制内容（`LobbyScene` 不画任何东西）；**大厅时隐藏整个舞台**，进房间时显示 |
| Q2 色调 | 改为游戏内的明亮世界（森林天空 + 草绿山丘） |
| Q3 字体 | 引入自托管开源中文字体 |
| Q4 动效 | 由我自选；具体项目下一轮讨论 |
| Q8 错误提示 | **建议 (c)**：提示移出舞台 + `fatal` 时舞台不隐藏。已实测，待确认（见 3.5） |

Q5（背景氛围层）、Q6（其他界面是否跟随）、Q7（文案）尚未回答，连同 Q1 的连带问题一起留到下一轮。

关联文档：[phase-4-client-design.md](phase-4-client-design.md)（现有大厅与界面约定）、[art-assets-research.md](art-assets-research.md)（游戏内美术语言）。

---

## 一、目标与范围

### 1.1 要做的事

重写首页（大厅，`#lobby-view`）的视觉与动效：它现在是「左侧文案 + 右侧表单」的两栏卡片，下面挂着一块 16:9 的 Phaser 画布，画布里画的是三角形树和 `FOREST / ICE / FIRE` 大字（`client/src/view/lobby-scene.ts`）。用户要求把画布里这块背景去掉，并整体重写首页 UI，动效使用 anime.js。

### 1.2 明确不做

- 不改服务端、不改协议、不改 `shared/`。
- 不改房间页、HUD、暂停、重连、结算的**逻辑**；它们的视觉是否跟随新设计语言，见待确认问题 Q6。
- 不做移动端或触屏布局（项目既定约束：仅桌面浏览器）。
- 不引入 React/Vue 等框架；首页仍是原生 DOM + TypeScript + CSS。

### 1.3 不可破坏的约束（来自现有代码与测试）

| 约束 | 来源 | 含义 |
|---|---|---|
| 服务端权威 | `CLAUDE.md` | 首页动效纯属表现，不得影响输入、连接、状态机 |
| DOM ID 稳定 | `tests/e2e/*.spec.ts` | `#lobby-view` `#lobby-form` `#display-name` `#room-code` `#create-room` `#join-room` `#error-view` `#error-message` `input[name="element"][value="fire"|"ice"]` 必须保留 |
| 文本契约 | `smoke.spec.ts` | `.brand` 的文本必须是 `FOREST / ICE / FIRE` |
| 可见性契约 | `smoke.spec.ts` | 页面加载后 `#game canvas` 必须可见。**Q1 决定大厅时隐藏舞台，此断言需要调整**（见 3.5） |
| 元素选择语义 | `multiplayer.spec.ts` | 冰元素 radio 必须能 `.check()`，且视觉选中态要跟着变 |
| 无页面错误 | 所有 E2E | `pageerror` 必须为空 |
| 对比度 | `client/src/ui/contrast.ts` + `contrast.test.ts` | 文字/背景组合 ≥ 4.5:1；`style.css` 必须保留 `--muted` `--line` `--gold` `--mint` 四个 token |
| 用户文本 | 设计文档 6.6 | 昵称等用户输入一律 `textContent`，不用 `innerHTML` |
| 减少动态效果 | `style.css` 现有 `@media (prefers-reduced-motion)` | 必须扩展到所有新动效 |
| 提交防抖 | `lobby-view.ts` | 提交中禁用按钮；连接未就绪时禁用 |

---

## 二、现状盘点

### 2.1 页面结构（`client/index.html`）

```
main.app-shell
├─ header.topbar        品牌 / 连接状态 / 「服务端权威 · WebSocket」徽标
├─ section#lobby-view   大厅：.lobby-copy（文案）+ form#lobby-form（表单）
├─ section#room-view    房间（默认 hidden）
├─ section.stage-wrap   16:9 游戏舞台：#game（Phaser 画布）+ HUD/倒计时/暂停/重连/错误/结算覆盖层
└─ footer.footer
```

### 2.2 Phaser 场景与屏幕的对应（`client/src/main.ts`）

```ts
const sceneForScreen = { lobby: "lobby", room: "room-preview", countdown: "gameplay", ... };
```

大厅时画布跑 `LobbyScene`，房间时跑 `RoomPreviewScene`（关卡预览），对局时跑 `GameplayScene`。

### 2.3 用户要去掉的部分

`LobbyScene`（`client/src/view/lobby-scene.ts`，全文 33 行）画的是：

- 9 个半透明三角形（树）
- 一个半透明大圆
- 两行 Georgia 衬线大字 `FOREST` / `ICE / FIRE`

这就是截图里那张卡片的全部内容。

### 2.4 去掉它之后必须处理的三件事

1. **E2E 会失败**：`smoke.spec.ts` 断言 `#game canvas` 可见。画布是 `Phaser.Game` 的唯一画布，不能删；需要让 `#game` 在大厅态保留一个可见但「无内容」的占位，或调整断言（见 Q1）。
2. **大厅 → 房间的预览会闪一下**：`RoomPreviewScene` 在切到房间时才加载美术资源。
3. **Phaser 启动开销**：大厅页面白白创建 WebGL 上下文。可选方案是「大厅不启动 Phaser，进房间时再启动」（延迟启动），但这会改动 `main.ts` 的生命周期，风险更高（见 Q1）。

### 2.5 游戏内美术语言（首页必须与之协调）

| 关卡 | 天空 | 远山/山脊 | 强调色 |
|---|---|---|---|
| 森林 | `#7fc9d9` → `#c9ebd4` | `#4e7f5c` `#376b4a` `#24503a` | `#8fd06a` |
| 冰窟 | `#0e2a3a` → `#23516a` | `#38748f` `#4b8fae` | `#9dc4d4` |
| 火焰 | `#2a1114` → `#6b2a1c` | `#4a1f1a` `#61291f` `#7d3826` | `#d4562e` |

角色：Kenney 方块人，火 `#f0873f` / 冰 `#4fc3f7`（衬衫染色）。美术风格是**扁平矢量、圆角、柔和明度**，不是像素风。

现有首页配色：近黑墨绿底 `#081310`、薄荷 `#a6e5c1`、金 `#e6bc74`、正文 `#edf5ef`。首页是暗色，而游戏内是明亮的白天/洞窟/熔岩——两者目前是割裂的。

---

## 三、设计方向

### 3.1 概念：「三道门」

首页不讲「我们有什么功能」，而是把游戏的三关直接摊开在你面前：**森林、冰窟、火焰**。两者选一，就是选你这一局的身份；这正好对应游戏的核心机制——火与冰各有所长、分路协作。

核心意象：**两个角色站在分岔路口**，左边是火的路（岩浆在脚下），右边是冰的路（水潭在脚下），远处是三关的轮廓。

记忆点：选元素时，整页的**主色调**从森林绿切换为火橙或冰蓝——你选的不是按钮，是整个页面的气氛。

### 3.2 色调方向（已定：方案 B）

**方案 B（明暗反转）**：首页改成游戏内森林关的明亮天空（`#7fc9d9` → `#c9ebd4`）与草绿山丘，表单用深色浮层。入场时像走进游戏世界，进房间后预览画布自然衔接。

连带工作：

- 重做整套配色 token；`--muted` `--line` `--gold` `--mint` 四个 token 名必须保留（`contrast.test.ts` 检查），但取值可改。
- 重写 `client/src/ui/contrast.ts` 的 `TEXT_SURFACE_PAIRS`：明亮背景下，原先按暗底校准的浅色文字（`#91a89e`、`#8ba99a` 等）几乎全部不达标，需要重新选色。
- 表单卡片与其他覆盖层（暂停、结算、重连）若仍是深色，需确认与明亮首页并置时是否协调（见 Q6）。

### 3.3 字体（已定：自托管开源字体）

- **标题（中文）**：思源宋体 / Noto Serif SC（开源 OFL）
- **正文与表单**：思源黑体 / Noto Sans SC，或保留系统字体栈
- **英文小标（eyebrow）**：等宽字体，如 JetBrains Mono（OFL），仅用于 `ROOM CODE`、`TWO PLAYERS` 这类标签

连带工作：

- 新增 `client/public/fonts/`，按 `client/public/art/README.md` 的格式写授权说明。
- **体积**：思源宋体全字集有数千字、单个字重数 MB。首页实际用到的汉字很少，应做子集化（例如用 `fonttools` / `pyftsubset` 只保留首页与界面用到的字），或改用按 unicode-range 分片的 woff2。
- **加载**：`@font-face` 用 `font-display: swap`；`splitText` 需等字体就绪后再拆分（`document.fonts.ready`），否则字体替换会让已拆分的字符重排。
- **对比度**：明亮背景下字体变细会降低可读性，标题字重与颜色需重新校准。

### 3.4 布局（桌面，≥ 960px 宽）

```
┌──────────────────────────────────────────────────────────────────┐
│ FOREST / ICE / FIRE                    ● 已连接   服务端权威·WS   │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│   TWO PLAYERS · ONE WAY FORWARD                                  │
│                                                                  │
│   穿过森林，                    ┌──────────────────────────────┐ │
│   与同伴抵达终点。              │ 01  开始冒险                 │ │
│                                 │ 昵称 [__________]            │ │
│   火与冰各有所长……              │ 元素 ( 火 ) ( 冰 )           │ │
│                                 │ [ 创建房间  → ]              │ │
│   [60Hz 权威模拟][本地预测]…    │ ─── 或加入已有房间 ───       │ │
│                                 │ 房间码 [ABC234] [加入]       │ │
│                                 └──────────────────────────────┘ │
│                                                                  │
│   ────────────────────────────────────────────────────────────── │
│   森林            冰窟            火焰      （三关剪影长卷）      │
└──────────────────────────────────────────────────────────────────┘
```

- 首屏一屏内完成所有操作，不滚动（现有一致）。
- 左侧文案区可整体退后，让表单成为视觉焦点；文案在桌面宽度下允许两行以内。
- 底部「三关剪影长卷」是氛围层：三层视差山脊（森林绿 / 冰蓝 / 熔岩红）沿屏幕底边展开，页面加载时由左至右生长。
- 表单卡片保留圆角容器，但边框与底色要跟新色调走。

### 3.5 去掉画布背景后的舞台（已定）

- **画布保留**：`Phaser.Game` 与 `#game` 画布不动，`LobbyScene` 不再绘制任何内容（删除 `lobby-scene.ts` 中的绘制代码，或整个场景文件）。
- **大厅时隐藏舞台**：`.stage-wrap` 在 `screen === "lobby"` 时 `hidden`，进房间时显示。为此 `smoke.spec.ts` 中 `#game canvas` 可见性断言需要调整。

#### 错误提示会被一起藏掉（已实测，2026-12-08）

`#error-view` 是 `.stage-wrap` 的子元素（`client/index.html:159`），而 `error-view.ts` 只在 `state.error && state.screen === "lobby"` 时显示它——也就是说，这个提示**只在首页出现**。舞台隐藏后，协议版本不匹配（`VERSION_MISMATCH`）和收到无效消息（`INVALID_PAYLOAD`）这两类 `fatal` 错误会完全不可见，而它们恰好是玩家最需要看到的提示（「客户端与服务端协议版本不一致，请更新后重试。」）。

**实测的真实行为**（用真实 overlay controller 驱动，截图见原型 `shots/real-error-*.png`）：

| 状态 | 可见元素 | 舞台 |
|---|---|---|
| 普通错误（如 `ROOM_NOT_FOUND`） | 大厅 + 错误提示 | 未隐藏 |
| `fatal` 错误 | **只有错误提示** | 未隐藏（空画布） |

关键发现：`fatal` 时**大厅和房间视图都会隐藏**——`lobby-view.ts:51` 的条件是 `state.screen !== "lobby" || state.fatal`。所以 `fatal` 页面只剩顶栏、一块几乎全黑的空画布和顶部一条提示。

**结论：建议选 (c)，(a) 单独使用站不住。**

- (a) 把 `#error-view` 从舞台移出，放到大厅视图旁边或顶栏下方。**问题**：`fatal` 时大厅已隐藏，移出舞台的提示失去容器，无处显示。（`multiplayer.spec.ts:125` 的 `#error-message` 断言仍应成立。）
- (b) `fatal` 状态下不隐藏舞台（`hidden` 条件加上 `&& !state.fatal`）。提示留在舞台里，普通错误也在舞台里。
- (c) 两者都做：普通错误在大厅内提示；`fatal` 时舞台不隐藏并显示阻断提示。**覆盖了 (b) 的全部场景，且没有 (a) 的缺口。**

`fatal` 时 (b) 与 (c) 的画面相同，区别只在普通错误时提示的位置。

**`RoomPreviewScene` 的资源加载时机。** 舞台隐藏期间 Phaser 仍在运行，进房间时才加载美术资源，首次进房间会闪一下。隐藏期间可以保持场景不启动，或接受首帧闪烁。

**画布尺寸。** 舞台从 `display: none` 恢复时，`Phaser.Scale.FIT` 需要重新计算尺寸，切换后应显式 `game.scale.refresh()`，并在 E2E 中验证房间预览可见。

#### 舞台在各状态的样子（实测，1440×900 视口）

`.stage-wrap` 实测位置 x=110、y=232、尺寸 1220×687（画布 1218×685）。

| 屏幕 | 舞台 | 画布内容 |
|---|---|---|
| 大厅 | 隐藏 | 无（保留画布但不绘制） |
| 房间 | 显示 | 缩小一半的森林关预览，带教学提示文字 |
| 倒计时 | 显示 | 关卡预览 + 倒计时覆盖层 |
| 对局 | 显示 | HUD 占顶部一条 + 放大的关卡与两个角色 |
| 暂停 | 显示 | 暂停覆盖层压在画布上 |

---

## 四、动效设计（anime.js 5.0.0）

### 4.1 依赖

- 包：`animejs@5.0.0`（MIT，npm 可装），加入 `client/package.json` 依赖。
- 引入方式：按需子路径引入以配合 tree shaking，例如
  ```ts
  import { animate } from "animejs/animation";
  import { createTimeline } from "animejs/timeline";
  import { stagger } from "animejs/utils";
  import { splitText } from "animejs/text";
  import { createScope } from "animejs/scope";
  import { svg } from "animejs/svg";
  ```
- 体量参考（文档）：JS 版 `animate()` 约 10 KB gzip，WAAPI 版 `waapi.animate()` 约 3 KB gzip。首页动效以 DOM/SVG 为主，可在实现时评估是否用 `waapi.animate()` 替代部分简单补间。

### 4.2 动效清单

| # | 动效 | 触发 | 手段 | 时长/缓动 |
|---|---|---|---|---|
| 1 | 山脊长卷由左至右生长 | 页面加载 | SVG path `svg.createDrawable()`，`draw: '0 0' → '0 1'`，配合 `stagger()` 分层错开 | 1400ms，`out(3)` |
| 2 | 标题逐字升起 | 页面加载 | `splitText(h1, { chars: { wrap: 'clip' } })`，`animate(chars, { y: ['100%','0%'] })` | 每字 700ms，`out(4)`，`stagger(28)` |
| 3 | 副文案、标签依次淡入上移 | 页面加载 | `createTimeline().add(..., '<<+=80')` 编排 | 500ms，`out(3)` |
| 4 | 表单卡片入场 | 页面加载 | `y: [24, 0]` + `opacity: [0, 1]` | 600ms，`out(3)` |
| 5 | 元素选择切换整页主色 | 选火/冰 | `animate(document.documentElement, { '--accent': '#f0873f' })` CSS 变量补间 | 450ms，`inOut(3)` |
| 6 | 元素卡片选中弹性 | 选火/冰 | `ease: spring({ bounce: .4, duration: 420 })` 的 `scale` | 弹簧 |
| 7 | 火/冰精灵待机呼吸 | 常驻 | `animate(sprite, { y: [-3, 3], alternate: true, loop: true, ease: 'inOutSine' })` | 1800ms 循环 |
| 8 | 按钮悬停磁吸/微抬 | 鼠标悬停 | `animate(btn, { scale: 1.03 })`，离开回弹 | 220ms，`out(3)` |
| 9 | 按钮按下反馈 | 点击 | `scale: [0.97, 1]` | 180ms |
| 10 | 房间码输入逐格高亮 | 输入 | 每格 `animate(cell, { scale: [1.15, 1] })` | 160ms |
| 11 | 错误提示抖动 | 协议错误 | `x: [0, -8, 8, -4, 4, 0]` 关键帧 | 420ms，`out(2)` |
| 12 | 大厅 → 房间转场 | 进房间成功 | 大厅整体淡出上移，舞台淡入 | 500ms，`inOut(3)` |
| 13 | 减少动态效果 | 系统开启 | `createScope({ mediaQueries: { reduceMotion: '(prefers-reduced-motion: reduce)' } })`，命中时全部 `duration: 0` 或直接 `utils.set()` 终态 | — |

### 4.3 生命周期与清理

- 整个首页动效包在一个 `createScope({ root: '#lobby-view' })` 里，`lobby-view.ts` 的 `dispose()` 调用 `scope.revert()`，一次性撤销所有动画并移除事件监听。
- 大厅隐藏（`root.hidden = true`）时暂停循环动画（`scope` 内动画 `.pause()`），避免后台空转；重新显示时 `.play()`。
- `engine.pauseOnDocumentHidden` 默认为 `true`，标签页隐藏时自动暂停，无需额外处理。

### 4.4 可访问性

- `splitText` 默认 `accessible: true`，会保留一份可被读屏读取的原始文本克隆；标题拆分后读屏仍读整句。
- 循环动效（#7）不能抢占键盘焦点，不能拦截点击（`pointer-events: none`）。
- 所有动效只改 `transform` / `opacity` / CSS 变量，避免布局抖动（`width`/`top` 等会触发重排）。
- 焦点环（`outline: 2px solid var(--gold)`）保持可见，不被动效遮挡。

---

## 五、实现计划（确认后执行）

### 5.1 改动文件

| 文件 | 改动 |
|---|---|
| `client/package.json` | 新增 `animejs` 依赖 |
| `client/index.html` | 重写 `#lobby-view` 结构（保留所有既有 ID）；`#error-view` 位置按 Q8 结论调整 |
| `client/src/style.css` | 首页样式重写为明亮世界；保留 `--muted` `--line` `--gold` `--mint` 与既有覆盖层样式 |
| `client/src/ui/lobby-view.ts` | 接入 anime.js 动效与 `createScope`；表单逻辑与 ID 不变；大厅时隐藏 `.stage-wrap` |
| `client/src/ui/contrast.ts` | 重写 `TEXT_SURFACE_PAIRS`（明亮背景下全部重新选色） |
| `client/src/view/lobby-scene.ts` | 删除绘制代码（画布保留，场景为空）或删除文件 |
| `client/src/main.ts` | 大厅态场景策略调整 |
| `tests/e2e/smoke.spec.ts` | 调整 `#game canvas` 可见性断言 |
| `client/public/fonts/` | 自托管字体（子集化）与授权说明 |

### 5.2 步骤

1. 加依赖，`pnpm install`。
2. 静态结构与样式先行，动效后加——保证「无 JS 动效时页面也完全可用」。
3. 接入 anime.js：先入场时间线，再交互反馈，最后循环动效。
4. `prefers-reduced-motion` 路径验证。
5. 更新对比度清单，`pnpm test` 全绿。
6. E2E：smoke / multiplayer / desktop-ui / full-run 全部跑通；联机改动需记录双浏览器 smoke 结果。

### 5.3 风险

| 风险 | 说明 | 缓解 |
|---|---|---|
| E2E 稳定性 | 入场动效期间元素 `opacity: 0`，Playwright 的 `toBeVisible` / `fill` 可能受影响 | 动效只作用于装饰层；表单控件不做 opacity 入场，或入场时间 ≤ 600ms 且不阻塞交互 |
| 首屏性能 | 大厅同时跑 Phaser WebGL 与多组循环动画 | 大厅态舞台隐藏、场景不启动；循环动效仅 2–3 个 |
| 对比度 | 方案 B 的明亮背景会改变大量既有组合 | 先更新 `contrast.ts` 再写样式，用单测把关 |
| 字体体积 | 自托管中文字体全字集数 MB | 子集化到界面实际用字；`font-display: swap` |
| splitText 与字体 | 字体加载完成后字符位置会变 | 等 `document.fonts.ready` 再拆分；只拆 `chars` 不拆 `lines` |
| Phaser 画布 | 舞台从 `display: none` 恢复时，`Phaser.Scale.FIT` 需要重新计算尺寸 | 切换后显式 `game.scale.refresh()`，并在 E2E 中验证房间预览可见 |
| 错误提示被藏 | `#error-view` 在舞台内，舞台隐藏后 `fatal` 错误不可见 | 按 Q8 建议 (c)：提示移出舞台 + `fatal` 时舞台不隐藏。已实测，见 3.5 |
| 明亮与深色并置 | 首页明亮，暂停/结算/重连覆盖层仍深色 | Q6 确认是否统一 |

---

## 六、待确认问题

### 6.1 已确认（2026-12-08）

**Q1 · 画布** → 画布保留但不再绘制内容；大厅时隐藏整个舞台，进房间时显示。连带问题见 3.5。

**Q2 · 色调** → 方案 B，改为游戏内的明亮世界。连带工作见 3.2。

**Q3 · 字体** → 引入自托管开源中文字体。连带工作见 3.3。

**Q4 · 动效强度** → 由我自选；具体项目下一轮讨论（见 6.3）。

### 6.2 仍未回答

**Q5 · 背景氛围层？**
底部「三关剪影长卷」（SVG 山脊视差）是否需要？还是希望首页更干净，只有文字和表单？

**Q6 · 其他界面是否跟随？**
房间页、HUD、暂停、结算、重连的视觉是否一并换成新设计语言？
- (a) 只改首页
- (b) 全部统一（工作量明显更大，且涉及 `desktop-ui.spec.ts` 的包围盒断言）

选了方案 B 之后这个问题更突出：首页变亮，而暂停、结算、重连覆盖层仍是深色半透明，并置时是否协调需要确认。

**Q7 · 文案是否重写？**
现有文案：`TWO PLAYERS · ONE WAY FORWARD` /「穿过森林，与同伴抵达终点。」/「火与冰各有所长。选择你的元素，邀请一位朋友，在服务端权威的双人联机世界中协作前进。」/ 三个标签「60 Hz 权威模拟」「本地移动预测」「桌面键盘」。
- (a) 保留
- (b) 重写（请给方向：更游戏化 / 更简洁 / 中英混排）

**Q8 · 协议错误提示放哪里？**（由 Q1 引出，见 3.5）

已实测并给出建议：**选 (c)**。实测发现 `fatal` 时大厅和房间视图都会隐藏，所以 (a) 单独使用会让提示失去容器；`fatal` 时 (b) 与 (c) 画面相同，区别只在普通错误时提示的位置。详见 3.5。

- (a) 把 `#error-view` 移出舞台 —— **单独使用有缺口**
- (b) `fatal` 状态下不隐藏舞台
- (c) 两者都做 —— **建议**

待用户确认。

### 6.3 下一轮要讨论的动效细节

Q4 选了「自选」，我会在下一轮给出具体取舍建议。初步倾向：

- **必做**：入场编排（山脊生长、标题逐字、副文案错峰、表单入场）、选元素切换整页主色、按钮按下反馈、错误提示抖动、减少动态效果。
- **看效果再定**：角色精灵待机呼吸（循环动效，会持续占用帧预算）、按钮悬停磁吸（与浏览器原生 hover 反馈叠加，可能显得多余）。
- **可能不做**：房间码逐格高亮（现有是单个 `input`，拆成六格会改变 DOM 与输入体验，影响 E2E 的 `fill`）。

需要你确认的是：循环动效（常驻呼吸）是否接受，以及房间码输入框是否允许从单框改成六格。

---

## 七、原型与实测依据（2026-12-08）

原型在仓库之外，**未改动任何项目代码**。

| 项 | 位置 |
|---|---|
| 舞台原型（可交互） | `E:\Projects\tools\homepage-prototype\index.html`，服务 `python -m http.server 5182 --bind 127.0.0.1` |
| 真实客户端各状态截图 | `E:\Projects\tools\homepage-prototype\shots\stage-*.png`（大厅、房间、倒计时、对局、暂停、首页错误） |
| 真实错误页截图 | `shots\real-error-ordinary.png`、`shots\real-error-fatal.png` |
| 裁出的纯画布画面 | `shots\canvas-*.png`（原型舞台用） |
| 截图脚本 | `capture_stage.mjs`（走真实建房/加入/准备/对局流程）、`capture_fatal.mjs`（驱动真实 overlay controller）、`shoot.mjs`（原型各状态） |
| 字体子集化脚本 | `subset_fonts.py` |
| 首页原型（另一会话） | `.claude/worktrees/homepage-redesign-docs/.claude/prototypes/homepage/`，端口 5180 |

实测数据：

- 舞台几何（1440×900）：`.stage-wrap` x=110、y=232、1220×687；画布 1218×685。
- 字体子集化：377 个字符，思源宋体 1493 KB → 59 KB，思源黑体 1116 KB → 45 KB，JetBrains Mono 21 KB → 16 KB。
- anime.js 5.0.0 ESM 包 131 KB（`dist/bundles/anime.esm.min.js`），MIT。

---

## 八、anime.js 依据

文档抓取自 https://animejs.com/documentation（版本 5.0.0），本地副本在 `E:\Projects\tools\animejs-docs\pages\`。本文引用的 API：

| API | 用途 | 文档页 |
|---|---|---|
| `animate(targets, parameters)` | 基础补间 | `documentation__animation.txt` |
| `createTimeline(parameters)` / `.add()` / `.set()` / `.call()` / `.label()` / `.init()` | 入场编排 | `documentation__timeline*.txt` |
| 时间位置（绝对、`'+=100'`、`'<<'`、`'<<+=80'`、`stagger()`） | 编排定位 | `documentation__timeline__time-position.txt` |
| `stagger(value, { from, start, grid, ease })` | 错峰 | `documentation__utilities__stagger*.txt` |
| `splitText(target, { chars, words, lines, accessible, wrap, class })` | 标题拆分 | `documentation__text__splittext*.txt` |
| `svg.createDrawable(target)` → `draw: '0 1'` | 山脊描线生长 | `documentation__svg__createdrawable.txt` |
| `svg.createMotionPath(path)` | 沿路径运动（备用） | `documentation__svg__createmotionpath.txt` |
| `createScope({ root, defaults, mediaQueries })` / `.add()` / `.revert()` | 作用域、媒体查询、批量清理 | `documentation__scope*.txt` |
| 内置缓动（`out(3)`、`inOut(3)`、`outExpo`、`inOutSine` 等）与 `spring({ bounce, duration })` | 缓动 | `documentation__easings*.txt` |
| `utils.set()` / `utils.remove()` / `utils.cleanInlineStyles()` | 终态设置与清理 | `documentation__utilities__*.txt` |
| `waapi.animate()`（3 KB gzip） | 轻量补间备选 | `documentation__web-animation-api*.txt` |
| `engine.pauseOnDocumentHidden`（默认 `true`） | 标签页隐藏自动暂停 | `documentation__engine__engine-parameters__pauseondocumenthidden.txt` |
