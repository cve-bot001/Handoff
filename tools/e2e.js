/* ============================================================
 * e2e.js —— 同窗集前端端到端冒烟（真实后端 + 真浏览器）
 *
 * 和 smoke_api.py 的分工：
 *   smoke_api.py 验「接口口径」；本脚本验「人真的点得通」——
 *   访客能浏览、被拦后登录能回到原来那一页、下单-支付-失败回执-重试整条链路、
 *   发布校验红字点名、私聊与议价、个人中心四个页签、双端布局。
 * 顺带把每个关键画面截图落盘，供交付文档引用。
 *
 * 使用仓库根目录可加载的 playwright-core。环境准备见 README。
 *
 * 用法：
 *   BROWSER_CHANNEL 可选 chrome 或 webkit，默认使用 Edge。
 *   node tools/e2e.js [base_url]
 * ============================================================ */
const { launchBrowser } = require("./_check_browser");
const path = require("path");
const fs = require("fs");

const BASE = process.argv[2] || "http://127.0.0.1:8081";
const OUT = process.env.SCREENSHOT_DIR || path.resolve(__dirname, "..", "artifacts/screenshots");
const PHONE = "13812340000";     // U01 林晚
const PASSWORD = "123456";

const results = [];
const consoleErrors = [];
const httpStatus = [];   // 4xx/5xx 响应单独记：协议里本来就有 401/402/400/409 这些「故意的失败」，
                         // 把它们当 JS 错误会让测试永远红着，反而盖住真问题
let jsErrors = 0;

