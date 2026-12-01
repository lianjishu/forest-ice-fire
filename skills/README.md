# 项目开发技能清单

本目录保存森林冰火人项目实际使用的 Agent Skills。技能从以下参考库完整复制，包含各自的 `SKILL.md`、`references/` 和 `scripts/`：

`E:\Projects\projects\gamedev-workspace\awesome-gamedev-agent-skills`

## P0：核心开发技能

| 技能 | 路径 | 使用场景 |
|---|---|---|
| Phaser 核心 | [phaser-core/SKILL.md](phaser-core/SKILL.md) | 游戏初始化、Scene、资源加载、场景切换、摄像机基础 |
| Phaser Arcade Physics | [phaser-arcade-physics/SKILL.md](phaser-arcade-physics/SKILL.md) | 玩家移动、重力、平台碰撞、触发器、物体分组 |
| 平台跳跃 | [platformer/SKILL.md](platformer/SKILL.md) | 跳跃手感、土狼时间、跳跃缓冲、可变跳跃高度 |
| 物理调优 | [physics-tuning/SKILL.md](physics-tuning/SKILL.md) | 固定时间步、插值、穿透、物理抖动与稳定性 |

## P1：玩法与体验技能

| 技能 | 路径 | 使用场景 |
|---|---|---|
| 关卡设计 | [level-design/SKILL.md](level-design/SKILL.md) | 2～3 关的结构、节奏、教学顺序、可达性检查 |
| 游戏手感 | [game-feel/SKILL.md](game-feel/SKILL.md) | 跳跃、落地、死亡、收集、屏幕震动与打击反馈 |
| 输入系统 | [input-systems/SKILL.md](input-systems/SKILL.md) | 键盘动作映射、输入缓冲、后续手柄与触控支持 |
| 游戏 UI/UX | [game-ui-ux/SKILL.md](game-ui-ux/SKILL.md) | 房间界面、HUD、暂停菜单、分辨率适配与可访问性 |
| 摄像机系统 | [camera-systems/SKILL.md](camera-systems/SKILL.md) | 双人镜头跟随、死区、前瞻、边界限制 |

## 推荐加载顺序

### 初始化客户端

1. [phaser-core/SKILL.md](phaser-core/SKILL.md)
2. [phaser-arcade-physics/SKILL.md](phaser-arcade-physics/SKILL.md)
3. [input-systems/SKILL.md](input-systems/SKILL.md)

### 实现角色移动

1. [platformer/SKILL.md](platformer/SKILL.md)
2. [physics-tuning/SKILL.md](physics-tuning/SKILL.md)
3. [phaser-arcade-physics/SKILL.md](phaser-arcade-physics/SKILL.md)

### 制作关卡

1. [platformer/SKILL.md](platformer/SKILL.md)
2. [level-design/SKILL.md](level-design/SKILL.md)
3. [camera-systems/SKILL.md](camera-systems/SKILL.md)

### 完善界面与反馈

1. [game-ui-ux/SKILL.md](game-ui-ux/SKILL.md)
2. [game-feel/SKILL.md](game-feel/SKILL.md)

## 联机项目约束

这些技能主要用于客户端表现、玩法手感和关卡设计。联机权威规则仍以服务端为准：

- 客户端发送输入意图，不直接提交碰撞、死亡或通关结果。
- Node.js 服务端以固定时间步运行权威游戏循环。
- Phaser 可进行本地预测和插值，但必须接受服务端状态校正。
- Socket.IO 消息序号、心跳、限流、重连和快照同步由项目协议层负责。
