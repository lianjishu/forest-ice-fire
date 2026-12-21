# 网络协议

## 传输与版本

- Socket.IO 仅使用 WebSocket；HTTP 只提供健康检查和静态资源。
- 每个事件载荷必须包含 `protocolVersion: 2`。
- 客户端事件名由 `shared/src/protocol/client-events.ts` 的 allowlist 派生；服务端使用严格 Zod schema 校验，未知字段和非法值一律拒绝。
- 单 Socket.IO 载荷上限 16 KiB；单条输入目标小于 2 KiB；房间请求目标小于 512 B。
- **Origin allowlist**：`CORS_ORIGINS` 非空时，Engine.IO 的 `allowRequest` 会在 WebSocket 握手阶段校验 `Origin`，不在白名单或缺 `Origin` 一律拒绝（`cors.origin` 只覆盖轮询，不保护纯 WebSocket 握手）。白名单为空时保持宽松的本地开发默认。E2E 的 Playwright 配置会把本次客户端端口写入 `CORS_ORIGINS`，避免 `.env` 固定的 5273 拒绝其它端口。
- **客户端 IP**：`TRUST_PROXY=1` 时按 `x-forwarded-for` 首段解析限流身份（截断 64 字符，异常回退到 socket 地址），部署在 Nginx 后必须开启，否则所有客户端共用一个限流桶。
- **控制面限流**：`sync:ping` / `sync:resync-request` / `pause:request` / `match:restart-request` / `room:select-character` / `room:select-element` / `room:ready` / `room:leave` 共用每 IP 令牌桶（容量 30，每秒补 1）。正常节奏（5 秒一次 ping、偶发 resync）远低于阈值；`sync:resync-request` 会触发全量广播，必须限流防放大。
- **结构化日志**：连接、建房/加入/重连/离开、协议错误、断线、房间销毁都会记录 `{ roomId, runId, playerId, eventSeq, event, ip, reason }`。字段走运行时白名单，`reconnectToken` 与完整载荷永不落日志。

## 事件目录

| 方向 | 事件                                                        | 说明                                          |
| ---- | ----------------------------------------------------------- | --------------------------------------------- |
| C→S  | `room:create`                                               | 创建私密房间并选择偏好元素；可带 `preferredCharacter` |
| C→S  | `room:join`                                                 | 使用 6 位房间码加入；可携带重连 token；可带 `preferredCharacter` |
| C→S  | `room:leave`                                                | 主动离开房间                                  |
| C→S  | `room:select-character`                                     | 等待状态选择角色（角色 = 元素）              |
| C→S  | `room:select-element`                                       | 旧事件，向后兼容：等价于选该元素的默认角色   |
| C→S  | `room:ready`                                                | 设置准备状态                                  |
| C→S  | `player:input`                                              | 输入意图、连接 epoch、输入序号和跳跃按下沿 ID |
| C→S  | `pause:request`                                             | 请求暂停或恢复                                |
| C→S  | `match:restart-request`                                     | `confirm: true` 确认或 `false` 撤销当前关/整局重开 |
| C→S  | `sync:ping` / `sync:resync-request`                         | RTT 采样和全量重同步                          |
| S→C  | `protocol:hello` / `protocol:error`                         | 版本握手和协议错误                            |
| S→C  | `room:state` / `room:credentials` / `room:reconnected`               | 房间投影、初始重连凭证和重连结果                    |
| S→C  | `match:started`                                             | 对局、关卡和倒计时开始                        |
| S→C  | `game:snapshot`                                             | 20 Hz 紧凑完整快照                            |
| S→C  | `game:event`                                                | 死亡、复活、拾取、检查点和出口可靠事件        |
| S→C  | `game:full-state`                                           | 加入、重连、换关、重同步和卡顿恢复            |
| S→C  | `match:paused` / `match:resumed`                            | 暂停和恢复                                    |
| S→C  | `match:level-cleared` / `match:completed` / `match:aborted` | 比赛流程结果                                  |
| S→C  | `sync:pong`                                                 | 心跳响应                                      |

## 选角（角色 = 元素）

