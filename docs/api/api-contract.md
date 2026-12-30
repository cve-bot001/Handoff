# 同窗集 · 接口契约（课程交付版）

> 与第四周「接口契约」作业口径对齐。这里写的不是实现笔记，而是**前端与后端之间的约定**：
> 路径、参数、返回结构、状态码，以及每条接口服务的是哪条用户故事／业务规则。
>
> 客户端按以下规则处理响应。
> 1. **统一响应体** `{code, message, data}`。`code === 0` 才算成功；失败时 `message`
>    一律是「用户能看懂的一句话」，`data` 在校验失败时是 `{字段: 提示}`。
> 2. **HTTP 状态码表达请求本身的结果**：401 未登录 / 403 越权或未认证 / 400 校验失败 /
>    404 不存在 / 409 状态冲突 / 402 支付失败 / 429 请求过于频繁（接口限流，2026-12-22 补）。
>    以 HTTP 状态区分请求结果，再按业务码选择提示。登录锁定的 HTTP 状态为 429，业务码为 40108。

---

## 〇、通用约定

| 项 | 约定 |
|---|---|
| 身份 | 服务端会话（Cookie `SESSION`）。**客户端不得声明「我是谁」**——请求体里的任何用户字段都不被采信（BR11）。2026-12-22 起会话存 Redis（Spring Session），后端重启后登录态保持 |
| 限流 | 2026-12-22 起写接口经 Redis 固定窗口限流：登录 10/分钟·IP，写 500/分钟·用户，读 3000/分钟·IP；超限 429（code 42900）。阈值见 `app.rate-limit.*` |
| 实时推送 | 2026-12-28 起新增 WebSocket `/ws`：登录后带 Cookie 握手，聊天消息 / 通知角标实时推送；跨实例经 Redis Pub/Sub 广播（详见第八节） |
| 标识符 | 业务编号为字符串，如 `U01` / `G01` / `O01` / `V01` / `W01`，消息和审计记录使用数字 ID。报价凭据沿用消息 ID |
| 金额 | 单位「元」，`DECIMAL(10,2)`。返回里同时给数值 `price` 和已格式化的 `priceText`（`¥0` / `¥1,180`） |
| 信誉 | 可为 `null`。**`null` = 未录入（新同学），`0` = 真实的 0 分**，两者语义不同 |
| 时间 | 返回两种：原始 `createdAt`（`yyyy-MM-dd HH:mm`）＋ 已格式化的 `xxText`（相对时间/会话时间），前端不自己做时区换算 |
| 分页 | `?page=1&size=20`，返回 `{items, total, page, size, hasMore, sort}` |

---

## 一、身份 `/api/auth`

| 方法 | 路径 | 需登录 | 请求体 | 返回 `data` | 说明 |
|---|---|---|---|---|---|
| POST | `/api/auth/login` | 否 | `{phone, password}` | `UserView` | 登录主路径。手机号不存在与密码错误**给同一句**「手机号或密码不对」，不给撞库者额外信息 → 401 / 40101 |
| POST | `/api/auth/register` | 否 | `{phone, nickname, campus, password}` | `UserView` | 新用户默认未认证、信誉 null。手机号已注册 → 409 |
| POST | `/api/auth/logout` | 否 | — | `null` | 使会话失效 |
| GET | `/api/auth/me` | **是** | — | `UserView` | 前端进门先调它问「我是谁」，401 就按访客渲染 |
| POST | `/api/auth/verify` | 是 | `{studentNo, grade?, major?}` | `UserView` | 学生认证（P02/S04）。通过后才能发布与私聊（BR01） |
| POST | `/api/auth/password` | 是 | `{oldPassword, newPassword}` | `null` | 修改密码（P18 账号安全，2026-12-28 补）。当前密码错误 / 新密码不足 6 位 / 新旧相同 → 400；成功后当前会话保持有效 |

