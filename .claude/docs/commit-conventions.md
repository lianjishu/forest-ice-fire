# 提交规范

本项目采用 **Conventional Commits 1.0.0**。提交信息使用英文，主题句使用祈使句、小写开头、不加句号，建议不超过 72 个字符。

## 提交格式

```text
<type>(<scope>): <subject>
```

- `type`：必填，表示变更类型。
- `scope`：推荐填写，表示模块或影响范围。
- `subject`：简短说明本次变更。

## 变更类型

| 类型 | 用途 |
|---|---|
| `feat` | 新功能 |
| `fix` | 修复问题 |
| `docs` | 文档、规范、技能文档 |
| `style` | 代码格式调整，不改变逻辑 |
| `refactor` | 重构，不改变外部行为 |
| `perf` | 性能优化 |
| `test` | 新增或修改测试 |
| `build` | 构建系统、依赖、pnpm 配置 |
| `ci` | 持续集成配置 |
| `chore` | 仓库维护、杂项 |
| `revert` | 回滚已有提交 |

## 常用 scope

```text
client   server   shared   tests   deploy
docs     skills   repo     deps    config
```

## 示例

```text
feat(client): add two-player room lobby
fix(server): reject duplicate input sequence numbers
docs(skills): update phaser 4 migration notes
refactor(shared): extract socket event schemas
perf(client): reuse Phaser text objects
test(server): cover disconnect and reconnect flow
build(deps): initialize pnpm workspace
ci(deploy): validate nginx configuration
chore(repo): configure github and gitee remotes
```

## 正文与页脚

需要补充背景时，在主题行空一行后写正文，说明变更的原因和影响，避免只复述代码改动。

破坏性变更必须在类型后添加 `!`，并在页脚说明：

```text
feat(shared)!: rename socket event payload

BREAKING CHANGE: clients must use the new input schema.
```

关联 issue 时写在页脚：

```text
Closes #12
Refs #34
```

## 提交前检查

```bash
git diff --cached
git status --short
```

- 一次提交只包含一个逻辑完整的变更。
- 不要混入无关重构、格式化或文件迁移。
- 代码变更应先运行相关测试、类型检查或构建。
- 联机玩法变更应在提交说明中记录双浏览器 smoke test 结果。
- 不得提交密码、Token、私钥、`.env` 或其他敏感信息。
- 提交前确认 `node_modules/`、构建产物和本地工具状态未被暂存。
