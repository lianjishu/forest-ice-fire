# 选角功能设计（Character Selection）

> 状态：已实现（2026-12-21，见 `.claude/docs/session-handoff-2026-12-21-character-selection.md`）
> 日期：2026-12-21
> 作者：Claude Code（worktree: character-art）

## 背景

当前游戏只有"元素"选择（火/冰），两名玩家各占一种元素，元素决定免疫规则（火免疫岩浆、冰免疫水潭）。美术优化阶段产出了三套角色：

- **当前实现**：Kenney Player（绿衣换色为火橙/冰蓝），5 姿态，固定 140ms 切换
- **方案 A**：Female（棕发女性）/ Adventurer（深发白胡子男），10 姿态，按行进距离推进，带呼吸/挤压拉伸/闪烁/投影
- **方案 B**：3D 骨骼角色（skaterMaleA / criminalMaleA），Blender 预渲染为序列帧，idle/run 循环

用户要求：**三套都保留**，在游戏里加一个选角步骤，让玩家从三套角色中选择。

## 已确认的需求

1. **角色 = 元素**。一个角色对应一种元素，选角色隐含选元素，不再单独选元素。
2. **选角在房间界面**（房间码 + P1/P2 席位 + 准备那里）。
3. **准备后锁定**，准备前可改。
4. **6 选 1 全局排他**：元素互斥保留（火/冰各占一席），同元素内 3 个角色里 2 人不能选同一个。
5. **带动态预览**，不是静态立绘。

## 实现方案

采用**方案 A：在房间界面内嵌选角面板**。不碰现有玩法（元素互斥、宝石、出口），角色作为独立维度叠加在元素之上。

### 1. 数据模型与协议

**新增 `Character` 类型**（`shared/src/schemas/common.ts`）：

```ts
export const CharacterSchema = z.enum([
  "fire-kenney",      // 当前实现 · 火
  "fire-female",      // 方案 A · 火
  "fire-3d",          // 方案 B · 火
  "ice-kenney",       // 当前实现 · 冰
  "ice-adventurer",   // 方案 A · 冰
  "ice-3d"            // 方案 B · 冰
]);
export type Character = z.infer<typeof CharacterSchema>;

/** 每个角色固定属于一种元素。 */
export const CHARACTER_ELEMENT: Record<Character, Element> = {
  "fire-kenney": "fire",
  "fire-female": "fire",
  "fire-3d": "fire",
  "ice-kenney": "ice",
  "ice-adventurer": "ice",
  "ice-3d": "ice"
};
```

**协议改动**：
- `RoomCreateRequest` / `RoomJoinRequest`：新增可选字段 `preferredCharacter: CharacterSchema.optional()`；省略时由元素推导默认角色。
- `RoomPlayerSchema`：新增 `character: CharacterSchema`。
- `room:select-element` 重命名为 `room:select-character`，参数 `{ character: Character }`；保留旧事件作为向后兼容（收到 `element` 时自动推导默认角色）。
- 服务器 `selectCharacter` 校验：元素互斥（对方占了同一元素 → 拒绝）、角色唯一（对方选了同一角色 → 拒绝）、阶段在 `waiting`/`ready` 才能改、改后取消双方准备。

**默认映射**：大厅只选元素（fire/ice），创建/加入时若不带 `preferredCharacter` 则映射到默认（`fire` → `fire-kenney`，`ice` → `ice-kenney`）。

### 2. 渲染层改动

**现状**：`art-assets.ts` 的 `characterTexture(element, pose)` 按元素换色，`state-renderer.ts` 的 `syncPlayerSprite` 按 `player.element` 取纹理。

**改为**：`characterTexture(character, pose)` 按角色取纹理。新增纹理前缀：
- `char-kenney-fire-*` / `char-kenney-ice-*`：当前实现（Kenney Player，绿衣换成火橙/冰蓝）。
- `char-female-fire-*` / `char-adventurer-ice-*`：方案 A（Female/Adventurer，用 `recolorByKeyExcess` 修边换色）。
- `char-3d-fire-*` / `char-3d-ice-*`：方案 B（Blender 预渲染的序列帧）。

**`art-assets.ts`** 新增：
- `preloadCharacterArt()`：为 6 个角色各加载其素材（Kenney Player 5 姿态、Female/Adventurer 各 10 姿态、3D 序列帧）。
- `buildCharacterTextures()`：为 6 个角色各烘焙换色纹理（3D 序列帧直接加载，不换色）。
- `characterTexture(character, pose)`：返回 `${CHARACTER_TEXTURE_PREFIX}${character}-${pose}`。

**`state-renderer.ts`** 的 `syncPlayerSprite` 改为按 `player.character` 取纹理，`poseFor` 按角色类型分派（Kenney 用 5 姿态、Female/Adventurer 用 10 姿态、3D 用序列帧）。

**渲染边界**：`RenderPlayer` 加 `character: Character` 字段，`snapshotToRenderPlayers` 从 `state.room.players` 映射。

### 3. 房间界面选角面板

