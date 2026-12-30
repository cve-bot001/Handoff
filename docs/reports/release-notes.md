# 版本说明

当前课程版见[复测记录](release-checks.md)与[双账号演示](course-acceptance.md)。以下条目按开发日期排列，旧数字对应各自版本。

发布分支：`release/v1.0`　｜　发布日：2026-12-06

## 一、这一版做了什么

一条完整的校内交易链，从挂上去到评价沉淀：

> 发布 → 被看见 → 聊清楚 → 下单（面交 + 模拟支付）→ 收货 → 评价

| 模块 | 内容 |
| --- | --- |
| 账号 | 密码登录、注册、学生认证（学号）、登录失败锁定 |
| 商品 | 发布/编辑/上下架/软删、三格图槽、分类专属字段、待补图 72 小时 |
| 发现 | 首页商品流（分类/标签/关键词/排序/加载更多）、详情、卖家主页 |
| 求购 | 需求墙、价区间、响应数、「我有货，聊聊」 |
| 交易 | 下单（并发只成一单）、模拟收银台（含失败回执与重试）、双方确认收货 |
| 沟通 | 会话列表、私聊、议价卡三轮上限 |
| 个人 | 总览 + 我的发布/订单/收藏/信誉四个独立子页 |
| 治理 | 举报入库、通知中心、设置（隐私/校区/反馈/注销）；**2026-12-16 补**：管理端 P20—P22、封禁/解禁、内容风控（见第五节） |

## 二、验证结果

| 套件 | 结果 |
| --- | --- |
| 接口冒烟 `smoke_api.py` | **82 / 82** |
| 浏览器端到端 `e2e.js` | **99 / 99**（2026-12-16 收银台流程更新后） |
| 发布页专项 `_check_publish.js` | 17 / 17 |
| 分类页专项 `_check_cate.js` | 11 / 11 |
| 详情页专项 `_check_detail.js` | 15 / 15 |
| 治理与风控专项 `_check_admin_risk.py` | **79 / 79**（2026-12-16） |
| 管理端界面 `_check_admin_e2e.js` | **35 / 35**（2026-12-16） |
| 模拟支付专项 `_check_payment.py` | **66 / 66**（2026-12-16） |
| 模拟支付界面 `_check_payment_e2e.js` | **22 / 22**（2026-12-16） |

## 三、明确不做（本版范围外）

- 求购与在售商品的自动匹配（Q05）：只做人工开聊
- 真实支付与资金流：只做模拟托管
- 草稿箱、浏览历史、找回密码

## 四、已知限制

- 登录失败计数已于 2026-12-22 迁至 Redis（重启不丢、跨实例共享），见第八节
- 商品图存本地磁盘，未接对象存储
- 未做图片压缩，上传大图会原样保存
- 风控为规则式（词表 + 同类中位价 10%）：不做语义识别，误报走人工审核（P20）兜底

## 五、2026-12-16 增量：治理与风控

> 此前版本「举报只入库、管理端不做」的口径作废：按已冻结的 S44/S45、BR16/BR17、P20—P22 规格补做。

- **内置管理员**：`A01 / 13000000000 / 123456`（`users.role='admin'`，不进普通注册流程）；管理端与用户端物理分离。
- **P20 待办台 `#/admin`**：待审核商品（通过 / 驳回必填原因）＋待处理举报（同一对象多条合并并显示被举报次数）。
- **P21 举报处置 `#/admin/reports/{id}`**：仅驳回 / 下架商品 / 警告用户（-10 信誉分）/ 封禁用户（手输昵称确认）；
  并发「已被他人处置」→ 409 转只读；同对象待处理举报一起结案；结果通知相关方。
- **P22 用户管理 `#/admin/users`**：检索（昵称/学号/手机号）＋状态筛选；封禁前置校验进行中订单（BR17，409 并点名笔数），
  封禁后名下商品一并下架、已有会话被拦；解禁不自动恢复商品。