**`UserView`**：`{id, nickname, campus, verify, verifyLabel, reputation, level, phone, joined, grade, major, studentNo, online, stats, role, banned, banReason}`
其中 `phone` 已脱敏（`138****0000`）；`stats = {onSale, sold, favorites, reviews, doneOrders}`。

---

## 二、元数据 `/api/meta`

| 方法 | 路径 | 需登录 | 参数 / 请求体 | 返回 `data` | 说明 |
|---|---|---|---|---|---|
| GET | `/api/health` | 否 | — | `{status, service}` | 存活探针 |
| GET | `/api/meta/categories` | 否 | — | `[{id, name, tags[], fields[{key,label,type,options[]}]}]` | 发布页「字段随分类联动」由它驱动，**前端不写死任何字段名** |
| GET | `/api/meta/meet-places` | 否 | — | `[String]` 校内公共面交地点白名单（8 个） | BR04：收银台面交地点下拉用；下单时服务端再次校验 `meetPlace` 必须在此列表内 |
| GET | `/api/meta/delay-queue` | 否 | — | `{size, tasks[]}` | 延迟队列诊断（只读）：待消费的超时任务清单，专项测试/运维用；2026-12-22 补 |
| GET | `/api/meta/ws` | 否 | — | `{instance, onlineUsers, onlineConnections, channel}` | WebSocket 诊断（只读）：在线连接数与实例编号，供专项测试与双实例验证；2026-12-28 补 |
| GET | `/api/market` | 否 | `days=7/30/90`、`anchor=today/latest` | `MarketReport` | 默认近 30 天。latest 截止到最近一笔完成日，无成交回到今天。非法参数返回 400。 |

**MarketReport** 包含 `start, end, today, lastDay, count, gifts, amount` 和三个数组。`daily[{date,count}]` 按自然日补零，`categories[{id,name,available,count}]` 同时给出当前在售件数和区间成交单数。`references[{categoryId,tag,samples,median}]` 按分类、标签统计付费样本，不足 3 笔的中位价为 null。仅纳入有结算时间、未退款的 done 订单，零元赠送计入单量。时间按数据库日历，金额按模拟结算价，不返回个人资料。

---

## 三、商品 `/api/goods`

| 方法 | 路径 | 需登录 | 参数 / 请求体 | 返回 `data` | 说明 |
|---|---|---|---|---|---|
| GET | `/api/goods` | 否 | `cat` `tag` `q` `status`(逗号分隔) `seller` `sort` `page` `size` `minPrice` `maxPrice` `excludeMine` | `CardPage{items[GoodsCard], total, page, size, hasMore, sort}` | 含预算端点，先过滤再计数分页。公开状态可选 onSale、reserved、needPhoto、soldOut，默认前三种。指定本人为卖家时还可查 offShelf 和 pendingReview。页长 1–50，排序 latest、priceAsc、priceDesc、hot。 |
| GET | `/api/goods/{id}` | 否 | — | `GoodsCard.Detail` | 计一次浏览（看自己的不计）。带 `spec[]`、`seller`(Brief)、`favorited`、`activeHint`、`activeOrderId`（只有订单参与方拿得到，别人的订单号不给——越权边界）。**待审核（pendingReview）商品只对发布者本人可见，其他人一律 404**（不能猜编号绕过审核） |
| POST | `/api/goods` | 是＋已认证 | `{title, cat, tag, price, description, cover?, images?[], markers?[], fields?{}}` | `GoodsCard.Detail` | 未认证 → 403 / 40301。标签不属于该分类 → 400；提交不属于本分类的字段 → 400 |
| POST | `/api/goods/{id}/status` | 是＋发布者本人 | `{status}` | `GoodsCard.Detail` | `onSale/offShelf/soldOut`。已售不可回退，待审或交易中禁止改状态。驳回再上架先复审，普通上架须有图。预订由下单触发。 |
| PUT | `/api/goods/{id}` | 是＋发布者本人 | `{title, tag, price, description, images?[], markers?[], fields?{}}` | `GoodsCard.Detail` | 编辑（P9）。**分类不可改**；被驳回/被管理员下架（auditNote 非空）的商品编辑后自动重新进入 `pendingReview`（驳回→修改→复审闭环）；命中风控同样进入待审核；`images` 为 `null` 表示不动图，`[]` 表示删光图（回「待补图」重计 72h）。有进行中订单 → 409 |
| DELETE | `/api/goods/{id}` | 是＋发布者本人 | — | `{id, deleted:true}` | 删除（P9）。**软删**：历史订单与聊天记录仍能引用；删除后详情 404、列表与我的发布不再出现。有进行中订单 → 409 |
| POST | `/api/uploads` | 是＋已认证 | multipart 字段 `file` | `{url,fileName,size}` | JPEG、PNG、WebP，单张 ≤5 MB，核对文件类型、后缀和文件头。 |
| POST | `/api/goods/{id}/images` | 是＋发布者 | `{images:[url]}` | `GoodsCard.Detail` | 追加本人实拍图，商品最多 3 张。待补图补齐后上架。交易中、已售或已删返回 409。 |

