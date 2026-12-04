# 阶段 4 客户端详细设计

更新日期：2026-12-01

状态：详细设计已获用户批准；**实施完成，验收通过（2026-12-01）**。实施与验证结果见 `.claude/plans/forest-ice-fire-implementation.md` 阶段 4“实施结果”。

## 1. 范围与约束

本设计只覆盖 canonical 实施计划中的阶段 4：客户端联机与预测垂直切片。

- 目标平台：**电脑浏览器**。
- 不实现手机版、触控按钮、虚拟摇杆、横屏适配或移动端安全区布局。
- 不重新讨论已批准的完整游戏范围。
- 不创建第二份 canonical 实施计划；实施拆解后续写入 `.claude/plans/forest-ice-fire-implementation.md`。
- 不提交、不推送，不改动用户已有文档迁移状态。

核心不变量：

- 服务端权威。客户端只发送输入、预测本地移动、插值远程状态和渲染。
- 客户端不得决定碰撞结果、危险、死亡、拾取、检查点、出口或通关。
- 本地预测必须接受服务端校正。
- Phaser 只负责渲染和表现，不使用 Arcade Physics 作为权威或客户端判定来源。

## 2. 已确认的界面选择

### 2.1 整体布局

采用 **A · 单页控制台**：

- 昵称、元素、建房/加入在同一页完成。
- 进入房间后原位切换为房间视图，不增加弹窗式建房流程。
- 大厅、房间、HUD、暂停、重连和错误均由 HTML overlay 承载。

### 2.2 房间页结构

采用 **A2 · 顶部双人栏 + 下方场景**：

- 顶部显示房间码、两个玩家席位、主机标记、准备状态和连接状态。
- 顶部区域提供元素切换、准备/取消准备和离开房间操作。
- 下方保留完整 16:9 关卡预览。
- 进入对局后沿用顶部双人栏作为 HUD。

### 2.3 电脑键盘操作

| 动作 | 按键 |
| --- | --- |
| 向左 | `A` 或 `←` |
| 向右 | `D` 或 `→` |
| 跳跃 | `Space`、`W` 或 `↑` |
| 暂停/恢复 | `Esc` |

- 移动是 held 输入。
- 跳跃同时记录 held 状态和 press edge。
- `jumpPressId` 跨重连保持单调。
- 输入框聚焦时屏蔽游戏动作。
- `Space` 不穿透触发当前聚焦的 HTML 按钮。
- 只有比赛进行且没有其他覆盖层时，`Esc` 才发送暂停请求。

## 3. 客户端架构

### 3.1 单一应用状态

使用一个应用 store 作为 UI 和 Phaser 的共同数据源，保存：

- Socket.IO 连接状态。
- 当前页面状态。
- 房间状态与本地玩家身份。
- 刷新恢复凭证。
- 当前比赛快照、事件和结果。
- 当前错误与提示。

UI 和 Scene 只读取状态并响应变化，不各自维护独立的房间或网络状态。

### 3.2 模块边界

建议目录：

```text
client/src/
  app/
    store.ts
    session.ts
    screen-controller.ts
  net/
    connection.ts
    clock.ts
    snapshot-buffer.ts
    prediction.ts
    correction.ts
    interpolation.ts
    resync.ts
  input/
    actions.ts
    sampler.ts
    sender.ts
  view/
    lobby-scene.ts
    room-preview-scene.ts
    gameplay-scene.ts
    state-renderer.ts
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

约束：

- `net/`、`input/` 和 `app/` 不依赖 Phaser，便于 Vitest 单测。
- `view/` 不发送网络请求，不修改权威状态。
- `ui/` 不直接访问 Socket.IO，通过应用 store 和命令接口交互。
- 网络消息形状与运行时 schema 只使用 `shared/` 定义。

### 3.3 Phaser 场景

保持一个 `Phaser.Game`，每个屏幕一个 Scene：

- `LobbyScene`：大厅背景。
- `RoomPreviewScene`：房间关卡预览。
- `GameplayScene`：权威、预测和插值后的比赛渲染。

Scene 切换不销毁整个游戏。断开连接或进入重连流程时不销毁 Phaser 实例。

## 4. 连接、会话与状态机

### 4.1 Typed Socket.IO

- 使用 `Socket<ServerToClientEvents, ClientToServerEvents>`。
- 只使用 WebSocket transport。
- 所有服务端入站事件通过 shared `parseServerEvent` 做运行时校验。
- 协议版本不匹配时停止自动重连，进入不可恢复错误页。
- 出站请求使用 shared 类型构造，不发送位置、死亡、拾取或通关结果。

### 4.2 状态轴

连接状态：

```text
connecting → connected ↔ reconnecting → disconnected
                         ↓
                       fatal
