# 数据库设计

> 源文件：`database/schema.sql`（建表）与 `database/data.sql`（种子）。
> 本文由建表语句整理，字段与代码保持一一对应；改表结构时请同步这一页。

## 一、总览

| 表 | 说明 | 字段数 |
| --- | --- | --- |
| `users` | 账号、认证状态、信誉分与校区；含 `role`（内置管理员）、`banned`/封禁信息（信誉可为 NULL） | 23 |
| `category` | 三个品类：教材 / 宿舍大件 / 同校数码 | 3 |
| `category_tag` | 品类下的标签，用于首页与发布页的标签筛选 | 3 |
| `category_field` | 品类专属字段定义（如教材的「第几版」） | 6 |
| `goods` | 商品主体，8 种状态（含 `pendingReview` 待审核）；图片只存路径 JSON；`audit_note` 记风控命中/驳回原因 | 16 |
| `goods_spec` | 商品在分类专属字段上的取值 | 5 |
| `orders` | 订单，买家/卖家两个外键；状态机 5 档；含公共面交地点 + 约定面交时间（BR04/BR10）、支付方式、退款/放款时间 | 20 |
| `conversation` | 会话：以商品或求购为上下文的一对一聊天 | 6 |
| `message` | 消息（文字 / 议价卡 / 系统提示），5 分钟分组显示 | 10 |
| `notification` | 站内通知，含未读标记 | 5 |
| `favorite` | 收藏；商品失效后记录保留 | 3 |
| `credit_ledger` | 信誉流水，加分扣分都留痕 | 5 |
| `review` | 交易完成后的互评（1—5 星 + 文字） | 7 |
| `feedback` | 设置页的问题反馈 | 4 |
| `report` | 举报工单：待处理/已处理/已驳回，含处置动作、理由、处置人与时间 | 12 |
| `payment` | 模拟支付流水：每次支付尝试一条；failed/success/refunded/settled | 11 |
| `want` | 求购需求，价区间 + 响应数 | 8 |

## 二、关系

```
users 1 ── n goods            卖家
users 1 ── n orders           买家 / 卖家（同一张表两个外键）
goods 1 ── n orders           一件商品同时只允许一笔有效订单（Q06）
goods 1 ── n favorite         收藏
goods 1 ── n goods_spec       分类专属字段的值
category 1 ── n category_tag / category_field / goods
conversation 1 ── n message   会话与消息
users 1 ── n credit_ledger    信誉流水（加分/扣分都留痕）
orders 1 ── n review          完成后买卖双方各评一次
orders 1 ── n payment         每次模拟支付尝试一条流水（至多一条 success → refunded/settled）
```

## 三、逐表字段

### `users`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | VARCHAR(8) | 用户编号 U01… |
| `nickname` | VARCHAR(32) | 昵称 |
| `campus` | VARCHAR(16) | 校区：东校区/西校区/南校区(未开放) |
| `verify_status` | VARCHAR(16) | verified/notVerified |
| `reputation` | INT | 信誉分；NULL=未录入，0=真实0分 |
| `level_label` | VARCHAR(16) | 信用等级文案 |
| `phone` | VARCHAR(20) | 手机号原文；对外按规则脱敏 |
| `joined` | DATE | 注册日期 |
| `password_hash` | VARCHAR(160) | PBKDF2$迭代次数$salt$hash（Base64） |
| `grade` | VARCHAR(16) | 年级（个人中心档案） |
| `major` | VARCHAR(32) | 专业 |
| `student_no` | VARCHAR(24) | 学号（认证后回填） |
| `online` | TINYINT(1) | 在线态（演示用） |
| `notify_message` | TINYINT(1) | 新消息通知开关 |
| `notify_order` | TINYINT(1) | 订单动态通知开关 |
| `notify_system` | TINYINT(1) | 系统通知开关 |
| `phone_visibility` | VARCHAR(16) | 手机号可见范围：deal/campus/none |
| `role` | VARCHAR(16) | `user` / `admin`（内置管理员 A01，BR16） |
| `banned` | TINYINT(1) | 是否被封禁（BR17） |
| `ban_reason` | VARCHAR(200) | 封禁理由 |
| `banned_at` | DATETIME | 封禁时间 |
| `banned_by` | VARCHAR(8) | 处置的管理员编号 |
| `created_at` | DATETIME | — |

### `category`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | VARCHAR(16) | CAT-BOOK/CAT-DORM/CAT-DIGI |
| `name` | VARCHAR(16) | — |
| `sort` | INT | — |

### `category_tag`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `cat_id` | VARCHAR(16) | — |
| `tag` | VARCHAR(24) | — |
| `sort` | INT | — |