「一句话找物」在浏览器中识别，点「查在售」后才发送品名和预算。例如 `GET /api/goods?q=收纳箱&status=onSale&minPrice=20&maxPrice=30&excludeMine=true`。按关键词查找，仍需买家核对版次和规格。首页普通搜索沿用 `q`。

**`GoodsCard`**：`{id, title, cat, catName, tag, price, priceText, cover, images[], status, statusLabel, views, asks, sellerId, sellerName, campus, sellerRep, mine, photoLeft, offShelfAt, auditNote}`

**`Detail`**：`{card, spec[{key,label,value}], description, createdAt, seller(Brief), favorited, activeHint, activeOrderId, activeOrderStatus, activeOrderStatusLabel, meetSuggest, escrowText, riskTip, markers[]}`

**图片和标注** 新图片先通过上传接口取得本人 URL。保留原商品的既有图片无需重传。每个 `markers` 元素为 `{imageUrl,x,y,note}`，路径须属于本次相册。坐标按原图宽高的万分比取 0–10000 整数。说明 1–80 字，每图最多 3 处，总计最多 9 处。编辑时省略标注保留未移除图片上的标注，空数组清空。

---

## 四、会话与消息 `/api/conversations`

| 方法 | 路径 | 需登录 | 请求体 | 返回 `data` | 说明 |
|---|---|---|---|---|---|
| GET | `/api/conversations` | 是 | — | `[ConversationItem]` | 含对端摘要、未读数、最后一条 |
| GET | `/api/conversations/{id}/messages` | 是＋参与方 | — | `{convId, head, messages[], counterpartVerified, myBargainUsed, bargainLimit, riskHint, want}` | 读消息即标记已读。非参与方返回 403。关联求购时 `want={rangeText, description, open, mine, title}`，其他会话为 `null` |
| POST | `/api/conversations/{id}/messages` | 是＋参与方＋已认证 | `{text}` | `Message` | 最多 300 字 |
| POST | `/api/conversations/{id}/bargain` | 是＋参与方＋已认证 | `{price, goodsId?}` | `Message` | 每方最多 3 轮（BR13），用满返回 409。商品出价高于挂牌价返回 400。求购预算供协商参考，报价不生成订单 |
| POST | `/api/conversations/{id}/bargain/{messageId}/accept` | 是＋已认证卖家 | — | `null` | 仅卖家可同意该会话买家的有效出价，同意后仍须买家下单。越权 403，重复同意或失效 409。 |
| POST | `/api/conversations/open` | 是＋已认证 | `{goodsId}` 或 `{wantId}` | `{convId}` | 同一对用户按商品或求购编号复用会话。不能和自己聊（400）。求购不存在返回 404，已关闭返回 409，旧聊天可继续 |

