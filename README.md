# Handoff（同窗集）· 校园二手交易平台

> 熄灯后想在上铺看书，怕影响室友，预算 40 元。
> 在「求购广场」试试这句话。从选出充电夹灯，到看清实拍瑕疵、按议定价下单、面交确认，买卖双方都可以在站内完成。

**[双账号演示](docs/reports/course-acceptance.md)** · [发布检查](docs/reports/release-checks.md) · [逐周进展](docs/reports/weekly-progress.md) · [接口契约](docs/api/api-contract.md) · [数据库](docs/design/database.md) · [快速启动](#一怎么跑起来)

### 从 Git 仓库复核

| 想核对什么 | 从哪里开始 |
| --- | --- |
| 移动端功能 | [页面与六项要求](docs/reports/course-acceptance.md#html5-移动应用开发)，包含双端操作、JS 表单、Canvas、ECharts 和实际接口 |
| 实用性与创新 | [场景对照与反例](docs/reports/course-acceptance.md#java-web-的可验证改进)，从[竞品调研](docs/reports/market-research.md)追到功能源码和复测步骤 |
| 数据与并发 | [实物报价事务](backend/src/main/java/edu/neusoft/tongchuangji/service/TradeOfferService.java)、[通知去重](backend/src/main/java/edu/neusoft/tongchuangji/repository/WantMatchRepository.java)、[六路并发检查](tools/_check_market.py) |
| 发布与协作 | [Chrome 回归](docs/reports/integration-results.json)、[WebKit 回归](docs/reports/integration-webkit.json)、[15 周产出与分支合并](docs/reports/weekly-progress.md)、[贡献指南](AGENTS.md) |

在完整克隆根目录用 Python 3.9+ 和 Node.js 22+ 执行以下只读检查。它们无需启动数据库。完整集成测试需要另外准备隔离实例，见[验证](#验证)。

```sh
python3 tools/check_repo.py --check-report
python3 tools/weekly_progress.py
```

### 交易流程

| 买家找物 | 卖家标注实拍 | 同校区到货提醒 |
| --- | --- | --- |
| ![一句话找物](docs/screenshots/market-01-suggest.png) | ![Canvas 标注瑕疵](docs/screenshots/market-03-canvas.png) | ![本人开启站内提醒](docs/screenshots/market-02-watch.png) |

围绕教材、宿舍大件和数码三类校内闲置，应用支持浏览、筛选、发布、求购、聊天、议价、面交、评价与举报。平台只模拟支付、托管、放款和退款，不转移真实资金。商品、订单、支付流水和完成时间均写入数据库。

- **找物**。浏览器本地识别 13 类物品和预算。主动搜索才查询库存，用户确认后才发布公开求购。可以按自己的求购查看同校区匹配，单独选择接收到货通知。
- **验货和议价**。卖家在实拍照片上标注瑕疵，买家可跨设备查看。报价可关联实物，双方议定的价格由服务器在下单时校验。报价不预留库存。
- **校园行情**。查看近 7、30 或 90 天的成交量和分类占比，按分类回到在售列表。卖家在「定个价」可查同标签的成交中位价。下图来自隔离库实际跑完的五笔测试订单，包含一笔赠送。

![五笔测试订单结算后的校园行情](docs/screenshots/market-11-mix.png)

## 一、怎么跑起来

需要 JDK 21、Maven 3.9、MySQL 5.7 和 Redis 7。前端使用原生 HTML5、CSS、JavaScript、Bootstrap 5.3.8 栅格和 ECharts 5.6.0。两个库均附在 `frontend/vendor/`，离线演示无需 CDN。Spring Boot 3.5.16 通过 JdbcTemplate 读写 MySQL，Redis 保存会话、限流计数和延迟队列，并通过 Pub/Sub 分发 WebSocket 事件。

### 准备数据库

以下命令从仓库根目录执行，使用 Bash 或 Zsh。先启动专用 MySQL 与 Redis。MySQL 和应用时区建议统一为 `Asia/Shanghai`。默认本机端口为 3306 和 6379，可用 `MYSQL_HOST`、`MYSQL_PORT`、`MYSQL_USER`、`REDIS_HOST`、`REDIS_PORT` 覆盖。

**已有数据库升级**。先停写并备份 `tongchuangji` 和上传目录。按顺序执行两份增量脚本，可重复运行。保留原始消息、订单和求购。已关联到商品的旧图仍能使用，旧版未发布草稿若缺少图片归属记录，需重新上传。

```sh
mysql -u root -p --default-character-set=utf8mb4 tongchuangji < database/migrations/20261229_wants.sql
mysql -u root -p --default-character-set=utf8mb4 tongchuangji < database/migrations/20261230_market.sql
```

**全新演示库**。仅对空库或可丢弃的测试实例执行下列命令。`schema.sql` 会删除并重建项目表，已有数据请用上面的升级步骤。

```sh
cat database/schema.sql database/data.sql | mysql -u root -p --default-character-set=utf8mb4
```

### 运行

将数据库密码设为环境变量 `DB_PASSWORD`。构建会先执行 JUnit 测试。启动后打开 [首页](http://127.0.0.1:8081/) 或 [健康检查](http://127.0.0.1:8081/api/health)。

```sh
mvn -f backend/pom.xml package
(cd backend && java -jar target/tongchuangji-server-1.0.0.jar --server.address=127.0.0.1 --server.port=8081)
```

开发时可在 `backend/` 运行 `mvn spring-boot:run -Dspring-boot.run.arguments=--server.port=8081`。应用优先读 `../frontend/`，也可将 JAR 放进独立目录运行，直接使用包内页面。上传文件存放在启动目录的 `uploads/g/`，更换目录时须同步迁移。旧版 Windows 便捷脚本依赖原开发机路径。

### 验证

```sh
python3 tools/check_repo.py --check-report
mvn -f backend/pom.xml test
```

以上检查无需数据库。完整回归需另起**专用的应用、MySQL 和 Redis**，保证客户端和后端连接同一套测试实例。`--reset-test-db` 会在各套件前用事务覆盖 `tongchuangji` 的数据并清除该 Redis 内的 `tcj:*`。请勿指向日常使用的实例。

在测试用 Python 环境、Node 22 或更高版本和 Chrome 下执行。需要 `mysql`、`redis-cli` 位于 PATH，或设置 `MYSQL_BIN` 和 `REDIS_CLI`。也可使用 Edge，将 `BROWSER_CHANNEL` 改为 `msedge`。

```sh
python3 -m pip install websockets==14.2
npm install --no-save --no-package-lock playwright-core@1.62.1
export BROWSER_CHANNEL=chrome
python3 tools/verify_all.py --reset-test-db --full --base http://127.0.0.1:8081
```

在支持 Playwright WebKit 的环境中，可执行 `npx playwright-core install webkit`，再设 `export BROWSER_CHANNEL=webkit` 复跑相同脚本。双浏览器使用同一套测试库时请依次运行。切换引擎不会跳过触控、表单或交易断言。

只测 API 可加 `--api-only`。再启动一个共享测试库与 Redis 的实例，可加 `--second http://127.0.0.1:8082` 验证跨实例推送。测试会留下订单、通知、图片及截图，答辩请使用独立的演示环境。详见[复测步骤](docs/reports/release-checks.md#如何复测)和[验收记录](docs/reports/course-acceptance.md)。

---

## 二、演示账号

以下账号只用于隔离演示，统一密码 **123456**。双账号演示时，用普通窗口登录 U01，用隐私窗口登录 U02。

| 编号 | 昵称 | 手机号 | 状态 | 用途 |
|---|---|---|---|---|
| U01 | 林晚 | `13812340000` | 已认证 · 信誉 78 | **主演示用户** |
| U02 | 周奕 | `13912342210` | 已认证 · 信誉 92 | 卖家对照（信誉优秀） |
| U03 | 苏若 | `13712345531` | 已认证 · 信誉 68 | 卖家对照 |
| U04 | 陈屿 | `15112348802` | **未认证** · 信誉 **null** | 验证「未录入 ≠ 0」＋未认证被拦 |
| U05 | 何澈 | `13612340000` | 已认证 · 信誉 **0** | 验证「真实的 0 分」 |
| U06 | 江野 | `13512343367` | 已认证 · 信誉 85 | 评价来源 |
| A01 | 管理员 | `13000000000` | **内置管理员**（`role=admin`） | 管理端 P20—P22（BR16），不走预订/支付/聊天 |

在登录页勾选《同窗集用户协议》后使用密码登录。账号注册、学号认证和管理员操作会修改数据库，建议为自由操作和答辩演示分别准备环境。

**演示数据的边界情况**

| 情况 | 载体 | 为什么 |
|---|---|---|
| 未录入 ≠ 0 | U04 信誉 = `NULL` | 显示「信誉 — · 新同学」，不能显示成 0 分 |
| 真实的 0 分 | U05 信誉 = `0` | 与 NULL 是两回事，必须能区分 |
| 0 元赠送 | G15 价格 = 0 | 必须显示成 ¥0，不能被当成空值吞掉 |
| 失效收藏保留 | U01 收藏了 G06(已售)/G13(已下架) | 收藏记录不悄悄消失 |

---

## 三、目录结构

| 路径 | 内容 |
| --- | --- |
| [frontend/](frontend/) | 单页应用入口、双端样式、商品图片和本地库。路由位于 [app.js](frontend/js/app.js)，请求集中在 [api.js](frontend/js/api.js) |
| [frontend/js/](frontend/js/) | [本地找物](frontend/js/demand.js)、[实拍标注](frontend/js/markers.js)、[校园行情](frontend/js/market.js)、[实时消息](frontend/js/ws.js) |
| [backend/src/main/java/edu/neusoft/tongchuangji/](backend/src/main/java/edu/neusoft/tongchuangji/) | Spring MVC 控制器、服务、JdbcTemplate 仓储、拦截器和 WebSocket |
| [database/](database/) | 23 张表、演示种子及[存量升级](database/migrations/) |
| [backend/src/test/](backend/src/test/) 和 [tools/](tools/) | JUnit、算法、接口、双实例和浏览器测试 |
| [docs/](docs/00-index.md) | 需求、页面规格、数据库、接口、验收记录与调研 |

## 四、几个关键设计

| 问题 | 实现 |
| --- | --- |
| 同学说不出商品名怎么办 | 浏览器用中文二、三字特征和 TF-IDF 余弦近邻给建议。低置信度、多物品、否定句可改为手填。搜索、浏览历史及聊天不计入公开需求 |
| 提醒会不会重复 | 本人确认订阅时只展示已有匹配。后续按校区、预算、品名及支持的明确规格筛选，用用户和商品联合唯一键去重。编辑或关闭该求购即停订 |
| 手机标注如何在电脑上复现 | 图片写入文件系统，上传归属和按原图宽高归一的坐标写入数据库。换图同步移除旧点，查看时重绘 |
| 如何避免串价和重复下单 | 服务端锁会话、求购和商品，检查报价归属、有效期、修订号与使用状态。报价关联订单、库存占用及建单在同一事务完成 |
| 如何核实行情 | 只计已完成且未退款的订单，按结算日期补全每日序列。零元单计入成交量，不参与价格中位数。样本不足给出笔数，不填估价 |
| 身份与权限 | 服务端只认会话。用户写操作需经过身份和资源归属检查，管理员与普通账号分开。HTTP 状态码和业务码见[接口契约](docs/api/api-contract.md) |

页面沿用纸白底、墨黑描边和硬投影。布局在 `app.css`，主题在 `theme-brutal.css`，响应式列数由 Bootstrap 栅格控制。

---

## 五、功能与范围

| 模块 | 入口与行为 |
| --- | --- |
| 浏览与筛选 | 访客可看商品、详情、公开求购与校园行情。分类、标签、价格区间和排序可组合，新同学零信誉和信誉未知分开显示 |
| 卖家发布 | 学生认证后发布。草稿按账号和模式保存。缺图商品 72 小时后自动下架，可补图。异常低价或风险内容进入复核 |
| 买家找物 | 同校区求购按人去重，标题相同的不同求购分别开聊。自愿订阅仅向买家发站内通知 |
| 聊天与订单 | 每人每会话最多报价 3 轮。买家提交公共地点和时间后占用库存。30 分钟未付款自动释放，面交双方确认后结算。模拟支付失败可以重试 |
| 售后与账户 | 支持取消、模拟退款、单方确认超时处理、相互评价、信誉明细、收藏、修改密码、通知设置与清空本机历史 |
| 内容治理 | 管理员复核商品和举报，处理用户与查看操作审计。管理员入口与学生交易入口分离 |

历史设计见[功能和界面演进](docs/reports/feature-history.md)和[版本说明](docs/reports/release-notes.md)。未上线的构思单独列在[后续提案](docs/design/after-class-proposal.md)。

## 六、常见问题

- **页面没更新**。开发时检查启动目录相对的 `../frontend/`。分发 JAR 时重新打包，并确认同级父目录没有覆盖包内页面的旧资源。
- **服务不可用**。核对 MySQL、Redis 和应用三个端口。系统代理应绕过 `localhost`、`127.0.0.1`。显式指定 `--server.port` 可避免本机环境变量覆盖端口。
- **近期成交为零**。演示种子含有历史订单，可点击「查看截至…的成交」或在两个账号完成新订单。手动标记售出和仅支付未面交的订单都不计入。
- **为什么没有提醒**。检查本人公开求购和系统通知开关，核对校区、预算、标题和可识别规格。订阅前已匹配的商品只在列表展示。默认每 15 秒扫描一次。
- **演示边界**。学生认证采用项目内学号校验，未接学校统一身份服务。提醒为站内消息，支付与放款为模拟。找物仅覆盖有限样本，用户可编辑建议或直接填写。