- 角色共六个：`fire-kenney` / `fire-female` / `fire-3d`（火）与 `ice-kenney` / `ice-adventurer` / `ice-3d`（冰）。每个角色固定属于一种元素（`CHARACTER_ELEMENT`），选角色即选元素。
- `room:create` / `room:join` 省略 `preferredCharacter` 时按偏好元素推导默认角色（`fire` → `fire-kenney`，`ice` → `ice-kenney`）；元素以角色为准。
- `room:state.players[].character` 是必填的服务端权威字段；`element` 保留，由角色推导。
- `room:select-character` 校验：仅 `waiting` / `ready` 阶段可改；对方已选同一角色 → `CHARACTER_TAKEN`；对方占了该角色所属元素 → `ELEMENT_TAKEN`；成功后清除双方准备状态并广播新的 `room:state`。
- 旧 `room:select-element` 保留兼容：服务端收到后等价于选择该元素的默认角色。

## 重开确认

- `room:state.restartConfirmedPlayerIds` 是服务端权威投影，最多两个严格唯一的玩家 ID，按 `players` 成员顺序排列；旧 revision 不得覆盖新状态。
- 仅已连接成员可在 `playing`、`paused` 或 `completed` 阶段发送 `match:restart-request`。首次有效确认和有效取消均广播新的 `room:state`；重复确认或取消未确认成员是幂等空操作。
- 两名不同成员确认后，`playing`/`paused` 重开当前关：保留本关已用时间和死亡，不累计放弃 attempt 的宝石，清空确认与待处理输入；`inputSeq` 不重置（仅 `connectionEpoch` 变化时归零）。
- `completed` 首次确认保留原结算，第二次确认开始新 run：生成新 `runId`，清空累计用时/死亡/宝石，从 forest 开始，并生成新 `levelAttemptId`。
- 成员断线时清除其确认并广播；`waiting`、`ready`、`countdown`、`level-cleared` 和 `aborted` 均拒绝重开。客户端只发送请求，不乐观修改确认集合或提前进入新 run。

## 序号作用域

- `inputSeq`：`(roomId, playerId, connectionEpoch)` 内单调递增。**换关与重开当前关都不重置**：服务端只清空待处理缓冲，保留已应用序号，否则客户端后续输入会被判为乱序而永久缓冲。
- `connectionEpoch`：每次新连接递增；重连后从 0 重新开始（此时客户端与服务端同时归零）。
- `runId`：新对局或整局重开时变化。
- `levelAttemptId`：进入或重开当前关时变化。
- `serverTick`：房间对局内单调递增。
- `eventSeq`：可靠事件专用；快照通过 `lastEventSeq` 暴露缺口。
- `jumpPressId`：每次跳跃按下沿递增；服务器只消费新的 ID。

服务端收到输入时：

1. 先按 `inputSeq` 记账，再决定是否应用到世界：结算与过渡期同样要推进序号，否则客户端计数会与服务端错位。
2. `seq === lastApplied + 1`：接受并执行。
3. `seq <= lastApplied`：只确认，不重复执行。
4. `seq > lastApplied + 1`：最多等待 8 帧。
5. 缺口超过 250 ms：以收到的序号重新对齐，客户端下一帧即可恢复连续。
6. epoch 不符：拒绝。

## 快照与恢复

快照包含协议版本、房间/对局/关卡尝试 ID、服务器 tick、阶段、两名玩家状态、宝石与检查点集合、出口保持 tick、输入 ack 和最后事件序号。静态平台不随快照发送，客户端按 `levelId + levelHash` 加载 shared 关卡数据。

客户端只预测本地移动；危险、拾取、死亡、检查点、出口和通关只接受服务端结果。远程玩家使用约 100 ms 插值。死亡、复活、换关、传送、重连和版本不匹配时清空预测历史并请求 full-state。

**乱序、重复与旧 epoch 快照**（阶段 6 加固）：

- 同一 `runId + levelAttemptId` 内，`serverTick` 不递增的快照视为重复或乱序，直接丢弃，避免 ack 与预测历史回退。
- `connectionEpoch` 小于本地已知值的快照丢弃；epoch **只在变大时更新**。若允许回退，此后客户端所有输入都会被服务端判为 `STALE_EPOCH`，连接永久卡死。
- 迟到的旧 `game:full-state`（同 attempt 但 epoch 更小或 tick 更小）不覆盖更新的状态。
- 重同步请求发出后，若 2 秒内没有收到可用的连续快照，允许再次发起，避免一次丢失的响应让客户端永久停止重试；缺口期间保持等待，不会每个快照都重发。