**`ConversationItem`** 包含 `{id, peerId, peerName, peerCampus, peerAvatarText, peerOnline, goodsId, goodsTitle, goodsCover, goodsPrice, wantId, wantTitle, unread, lastText, lastType, lastAt, lastAtText}`。无法唯一关联的旧话题保留标题，`wantId` 为空。

**`Message`**：`{id, fromId, mine, type(text/bargain), text, price, round, roundLimit, state(pending/accepted/rejected/ordered), stateLabel, at, atText, offer}`

**实物报价** 商品会话绑定原商品。求购会话由响应者选填 `goodsId`，须为本人在售商品。无实物时 `offer=null`，仅供参考。新实物报价替代同一会话的上一笔未使用报价。

`offer={goodsId,goodsTitle,buyerId,sellerId,orderId,expiresAt,usable}`。价格读取消息 `price`。卖家主动出价可直接下单，买家出价须卖家同意。下单提交 `offerId=message.id`，价格由服务端决定，24 小时过期。修改商品、修改或关闭求购、占用或下架都会导致旧报价失效。越权 403，无实物凭据 404，过期、已用或求购已有活动订单 409。取消不恢复旧报价。关联订单结算后只关闭版本未变化的求购。

---

## 五、订单 `/api/orders`

| 方法 | 路径 | 需登录 | 请求体 | 返回 | 说明 |
|---|---|---|---|---|---|
| GET | `/api/orders` | 是 | `role=all/buyer/seller` | `[OrderView]` | `role` 由服务端按当前用户算出 |
| GET | `/api/orders/{id}` | 是＋参与方 | — | `OrderView` | 非参与方 → 403 |
| POST | `/api/orders` | 是＋已认证 | `{goodsId, meetPlace, meetAt, offerId?}` | `OrderView` | 下单即原子占用商品为「已预订」（`UPDATE goods SET status='reserved' WHERE status='onSale'`，并发只有一个成功，其余 409「已被预订」）；一商品同时只允许一笔有效订单（Q06）→ 409；买自己的 → 400；商品非在售 → 409。`meetPlace` 必须来自 `/api/meta/meet-places` 公共地点白名单（BR04，否则 400）；`meetAt` 必填（`yyyy-MM-dd HH:mm` 或 `yyyy-MM-ddTHH:mm`），必须晚于当前时间（BR10 起算点）。成功后通知卖家（S41） |
| POST | `/api/orders/{id}/pay` | 是＋买家 | `{method}` | **成功 200** `{success:true, requestNo, order, failReason:null, hint, method, methodLabel}`；**失败 402** 同结构（`success:false, failReason` 有值） | 模拟支付（S42/BR14/BR15）。`method ∈ campus/wechat/alipay`，`mock_fail` 是 Q09 保留的失败演示入口，其他值 → 400；普通通道接受合法的两位小数价格，包括末尾 .99。失败返回 402、请求号及原因，可换通道重试；订单已非 `pendingPay` → 409（重复支付 / 已取消）；超过支付时限（`app.order.pay-timeout-minutes`，默认 30 分钟）→ 409。每次尝试无论成败都写 `payment` 流水；成功只可能有一条 |
| GET | `/api/orders/{id}/payments` | 是＋参与方 | — | `[PaymentView]` | 模拟支付流水（P13 支付记录 / P19 回执）：`{id(请求号), method, methodLabel, amount, amountText, status, statusLabel, failReason, createdAt, paidAt, refundedAt, settledAt}`；`status ∈ failed/success/refunded/settled`；非参与方 → 403 |
| POST | `/api/orders/{id}/confirm` | 是＋参与方 | — | `OrderView` | 单方确认 ≠ 完成：两边都确认才 `done` 并写 `settledAt`（模拟放款，BR15），成功支付流水转 `settled`，**商品同步置为 `soldOut`（BR06，不可再上架）**；只确认了一方 → `pendingReceive` 且 `pendingHint` 点名是谁还没确认（不许压平）；进入待收货时登记 `receiveDueAt`（默认 7 天，`app.order.receive-timeout-hours`）并入延迟队列 `receive:{orderId}`，**到期另一方仍未确认 → 系统自动完成 + 模拟放款 + 商品售出 + 通知双方**（防订单永久卡死，2026-12-28 补） |
| POST | `/api/orders/{id}/remind` | 是＋参与方 | — | `{reminded:true}` | 提醒对方（2026-12-28 补）：`pendingPay` 时**只有卖家**可提醒买家付款（买家调用 → 409）；`pendingReceive` 时仅**已确认的那一方**可提醒对方确认（未确认方 → 409）；同一订单同一人 **1 小时内重复提醒 → 429 / 42900**（Redis `tcj:remind:{orderId}:{uid}`） |
| POST | `/api/orders/{id}/cancel` | 是＋参与方 | `{reason?}` | `OrderView` | 仅待付款 / 待面交（双方均未确认）可取消；**待收货（一方已确认）后直接取消 → 409**（S43，转纠纷 V2）。已支付取消 → 写 `refundedAt`、成功流水转 `refunded`（模拟原路退回，BR15）；未支付取消 → 无退款、无流水。取消后商品释放回在售（带 `status='reserved'` 前置条件）；返回 `canceledBy`（`buyer`/`seller`/`system`）标识取消发起方（2026-12-28 补） |
| POST | `/api/orders/{id}/review` | 是＋参与方 | `{stars,text?}` | `OrderView` | 已完成后每人一次，1–5 星，最多 300 字。双方已评或单方评价满 7 天后公开。 |

