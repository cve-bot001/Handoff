# 团队周进展与分支合并

本页根据已有 Git 历史回溯交付物。表中的验收项是今天可以执行的复查步骤，原始周计划、工时和评审意见无法从提交记录中还原。

## 每周产出

以整合两条原有主线的 `1db221d` 为统计基线，包含原 `develop` 的 `e7dbb96` 和 `master` 的 `8474ec4`。按作者日期分组，周一开始，排除合并提交。从 2026 年 9 月 21 日当周至 12 月 28 日当周，连续 15 个自然周均有记录，共 132 个非合并提交。分支列列示关联历史的代表分支，点击编号可直接看改动。

| 周一 | 分支 | 有提交的作者 | 数量 | 产出与代表提交 | 如何复查 |
| --- | --- | --- | ---: | --- | --- |
| 09-21 | `feature/requirements` | 江志坤、胡洋 | 8 | 确定需求和代码规范 [4758418](https://github.com/cve-bot001/Handoff/commit/47584180dd1388407dccc8c09e18d1dd16cb9358) [25cae21](https://github.com/cve-bot001/Handoff/commit/25cae210bf3a306815009b23a65e4f02874c4a8a) | 抽查登录与交易故事的正常及异常分支，核对提交格式 |
| 09-28 | `feature/design` | 江志坤、詹婷婷 | 6 | 梳理页面流转和视觉规格 [d0fd7c3](https://github.com/cve-bot001/Handoff/commit/d0fd7c38411ccc29427d906ce8e1cec19dc3c0c7) [5abf8d9](https://github.com/cve-bot001/Handoff/commit/5abf8d9dd9eb69dcb1f8b263e57dd7e71dde574e) | 对照导航路径、返回规则和组件间距 |
| 10-05 | `feature/design` | 江志坤、詹婷婷 | 6 | 补齐求购、收银台和治理设计 [4a006b8](https://github.com/cve-bot001/Handoff/commit/4a006b87b41528551fd31e2edb7b831f68e274de) [6e468e3](https://github.com/cve-bot001/Handoff/commit/6e468e37c90b831529e4b4fc92cff2de2ed8d754) | 检查学生和管理员的权限及入口 |
| 10-12 | `feature/api-database` | 曾庆峰 | 6 | 定义响应结构和交易数据表 [b021412](https://github.com/cve-bot001/Handoff/commit/b021412870548dbe652a79568462ce6529eaf1e2) [a994068](https://github.com/cve-bot001/Handoff/commit/a9940686b436dd2302bd8193ac1a48f4ce596d6b) | 按会话编号查询消息，按订单编号追溯买卖双方 |
| 10-19 | `feature/api-database`、`feature/backend-core` | 曾庆峰 | 8 | 建立种子数据和异常处理 [404c9c5](https://github.com/cve-bot001/Handoff/commit/404c9c5b85a67e2f374d63cf1ca042b30fc4743f) [71847fb](https://github.com/cve-bot001/Handoff/commit/71847fb133328d5f02760d87972bff71cd2e7d67) | 核对 U04 的空信誉、U05 的零分及错误响应格式 |
| 10-26 | `feature/backend-core`、`feature/backend-auth` | 曾庆峰 | 7 | 接通认证与身份拦截 [fa5925b](https://github.com/cve-bot001/Handoff/commit/fa5925b3210faa5ae7daf1b94903cb46043151ca) [8624c67](https://github.com/cve-bot001/Handoff/commit/8624c67b2878e46ff5436efde579c841987efe27) | 未登录不能写入，已认证账号可以进入发布页 |
| 11-02 | `feature/backend-goods`、`feature/frontend-pages` | 曾庆峰、陈硕 | 15 | 对接首页商品与分类筛选 [705b14b](https://github.com/cve-bot001/Handoff/commit/705b14b743fe7656d8fba139184962ae1a7bb16e) [1d6bbec](https://github.com/cve-bot001/Handoff/commit/1d6bbece99b18147a9fc11d2031a4f5fb6882e6d) | 切换分类后，接口结果与商品卡片一致 |
| 11-09 | `feature/backend-trade`、`feature/frontend-pages` | 曾庆峰、陈硕 | 14 | 接入会话和买卖两种发布模式 [ca1a98b](https://github.com/cve-bot001/Handoff/commit/ca1a98bcd0a134a5aff6c6a9f85d9ab9119bb5be) [c567269](https://github.com/cve-bot001/Handoff/commit/c5672696641690313d855733047909b6496efe6f) | 从商品或求购入口打开对应会话 |
| 11-16 | `feature/backend-me`、`feature/frontend-pages`、`feature/qa` | 曾庆峰、胡洋、陈硕 | 16 | 接入图片、设置和接口冒烟 [f741f25](https://github.com/cve-bot001/Handoff/commit/f741f252e157242b0da36de53a96457cc8f0ebee) [34b054f](https://github.com/cve-bot001/Handoff/commit/34b054f617af68c5bc337a386aa520636127c74a) [b183a79](https://github.com/cve-bot001/Handoff/commit/b183a79d2f2a9c8493342ba0cab8023b7665eff5) | 上传图片后回读详情，修改设置后刷新，检查接口断言 |
| 11-23 | `feature/qa`、`feature/theme-brutal` | 胡洋、詹婷婷、陈硕 | 13 | 验证移动端发布、分类、详情和主题 [5411e03](https://github.com/cve-bot001/Handoff/commit/5411e03551f64821a92c23c2801b24938ae65f62) [e8c76d8](https://github.com/cve-bot001/Handoff/commit/e8c76d80f1fd0cd5c9a1d6ab2d53748018c4cd28) [27f49ed](https://github.com/cve-bot001/Handoff/commit/27f49ed80d8d9d92c89c813fa91f351e10a50a7e) | 检查触屏操作条、分类跳转、草稿与控制台错误 |
| 11-30 | `develop`、`release/v1.0` | 胡洋、詹婷婷、陈硕 | 10 | 复核返回行为并形成版本说明 [72f2528](https://github.com/cve-bot001/Handoff/commit/72f25282ba166dd4a18f40895bebfb5be326f952) [c2e9bb7](https://github.com/cve-bot001/Handoff/commit/c2e9bb732870bab7e3b9739c8e6a9bd4d3fc5bdb) | 核对导航审查、发布前测试和已知限制 |
| 12-07 | `hotfix/nav-highlight`、`master` | 江志坤、陈硕 | 2 | 修复登录回跳并校正项目背景 [1e6573f](https://github.com/cve-bot001/Handoff/commit/1e6573f588b3a2be8e6d9a5547b94e807be2b359) [e9f7bd4](https://github.com/cve-bot001/Handoff/commit/e9f7bd4bfd695d469379b4ae9ac7bf7c4bfb49b4) | 访客点求购并登录，回到求购广场 |
| 12-14 | `master` | 曾庆峰、胡洋、陈硕 | 12 | 打通超时释放、付款提示和退款记录 [e04ad54](https://github.com/cve-bot001/Handoff/commit/e04ad5446b8cedb61b5e301bd7af09c71ce6f21d) [c714c19](https://github.com/cve-bot001/Handoff/commit/c714c194f7f9e42d374cb40ecba4ed981e9ec7d1) [832c855](https://github.com/cve-bot001/Handoff/commit/832c855ef19c802c80654706ec8c59d1cf8238c8) | 未支付超时释放库存，支付失败后可重试 |
| 12-21 | `master` | 胡洋 | 6 | 完善履约、复审与跨实例基础设施 [de6a919](https://github.com/cve-bot001/Handoff/commit/de6a91979898d6fa14b660a2a4c01e3626a26e4b) [1945504](https://github.com/cve-bot001/Handoff/commit/19455049ad3c684ee76b231a6a4ef5c244d1d7f9) [b8325b0](https://github.com/cve-bot001/Handoff/commit/b8325b0529b334dfe8b1247a0afa6f5b6fea8b75) | 并发下单仅一次成功，登录状态可跨实例复用 |
| 12-28 | `master` | 胡洋 | 3 | 接入实时消息、单方确认兜底和双盲互评 [36284ec](https://github.com/cve-bot001/Handoff/commit/36284ecef88bdeeaefd23236070422b53b9472f4) [14642f2](https://github.com/cve-bot001/Handoff/commit/14642f269efaac1e349f47603d554b67d3348c09) | 两个客户端核对消息，订单完成后双方评价 |


## 分工与集成证据

| 历史作者 | 基线提交数 | 可复核的产出 |
| --- | ---: | --- |
| 江志坤 | 10 | 用户故事、术语、页面流转和需求校正 |
| 詹婷婷 | 16 | 页面规格、主题样式、双端导航复查和图片来源 |
| 曾庆峰 | 42 | 接口与库表、身份、商品、上传、会话和订单超时 |
| 陈硕 | 32 | 页面接入、路由、回跳修复和浏览器专项 |
| 胡洋 | 32 | 集成验证、治理风控、支付、订单、Redis 与实时消息 |

提交数只反映可追溯产出。12 月 21 日和 28 日起的两周，基线中的非合并提交集中在胡洋名下。合并记录证明代码进入共同历史，不能替代同伴评审。

- 需求和设计依次并入开发线，见 [7dd931c](https://github.com/cve-bot001/Handoff/commit/7dd931c836772a18935eafb1b27c89bda0514d99)、[1c30012](https://github.com/cve-bot001/Handoff/commit/1c3001289dc37ca3bec9bd85160dbe57f4196447)。
- 交易、页面、主题、测试的集成分别见 [b469cd9](https://github.com/cve-bot001/Handoff/commit/b469cd9cd9b5de644d861c08b693fd54669a5440)、[fa48259](https://github.com/cve-bot001/Handoff/commit/fa4825971a4c56d5f8fcdf27f02aeb816613d208)、[c2acc34](https://github.com/cve-bot001/Handoff/commit/c2acc34f89cc4c7e11e4e5fde739460405369300)、[fc14707](https://github.com/cve-bot001/Handoff/commit/fc14707453fdc34f5fe897b7df93d99edad85c8b)。
- 发布与回跳修复的合并见 [9f328af](https://github.com/cve-bot001/Handoff/commit/9f328af060065b3bece0ece20cb40eb6892d752d)、[e1e8d24](https://github.com/cve-bot001/Handoff/commit/e1e8d24253ffbae82df1d1ead4bb0e0d0d44b621)。
- 12 月 30 日将两条主线合流，见 [1db221d](https://github.com/cve-bot001/Handoff/commit/1db221dcfb62c0bedee19b50efa062b1b26cd987)。本轮功能分支 `feature/campus-market` 的提交未计入上表。后端与前端分别见 [fabe6e1](https://github.com/cve-bot001/Handoff/commit/fabe6e1b9789323b42eb840816655b7d73b592d2)、[af26b02](https://github.com/cve-bot001/Handoff/commit/af26b021123a9ade8aeb4aca2b847531218cfb9f)，测试与复测工具见 [b819ca3](https://github.com/cve-bot001/Handoff/commit/b819ca35ad82d2c4aef2ea7b8bd13cfc19c4856f)。结果见[发布检查](release-checks.md)。

## 12 月 30 日交付与复测

功能分支合并为 [20fb04e](https://github.com/cve-bot001/Handoff/commit/20fb04e92ab11cfe473eaab246e1d39017fe92be)。此时远端也已将同一版 `master` 并入 `develop`，见 [10e951c](https://github.com/cve-bot001/Handoff/commit/10e951ce7976a588e91d790a0088d744a16f43d7)。[29163b9](https://github.com/cve-bot001/Handoff/commit/29163b9cf065933355732eb4f4a35ae4dccea75d) 保留了两边的合并记录，文件与功能分支合并结果一致。可执行 `git diff --exit-code 20fb04e 29163b9` 复核。

[首次集成构建](https://github.com/cve-bot001/Handoff/actions/runs/52663233909)通过后，WebKit 实测发现举报处置页的单选按钮宽度为零。[b92fb20](https://github.com/cve-bot001/Handoff/commit/b92fb208c738fee96d2e152b4fdea4f42a1b163b) 修正了按钮和校验提示。复测覆盖两种浏览器的管理端、求购、成交和行情，见[测试记录](release-checks.md)。这批变更由胡洋提交，周表仍保留原基线，完整统计请执行下方第二条命令。

## 从完整克隆复算

```sh
python3 tools/weekly_progress.py 1db221d
python3 tools/weekly_progress.py
git shortlog -sn --no-merges 1db221d
git log --graph --oneline --decorate --all
git log --first-parent --merges --oneline
git show --stat 1945504
```

第一条命令复现上表，第二条涵盖当前检出的全部可达提交。只检查第一父链会漏掉功能分支中早于合并日的日常开发。浅克隆需先取回完整历史。
