# 怎么测联机（不需要真人 partner）

本文说明如何在本机测试 Forest / Ice / Fire 的**双人联机**玩法。这是一款双人合作游戏，但**测试时不需要第二个真人**：开两个浏览器标签页各扮演一个玩家，两个客户端连同一个本地服务端即可。

---

## 一、最快的一次手动联机（推荐先跑这个）

### 1. 启动项目

```bash
cd E:\Projects\projects\gamedev-workspace\forest-ice-fire
pnpm dev
```

首次启动会依次做三件事：编译 `shared` → 并行启动 `server` 与 `client`。等两个服务都起来：

- 服务端：`http://127.0.0.1:3500/healthz` 返回 `{"status":"ok"}`
- 客户端：`http://127.0.0.1:5273`

> **端口说明**：仓库根目录的 `.env` 已把端口配成 3500（服务端）/ 5273（客户端），因为 Windows 保留 2946–3245 动态端口区间，3000 绑不上。`.env` 同时服务两个包，改一处即可（见 `server/src/env.ts` 与 `client/vite.config.ts` 的 `envDir`）。改完重启 `pnpm dev`。

### 2. 开两个标签页

| 标签页 | 昵称 | 元素 | 操作 |
|---|---|---|---|
| 标签页 A | `Host` | 火（免疫岩浆） | 创建房间 → 记下 6 位房间码 |
| 标签页 B | `Guest` | 冰（免疫水潭） | 填房间码 → 加入 |

**要点**：
- 两个标签页必须选**不同元素**（火/冰），服务端会拒绝重复元素
- 用同一浏览器开两个标签页即可；想避免互相抢焦点，用**无痕窗口**或**两个浏览器**
- 房间码形如 `V2K5UL`（6 位大写字母数字）

### 3. 开始游戏

两边都点「准备」→ 服务端校验双方就绪 → 自动开始（3 秒倒计时）→ 进入 `forest-01`。

进游戏后可以确认这些都在工作：

- 顶部 HUD：房间码、双方宝石数 / 死亡数、**出口同步 60/60** 进度、暂停按钮（Esc）
- 画面：橙色角色（火）、蓝色角色（冰）、平台、宝石、水潭、岩浆、出口
- 操作：**A / D 或方向键**移动，**空格**跳跃，**Esc** 暂停

### 4. 通关条件

双人**都要**站上各自的出口，且各自收齐本元素宝石，出口同步满 60 tick 才过关。之后进入 `ice-cave-01`，共三关。

---

## 二、自动化测试

```bash
FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm test:e2e
```

Playwright 会自动开两个**独立 browser context**（相当于两个隔离的浏览器实例），不需要手动准备。

`tests/e2e/` 下三个 spec：

| 文件 | 覆盖内容 |
|---|---|
| `smoke.spec.ts` | 单客户端：大厅加载、连接服务端 |
| `multiplayer.spec.ts` | 双客户端：建房、加入、移动、暂停、**重连** |
| `desktop-ui.spec.ts` | HUD 布局、暂停焦点、两种视口、结算页焦点陷阱 |
| `full-run.spec.ts` | 真实键盘输入打通三关（见下方状态说明） |

跑单个 spec：

```bash
cd tests
FIF_SERVER_PORT=3500 FIF_CLIENT_PORT=5273 pnpm exec playwright test --project=chromium e2e/multiplayer.spec.ts
```

`--project` 可选 `chromium` / `firefox`。

> `tests/playwright.config.ts` 已把端口参数化（`FIF_SERVER_PORT` / `FIF_CLIENT_PORT`，默认 3000/5173）。Windows 上 3000 绑不上，所以必须传这两个变量。

---

## 三、只想验证服务端逻辑（不开浏览器）

```bash
pnpm test                      # 全部单元与集成测试
pnpm exec vitest run server/src/rooms/room.test.ts   # 房间与输入序号
pnpm exec vitest run tests/integration/levels.test.ts # 三关推进与统计
```

`tests/verify-routes.test.ts` 是**离线路线验证器**：用真实 `shared` 模拟回放每条 E2E 路线，断言「所有宝石采到 + 出口同步满 60 tick」，并输出每个跳跃的落点余量。改路线数据时用它比在浏览器里试快得多（毫秒级 vs 2 分钟），且结果可复现。

---

## 四、常见问题

**端口被占 / `EADDRINUSE`**
```bash
netstat -ano | grep LISTENING | grep ":3500"
taskkill //PID <上面查到的PID> //F
```
注意 `server dev` 用的是 `tsx watch`：**杀掉父进程不会杀掉子进程**，端口仍被占用。要按上面 `netstat` 查到的 PID 逐个杀。

**首次 `pnpm dev` 偶发 `EADDRINUSE`**
`pnpm dev` 会先编译 `shared`，这会触发 `tsx watch` 重启 server，而此时旧 server 还没退。日志里出现一次 EADDRINUSE 不影响使用——新进程随即接管，两个端口最终都正常监听。若不放心，先 `pnpm --filter @forest-ice-fire/shared build` 再 `pnpm dev`。

**客户端显示「已连接」但进不了房间**
客户端的 WebSocket 地址来自 `.env` 的 `VITE_SERVER_URL`。改了 `.env` 必须重启 vite（改配置文件会触发 vite 重启），并确认服务端 `CORS_ORIGINS` 包含客户端来源。

**两个标签页元素相同**
服务端返回 `ELEMENT_TAKEN`。火与冰各一个，标签页 B 选冰。

**页面一直停在倒计时**
只有**双方都点了准备**才开始。检查两边 HUD 是否都显示「已准备」。

**角色不动 / 按键无反应**
点击页面让窗口获得焦点（浏览器里未聚焦的标签页不接收键盘事件）。HUD 的「宝石 / 死亡」计数不变说明输入没到服务端。

---

## 五、当前状态

| 项目 | 状态 |
|---|---|
| 双人联机（建房 → 加入 → 准备 → 开局 → 移动 / 跳跃 / 暂停 / 重连） | ✅ 可用，本文步骤已实测通过 |
| 服务端输入序号修复（换关后输入不再永久缓冲） | ✅ 完成，`pnpm test` 283 项全绿 |
| `full-run.spec.ts`（真实键盘自动打通三关） | ❌ 抖动性失败，见 `.claude/docs/session-handoff-2026-12-02-input-sequence-fix.md` 第四节 |

`full-run` 的失败与游戏逻辑无关：自动化脚本按**精确坐标**走位，而路线落点余量不足、浏览器比离线模型多一段网络往返滑行，导致角色偶尔落在平台边缘。手动双开两个标签页玩是正常的。

---

## 六、相关文件

| 路径 | 作用 |
|---|---|
| `.env` / `.env.example` | 本地端口与 CORS 配置（一个文件配两个包） |
| `server/src/env.ts` | 读取仓库根目录 `.env`，真实环境变量优先 |
| `client/vite.config.ts` | `envDir` 指向仓库根，`VITE_SERVER_URL` 传入客户端 |
| `tests/playwright.config.ts` | E2E 端口参数化与 `webServer` 编排 |
| `tests/e2e/fixtures/two-players.ts` | 双 browser context 的公共夹具 |
| `tests/e2e/fixtures/full-run-routes.ts` | 三关 × 两元素的路径数据 |
| `tests/e2e/fixtures/full-run-driver.ts` | 闭环键盘驱动器（真实按键，不注入游戏状态） |
| `tests/verify-routes.test.ts` | 离线路线验证器 |
