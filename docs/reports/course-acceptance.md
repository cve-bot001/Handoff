# 同窗集 · 双课程验收与演示

同窗集聚焦校园二手交易。一个同学在熄灯后想看书，另一个同学抽屉里有一盏旧夹灯。下列步骤展示两人如何从尚未说清的需要走到一次可查的面交。

[启动与数据库升级](../../README.md#一怎么跑起来) · [接口](../api/api-contract.md) · [表结构](../design/database.md) · [回归和协作记录](release-checks.md)

## 双账号演示

准备空的演示实例并导入种子。普通窗口用林晚 U01（`13812340000`），隐私窗口用周奕 U02（`13912342210`）。两个种子账号均在东校区，密码为 `123456`。不要让两个标签页共用同一 Cookie。演示无需管理权限。

想验证识别在本机完成，可以先加载「求购广场」，断网后再输入第一步的场景。「帮我找」仍能识别品名与预算，恢复联网后再查在售或发布。对应[断网检查](../../tools/_check_demand_e2e.js)还会核对原句中的测试标记未被写入查询或浏览器存储。

| 步骤 | 从正常页面操作 | 核对结果 |
| --- | --- | --- |
| 1 | 买家进入「校园行情」，选 7 天，记下单量。回到「求购广场」输入「熄灯后在上铺看书，怕影响室友，预算40元」，点「帮我找」 | [建议充电夹灯](../screenshots/market-01-suggest.png)，上限 ¥40。此时没有发布求购 |
| 2 | 选择「填入求购草稿」，补充「带调光，灯臂能弯曲」，确认发布。在「我的求购」点「看匹配与到货提醒」 | [核对校区、预算和可识别规格](../screenshots/market-02-watch.png)，开启提醒。刷新能查到订阅状态 |
| 3 | 卖家点「＋」→「我要卖」，选择「宿舍大件 / 小家电」。填「可调光的充电夹灯」，写明灯臂能弯曲。试填 `39.888` 并提交，再改成 `39.99` | 错误定位到价格栏。可查本校区求购、近 30 天同类成交价。样本不足时不显示估价 |
| 4 | 上传两张照片。在第二张点「标注瑕疵」，点按并拖动标记，尝试空说明，再填「夹子下方轻微磨损」，保存后发布 | [手机端标注](../screenshots/market-03-canvas.png)。买家从「消息 → 系统通知」进入实物，切到第二张[查看同一处磨损](../screenshots/market-06-check.png)。默认约 15 秒扫描一次 |
| 5 | 卖家从这条求购点「我有货，聊聊」→「求购报价」，选择自己的夹灯，填 `32.50`。买家点开该会话中的实物报价 | [报价卡](../screenshots/market-07-offer.png)关联实物。核对议定价与挂牌价，选择公共地点和未来时间，再创建订单 |
| 6 | 买家选择模拟通道付款。可先演示一次支付失败再重试。面交后买家「确认收货」，卖家「确认已交付」 | 单方确认仍待收货。双方完成后查询订单和支付记录，实物售出，关联求购在未编辑时自动关闭，双方可评价 |
| 7 | 回到「校园行情」，保持同一时间范围，点刷新 | 没有其他交易时，完成单数增加 1，宿舍大件增加 1，成交总额增加 ¥32.50。重载页面后结果一致 |

正常支付不会扣款。首次查看近期行情若全为零，可点「查看截至…的成交」阅读带日期标识的历史区间。比较步骤 1 和 7 时都用截至今天的同一区间。

## HTML5 移动应用开发

| 要求 | 入口与实现 | 可重复检查 |
| --- | --- | --- |
| 至少 5 个页面、Bootstrap 多端适配 | [入口](../../frontend/index.html)加载本地 Bootstrap 5.3.8 栅格。首页 `#/home`、分类 `#/cate`、详情 `#/goods/G01`、发布 `#/publish`、求购 `#/wants`、消息 `#/messages`、行情 `#/market`，均为可独立访问的哈希路由 | 320、390、768、1366 px 下首页分别 2、2、3、4 列。登录后可访问受保护页面 |
| 至少 5 个接口、至少 2 个 POST | [接口契约](../api/api-contract.md)逐项记录 66 个 HTTP 路由，其中 32 个 POST。另有 WebSocket `/ws` | [契约检查](../../tools/check_contract.py)对照控制器方法、路径、重复行和非空列。字段和业务状态另做 API 回归 |
| JavaScript 表单校验 | 登录、商品价格、求购预算、实拍说明。见 [app.js](../../frontend/js/app.js) 的 `submitPublish` 和 [Requests.java](../../backend/src/main/java/edu/neusoft/tongchuangji/dto/Requests.java) | 负数、超两位小数或上下限倒置时保留其余输入，0 元可作为赠送 |
| ECharts 统计页 | [校园行情](../design/pages/P24-校园行情.md)以 `GET /api/market` 绘制每日成交折线和分类环图，支持 7、30、90 天及历史区间 | [手机历史区间](../screenshots/market-history-390.png)与[桌面五单结果](../screenshots/market-11-mix.png)。库加载失败时自动展开明细，可重试 |
| Spring Boot 与数据库 | [服务](../../backend/src/main/java/edu/neusoft/tongchuangji/service/)与[仓储](../../backend/src/main/java/edu/neusoft/tongchuangji/repository/)读写 MySQL。Redis 处理会话、限流、延迟队列和消息分发 | 双账号分别刷新、查订单和通知。用下面的只读查询核对模拟放款 |
| 独立 Canvas 功能 | [markers.js](../../frontend/js/markers.js)通过 Canvas 2D 绘制照片与编号，支持触控、拖动、删除、键盘和跨端重绘 | 标注点以原图宽高万分比保存。不同屏宽复查同一位置。删除照片后不残留标注。统计图单独用 SVG 渲染 |

### 对照后端统计

选择同一个日期范围。以下 MySQL 查询与近 7 天的两张图使用相同的时间和状态条件。结果中缺少的日期在接口中补为 0。

```sql
SELECT DATE(o.settled_at) AS day_of_sale, g.cat_id,
       COUNT(*) AS finished, SUM(o.amount) AS amount, SUM(o.amount = 0) AS gifts
  FROM orders o JOIN goods g ON g.id = o.goods_id
 WHERE o.status = 'done' AND o.refunded_at IS NULL
   AND o.settled_at >= CURRENT_DATE - INTERVAL 6 DAY AND o.settled_at <= NOW()
 GROUP BY DATE(o.settled_at), g.cat_id
 ORDER BY day_of_sale, g.cat_id;
```

## Java Web 的可验证改进

参照仓库已有[竞品与校园私域调研](market-research.md)中的典型流程。下列对比以同窗集旧流程的可观察限制为起点，不推断其他产品目前缺少某项功能。

| 参考做法与校园痛点 | 同窗集的实现 | 可证伪的例子 |
| --- | --- | --- |
| 闲鱼的关键词检索、校园群里的求购物品。新生有时只知道问题，不知道该搜什么 | [本地识别](../../frontend/js/demand.js)用中文二、三字特征、TF-IDF 余弦相似度和近邻投票建议品名。预算另行提取，规格可编辑 | 「显示器底座占满书桌，预算80元」根据桌沿能否夹装建议支架或增高架。两次均保留预算。拒绝多物品及否定句，允许手填 |
| 群内反复刷屏询价、教材版次容易混淆。参考多抓鱼按图书信息区分书品 | [匹配器](../../backend/src/main/java/edu/neusoft/tongchuangji/service/WantMatcher.java)和[提醒服务](../../backend/src/main/java/edu/neusoft/tongchuangji/service/WantMatchService.java)只读取主动订阅的公开求购和在售实物。先筛校区、身份、预算，再比较品名与支持的规格 | 求七版时不推八版或缺版次的书。同一用户有多条命中求购，同一商品仅通知一次。关闭或编辑即停止 |
| 转转的验货流程强调品相。校内低价面交也需要先确认磨损位置 | 卖家按原图定位瑕疵，买家从通知或商品页查验，图片归属及坐标由后端验证 | 其他用户的上传地址、相册外坐标、空说明或第 4 个标记会被拒绝。标注来自卖家，不代表第三方检测 |
| 校园群口头议价与下单金额容易不一致 | [报价服务](../../backend/src/main/java/edu/neusoft/tongchuangji/service/TradeOfferService.java)核对会话双方、商品、求购版本及 24 小时有效期。[订单服务](../../backend/src/main/java/edu/neusoft/tongchuangji/service/OrderService.java)在事务中占货并核销 | 买家不能接受自己的出价。修改请求金额不能改成交价。同一报价并发 6 次只建一单，取消后旧报价不能再用 |
| 只有挂牌价时卖家难以估价 | [行情服务](../../backend/src/main/java/edu/neusoft/tongchuangji/service/MarketService.java)按实际结算金额计算中位数，区分免费赠送和付费单 | 0、12、20、99 元共四单。付费样本三笔，中位价 20 元。样本不够时给笔数，查价不改写已填售价 |

找物目前覆盖 13 类常见校园物品。无需外部模型密钥，未授权就不会发送到货通知。测试反映这些流程的功能正确性，不能据此估算全校识别准确率或用户留存率。详见[团队每周产出](weekly-progress.md)以及[复测与限制](release-checks.md)。