```

页面状态：

```text
lobby → room → countdown/game → result
  ↑        │          │
  └────────┴──────────┘
```

- 主动退房返回大厅。
- 房间不存在、已结束或凭证失效时返回大厅并显示原因。
- 比赛结果由服务端事件决定。

### 4.3 凭证与刷新恢复

- 昵称和元素偏好保存到 `localStorage`。
- `roomCode + reconnectToken` 只保存到当前标签页的 `sessionStorage`。
- token 不写入 URL、日志、持久化存储或错误上报。
- 页面刷新后自动使用当前标签页凭证重新发送 `room:join`。
- 重连成功以 `room:reconnected` 和 `game:full-state` 为准。
- 每次重连递增的 `connectionEpoch` 由服务端提供；客户端据此重置输入序号、ack 和预测历史。

### 4.4 断线与重连

- Socket.IO 自动重连期间保持当前页面和 Phaser 游戏。
- 断线时立即停止发送输入和推进本地预测。
- 重连成功后清空旧输入缓冲、预测历史和插值缓冲，再应用 full-state。
- `jumpPressId` 不随重连重置。
- 若服务器 15 秒宽限期已结束，`ROOM_NOT_FOUND` 将玩家带回大厅并提示重新建房。
- 重连覆盖层显示服务端提供的剩余宽限时间；客户端不自行判定房间仍然有效。

## 5. 输入、预测与校正

### 5.1 输入采样与发送

- `input/sampler.ts` 输出命名动作，不向 gameplay 暴露原始键码。
- 移动读取当前 held 方向；左右同时按下时取 0。
- 跳跃按下沿产生新的 `jumpPressId`，持续按住不会重复产生按下沿。
- `input/sender.ts` 每 33.3 ms 发送一次当前动作。
- 预测以 60 Hz 运行；同一输入包在下一个包到达前持续生效，与服务端保留最新输入的规则一致。
- 暂停、断线、死亡、复活、换关和重连时清空输入缓冲与 held 状态。

### 5.2 时钟对齐

- `net/clock.ts` 通过 `sync:ping/pong` 估算 RTT 和服务端时钟偏移，并以权威 `game:full-state` 的 `serverTick` 锚定对局相对时间；不得把绝对 Unix 时间直接与从 0 开始的 `serverTick` 比较。
- 服务端暂停时 `serverTick` 冻结，客户端相对时钟同步冻结；`match:resumed` 按权威 tick 重新锚定，避免暂停时长造成快照过期误判。
- 时钟对齐只用于把本地预测历史映射到 `serverTick`。
- 客户端时间戳不用于决定输入是否重复、碰撞是否发生或游戏是否结束。

### 5.3 本地预测

- `net/prediction.ts` 使用 shared `stepCharacter`。
- 静态 collider 从 shared 关卡数据生成，并按 `levelId + levelHash` 校验。
- 只预测本地角色的移动、速度和静态平台碰撞。
- 不预测危险、死亡、宝石、检查点、出口或通关。
- 坐标计算保持 shared 固定点数，只在最终渲染时转换为像素。
- shared 快照未包含的 `coyoteTicksRemaining`、`jumpBufferTicksRemaining`、`jumpCutApplied` 根据权威可见状态重建；该近似只影响短期预测，最终必须由快照校正。

### 5.4 ack 后重放

- 每个预测 tick 保存输入包序号、动作和角色状态。
- 收到快照后，以服务端状态为基准。
- 丢弃 `inputSeq <= ackInputSeq` 的历史。
- 仅重放 `inputSeq > ackInputSeq` 的未确认输入。
- full-state、重连或无法对齐的历史进入硬校正，不继续猜测。

### 5.5 校正规则

| 情况 | 处理 |
| --- | --- |
| 误差 ≤ 12 px | 逻辑状态保持预测，渲染位置约 80 ms 平滑追赶 |
| 误差 > 24 px | 直接对齐服务端位置 |
| 死亡、复活、换关、传送、重连、full-state | 硬校正并清空历史 |
| 暂停恢复 | 硬校正并清空旧输入与预测历史 |
| 快照或事件序号出现无法补齐的缺口 | 请求 `sync:resync-request`，等待 full-state |

### 5.6 远程插值

- 远程玩家不做预测。
- 使用约 100 ms 插值延迟。
- 快照缓冲目标约 250 ms。
- 超过约 500 ms 没有可用快照时请求重同步。
- 快照过期时不外推权威结果。

## 6. 界面与比赛事件

### 6.1 大厅

- 昵称输入。
- 火/冰元素选择。
- 创建房间。
- 6 位房间码加入。
- 顶部常驻连接状态。
- 提交期间禁用重复操作。
- 可重试错误保留在当前页，房间失效错误回大厅。

### 6.2 房间页

- 顶部房间码。
- 两个玩家席位：昵称、元素、主机标记、准备状态、连接状态。
- 切换元素、准备/取消准备、离开房间。
- 下方显示当前关卡预览。
- 房间状态只以服务端 `room:state` 为准。

### 6.3 倒计时与 HUD

- `match:started` 后显示服务端倒计时。
- 收到 playing 快照后关闭倒计时，客户端不自行判定开始。
- HUD 显示房间码、双方元素/昵称/宝石数/死亡数。
- HUD 显示本地检查点状态、出口提示和暂停按钮。
- HUD 由快照和事件驱动，不轮询碰撞结果。

### 6.4 暂停

- 显示由谁暂停。
- 任意一方均可恢复。
- 覆盖层打开时停止本地输入与预测。
- 恢复后等待新的按键按下，避免 held 状态卡住。

### 6.5 重连

- 保留底层比赛画面。
- 显示“正在重新连接”和服务器提供的剩余宽限时间。
- 重连成功后由 full-state 恢复画面。
- 不提示用户手动刷新，以免破坏 token 恢复流程。

### 6.6 错误与结算

- 普通协议或操作错误使用非阻断提示。
- 协议版本不匹配或持续非法消息使用阻断错误页。
- 昵称等用户文本通过 `textContent` 渲染，不使用 `innerHTML`。
- 比赛完成或放弃时显示服务端结果。
- 结果页提供重新开始或返回大厅；是否可用由服务端状态决定。

## 7. 数据流

1. 键盘事件进入命名动作采样器。
2. 采样器产生 held 状态和跳跃按下沿。
3. 发送器以 30 Hz 发送 `player:input`。
4. 本地预测器以 60 Hz 使用 shared 物理推进本地角色。
5. Socket.IO 收到服务端事件后，先经过 shared schema 校验。
6. store 更新房间、快照、事件和连接状态。
7. 校正器使用 ack 和快照修正本地预测。
8. 插值器生成远程玩家的渲染状态。
9. Phaser Scene 读取渲染状态绘制画面。
10. HTML overlay 读取 store 显示大厅、HUD、暂停、重连和错误。

## 8. 测试设计

### 8.1 客户端纯逻辑单测

- 命名动作采样：左右、反向、同时按下、跳跃按下沿、持续按住。
- 30 Hz 发送节流与暂停/断线期间停止发送。
- `jumpPressId` 跨重连保持单调。
- 时钟偏移与 RTT 估算。
- 快照缓冲排序、目标延迟、过期与缺口检测。
- 远程 100 ms 插值。
- ack 后丢弃已确认输入并重放未确认输入。
- 软校正、硬校正和 full-state 重置。
- 死亡、复活、换关、暂停恢复时清空历史。
- 事件序号缺口触发 resync。

### 8.2 浏览器测试

扩展现有 Playwright smoke，不再只检查外壳：

- 第一个浏览器创建房间。
- 第二个浏览器加入房间。
- 双方选择火/冰并准备。
- 双方进入倒计时和 playing。
- 键盘移动后，另一端看到对应角色位置变化。
- 一方暂停，双方看到暂停；任意一方恢复。
- 刷新后使用 token 回到原房间和原位置。
- 元素被占、房间不存在等错误可见。
- 昵称按纯文本渲染。

### 8.3 验收命令

```text
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
```

联机变更必须记录真实双浏览器 smoke 结果后，才能更新 canonical 计划中的阶段状态。