- **内容风控**：商品违规词 / 站外引流词 / 异常低价（< 同类中位价 10%）→ `pendingReview` 待审核，不进商品流；
  详情异常低价提示（S33）；评价违规词拦截（S30）；聊天站外引流只提示不拦截（`riskHint`）；重复举报 409。
- **种子数据**：7 用户（+A01）、15 商品（+G16/G17 待审核）、6 订单、11 消息、4 举报（R01—R04；R02/R03 同指 G04）。
- **验证**：治理与风控专项 79/79、管理端界面 35/35；全量回归（复位＋接口冒烟 82/82＋端到端 98/98）通过。

## 六、2026-12-16 增量：完善模拟支付（S42 / S43 / BR14 / BR15 / P19）

- **支付流水表 `payment`**：每次「确认支付」无论成败都留一条回执；成功行后续流转为 `refunded`（模拟退款）或 `settled`（模拟放款给卖家）。
  订单表补 `pay_method`、`refunded_at`、`settled_at`（`pay_request_no` 成功时也写），`OrderView` 新增 `payMethod / payMethodLabel / payRequestNo / refunded / refundedAt / settledAt`。
- **支付方式白名单**：`campus / wechat / alipay`（`mock_fail` 仅作 Q09 演示入口），其他值 400；超过 30 分钟支付窗口的订单不允许付款（409）。
- **取消退款（S43）**：仅待付款 / 待面交（双方均未确认）可取消；待收货（一方已确认）后直接取消 → 409 转纠纷 V2。
  已支付订单取消 → 模拟原路退回买家、流水转 `refunded`、商品释放回在售、双方通知；未支付取消不伪造退款记录。
- **完成放款（BR15）**：双方确认 → `settled_at` 写入、成功后流水转 `settled`、双方收到模拟放款通知；单方确认阶段仍为托管中。
- **P19 收银台**：订单摘要（缩略图 / 标题 / 订单号 / 面交信息）、初始未选通道时「确认支付」不可点、支付中约 1.1s 置灰防连点、
  成功回执 / 失败回执（402 + 请求号 + 原因）、失败后可「重新选择支付方式」再试；订单非待付款时直接提示已支付 / 已取消并可回 P13。
- **P13 订单详情**：显示支付方式与回执号、动态托管状态（未托管 / 托管中 / 已模拟退款 / 已模拟放款）、模拟退款与放款时间线、
  「支付记录（模拟）」列表（含失败回执与原因）；待面交订单可直接取消（文案提示模拟退款）。
- **P12 订单列表**：已取消订单标注是否已模拟退款 / 未支付无需退款；已完成标注已模拟放款。
- **新增接口**：`GET /api/orders/{id}/payments`（仅参与方）。
- **种子数据**：`orders` 4 笔已支付订单补齐 `pay_method` / 放款时间，新增 4 条 `payment` 流水（O02/O03/O05 success，O04 settled）。
- **验证**：模拟支付专项 `tools/_check_payment.py` **66 / 66**；界面 `tools/_check_payment_e2e.js` **22 / 22**；
  接口冒烟 82 / 82；端到端（含收银台新流程）99 / 99；治理风控专项 79 / 79 复跑通过。

## 七、2026-12-21 增量：交易与审核闭环（下单占用 / 确定面交 / 上架展示 / 平台审核）

- **平台审核闭环**：待审核（pendingReview）商品公开详情一律 404（仅发布者本人可见，不能猜编号绕过）；
  管理员通过 → 有图回 onSale / 无图回 needPhoto，驳回 → offShelf + 驳回原因 + 通知卖家；
  **被驳回 / 被下架（auditNote 非空）的商品编辑保存后自动重新进入待审核**（驳回 → 修改 → 复审 → 上架闭环）；
  正常商品直接上架、下架从公开搜索消失、重新上架恢复；管理端待办台审核后行移除。
- **下单占用（Q06 / S25）**：下单改为原子占用——`UPDATE goods SET status='reserved' WHERE id=? AND status='onSale'`，
  并发抢同一件商品只有 1 单成功、其余 409「已被预订」；下单成功通知卖家（S41）；取消 / 超时释放回在售。