**布局**：现有 `#room-view` 里，在"房间码 + 席位 + 准备"下方加一块选角面板：

```
┌─────────────────────────────────────────────┐
│  房间码 ABC234    [准备] [离开]              │
│  ┌─────────┐  CO-OP  ┌─────────┐           │
│  │ P1 小明  │         │ P2 小红  │           │
│  │ 火 · 当前 │         │ 冰 · 方案A│           │
│  └─────────┘         └─────────┘           │
│                                             │
│  选择角色（元素互斥）                         │
│  ┌─────┐ ┌─────┐ ┌─────┐                   │
│  │ 火1  │ │ 火2  │ │ 火3  │  ← 当前元素=火时高亮 │
│  │ 当前 │ │ 方案A│ │ 方案B│                   │
│  └─────┘ └─────┘ └─────┘                   │
│  ┌─────┐ ┌─────┐ ┌─────┐                   │
│  │ 冰1  │ │ 冰2  │ │ 冰3  │  ← 当前元素=冰时高亮 │
│  │ 当前 │ │ 方案A│ │ 方案B│                   │
│  └─────┘ └─────┘ └─────┘                   │
│  [准备] [离开]                              │
└─────────────────────────────────────────────┘
```

**交互**：
- 每个卡片显示角色名 + 动态预览（角色在当前元素下 idle 呼吸）。
- 点击卡片 = 选中该角色（同时选中其元素）。如果该元素已被对方占用，卡片置灰 + 提示"该元素已被占用"。
- 如果该角色已被对方选中，卡片置灰 + 提示"已被选择"。
- 准备后所有卡片禁用，只有"取消准备"可点。
- 对方选中的角色在卡片上显示对方昵称标记。

**实现**：`room-view.ts` 新增选角面板 DOM + 事件；`overlay-controller.ts` 把选角面板纳入视图更新循环；`screen-controller.ts` 新增 `selectCharacter(character)` 方法，发 `room:select-character` 事件。

**预览**：用 Phaser 在房间预览场景里画选中的角色（房间预览场景已经会画关卡，加角色 sprite 即可）。选角面板里的预览是**独立的**小画布（每个卡片一个 Phaser 场景或一个共享场景里的 sprite），显示 idle 动画。

### 4. 素材与动画

**三套角色各自的素材清单**：

| 角色 | 素材来源 | 姿态 | 换色方式 |
|---|---|---|---|
| 当前 · 火（`fire-kenney`） | Kenney Player 5 姿态 | stand/walk1/walk2/jump/fall | 精确色值换绿衣为火橙 |
| 当前 · 冰（`ice-kenney`） | 同上 | 同上 | 换为冰蓝 |
| 方案 A · 火（`fire-female`） | Female 10 姿态 | idle/stand/walk1/walk2/jump/fall/skid/hurt/cheer1/cheer2 | `recolorByKeyExcess` 换蓝衣为火橙 |
| 方案 A · 冰（`ice-adventurer`） | Adventurer 10 姿态 | 同上 | 换灰蓝衣为冰蓝 |
| 方案 B · 火（`fire-3d`） | Blender 预渲染 skaterMaleA 序列帧 | idle/run/jump/fall | 预渲染时染色 |
| 方案 B · 冰（`ice-3d`） | Blender 预渲染 criminalMaleA 序列帧 | 同上 | 预渲染时染色 |

**落地方式**：
- 把演示里方案 A 的两个角色素材（16 姿态 PNG）复制到 `client/public/art/characters/female/` 和 `client/public/art/characters/adventurer/`。
- 把演示里方案 B 的序列帧（Blender 预渲染的 strip）复制到 `client/public/art/characters/3d/`。
- 素材清单和加载逻辑写在 `art-assets.ts`；换色算法（`recolorByKeyExcess`）从演示的 `recolor.ts` 移植到 `client/src/view/`。

**动画与反馈**：
- 当前实现：保持现状（5 姿态、固定 140ms、无敌降透明度）。
- 方案 A：idle 呼吸、按距离推进行走、skid/hurt/cheer、挤压拉伸、无敌闪烁、地面投影（从演示移植）。
- 方案 B：序列帧播放、交叉淡入淡出、挤压拉伸、无敌闪烁（从演示移植）。

### 5. 测试

- **单元测试**：`Character` 枚举与元素映射；`selectCharacter` 的元素互斥和角色唯一校验；`characterTexture` 按角色取纹理。
- **集成测试**：两名玩家选不同角色 → 房间状态同步 → 各自看到对方的角色；准备后锁定；换元素自动换角色。
- **E2E**：创建房间 → 选角 → 双方准备 → 进入游戏 → 各自角色正确显示。

## 范围与边界

- **不包含**：去掉元素互斥、游戏中途换角色、第四套角色。
- **向后兼容**：旧的 `room:select-element` 事件保留，收到时自动推导默认角色。
- **桌面浏览器**：不做移动端适配。

## 下一步

设计文档审阅通过后，进入实现计划阶段（`writing-plans` skill）。
