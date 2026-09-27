# Commit 信息规范

## 模板

```
<type>(<scope>): <简短描述，50字符以内>

[可选正文：说明为什么改、改了什么，每行不超过 72 字符]

[可选页脚：Breaking Change、关联 Issue 等]
```

## Type 说明

| 类型 | 含义 |
|------|------|
| `feat` | 新功能 |
| `fix` | 修复 bug |
| `docs` | 仅文档变更 |
| `style` | 代码格式（不影响逻辑） |
| `refactor` | 重构（既不是 feat 也不是 fix） |
| `perf` | 性能优化 |
| `test` | 增加或修改测试 |
| `chore` | 构建、依赖、工具链等杂项 |
| `ci` | CI/CD 配置变更 |

## Scope 建议

scope 按受影响的模块取值，粒度不用太细，能看出影响面即可。

常用值：`backend`、`frontend`、`svn`、`workitem`、`document`、`admin`、`user`。

## 示例

### feat

```
feat(workitem): 支持工作项批量状态流转

前端列表新增多选操作栏，后端提供 POST /api/workitems/batch-transition
接口，流转时校验目标状态在当前工作流中是否可达。

Closes #128
```

### fix

```
fix(svn): 修复并发提交时 JSON 文件覆盖丢失的问题

SVNRepository.save 增加文件级锁，避免两个线程同时写入同一
JSON 文件时后者覆盖前者的变更。
```

### chore

```
chore(backend): 升级 SVNKit 到 1.10.11
```

## 注意事项

1. subject 用祈使句（如"添加"而非"添加了"），结尾不加句号。
2. 一行放不下的上下文挪到 body，不要硬塞进 subject。
3. 涉及破坏性变更（API 签名变化、配置项删除等）时，在 body 或 footer 加 `BREAKING CHANGE:` 说明迁移方式。
4. 提交信息统一使用中文或英文，保持团队一致即可，不要中英混杂。
