# 关卡美术素材调研（2026-12-04）

记录森林 / 冰窟 / 火焰三关的 CC0 素材选型结论，供后续实现直接取用。

## 一、结论速览

| 关卡 | 素材包 | 状态 |
|---|---|---|
| 森林 | Kenney `platformer-pack-redux` 的 Grass 系列 | 待实现 |
| 火焰 | Kenney `platformer-pack-redux` 的 Stone + Lava 系列 | 待实现 |
| 冰窟 | Kenney `platformer-graphics-ice-world` | **已实现**（提交 `7e2c2cb`），最终效果待评审，不行则回滚 |

三关统一用 Kenney 扁平矢量风，视觉语言一致。

## 二、素材来源与授权

全部为 **CC0 1.0 Universal**：可商用、可修改、无需署名（署名仅作礼貌）。

| 素材包 | 用途 | 官方页 |
|---|---|---|
| Platformer Pack Redux（360 素材） | 森林、火焰 | https://kenney.nl/assets/platformer-pack-redux |
| Platformer graphics (Ice World) | 冰窟 | https://kenney.nl/assets/platformer-graphics-ice-world |
| Platformer Characters 1 | 角色（三关共用） | https://kenney.nl/assets/platformer-characters |

### 下载方式（重要）

**`kenney.nl` 对脚本请求返回 HTTP 403**，无法直接 curl。改用 GitHub 镜像：

```
https://raw.githubusercontent.com/ETdoFresh/kenney.nl/master/<包目录>/...
```

镜像仓库：`https://github.com/ETdoFresh/kenney.nl`

该镜像包含 128 个素材包，目录结构是解压后的原样内容，可直接按路径取单张 PNG。

## 三、森林关方案

**平台素材**（`PNG/Ground/Grass/`，均为 128×128）：

| 文件 | 用途 |
|---|---|
| `grassMid` | 平台中段（草地+泥土横切） |
| `grassLeft` / `grassRight` | 平台左右端（圆角） |
| `grassHalf_mid` | 半高平台（32px 高台阶） |

**辅助材质**：

- `PNG/Ground/Dirt/dirtMid.png` —— 纯泥土
- `PNG/Ground/Stone/stoneMid.png` —— 纯石头

**背景**：`PNG/Backgrounds/colored_grass.png`（1024×1024）
蓝天 + 白云 + 绿色山丘，与 Ice World 同一画风。

**为什么不选 mushroomland**：`platformergraphics-mushroomland` 是蘑菇主题（蘑菇、圆顶砖），偏卡通，不符合「森林」。redux 的 Grass 才是标准草地平台。

**为什么不选 natureKit**：`kenney_natureKit_2.1/Side` 有 322 个素材（松树、灌木、花草、岩石、篝火），但它是 **3D 渲染风**（有体积感和光影），与 Ice World 的扁平风混用会割裂。只适合以后单独换整套风格时使用。

## 四、火焰关方案

**平台**：`PNG/Ground/Stone/stoneMid.png`（灰石，128×128）

**危险区**：

| 文件 | 用途 |
|---|---|
| `PNG/Tiles/lava.png` | 岩浆填充（橙色波浪纹理） |
| `PNG/Tiles/lavaTop_high.png` | 岩浆表面 |

**背景**：`PNG/Backgrounds/colored_desert.png`，或用 Graphics 自绘暗红渐变 + 火山剪影（与冰窟雪山同法）。

## 五、已踩过的坑（冰窟实现时记录）

这些是实际调试出来的，做森林/火焰时同样适用：

1. **`scrollFactorY < 1` 会让远景消失**
   相机在 720 高世界里垂直滚动约 270px，垂直视差因子小于 1 会把山体推出画面。
   → 视差只做水平：`setScrollFactor(x, 1)`。

2. **乘法 tint 不能改色相**
   `setTint` 是乘法混合，绿色乘蓝色只会变暗，不会变蓝。
   → 需要改色相时逐像素替换（见 `art-assets.ts` 的角色染色），或直接换一张颜色正确的素材。

3. **Kenney 的 hill 瓦片是 10–16px 的矮弧线**
   放大只会变粗不会变高，做远山要用 Graphics 自绘轮廓。

4. **雪顶/山体装饰必须沿真实轮廓取点**
   按固定宽度或直线斜率插值都会跑到轮廓外面。冰窟用 `MOUNTAIN_PROFILE` 折线 + `xAtHeight` 求交点解决。

5. **`fillGradientStyle` 仅 WebGL 有效**
   Canvas 渲染器下退化为纯色填充，可接受但要有心理准备。

## 六、素材尺寸备忘

| 素材 | 尺寸 |
|---|---|
| Redux Ground / Tiles | 128×128 |
| Redux Backgrounds | 1024×1024 |
| Ice World Tiles | 70×70 |
| Kenney 角色姿态 | 80×110（不透明区约 96px 高） |
| natureKit Side | 尺寸不一（如 tree_default 69×156） |

## 七、现有实现参考

冰窟的实现可以直接作为森林/火焰的模板：

| 文件 | 作用 |
|---|---|
| `client/src/view/art-assets.ts` | 素材清单、`preloadArt()`、运行时角色染色 |
| `client/src/view/ice-art.ts` | 静态美术层（天空、远山、平台拼贴、装饰物） |
| `client/src/view/state-renderer.ts` | 静态/动态分层；`buildFallbackArt` 是尚未做美术的关卡兜底 |
| `client/public/art/README.md` | 授权说明格式 |

新增关卡美术的路径：在 `art-assets.ts` 加素材清单 → 新建 `forest-art.ts` / `fire-art.ts` → 在 `state-renderer.ts` 的 `rebuildStaticArt` 里按 `level.theme` 分派。