### `category_field`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `cat_id` | VARCHAR(16) | — |
| `field_key` | VARCHAR(32) | 如 isbn |
| `field_label` | VARCHAR(32) | 如 ISBN |
| `field_type` | VARCHAR(16) | text/select |
| `options` | VARCHAR(200) | select 选项，逗号分隔 |
| `sort` | INT | — |

### `goods`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | VARCHAR(8) | 商品编号 G01… |
| `title` | VARCHAR(120) | — |
| `cat_id` | VARCHAR(16) | — |
| `tag` | VARCHAR(24) | — |
| `price` | DECIMAL(10 | 元；0 元赠送合法 |
| `seller_id` | VARCHAR(8) | — |
| `status` | VARCHAR(16) | onSale/reserved/soldOut/offShelf/needPhoto |
| `cover` | VARCHAR(32) | 封面图形符号名（前端转类目色+符号）；有实拍图时仅作占位兜底 |
| `images` | VARCHAR(600) | 商品实拍图 JSON 数组，如 ["/uploads/g/xx.jpg"]，最多 3 张 |
| `views` | INT | — |
| `asks` | INT | 咨询数 |
| `description` | VARCHAR(600) | — |
| `photo_left` | INT | 待补图剩余小时（演示态用） |
| `off_shelf_at` | DATETIME | 下架时间（曾下架徽章用） |
| `created_at` | DATETIME | — |

### `goods_spec`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `goods_id` | VARCHAR(8) | — |
| `field_key` | VARCHAR(32) | — |
| `field_label` | VARCHAR(32) | — |
| `field_value` | VARCHAR(160) | — |
| `sort` | INT | — |

### `orders`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | VARCHAR(8) | 订单编号 O01… |
| `goods_id` | VARCHAR(8) | — |
| `buyer_id` | VARCHAR(8) | — |
| `seller_id` | VARCHAR(8) | — |
| `status` | VARCHAR(20) | pendingPay/pendingMeet/pendingReceive/done/canceled |
| `amount` | DECIMAL(10 | 成交额（元） |
| `meet_place` | VARCHAR(80) | 面交地点（只能选校内公共地点白名单，BR04） |
| `meet_at` | DATETIME | 约定面交时间（BR10 起算点；超过 24 小时双方均未确认自动取消 + 模拟退款） |
| `receive_due_at` | DATETIME | 待收货自动完成到期时间（一方确认后起算；默认 7 天，到期自动完成并模拟放款，2026-12-28 补） |
| `buyer_ok` | TINYINT(1) | 买方已确认 |
| `seller_ok` | TINYINT(1) | 卖方已确认 |
| `escrowed` | TINYINT(1) | 资金已托管（模拟） |
| `contact_phone` | VARCHAR(20) | 托管后可见的联系方式快照（BR12） |
| `reviewed` | TINYINT(1) | 已评价 |
| `cancel_reason` | VARCHAR(160) | — |
| `canceled_by` | VARCHAR(16) | 取消发起方：buyer / seller / system（2026-12-28 补） |
| `pay_request_no` | VARCHAR(40) | 最近一次支付请求号（回执号；成功时也写入） |
| `pay_method` | VARCHAR(16) | 模拟支付方式：campus / wechat / alipay |
| `paid_at` | DATETIME | 模拟支付成功时间 |
| `refunded_at` | DATETIME | 模拟退款（原路退回）时间（BR15） |
| `settled_at` | DATETIME | 模拟放款给卖家时间（双方确认完成，BR15） |
| `created_at` | DATETIME | — |

### `payment`

模拟支付流水（S42 / S43、BR14 / BR15）：每次点「确认支付」无论成败都留一条回执，成功行原地流转为退款 / 放款。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | VARCHAR(32) | 支付请求号 PAY…（回执号，主键） |
| `order_id` | VARCHAR(8) | 所属订单 |
| `buyer_id` | VARCHAR(8) | 付款买家 |
| `method` | VARCHAR(16) | campus / wechat / alipay / mock_fail |
| `amount` | DECIMAL(10,2) | 模拟支付金额 |
| `status` | VARCHAR(16) | failed / success / refunded / settled |
| `fail_reason` | VARCHAR(200) | 失败原因（仅 failed） |
| `created_at` | DATETIME | 尝试时间 |
| `paid_at` | DATETIME | 支付成功时间 |
| `refunded_at` | DATETIME | 模拟退款时间 |
| `settled_at` | DATETIME | 模拟放款时间 |

### `conversation`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | VARCHAR(8) | 会话编号 V01… |
| `user_a` | VARCHAR(8) | 字典序较小的一方 |
| `user_b` | VARCHAR(8) | 字典序较大的一方 |
| `goods_id` | VARCHAR(8) | 围绕的商品；求购场景为空 |
| `want_title` | VARCHAR(120) | 求购话题（无商品时） |
| `created_at` | DATETIME | — |

### `message`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | BIGINT | — |
| `conv_id` | VARCHAR(8) | — |
| `from_id` | VARCHAR(8) | — |
| `type` | VARCHAR(16) | text/bargain/system |
| `text` | VARCHAR(500) | — |
| `price` | DECIMAL(10 | 议价金额 |
| `round` | INT | 议价轮次（上限 3） |
| `state` | VARCHAR(16) | rejected/pending/accepted |
| `read_flag` | TINYINT(1) | 对「非发送方」是否已读 |
| `created_at` | DATETIME | — |

### `notification`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | VARCHAR(8) | — |
| `user_id` | VARCHAR(8) | — |
| `text` | VARCHAR(240) | — |
| `read_flag` | TINYINT(1) | — |
| `created_at` | DATETIME | — |

### `favorite`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `user_id` | VARCHAR(8) | — |
| `goods_id` | VARCHAR(8) | — |
| `created_at` | DATETIME | — |

### `credit_ledger`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | BIGINT | — |
| `user_id` | VARCHAR(8) | — |
| `item` | VARCHAR(80) | — |
| `delta` | INT | — |
| `at_label` | DATETIME | — |

### `review`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | BIGINT | — |
| `order_id` | VARCHAR(8) | 关联订单；种子评价可为空 |
| `target_user_id` | VARCHAR(8) | — |
| `from_user_id` | VARCHAR(8) | — |
| `stars` | INT | — |
| `text` | VARCHAR(300) | — |
| `created_at` | DATETIME | — |

### `feedback`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | BIGINT | — |
| `user_id` | VARCHAR(8) | — |
| `text` | VARCHAR(300) | — |
| `created_at` | DATETIME | — |

### `report`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | VARCHAR(8) | 举报编号 R01… |
| `reporter_id` | VARCHAR(8) | 举报人 |
| `target_type` | VARCHAR(16) | goods / order / user |
| `target_id` | VARCHAR(8) | 被举报对象编号 |
| `reason` | VARCHAR(24) | 原因分类 |
| `detail` | VARCHAR(300) | 情况说明 |
| `status` | VARCHAR(16) | pending/handled/rejected |
| `created_at` | DATETIME | — |

### `want`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | VARCHAR(8) | 求购编号 W01… |
| `title` | VARCHAR(120) | — |
| `range_min` | DECIMAL(10 | 期望价下限 |
| `range_max` | DECIMAL(10 | 期望价上限 |
| `by_user_id` | VARCHAR(8) | — |
| `responders` | INT | 响应人数 |
| `is_open` | TINYINT(1) | — |
| `created_at` | DATETIME | — |

### `audit_log`（2026-12-22 补）

操作审计日志：只追加、不修改、不删除，事后可追溯。所有写请求（POST/PUT/DELETE/PATCH）
由 `AuditInterceptor` 在 `afterCompletion` 落库，无论成功/失败/抛异常都留痕；只记 query string，
不记请求体（避免密码入库）。管理端 P23 提供分页查询（仅管理员）。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | BIGINT | 自增主键 |
| `actor_id` | VARCHAR(16) | 操作人编号 Uxx / A01 / `anonymous` |
| `actor_name` | VARCHAR(32) | 操作人昵称快照 |
| `method` | VARCHAR(8) | HTTP 方法 |
| `path` | VARCHAR(160) | 请求路径 |
| `detail` | VARCHAR(500) | 请求参数摘要（query string，脱敏） |
| `ip` | VARCHAR(64) | 来源 IP（支持 X-Forwarded-For） |
| `status` | INT | HTTP 响应码 |
| `cost_ms` | INT | 耗时毫秒 |
| `created_at` | DATETIME | 操作时间 |

### Redis 键空间（2026-12-22 补，非 DB 表）

会话与限流等运行时状态放在 Redis（AOF 持久化，重启不丢）：

| Key | 类型 | 说明 |
| --- | --- | --- |
| `tcj:sess:*` | Hash | Spring Session 会话（namespace `tcj:sess`，TTL 2h） |
| `tcj:login:fail:{phone}` | String | 登录失败计数，窗口 10 分钟 |
| `tcj:login:fail:{phone}:lock` | String | 登录锁定标记，TTL 10 分钟 |
| `tcj:rate:{dimension}:{identity}` | String | 接口限流计数，窗口 60 秒 |
| `tcj:order:delay` | ZSET | 订单超时延迟队列，member=`pay:O01`/`meet:O01`/`receive:O01`，score=到期 epoch 毫秒 |
| `tcj:remind:{orderId}:{uid}` | String | 提醒冷却标记（TTL 1 小时，2026-12-28 补） |
| `tcj:ws:pubsub` | Pub/Sub 频道 | WebSocket 跨实例广播（2026-12-28 补），消息 JSON `{origin, uid, type, payload}` |