- **确定面交（BR04 / BR10 / P13）**：
  - 新增 `GET /api/meta/meet-places` 公共地点白名单（图书馆一楼大厅 / 图书馆门口 / 一食堂门口 / 二食堂门口 / 三食堂门口 / 教学楼 A 座门口 / 体育馆东门 / 六号楼楼下）；
    `POST /api/orders` 请求体变为 `{goodsId, meetPlace, meetAt}`：`meetPlace` 必须来自白名单，`meetAt` 必填且必须晚于当前时间；
  - `orders` 新增 `meet_at DATETIME`；`OrderView.meetPlace` 返回展示组合文本（地点 · 时间），新增 `meetAt`；
  - 收银台面交信息改为「地点下拉 + datetime-local 约定时间」，默认约两小时后的整点；
  - **BR10**：`OrderExpiryJob` 新增 `cancelExpiredPendingMeet`——待面交订单超过约定面交时间 24 小时且双方均未确认 → 自动取消、模拟退款、商品回在售、通知双方；
    进入待收货（一方已确认）后不触发；配置项 `app.order.meet-timeout-hours: 24`；
  - P13 待收货状态明示「哪一方还没确认」，新增「提醒对方」按钮与 `POST /api/orders/{id}/remind`（仅已确认方可提醒，给未确认方发通知）。
- **上架展示闭环（BR06）**：双方确认完成 → 商品同步置为 `soldOut`；已售出不可回退在售（409「已售出的商品不能重新上架，请重新发布」）；
  默认公开商品流排除 `soldOut`；「我的发布」新增「已售出」分组与不可重新上架说明；待面交可取消（模拟退款）后释放回在售。
- **种子一致性**：种子商品状态与订单对齐——G04/G07/G08/G12 为 `reserved`（分别对应 O01/O03/O05/O02 进行中订单）、G02 为 `soldOut`（O04 已完成）；
  订单种子补 `meet_place` 公共地点与 `meet_at`（活跃订单用相对 NOW() 的未来时间，避免被 BR10 误杀）。
- **验证**：交易与审核闭环专项 `tools/_check_lifecycle.py` **67 / 67**；闭环界面 `tools/_check_lifecycle_e2e.js` **22 / 22**；
  模拟支付专项 66 / 66；支付界面 22 / 22；接口冒烟 82 / 82；端到端 100 / 100；治理风控专项 79 / 79；管理端界面 35 / 35；分类页 10 / 10；详情页 15 / 15。

## 八、2026-12-22 增量：Redis 基础设施（会话 / 计数 / 限流 / 审计 / 延迟队列）

> 目标：让登录态与风控状态不再依赖单机内存，把订单超时从纯轮询升级为「延迟队列为主、扫表兜底」；同时补上可审计与可持续集成的工程底子。

