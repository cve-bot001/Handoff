# 文档索引

> 先读哪份、按什么顺序读，看这一页。所有文档都在 `docs/` 下，代码里的注释引用同名文档。

## 当前交付

- [分支与逐周回顾](reports/weekly-progress.md)按真实 Git 记录关联每周成果和验收项。
- [发布检查与复测](reports/release-checks.md)记录环境、实测数据和边界。
- [功能和界面演进](reports/feature-history.md)保留各轮开发中的详细说明。
- [课程验收与双账号演示](reports/course-acceptance.md)覆盖入口、数据、约束、测试与协作记录。
- [校园行情](design/pages/P24-校园行情.md)说明统计口径和日期切换。
- [后续提案](design/after-class-proposal.md)单独记录候选名称和未上线的方向。

## 需求

| 文档 | 内容 | 什么时候读 |
| --- | --- | --- |
| [background.md](requirements/background.md) | 项目背景、面向谁、两条产品铁律与本期范围 | 第一次接触项目 |
| [user-stories.md](requirements/user-stories.md) | S01—S50 用户故事与验收要点 | 想知道「为什么要这个功能」 |
| [open-questions.md](requirements/open-questions.md) | Q01—Q09 待确认问题与结论 | 想知道哪些事**明确不做** |

## 设计

| 文档 | 内容 |
| --- | --- |
| [page-map.md](design/page-map.md) | 页面划分方案与依据（为什么是这 18 页） |
| [page-skeleton.md](design/page-skeleton.md) | 页面框图：骨架与结构 |
| [page-flows.md](design/page-flows.md) | 页面流程与状态流转 |
| [page-states.md](design/page-states.md) | 页面清单与状态总表 |
| [design-spec.md](design/design-spec.md) | 设计规范：间距、字阶、颜色、组件 |
| [style-options.md](design/style-options.md) | 四套视觉方向与选型理由 |
| [database.md](design/database.md) | 表结构与关系 |
| [pages/](design/pages/) | 原页面规格与 P24 校园行情 |

## 接口与规范

| 文档 | 内容 |
| --- | --- |
| [api-contract.md](api/api-contract.md) | 接口契约：路径、入参、状态码、错误码 |
| [commit-convention.md](standards/commit-convention.md) | Commit 信息规范 |
| [backend-style.md](standards/backend-style.md) | 后端代码规范 |
| [frontend-style.md](standards/frontend-style.md) | 前端代码规范 |
| [logging.md](standards/logging.md) | 日志打印规范 |

## 报告

| 文档 | 内容 |
| --- | --- |
| [market-research.md](reports/market-research.md) | 市场调研：闲鱼/转转/爱回收/多抓鱼/校园私域拆解，Handoff 的参考与创新（答辩可直接引用） |
| [navigation-review.md](reports/navigation-review.md) | 导航与返回行为审查 |
| [image-sources.md](reports/image-sources.md) | 图片素材来源与授权 |
| [release-notes.md](reports/release-notes.md) | 版本说明与验证结果 |

## 读文档的顺序（给新同学）

1. 根目录 `README.md`：怎么跑、有哪些坑。
2. `requirements/background.md` → `user-stories.md`：知道要做给谁。
3. `design/page-map.md` → `design/pages/P0x`：知道每一页长什么样。
4. `api/api-contract.md`：知道前后端怎么说话。
5. `standards/`：动手前先看规矩。