**`OrderView`**：`{id, goodsId, goodsTitle, goodsCover, buyerId, sellerId, role, peerId, peerName, peerCampus, peerReputation, status, statusLabel, amount, amountText, meetPlace, buyerOk, sellerOk, escrowed, reviewed, cancelReason, contactPhone, contactHint, paidAt, createdAt, pendingHint, actionPrimary, actionSecondary, payMethod, payMethodLabel, payRequestNo, refunded, refundedAt, settledAt, meetAt, canceledBy, receiveDueAt}`

> 面交信息：`meetPlace` 是展示用组合文本（`公共地点 · yyyy-MM-dd HH:mm`），`meetAt` 是约定面交时间（`yyyy-MM-dd HH:mm`）。BR10：待面交订单超过约定面交时间 24 小时且双方均未确认 → 定时任务自动取消 + 模拟退款 + 商品回在售 + 通知双方；进入待收货（一方已确认）后 BR10 不再触发，改由待收货超时（默认 7 天）自动完成并模拟放款（`receiveDueAt` 为到期时间，2026-12-28 补）。

> 支付字段（BR14/BR15）：`escrowed` 表示「已支付并进入过托管」；`refunded` / `refundedAt` 表示已模拟原路退回；`settledAt` 表示双方确认完成后已模拟放款给卖家。

> **BR12**：托管前 `contactPhone` 是脱敏值＋「付款托管后可见完整联系方式」；
> 托管后是完整号码＋「资金已托管，可直接联系对方」。

---

## 六、我的 `/api/me` 与其他