- **Redis 7 基础设施**：本机 Docker 起容器（`docker.m.daocloud.io/library/redis:7-alpine` 镜像，国内可拉），开 AOF 持久化；`spring.data.redis` 统一管理连接，`REDIS_HOST` / `REDIS_PORT` 可覆盖。
- **Spring Session Redis**：`HttpSession` 改为存 Redis，key 前缀 `tcj:sess`、TTL 2 小时；后端重启后浏览器 Cookie 仍可复用，不再一重启就全员掉登录。
- **登录失败计数迁移**：`AuthService` 原先的内存 `ConcurrentHashMap` 作废，新增 `LoginFailCounter`（`INCR` + `EXPIRE`，`tcj:login:fail:{phone}` / `tcj:login:fail:{phone}:lock`）：连续失败 5 次写 10 分钟锁键，锁定期间返回 429 / `40108`，成功登录清零；跨实例共享、重启不丢。
- **接口限流**：新增 `RateLimiter` + `RateLimitInterceptor`，Redis 固定窗口（`tcj:rate:{维度}:{identity}`）；登录/注册按 IP 10 次/分，写操作按 uid（未登录按 IP）500 次/分，读操作按 IP 3000 次/分；超限 HTTP 429 / 业务码 `42900`。阈值刻意放宽，避免自动化回归被误伤。
- **操作审计日志**：新增 `audit_log` 表与 `AuditInterceptor`（`afterCompletion` 记所有写请求：actor / method / path / status / cost_ms / IP；只记 query string 不记请求体，避免密码落库）；管理端新增 **P23 `GET /api/admin/audits`**（按操作者、路径检索 + 分页，仅管理员），前端页面未做，先提供 API。
- **订单超时改 Redis 延迟队列**：新增 `OrderDelayQueue`（ZSET `tcj:order:delay`，member `pay:{orderId}` / `meet:{orderId}`，score 为到期毫秒）；下单入支付超时任务、支付成功改约面交任务、取消/完成移除任务。`OrderExpiryJob` 保留 DB 扫表兜底，两条路径共用 `consumePayTimeout` / `consumeMeetTimeout`，并二次校验订单状态与到期时间防止误杀。新增 `GET /api/meta/delay-queue` 供运维/专项查看队列。
- **单元测试 + CI**：新增 JUnit 5 + Mockito 单元测试 22 项（口令散列、金额格式、风控、限流、登录计数）；`mock-maker-subclass` 绕开本机 inline mock self-attach 失败。新增 `.github/workflows/ci.yml`：JDK 21 + Maven package + jar 归档。单测顺带修掉 `RiskControl.lowPriceTip` 对不可变 `List` 排序的真实 bug。
- **文档**：`docs/api/api-contract.md` 补 429 / `42900` / 会话 / 限流 / 延迟队列 / 审计接口；`docs/design/database.md` 补 `audit_log` 表与 Redis 键空间说明。
- **验证**：基础设施专项 `tools/_check_infra.py` **21 / 21**；JUnit 单测 **22 / 22**；接口冒烟 82 / 82；端到端 100 / 100；治理风控专项 79 / 79、管理端界面 35 / 35；模拟支付专项 66 / 66、界面 22 / 22；交易与审核闭环专项 67 / 67、界面 22 / 22。

---

## 九、2026-12-28 增量：WebSocket 实时化与功能补全

> 目标：把聊天/通知从轮询升级为长连接实时推送，并把 README 诚实清单里的几个未完成项补齐。

- **WebSocket 实时化**：新增 `spring-boot-starter-websocket` 与 `/ws` 端点（`ws/WsConfig`、`WsHub`、`WsHandshakeInterceptor`、`RealtimeEvent`）。
  握手从 Redis 会话取 `TCJ_UID` 鉴权（匿名 401、封禁 403）；心跳 `ping/pong`；`MeRepository.addNotification` 发 `notice` 事件（订单/审核/举报/封禁通知全覆盖），
  `ChatService.send/bargain` 向对端发 `chat` 事件。跨实例经 Redis Pub/Sub 频道 `tcj:ws:pubsub` 广播（带 origin 实例号防重复）；
  前端新增 `frontend/js/ws.js`（断线重连 + 心跳 + 回源拉库），5 秒轮询保留为降级兜底。诊断接口 `GET /api/meta/ws`。
- **P23 审计日志前端页面**：`#/admin/audits`，管理端导航新增「审计日志」；支持按操作人 / 路径过滤与分页，复用 `GET /api/admin/audits`。
- **修改密码**：`POST /api/auth/password`（校验当前密码、新密码 6—20 位、新旧不能相同），设置页新增「账号安全 → 修改密码」弹层。
- **求购关闭与编辑**：`PUT /api/wants/{id}`、`POST /api/wants/{id}/close`；求购广场里自己的进行中求购出现「编辑 / 关闭」按钮；仅发布者可操作。
- **浏览历史**：个人中心新增「浏览历史」入口（`#/history`），看过的商品记在当前浏览器 localStorage（最多 30 条，可清空）。
- **发布草稿箱**：发布页文字字段写入 localStorage 草稿，离开再回来自动恢复，发布成功或手动「清空草稿」后清除。
- **专项验证**：新增 `tools/_check_ws.py`（20 项，含跨实例 21 项）、`tools/_check_complete.py`（28 项）、`tools/_check_complete_e2e.js`（19 项）；
  `artifacts/logs/_acceptance.py` 总控扩到 16 套件，每套件前复位数据库并清 `tcj:rate:*` 限流键。
