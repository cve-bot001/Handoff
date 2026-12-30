# 同窗集 · 发布检查与复测

本轮从 `develop` 与 `master` 合流后的源码构建。用独立目录启动两个相同的 JAR，前端直接来自包内静态资源。两个进程共用隔离 MySQL 和 Redis，浏览器测试分别建立买卖双方会话。

[双账号演示与需求对照](course-acceptance.md) · [每周提交与分工](weekly-progress.md) · [Chrome 记录](integration-results.json) · [WebKit 记录](integration-webkit.json) · [接口契约](../api/api-contract.md)

## 检查结果

| 检查 | 运行入口 | 本次结果 |
| --- | --- | --- |
| Spring MVC 对照 | [check_contract.py](../../tools/check_contract.py) | 66 个 HTTP 路由，含 32 个 POST。逐项比对方法与路径，检查文档表格完整性 |
| JUnit 5 | [backend/src/test](../../backend/src/test/) | 60 例通过，含 35 个品名与规格匹配用例、3 个行情用例 |
| 本地场景识别 | [单元测试](../../tools/_check_demand.js)与[场景样例](../../tools/evaluate_demand.js) | 8 组通过。额外 36 句的观察结果见下节 |
| 集成测试 | [verify_all.py](../../tools/verify_all.py) | Chrome 22/22、WebKit 22/22 通过。两轮各运行相同的 12 套 API 与 10 套浏览器检查，包含跨实例推送。两份记录可按脚本名和源码摘要对照 |
| 构建与离线资源 | [Maven](../../backend/pom.xml) 与 [CI](../../.github/workflows/ci.yml) | 验证 JAR 中的入口、脚本、Bootstrap 栅格和 ECharts。测试时模拟图表脚本不可用，明细可读且能重试 |
| 数据库升级 | [求购迁移](../../database/migrations/20261229_wants.sql)、[交易迁移](../../database/migrations/20261230_market.sql) | 从 `e7dbb96` 和 `8474ec4` 的库分别按序执行两轮。字段和索引与新库一致，保留 15 件商品、6 笔订单、11 条消息、3 条求购和 8 次历史响应。V03 对应 W01 |

本地验证使用 JDK 21、Maven 3.9.11、MySQL 5.7.44、Redis 7.4.2、Python 3.9、websockets 14.2、Node 24、Playwright Core 1.62.1、Chrome 和 WebKit 26.5。测试覆盖 320、390、768、1366 px 视口，另有桌面专项。手机触控由浏览器模拟，未覆盖真机 iOS Safari。GitHub 的[构建记录](https://github.com/cve-bot001/Handoff/actions/workflows/ci.yml)独立展示接口、单元测试和 JAR 打包结果。

## 找物效果和局限

[36 句固定样例](../../tools/evaluate_demand.js)不直接复用分类器内的整句示例。24 句有目标物品的描述中，22 句得到预期类别，2 句转为手填。12 句否定、配件、多意图或无关描述均未给出商品。未命中样例如下。

- 「床下有一大堆杂物，怎么整理合适」没有给出收纳箱建议。
- 「宿舍隔音不好，想听课又不想被打扰」没有给出降噪耳机建议。

这组样例由开发时手工编写，只用于回归。当前模型在用户明确声明用途时更容易给出结果。任何建议都需要用户核对，站内提醒只使用已公开、已订阅的求购。

## 关键风险与复测

| 风险 | 检查和处理 | 证据 |
| --- | --- | --- |
| 找物原句外发或留在共享设备 | 访客加载页面后断网，调整安装条件、识别品名和预算，确认没有发出请求。恢复网络并主动查在售后，检查原句标记未出现在请求或两种 Web Storage 中 | [求购双端回归](../../tools/_check_demand_e2e.js) |
| 举报处置单选按钮消失 | 首轮 WebKit 的管理端测试在点选下架时超时，复现宽度为 0。修正文本框样式后，两个引擎的管理端专项各通过 38 项。复查四个单选按钮的尺寸、空理由提示的可见性以及提交后回读 | [处置页实测](../screenshots/admin-webkit.png)和[管理端脚本](../../tools/_check_admin_e2e.js) |
| 并发用户重复计为响应 | 同名求购各有会话，打开会话不加人数，按首次有效回应去重 | [求购 API](../../tools/_check_demand.py) |
| 同物多卖或同一求购下两单 | 同一凭据并发六次，只能一个成功，其余五个返回 409。两名卖家同时回应同一求购，最多一笔有效订单 | [交易 API](../../tools/_check_market.py) |
| 报价过期或金额被改写 | 接受前、错误买家、商品错配、改价、取消后重放均拒绝。以 ¥31.99 实测客户端附带 0 元不会改变成交价 | [报价校验](../../backend/src/main/java/edu/neusoft/tongchuangji/service/TradeOfferService.java) |
| 重复或无关通知 | 订阅前现有库存不发通知。买家本人、外校区、超预算和版本不符均过滤。同人多条订阅只收到一条匹配通知 | [筛选与去重](../../backend/src/main/java/edu/neusoft/tongchuangji/repository/WantMatchRepository.java) |
| 上传归属、换图或跨设备错位 | 校验上传地址与相册归属，检查越界、空说明、每图上限、切图、移除照片和另一账号只读回看 | [双端交易](../../tools/_check_market_e2e.js) |
| 离开聊天后收银台遮住行情 | 路由切换时清理页面弹层，再检查收银台不存在且行情可刷新 | [页面路由](../../frontend/js/app.js) |
| 刷新初期仍显示旧成交数 | 测试等待新接口响应及图表就绪。五单中教材赠送 1 单，数码 ¥180 一单，宿舍大件 ¥101.50 三单，合计 ¥281.50。数据库分组查询与[截图](../screenshots/market-11-mix.png)一致 | [核算 SQL](course-acceptance.md#对照后端统计) |
| 各套件重建表影响后台扫描 | 使用已有结构，在事务内覆盖隔离库种子。另在事务末注入不存在的测试列，核对失败回滚后原订单、消息、编号不变。Redis 清理在 SQL 成功后单独执行 | [复位工具](../../tools/verify_all.py) |

## 如何复测

在仓库根目录执行。第一组不启动服务。`--check-report` 核对两份记录的浏览器、源码摘要、套件名称、双实例标志和退出码，不能替代重新运行集成测试。

```sh
python3 tools/check_repo.py --check-report
mvn -f backend/pom.xml package
```

**完整复测会覆盖测试数据。** 按 [README](../../README.md#验证) 在独立 MySQL 和 Redis 上准备测试实例，并在端口 8081、8082 启动两个服务进程。两者共用同一数据库、Redis 和上传目录。

```sh
npx playwright-core install webkit
for browser in chrome webkit; do
  BROWSER_CHANNEL="$browser" SCREENSHOT_DIR="artifacts/screenshots/$browser" \
    python3 tools/verify_all.py --reset-test-db --full \
    --base http://127.0.0.1:8081 --second http://127.0.0.1:8082 \
    --report "artifacts/logs/recheck-$browser.json" || break
done
```

`--report` 只写入运行时刻、环境版本、业务和测试文件摘要、各脚本名、耗时与退出码。截图可指定 `SCREENSHOT_DIR`。提交新报告前检查每套结果和未覆盖项，复测默认写到忽略目录，保留原记录以便对比。