| 方法 | 路径 | 需登录 | 参数 / 请求体 | 返回 `data` | 说明 |
|---|---|---|---|---|---|
| GET | `/api/me` | 是 | — | `MeView{user, stats, notices[], unreadNotices, unreadMessages}` | 个人中心首屏聚合，一次请求拿全，避免进页面连发五六个请求 |
| GET | `/api/me/goods` | 是 | `status?, page=1, size=20` | `CardPage` | 我的发布，可按 `status` 过滤 |
| GET | `/api/me/favorites` | 是 | — | `[GoodsCard]` | **失效项保留**（已售出/已下架），不悄悄消失 |
| POST | `/api/me/favorites/{goodsId}` | 是 | — | `{favorited}` | 收藏/取消收藏开关，返回切换后的状态，前端不用自己猜 |
| GET | `/api/me/notices` | 是 | — | `[Notice{id,text,read,atText}]` | 按时间倒序，最新通知在前。 |
| POST | `/api/me/notices/read` | 是 | — | `null` | 全部标记已读 |
| GET | `/api/me/settings` | 是 | — | `SettingsView` | 通知偏好、手机号可见范围、校区、认证状态及进行中订单数。 |
| POST | `/api/me/settings` | 是 | `{notifyMessage?,notifyOrder?,notifySystem?,phoneVisibility?}` | `SettingsView` | 省略的开关不变。可见范围 deal、campus、none。关闭系统通知会暂停找物提醒。 |
| POST | `/api/me/campus` | 是 | `{campus}` | `UserView` | 东校区或西校区。匹配以当前校区为准。 |
| POST | `/api/me/feedback` | 是 | `{text}` | `null` | 5–300 字，保存到反馈表。 |
| POST | `/api/me/delete` | 是 | — | `null` | 当前有进行中订单返回 409。注销关闭求购，取消提醒并使当前会话失效。 |
| POST | `/api/me/reports` | 是 | `{targetType, targetId, reason, detail}` | `null` | 举报（商品/订单/用户）。`reason` ∈ fake/offsitePay/harassment/prohibited/other；对象须存在且不能是自己/自己未参与的订单；**同一人对同一对象已有待处理举报 → 409**（S31）；落 `report` 表待处理，由管理端 P21 处置 |
| GET | `/api/me/reports` | 是 | — | `[ReportItem]` | 我提交过的举报与状态（待处理/已处理/已驳回） |
| GET | `/api/me/credit` | 是 | — | `CreditView{user(Brief), reputation, level, ledger[], reviews[], note}` | **user 用 Brief，不是数据库行对象**——行对象带着 `password_hash`，直接返回等于把散列发给前端（已修的泄漏点）；**双盲评价（2026-12-28 补）**：同一订单的评价需双方都提交后，或提交满 7 天后才出现在信誉页 |
| GET | `/api/users/{id}/credit` | 否 | — | `CreditView` | 看别人的信誉页（卖家主页用），访客可读 |
| GET | `/api/wants` | 否 | — | `[WantView]` | 含进行中与已关闭的公开求购，默认最新在前 |
| POST | `/api/wants` | 是＋已认证 | `{title, description?, rangeMin?, rangeMax?}` | `WantView` | 标题去首尾空白后 4–40 字，说明最多 200 字，空白存 null。 |
| PUT | `/api/wants/{id}/status` | 是＋发布者 | `{open}` | `null` | 提交 `{open: false}` 关闭，`{open: true}` 重新开放需已认证。重复设置相同状态成功。他人的求购返回 403，不存在返回 404 |
| PUT | `/api/wants/{id}` | 是＋已认证＋发布者 | `{title, description?, rangeMin?, rangeMax?}` | `WantView` | 编辑自己的求购。非发布者 → 403；已关闭 → 409；区间颠倒 → 400 |
| POST | `/api/wants/{id}/close` | 是＋发布者 | — | `WantView` | 关闭自己的求购。非发布者 → 403；重复关闭 → 409 |
| GET | `/api/me/wants/{id}/matches` | 是＋已认证发布者 | — | `Preview` | 本人进行中的求购。其他账号 403，关闭后 409。 |
| PUT | `/api/me/wants/{id}/alert` | 是＋已认证发布者 | `{revision,enabled}` | `Preview` | revision 取自预览，过期 409。开启前必须能识别单一品名并打开系统通知，重复设置幂等。 |

**`MeView.Notice`**：`{id, text, read, atText}`
**`CreditView.CreditItem`**：`{item, delta, atText}`　**`ReviewItem`**：`{fromId, fromName, fromCampus, stars, text, atText}`
**`WantView`** 包含 `{id, title, description, rangeMin, rangeMax, rangeText, byUserId, byName, byCampus, responders, open, createdAtText, mine, alertEnabled}`。

求购预算、在售价格筛选和报价均按元计，非负，最多 8 位整数和 2 位小数。预算两端可分别省略，上限为 0 表示只接受赠送。下限大于上限返回 400。