function ok(name, cond, detail) {
  results.push({ name, pass: !!cond, detail });
  console.log((cond ? "  [PASS] " : "  [FAIL] ") + name + (detail === undefined ? "" : "  -> " + detail));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await launchBrowser();

  async function fresh(w = 390, h = 844) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    // 只有真正的 JS 异常（pageerror / console 里的脚本错误）才算失败；
    // 「Failed to load resource」只是浏览器在转述 HTTP 状态码，不是脚本出错
    page.on("console", m => {
      if (m.type() !== "error") return;
      if (/^Failed to load resource/.test(m.text())) { httpStatus.push(m.text()); return; }
      jsErrors++;
      consoleErrors.push(m.text());
    });
    page.on("pageerror", e => { jsErrors++; consoleErrors.push("PAGEERROR " + e.message); });
    page.on("response", r => { if (r.status() >= 400) httpStatus.push(r.status() + " " + r.url()); });
    await page.goto(BASE + "/");
    await page.waitForTimeout(600);
    return { ctx, page };
  }
  const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + ".png") });

  /* ---------------- 1. 访客浏览（S01） ---------------- */
  console.log("\n[1] 访客也能浏览商品");
  const { ctx: c1, page: p1 } = await fresh();
  await p1.waitForSelector(".gcard", { timeout: 8000 }).catch(() => {});
  const guestCards = await p1.locator(".gcard").count();
  ok("访客首页有商品卡片", guestCards > 0, guestCards + " 张");
  ok("顶栏给了未登录态头像（生成式 SVG，不是文字圆点）", (await p1.locator(".topbar .avatar svg").count()) === 1);
  ok("未登录时消息角标不出现", (await p1.locator(".tabbar .bdg").count()) === 0);
  const price0 = await p1.locator('.gcard:has-text("大学物理实验报告册") .p').first().innerText();
  ok("0 元商品显示成 ¥0（不是空白）", price0.replace(/\s/g, "") === "¥0", price0);
  await shot(p1, "m-01-home-guest");

  /* ---------------- 2. 被拦 → 登录 → 回到原页（S01 异常验收） ---------------- */
  console.log("\n[2] 被拦动作登录后回到原来那一页");
  await p1.click('.gcard:has-text("同济高数第七版")');
  await p1.waitForSelector(".d-title", { timeout: 8000 });
  await shot(p1, "m-02-detail-guest");
  const detailHash = await p1.evaluate(() => location.hash);

  await p1.click('[data-act="chat"]');
  await p1.waitForTimeout(600);
  ok("访客点「聊一聊」被送到登录页", (await p1.evaluate(() => location.hash)) === "#/login",
    await p1.evaluate(() => location.hash));
  await shot(p1, "m-03-login");

  // 切到密码登录，走一遍登录（协议先勾上——没勾会被拦，那是 [3] 的戏份）
  await p1.click('[data-login-mode="password"]');
  await p1.waitForTimeout(300);
  await p1.fill("#lg-phone", PHONE);
  await p1.fill("#lg-pwd", PASSWORD);
  await p1.check("#lg-agree");
  await p1.click('#submit-btn');
  await p1.waitForTimeout(1500);
  const backHash = await p1.evaluate(() => location.hash);
  ok("登录后回到被拦截的那一页（不是丢回首页）", backHash === detailHash, backHash + " vs " + detailHash);
  ok("顶栏头像换成了当前用户林晚",
    ((await p1.locator(".topbar .avatar").first().getAttribute("aria-label")) || "").includes("林晚"),
    await p1.locator(".topbar .avatar").first().getAttribute("aria-label"));
  await shot(p1, "m-04-detail-logged");

  /* ---------------- 3. 用户协议与注册（验证码登录已按 cave 2026-10-19 的要求移除） ---------------- */
  console.log("\n[3] 用户协议与注册");
  {
    const { ctx, page } = await fresh();
    // ① 没勾协议：登录被拦在登录页，并给出点名提示
    await page.goto(BASE + "/#/login");
    await page.waitForTimeout(500);
    await page.fill("#lg-phone", PHONE);
    await page.fill("#lg-pwd", PASSWORD);
    await page.click('#submit-btn');
    await page.waitForTimeout(600);
    ok("没勾协议点登录 → 被拦在登录页且红字点名",
      (await page.evaluate(() => location.hash)) === "#/login" &&
      (await page.locator("#lg-agree-err").isVisible()),
      await page.evaluate(() => location.hash));
    await shot(page, "m-05-login-agree-err");
    // ② 协议弹层：用户协议已并入校园交易公约
    await page.click('[data-act="show-agreement"]');
    await page.waitForTimeout(400);
    const agrText = await page.locator("#agr-mask .agr-body").innerText();
    ok("协议弹层打开且含《校园交易公约》", /校园交易公约/.test(agrText));
    ok("协议写明资金托管是模拟的", /模拟/.test(agrText));
    await shot(page, "m-05b-agreement");
    await page.click('[data-act="close-agreement"]');
    await page.waitForTimeout(300);
    // ③ 勾选后登录成功
    await page.check("#lg-agree");
    await page.click('#submit-btn');
    await page.waitForTimeout(1500);
    ok("勾选协议后登录成功进首页", (await page.evaluate(() => location.hash)) === "#/home",
      await page.evaluate(() => location.hash));
    await ctx.close();
  }
  {
    // ③⁺ 第五周表单教学点：一次性报错 / aria-invalid / blur 就地校验 / 显示密码
    const { ctx, page } = await fresh();
    await page.goto(BASE + "/#/login");
    await page.waitForTimeout(500);
    await page.click("#submit-btn");                 // 什么都不填直接提交
    await page.waitForTimeout(400);
    const invN = await page.locator('#login-form [aria-invalid="true"]').count();
    const errN = await page.locator("#login-form .field.err").count();
    ok("空提交 → 两个字段一次性标红（不是改一个冒一个）", invN === 2 && errN === 2,
      "aria-invalid " + invN + " 个");
    await page.fill("#lg-phone", "138");
    await page.dispatchEvent("#lg-phone", "blur");
    await page.waitForTimeout(250);
    ok("blur 就地校验：手机号格式当场报", /11 位/.test(await page.locator('[data-f="phone"] .emsg').innerText()),
      await page.locator('[data-f="phone"] .emsg').innerText());
    await page.fill("#lg-pwd", "abc123");
    await page.click("#toggle-password");
    await page.waitForTimeout(200);
    ok("显示密码切换 type=text 且 aria-pressed 同步", await page.evaluate(() =>
      document.getElementById("lg-pwd").type === "text" &&
      document.getElementById("toggle-password").getAttribute("aria-pressed") === "true"));
    await shot(page, "m-05c-form-features");
    await ctx.close();
  }
  {
    // ④ 注册流程：新手机号 → 注册并登录 → 进首页
    const { ctx, page } = await fresh();
    const NEW_PHONE = "139" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
    await page.goto(BASE + "/#/login");
    await page.waitForTimeout(500);
    await page.click('[data-login-mode="register"]');
    await page.waitForTimeout(400);
    await page.fill("#lg-phone", NEW_PHONE);
    await page.fill("#lg-nick", "端到端注册员");
    await page.fill("#lg-pwd", "123456");
    await page.check("#lg-agree");
    await page.click('#submit-btn');
    await page.waitForTimeout(1600);
    ok("注册成功并自动登录进首页", (await page.evaluate(() => location.hash)) === "#/home",
      await page.evaluate(() => location.hash));
    await ctx.close();
  }

  /* ---------------- 4. 下单 → 模拟支付成功 ---------------- */
  console.log("\n[4] 下单 → 模拟支付成功");
  const p = p1;
  await p.goto(BASE + "/#/goods/G01");
  await p.waitForSelector(".d-title", { timeout: 8000 });
  await p.click('[data-act="buy"]');
  await p.waitForSelector('[data-go="create"]', { timeout: 8000 });
  ok("收银台先让确认面交信息（地点下拉 + 时间必填）",
    (await p.locator("#pay-meet-place").count()) === 1 && (await p.locator("#pay-meet-time").count()) === 1);
  ok("面交地点只能选校内公共地点（BR04）", (await p.locator("#pay-meet-place option").count()) >= 5);
  await shot(p, "m-06-pay-meet");
  await p.selectOption("#pay-meet-place", "图书馆一楼大厅");
  await p.click('[data-go="create"]');
  await p.waitForSelector('[data-go="pay"]', { timeout: 8000 });
  ok("生成订单后进入选通道（金额带「模拟」标识）",
    (await p.locator(".modal .m-sub").innerText()).includes("模拟"));
  ok("收银台初始未选方式时「确认支付」不可点（P19）",
    await p.locator('[data-go="pay"]').isDisabled());
  await shot(p, "m-07-pay-choose");
  await p.click('[data-pay="campus"]');
  await p.waitForSelector('[data-go="pay"]:not([disabled])', { timeout: 8000 });
  await p.click('[data-go="pay"]');
  // 注意：.pay-result 在「支付中…」这个中间态就存在了，直接等它会把等待条件放空。
  // 这里等的是终态图标（✅ / ⚠️），而不是等一个早就出现的容器。
  await p.waitForSelector('.pay-result .big:has-text("✅")', { timeout: 15000 });
  const okText = await p.locator(".modal").innerText();
  ok("支付成功回执出现", /模拟支付成功/.test(okText), okText.split("\n")[0]);
  ok("成功回执提到资金托管（BR14/BR15）", /托管/.test(okText));
  await shot(p, "m-08-pay-ok");
  await p.click('[data-go="close"]');
  await p.waitForTimeout(900);
  ok("支付后进入订单详情", (await p.evaluate(() => location.hash)).indexOf("#/order/") === 0,
    await p.evaluate(() => location.hash));
  const ordText = await p.locator(".page").innerText();
  ok("订单详情显示「待面交」且联系方式已可见", /待面交/.test(ordText) && /联系方式/.test(ordText));
  await shot(p, "m-09-order-detail");

  /* ---------------- 5. 模拟支付失败（Q09） ---------------- */
  console.log("\n[5] 模拟支付失败：402 ＋ 请求号 ＋ 可重试");
  await p.goto(BASE + "/#/goods/G05");
  await p.waitForSelector(".d-title", { timeout: 8000 });
  await p.click('[data-act="buy"]');
  await p.waitForSelector('[data-go="create"]', { timeout: 8000 });
  await p.click('[data-go="create"]');
  await p.waitForSelector('[data-go="pay-fail"]', { timeout: 8000 });
  await p.click('[data-go="pay-fail"]');
  await p.waitForSelector(".err-detail", { timeout: 10000 });
  const failText = await p.locator(".modal").innerText();
  ok("失败回执里带 402 与请求号", /402/.test(failText) && /请求号/.test(failText), failText.split("\n")[0]);
  ok("失败回执说明了原因（不是「操作失败」）", /原因|通道返回失败|余额|付/.test(failText));
  ok("失败后可以重试（重新选择支付方式）", (await p.locator('[data-go="retry"]').count()) > 0);
  await shot(p, "m-10-pay-fail");
  await p.click('[data-go="retry"]');
  await p.waitForSelector('[data-pay="wechat"]', { timeout: 8000 });
  await p.click('[data-pay="wechat"]');
  await p.waitForSelector('[data-go="pay"]:not([disabled])', { timeout: 8000 });
  await p.click('[data-go="pay"]');
  await p.waitForSelector('.pay-result .big:has-text("✅")', { timeout: 15000 });
  await p.waitForTimeout(300);
  ok("换通道重试后成功", /成功/.test(await p.locator(".modal").innerText()));
  await p.click('[data-go="close"]');
  await p.waitForTimeout(700);

  /* ---------------- 6. 发布（含校验失败点名） ---------------- */
  console.log("\n[6] 发布与校验失败点名");
  await p.goto(BASE + "/#/publish");
  await p.waitForSelector("#f-title", { timeout: 8000 });
  await p.fill("#f-title", "短");
  await p.click('[data-act="pub-submit"]');
  await p.waitForTimeout(500);
  const titleErr = await p.locator('[data-f="title"] .emsg').innerText();
  ok("标题过短 → 红字点名到字段并保留输入",
    /4—40/.test(titleErr) && (await p.inputValue("#f-title")) === "短", titleErr);
  ok("红边之外还有红字（不只靠颜色）", titleErr.length > 0);
  await shot(p, "m-11-publish-err");

  const NEW_TITLE = "冒烟测试：宿舍小书桌";
  await p.fill("#f-title", NEW_TITLE);
  await p.fill("#f-price", "0");
  await p.fill("#f-desc", "端到端冒烟脚本发的商品，0 元赠送。");
  /* 真图上传：往隐藏的 file input 里塞夹具图，等槽位出现预览 <img> 再提交 */
  await p.setInputFiles("#pub-file", path.resolve(__dirname, "fixture-item.png"));
  await p.waitForSelector('.pslot.has-img img', { timeout: 10000 });
  ok("发布页图片上传成功（槽位出现预览）", (await p.locator(".pslot.has-img img").count()) === 1);
  await shot(p, "m-12-publish-ok");
  await p.click('[data-act="pub-submit"]');
  await p.waitForTimeout(2000);
  const afterPub = await p.evaluate(() => location.hash);
  ok("发布成功并跳到新商品详情", afterPub.indexOf("#/goods/") === 0, afterPub);
  const pubText = await p.locator(".page").innerText();
  ok("新商品是 0 元且显示成 ¥0", /¥\s?0/.test(pubText.replace(/\s/g, "")) || pubText.includes("¥0"));
  const galImg = await p.locator(".gallery .imgbox.real img").count();
  ok("详情图集用的是刚上传的实拍图（不再是两个占位块）", galImg === 1, galImg + " 张真图");
  await shot(p, "m-12b-detail-realimg");

  /* 首页 F1 卡片：真图 + 热度行 + 卖家行 + hover 快捷条（DOM 层面验） */
  await p.goto(BASE + "/#/home");
  await p.waitForTimeout(1400);
  const realCover = await p.locator('.gcard .imgbox.real img').count();
  ok("首页卡片有实拍图的用真图", realCover >= 1, realCover + " 张");
  const heatN = await p.locator(".gcard .heat").count();
  ok("商品卡带热度行（浏览/想要）", heatN >= 5, heatN + " 张卡");
  const sellerN = await p.locator(".gcard .seller-line .avatar svg").count();
  ok("商品卡卖家行有生成式头像", sellerN >= 5, sellerN + " 个");
  ok("0 元赠送的卡有「0 元送」角标", (await p.locator(".cover-bdg.free").count()) >= 1);
  await shot(p, "m-01b-home-f1");
  /* 顶栏搜索框 ≥720px 才显示，断言挪到第 [10] 节桌面端做 */

  /* ---------------- 7. 消息（P10）与私聊（P11） ---------------- */
  console.log("\n[7] 消息页与私聊");
  await p.goto(BASE + "/#/messages");
  await p.waitForTimeout(1600);
  const convN = await p.locator(".conv").count();
  ok("消息页列出会话", convN >= 3, convN + " 条");
  ok("每条会话都给了头像（生成式 SVG，不是文字圆点）",
    (await p.locator(".conv .avatar svg").count()) === convN);
  /* 页签高亮必须精确匹配："#/messages" 以 "#/me" 开头，用 indexOf 会让「我的」一起亮 */
  const onTabs = await p.evaluate(() =>
    [...document.querySelectorAll(".tabbar .tab.on")].map(e => e.textContent.trim()));
  ok("消息页只有「消息」一个页签高亮", onTabs.length === 1 && /消息/.test(onTabs[0]), onTabs.join("/"));
  await shot(p, "m-13-messages");

  await p.locator(".conv").first().click();
  await p.waitForTimeout(1700);
  const chatHash = await p.evaluate(() => location.hash);
  ok("点会话进聊天页，且 hash 带上会话 id", /^#\/chat\/V\d+/.test(chatHash), chatHash);
  ok("聊天页顶栏有对方头像", (await p.locator(".chat-top .avatar svg").count()) === 1);
  ok("聊天页顶栏有对方昵称", /周奕/.test(await p.locator(".chat-top").innerText()));
  {
    // v1.0 起桌面是双栏（左侧会话常驻，IM 惯例），手机上必须收起；断言按视口判定
    const sideVisible = await p.locator(".chat-side").isVisible().catch(() => false);
    const wide = await p.evaluate(() => window.innerWidth >= 720);
    ok("会话列表只在桌面常驻、手机收起", sideVisible === wide, sideVisible + " / wide=" + wide);
  }
  ok("商品上下文条在场（知道在聊哪件）", (await p.locator(".chat-ctx").count()) === 1);
  ok("对方消息带头像", (await p.locator(".mrow:not(.me) .avatar svg").count()) > 0);
  ok("我方消息不重复自己的头像（抖音式）", (await p.locator(".mrow.me .avatar").count()) === 0);
  ok("消息按时间分组", (await p.locator(".chat-time").count()) >= 1);
  const chatText = await p.locator("#chat-body").innerText();
  ok("能看到议价卡片（3 轮上限）", /议价/.test(chatText) && /第 \d 轮/.test(chatText));
  ok("常驻风险提示在场（BR04）", /BR04/.test(await p.locator(".chat-foot").innerText()));
  await shot(p, "m-14-chat");

  await p.fill("#chat-in", "端到端冒烟：你好，还在吗？");
  await p.click("[data-chat-send]");
  await p.waitForTimeout(1700);
  ok("发出的消息出现在对话里", (await p.locator("#chat-body").innerText()).includes("端到端冒烟"), "已发送");

  await p.click('[data-act="chat-emoji"]');
  await p.waitForTimeout(300);
  ok("表情行可展开", await p.locator("#emoji-row").isVisible());
  await p.click('[data-act="chat-emoji"]');
  await p.waitForTimeout(200);

  await p.click('[data-act="open-bargain"]');
  await p.waitForSelector("#bg-price", { timeout: 8000 });
  await shot(p, "m-15-bargain");
  await p.fill("#bg-price", "999999");
  await p.click("[data-bg-go]");
  await p.waitForTimeout(1200);
  const bgErr = await p.locator(".modal").innerText();
  ok("出价高于挂牌价被后端拒绝并说明原因", /挂牌价|不能高于/.test(bgErr), bgErr.split("\n").slice(-2)[0]);
  await p.click("[data-bg-x]");
  await p.waitForTimeout(400);

  /* ---------------- 8. 个人中心 ＋ 四个独立子页 ---------------- */
  console.log("\n[8] 个人中心");
  await p.goto(BASE + "/#/me");
  await p.waitForTimeout(1800);
  const meText = await p.locator(".page").innerText();
  ok("个人中心显示信誉分与认证态", /信誉/.test(meText) && /认证/.test(meText));
  /* 2026-11-17：四个页签拆成四条独立路由，总览只做总览 */
  ok("总览有四张入口卡", (await p.locator(".hub-card").count()) === 4);
  ok("总览不再内嵌列表（没有 #me-body）", (await p.locator("#me-body").count()) === 0);
  await shot(p, "m-16-me");

  await p.locator('.hub-card[data-nav="#/me/orders"]').click();
  await p.waitForTimeout(1500);
  ok("点入口进「我的订单」子页", (await p.evaluate(() => location.hash)) === "#/me/orders");
  ok("子页有自己的一条返回（落到个人中心）",
    (await p.locator(".crumb-bar .cb-back").count()) === 1 &&
    (await p.locator(".crumb-bar").innerText()).includes("个人中心"));
  const ordList = await p.locator("#me-body").innerText();
  ok("我的订单列出多状态（待付款/待面交/已完成/已取消至少两类）",
    ["待付款", "待面交", "待收货", "已完成", "已取消"].filter(s => ordList.includes(s)).length >= 2,
    ["待付款", "待面交", "待收货", "已完成", "已取消"].filter(s => ordList.includes(s)).join(","));
  ok("订单金额旁标了「模拟」", /模拟/.test(ordList));
  await shot(p, "m-17-me-orders");

  await p.goto(BASE + "/#/me/favs");
  await p.waitForTimeout(1400);
  ok("收藏子页是卡片墙", (await p.locator(".fav-card").count()) > 0);
  const favList = await p.locator("#me-body").innerText();
  ok("收藏里保留失效项（不悄悄消失）", /已失效/.test(favList), favList.split("\n").slice(0, 3).join(" / "));
  await shot(p, "m-18-me-favs");

  await p.goto(BASE + "/#/me/credit");
  await p.waitForTimeout(1400);
  const cr = await p.locator("#me-body").innerText();
  ok("信誉流水收在一张卡里（不是每条一个盒子）", (await p.locator(".led-card").count()) === 2);
  ok("信誉明细有流水", /初始信誉分|完成交易/.test(cr));
  await shot(p, "m-19-me-credit");

  await p.goto(BASE + "/#/me/publish");
  await p.waitForTimeout(1400);
  ok("我的发布里有刚发的商品", (await p.locator("#me-body").innerText()).includes(NEW_TITLE));
  ok("我的发布卡是三段式（图 ＋ 正文 ＋ 操作行）", (await p.locator(".myg-card .mg-acts").count()) > 0);
  await shot(p, "m-20-me-publish");

  /* ---------------- 9. 分类与求购广场 ---------------- */
  /* ---------------- 8.5 2026-11-15 补的功能（P9 编辑、订单筛选、通知、举报） ---------------- */
  console.log("\n[8.5] 编辑、订单筛选、通知、举报");
  {
    await p.goto(BASE + "/#/me/publish");
    await p.waitForTimeout(1400);
    ok("我的发布有卖家操作行（编辑/上下架/删除）", (await p.locator(".mg-acts").count()) > 0);

    const editId = await p.locator("[data-edit-goods]").first().getAttribute("data-edit-goods");
    await p.locator("[data-edit-goods]").first().click();
    await p.waitForTimeout(1600);
    ok("点编辑进入 #/edit/{id}", (await p.evaluate(() => location.hash)) === "#/edit/" + editId,
      await p.evaluate(() => location.hash));
    ok("编辑页标题已预填", (await p.inputValue("#f-title")).length > 3, await p.inputValue("#f-title"));
    ok("编辑页分类只读（不可改分类）", (await p.locator(".ro-box").count()) === 1);
    ok("编辑页按钮文案是「保存修改」", /保存修改/.test(await p.locator('[data-act="pub-submit"]').innerText()));

    await p.goto(BASE + "/#/me/orders");
    await p.waitForTimeout(1400);
    ok("订单有「全部/我买到的/我卖出的」", (await p.locator("[data-order-role]").count()) === 3);
    ok("订单有五档状态筛选＋全部", (await p.locator("[data-order-status]").count()) === 6);

    await p.goto(BASE + "/#/notices");
    await p.waitForTimeout(1200);
    ok("系统通知有历史记录", (await p.locator(".notice-row").count()) > 0,
      await p.locator(".notice-row").count());

    await p.goto(BASE + "/#/goods/G01");
    await p.waitForTimeout(1200);
    await p.click('[data-report="goods"]');
    await p.waitForTimeout(400);
    ok("商品详情能打开举报弹层", (await p.locator("#rp-detail").count()) === 1);
    const reportReason = p.locator('input[name="rp"][value="other"]');
    await reportReason.check();
    ok("能点选举报原因，选中状态唯一", await reportReason.isChecked() &&
      await p.locator('input[name="rp"]:checked').count() === 1);
    await p.click('[data-act="close-modal"]');
    await p.waitForTimeout(300);
  }

  console.log("\n[9] 分类与求购广场");
  await p.goto(BASE + "/#/cate");
  await p.waitForTimeout(1600);
  const cateText = await p.locator(".page").innerText();
  ok("分类页列出三个方向", /教材/.test(cateText) && /宿舍大件/.test(cateText) && /同校数码/.test(cateText));
  ok("分类页给出求购入口（不再是列表混排）", (await p.locator('[data-nav="#/wants"]').count()) > 0);
  await shot(p, "m-21-cate");

  /* 2026-11-16：求购的入口从「首页入口条 ＋ 首页第 4 张卡」收成底栏第二格（桌面收成顶部页签） */
  const wantTab = (await p.locator(".tabbar .tab").nth(1).innerText()).trim();
  ok("手机底栏第二格是求购广场", /求购/.test(wantTab), wantTab);
  ok("首页不再有求购入口条", (await p.locator(".want-entry").count()) === 0);
  await p.click(".tabbar .tab:nth-child(2)");
  await p.waitForTimeout(1200);
  await p.waitForTimeout(1500);
  ok("求购广场是独立页", (await p.evaluate(() => location.hash)) === "#/wants");
  ok("求购有明显条目", (await p.locator(".want-card").count()) > 0,
    await p.locator(".want-card").count());
  ok("求购页保留导航页签行", (await p.locator(".vnav-tabs a").count()) >= 4,
    await p.locator(".vnav-tabs a").count());
  ok("求购卡有「我有货，聊聊」", (await p.locator("[data-want-chat]").count()) > 0);
  /* 2026-11-16 重构：需求墙。一级页签不再挂面包屑，卡片要能读出价位/状态/响应数 */
  ok("求购页没有面包屑（它是一级页签，不跟顶栏抢）", (await p.locator(".crumb-bar").count()) === 0);
  const wc0 = (await p.locator(".want-card").first().innerText()).replace(/\s+/g, " ");
  ok("需求卡读得出价位 / 状态 / 响应数",
    /¥|价位待定/.test(wc0) && /人响应/.test(wc0) && /进行中|已关闭/.test(wc0), wc0.slice(0, 48));
  ok("墙尾有一张「贴一条需求」的空位卡", (await p.locator(".wp-add").count()) === 1);
  await shot(p, "m-21b-wants");

  /* ---------------- 10. 桌面端 ---------------- */
  console.log("\n[10] 桌面端布局");
  const { ctx: c2, page: p2 } = await fresh(1280, 800);
  await p2.goto(BASE + "/#/login");
  await p2.waitForTimeout(600);
  await p2.click('[data-login-mode="password"]');
  await p2.waitForTimeout(300);
  await p2.fill("#lg-phone", PHONE);
  await p2.fill("#lg-pwd", PASSWORD);
  await p2.check("#lg-agree");
  await p2.click('#submit-btn');
  await p2.waitForTimeout(1600);
  await p2.goto(BASE + "/#/home");
  await p2.waitForSelector(".gcard", { timeout: 8000 });
  ok("桌面端出现 v1 顶部导航（logo＋居中搜索＋发布按钮）", (await p2.locator(".vnav").isVisible()) && (await p2.locator(".vnav .btn-pub").isVisible()));
  const navTxt = await p2.locator(".vnav-tabs").innerText();
  ok("桌面页签行有求购广场（桌面没有底栏，入口在这里）", /求购/.test(navTxt), navTxt.replace(/\s+/g, " ").trim());
  ok("桌面首页不再有求购频道卡", (await p2.locator(".vcat-want").count()) === 0);
  ok("桌面端不显示底部 Tab 栏", !(await p2.locator(".tabbar").isVisible()));
  ok("桌面首页顶栏有搜索框（输入即筛，走后端 q 参数）", (await p2.locator("#home-q").isVisible()));
  await p2.fill("#home-q", "iPad");
  await p2.waitForTimeout(1400);
  const searchN = await p2.locator(".gcard").count();
  ok("搜索输入即筛（iPad 只剩 1 张卡）",
    searchN === 1 && /iPad/.test(await p2.locator(".gcard .t").first().innerText()), searchN + " 张卡");
  await p2.fill("#home-q", "");
  await p2.waitForTimeout(1400);
  await shot(p2, "d-21-home");
  await p2.click('.gcard:has-text("iPad 第 9 代")');
  await p2.waitForSelector(".d-title", { timeout: 8000 });
  await shot(p2, "d-22-detail");
  ok("桌面端商品详情是左右两栏", (await p2.locator(".detail-cols").count()) === 1);
  await p2.goto(BASE + "/#/me");
  await p2.waitForTimeout(1500);
  await shot(p2, "d-23-me");

  /* ---------------- 10.5 导航与返回（2026-11-15 修） ---------------- */
  console.log("\n[10.5] 导航与返回");
  {
    // 手机：每页只能有一条返回，面包屑是桌面件
    await p.goto(BASE + "/#/goods/G01");
    await p.waitForTimeout(1400);
    const mBack = await p.evaluate(() => {
      const vis = e => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== "none" && r.width > 0; };
      const backs = [...document.querySelectorAll(".tb-btn[data-nav], .cb-back")].filter(e => /返回/.test(e.textContent) && vis(e));
      const cb = document.querySelector(".crumb-bar");
      return { n: backs.length, crumb: cb ? vis(cb) : false };
    });
    ok("手机详情页只有一条「返回」", mBack.n === 1, "n=" + mBack.n);
    ok("手机端面包屑已隐藏（不再双返回）", mBack.crumb === false, mBack.crumb);
    await shot(p, "m-24-detail-nav");

    // 桌面：直达链接点返回回父页面，不再退到 about:blank
    await p2.goto(BASE + "/#/settings");
    await p2.waitForTimeout(1300);
    await p2.locator(".cb-back").first().click();
    await p2.waitForTimeout(1100);
    ok("直达设置页点返回 → 个人中心（不出站）",
      (await p2.evaluate(() => location.hash)) === "#/me" && (await p2.evaluate(() => location.href)).indexOf("127.0.0.1") > 0,
      await p2.evaluate(() => location.hash));

    // 已登录访问登录页自动跳走
    await p2.goto(BASE + "/#/login");
    await p2.waitForTimeout(1300);
    ok("已登录访问 #/login 自动跳走", (await p2.evaluate(() => location.hash)) !== "#/login",
      await p2.evaluate(() => location.hash));

    // 卡片上的收藏心形不能被整卡跳转吞掉
    await p2.goto(BASE + "/#/home");
    await p2.waitForSelector(".gcard", { timeout: 8000 });
    await p2.waitForTimeout(900);
    const homeHash = await p2.evaluate(() => location.hash);
    await p2.locator(".gcard").first().hover();
    await p2.waitForTimeout(250);
    await p2.locator(".gcard .glove").first().click();
    await p2.waitForTimeout(1000);
    ok("首页点心形收藏不跳详情", (await p2.evaluate(() => location.hash)) === homeHash,
      homeHash + " -> " + (await p2.evaluate(() => location.hash)));
    await p2.locator(".gcard .glove").first().click();   // 再点一次恢复收藏状态，别影响后续断言
    await p2.waitForTimeout(600);

    // 桌面所有站点页都有页签行（顶部高度统一）
    await p2.goto(BASE + "/#/messages");
    await p2.waitForTimeout(1200);
    ok("桌面非首页也有页签行（导航高度统一）", (await p2.locator(".vnav-tabs a").count()) >= 4,
      await p2.locator(".vnav-tabs a").count());
  }

  /* ---------------- 11. 退出登录 ---------------- */
  console.log("\n[11] 退出登录");
  await p2.click('[data-act="user-menu"]');
  await p2.waitForTimeout(400);
  await p2.click('#user-pop [data-act="logout"]');
  await p2.waitForTimeout(1200);
  ok("退出后回到登录页", (await p2.evaluate(() => location.hash)) === "#/login",
    await p2.evaluate(() => location.hash));

  // 不等待浏览器关闭：某些环境下 close 会挂住，导致汇总与退出码迟迟不返回
  c1.close().catch(() => {}); c2.close().catch(() => {}); browser.close().catch(() => {});

  /* ---------------- 汇总 ---------------- */
  const failed = results.filter(r => !r.pass);
  console.log("\n=========================================");
  console.log("通过 " + (results.length - failed.length) + " 项，失败 " + failed.length + " 项");
  if (failed.length) failed.forEach(f => console.log("  - " + f.name + "  -> " + f.detail));
  console.log("脚本异常（pageerror / console 脚本错误）" + jsErrors + " 条");
  consoleErrors.slice(0, 20).forEach(e => console.log("  ! " + e));
  console.log("非 2xx 响应 " + httpStatus.length + " 次（401/402/400/409 属于协议里故意的失败，已逐项断言）");
  console.log("截图目录：" + OUT);
  console.log("=========================================");
  process.exit(failed.length || jsErrors ? 1 : 0);
})().catch(e => {
  console.error("E2E 崩了：", e);
  process.exit(2);
});