- **验证基线（2026-12-28）**：16 套件 + JUnit 单测共 634 项断言全过（JUnit 22 / infra 21 / smoke 82 / e2e 100 / admin_risk 79 / admin_e2e 35 / payment 66 / payment_e2e 22 / lifecycle 67 / lifecycle_e2e 22 / order_timeout 9 / publish 17 / cate 10 / detail 15 / ws 20 / complete 28 / complete_e2e 19）；跨实例 WebSocket 专项 21 项（8081 发 → 8082 收）另测通过。

---

## 十、2026-12-28 续：买卖双方流程完善

> 目标：按优先级补齐上一轮盘点的双方流程缺口，重点是「一方确认后另一方永久不确认」的死锁。

- **待收货超时兜底（P0）**：`orders` 新增 `receive_due_at`；进入 `pendingReceive` 时登记到期时间（`app.order.receive-timeout-hours`，默认 168 小时 = 7 天）并入延迟队列 `receive:{orderId}`（DB 扫表兜底）。到期另一方仍未确认 → `OrderExpiryJob.completeReceive` 自动置 `done`、双方确认标记置 1、写 `settled_at`、模拟放款（流水转 settled）、商品置 `soldOut`、通知双方，并移除队列任务。消除「一方确认后订单永远卡住」的死锁。
- **确认前二次确认（P1）**：前端「确认收货 / 确认已交付」改为弹层二次确认，写明「单方确认不会立刻完成；双方确认后模拟资金放款（BR15）」；订单详情顶部显示「你是买家 / 你是卖家」角色徽标与「买家已确认 / 卖家已确认」并排状态；待收货显示自动完成时限（`receiveDueAt`）。
- **WebSocket 刷新订单页（P1）**：收到 `notice` 推送时若正在看 `#/order/{id}` 自动刷新订单详情（`__tcj.syncOrder`）。
- **待付款催付 + 提醒冷却（P2）**：`POST /api/orders/{id}/remind` 支持 `pendingPay` 时由卖家提醒买家付款（买家调用 409）；所有提醒加 Redis 冷却 `tcj:remind:{orderId}:{uid}`（1 小时，重复 429 / 42900）；订单详情卖家的待付款订单出现「提醒买家付款」。
- **取消置责（P2）**：`orders` 新增 `canceled_by`（buyer / seller / system），取消响应与订单详情/列表展示取消发起方（系统超时取消写作 `system`）。
- **双盲评价（P2）**：信誉页 `CreditView.reviews` 过滤规则——同一订单的评价需双方都提交（或提交满 7 天）才展示；评价通知不携带评价原文；`review.order_id` 为空的种子评价不受影响。
- **专项验证**：新增 `tools/_check_receive_timeout.py`（17 项）、`tools/_check_party_flow.py`（23 项）；`_check_lifecycle_e2e.js` 扩到 28 项（确认弹层 / 角色徽标 / 双确认状态 / 时限提示）；总控扩到 18 套件 680 项断言。

## 十一、2026-12-30 校园找物与实物交易

- 求购支持本地场景识别、预算提取、同校区查询与自愿到货提醒。去重记录和通知在同一事务内写入。
- 支持照片瑕疵标注和跨端验货。实物报价与订单关联，后端校验金额、版本、库存及核销状态。
- 使用 Bootstrap 栅格和独立 Canvas 交互，将实际成交汇总给 ECharts 与发布定价参考。
- 修正 WebKit 下举报处置单选按钮消失、理由提示不可见的问题，新增断网识别和表单可见性检查。
- 66 条 HTTP 契约、60 个 JUnit 测试、8 组浏览器端识别逻辑测试、36 句场景样例。Chrome 与 WebKit 分别运行同样的 22 套集成检查。详见[结果与复测](release-checks.md)。
- 已有数据库先停写备份，再[依次执行两份迁移](../../README.md#准备数据库)。全新实例才使用建表与种子脚本。