`responders` 保留历史数值。新响应按每条求购计算，同一位非发布者首次发文字或报价才加 1。空会话、发布者回复和重复消息不增加人数。「有人正缺」则由浏览器按公开标题归类，只统计进行中、非本人的独立求购者，不含搜索与聊天。

`SettingsView` 在四项设置之外包含 `phoneVisibilityLabel,campus,verified,activeOrders`。`WantView.alertEnabled` 仅向本人返回实际值。

`Preview={revision,title,rangeText,campus,topic,specs[],enabled,systemNotices,total,items[{id,title,price}]}`。无法确定品名时 `topic=null`。结果按同校区、有效在售、非本人、预算、标题品名及识别出的规格筛选，按低价优先显示前 8 件。开启时已有结果作为基线，之后同一用户对同一商品最多收到一次站内通知。关闭、编辑、成交或注销后停止，重新开放仍需主动订阅。

---

## 六之二、管理端 `/api/admin`（仅内置管理员，BR16）

所有接口都要登录且 `users.role='admin'`；**访客 401，普通用户 403 且 `data=null`**（服务端判定，不靠前端藏入口）。
内置账号：`A01 / 13000000000 / 123456`（种子内置，不进普通注册流程）。

| 方法 | 路径 | 需登录 | 参数 / 请求体 | 返回 data | 说明 |
|---|---|---|---|---|---|
| GET | `/api/admin/todos` | 是＋管理员 | — | `{pendingGoods[], pendingReports[]}` | 待审核商品 ＋ 待处理举报；同一对象多条待处理举报**合并为一条**并带 `count` |
| POST | `/api/admin/goods/{id}/review` | 是＋管理员 | `{approve, reason?}` | `null` | 通过/驳回；驳回必须给 `reason`（≥2 字，`data.reason` 点名）；只能审 `pendingReview`，否则 409；通过后有图→在售、无图→待补图重新计 72h；结果通知卖家 |
| GET | `/api/admin/reports/{id}` | 是＋管理员 | — | `ReportDetail` | 举报详情：同对象全部举报 `reports[]`、被举报对象 `target{...}`（含 `historyCount` 累计被举报次数、`canOffShelf`）、已处置结果（`actionLabel/handledByName/handledAtText/handleNote`） |
| POST | `/api/admin/reports/{id}/handle` | 是＋管理员 | `{action, reason?, confirmNickname?}` | `null` | `action` ∈ `reject/offShelf/warn/ban`；除 reject 外 reason 必填（≥2 字）；**已被处置 → 409**（不重复生效）；同对象其他待处理举报一起结案；`offShelf` 仅限商品且商品有进行中订单 → 409；`warn` 扣 10 信誉分并写流水；`ban` 需 `confirmNickname` 匹配且对象有进行中订单 → 409（`data.activeOrders`）；结果通知所有举报人与被处置人 |
| GET | `/api/admin/users` | 是＋管理员 | `?q=&status=` | `[AdminUser]` | `q` 匹配昵称/学号/手机号；`status` ∈ `all/verified/notVerified/banned`；不含管理员账号；无匹配返回空数组 |
| GET | `/api/admin/users/{id}` | 是＋管理员 | — | `AdminUserDetail{user, studentNo, recentReports[]}` | 详情侧栏：学号（列表掩码为 `studentNoMasked`）、手机号掩码、信誉、商品数、被举报次数、进行中订单数（仅数量，BR16） |
| POST | `/api/admin/users/{id}/ban` | 是＋管理员 | `{reason, confirmNickname}` | `AdminUserDetail` | 须手输昵称确认；有进行中订单 → 409 并点名笔数（`data.activeOrders=N`，BR17）；成功后名下未售出商品一并下架并通知用户 |
| POST | `/api/admin/users/{id}/unban` | 是＋管理员 | — | `AdminUserDetail` | 解禁并通知；**商品不自动恢复上架** |
| GET | `/api/admin/audits` | 是＋管理员 | `?actor=&path=&page=1&size=20` | `AuditPage{rows[], total, page, size}` | P23 操作审计日志：按操作人/路径过滤，时间倒序；仅管理员可查（2026-12-22 补；2026-12-28 补前端页面 `#/admin/audits`） |

**风控相关字段（2026-12-16）**

- `GoodsCard` 新增 `auditNote`（风控命中原因 / 驳回理由，可空）；商品 `status` 新增 `pendingReview`（待审核，**不进公开商品流与搜索**）。
- `GoodsCard.Detail` 新增 `riskTip`（异常低价提示，正常为 null）。
- `GET /api/conversations/{id}/messages` 返回新增 `riskHint`（会话出现站外引流/私下转账词时非空；**消息仍正常发送，不拦截**，S33）。
- 发布/编辑商品：违规词 / 站外引流词 / 异常低价（< 同类中位价 10%，0 元赠送与样本不足 3 件不判）→ 进入 `pendingReview`；
  编辑或「重新上架」不会绕过审核；评价含违规/辱骂词 → 400 并点出命中词（S30）。
- 被封禁账号（`users.banned=1`）：登录返回 403 + 原因；已登录会话的任何接口请求同样 403（拦截器校验，解禁后恢复）。

---

## 七、业务码登记表

| code | 含义 |
|---|---|
| 0 | 成功 |
| 40000 / 40001 | 参数错误 / 校验失败（`data` = `{字段: 提示}`） |
| 40100 | 还没登录 |
| 40101 | 手机号或密码不对 |
| 40108 | 登录失败次数过多，临时锁定 10 分钟（HTTP 429） |
| 40102—40107 | **已随验证码登录移除**（2026-10-19）：原验证码过期/填错/未获取/重发过频/未注册/已用过的业务码不再使用 |
| 40200 | 模拟支付失败（HTTP 402，`data` 带请求号） |
| 40300 / 40301 / 40302 | 不是主人 / 未完成学生认证 / 不是会话或订单的参与方 |
| 40303 / 40304 | 不是内置管理员（管理端）/ 账号已被封禁（BR17） |
| 42900 | 请求过于频繁，接口限流（HTTP 429，2026-12-22 补） |
| 429 / 40108 | 登录失败次数过多，临时锁定 10 分钟 |
| 40400 | 资源不存在 |
| 40900 / 40901 / 40902 | 状态冲突 / 议价轮次用完 / 并发修改 |
| 41300 | 上传超过服务器单文件或请求限制 |
| 50000 | 服务器故障（细节只进日志，不回给前端） |

---

## 八、实时推送 WebSocket `/ws`（2026-12-28 补）

| 项 | 约定 |
|---|---|
| 端点 | `ws://<host>/ws`（同源；https 用 `wss://`），与 `/api/**` 共用浏览器 Cookie |
| 握手鉴权 | 服务端从 Redis 会话取 `TCJ_UID`：未登录 → 401 拒绝握手；账号被封禁 → 403 拒绝（`WsHandshakeInterceptor`） |
| 客户端 → 服务端 | 文本 `ping`，服务端回 `{"type":"pong"}`（前端每 25 秒心跳） |
| 服务端 → 客户端 | `hello`（握手成功，含 `uid` / `instance`）；`chat`（对端发消息/议价，`payload={convId, from, message}`）；`notice`（新站内通知，`payload={text}`） |
| 跨实例广播 | Redis Pub/Sub 频道 `tcj:ws:pubsub`：本实例投递 + publish；其他实例订阅后投给连在自己身上的用户（消息带 `origin` 实例号防重复） |
| 推送口径 | 只做「叫醒」：前端收到后回源拉库渲染，消息仍以数据库为准；聊天 5 秒轮询保留为降级兜底 |
| 诊断 | `GET /api/meta/ws` 返回 `{instance, onlineUsers, onlineConnections, channel}` |
