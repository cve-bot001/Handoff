/* ============================================================
 * _check_lifecycle_e2e.js —— 交易与审核闭环 · 界面端到端验证
 *   平台审核（发布→待审核→管理员通过→上架） / 下单占用（公共地点+时间下拉） /
 *   确定面交（P13 规则提示 + 提醒对方） / 完成售出（商品 soldOut 不可再买）
 *
 * 前置：先复位数据库（tools/verify_all.py 的 reset_db），服务在 8081。
 * 用法：
 *   可用 BROWSER_CHANNEL=chrome 选择 Chrome，默认使用 Edge。
 *   node tools/_check_lifecycle_e2e.js http://127.0.0.1:8081
 * ============================================================ */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

const BASE = (process.argv[2] || "http://127.0.0.1:8081").replace(/\/$/, "");
const OUT = process.env.SCREENSHOT_DIR || path.resolve(__dirname, "..", "artifacts/screenshots");
const results = [];
let jsErrors = [];

function ok(name, cond, detail) {
  results.push({ name, pass: !!cond });
  console.log((cond ? "  [PASS] " : "  [FAIL] ") + name + (detail === undefined ? "" : "  -> " + detail));
}

async function login(page, phone) {
  await page.goto(BASE + "/#/login");
  await page.waitForTimeout(500);
  const mode = page.locator('[data-login-mode="password"]');
  if (await mode.count()) await mode.click();
  await page.fill("#lg-phone", phone);
  await page.fill("#lg-pwd", "123456");
  await page.check("#lg-agree");
  await page.click("#submit-btn");
  await page.waitForFunction(() => location.hash !== "#/login", { timeout: 8000 });
  await page.waitForTimeout(700);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  async function fresh(w = 1440, h = 920) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on("pageerror", e => jsErrors.push("PAGEERROR " + e.message));
    page.on("console", m => {
      if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) jsErrors.push(m.text());
    });
    return { ctx, page };
  }
  const shot = (p, name) => p.screenshot({ path: path.join(OUT, name + ".png"), fullPage: false });

  /* ---------- 1. 平台审核闭环：发布命中风控 → 待审核（公开不可见）→ 管理员通过 → 上架 ---------- */
  console.log("\n[1] 平台审核闭环（发布 → 待审核 → 通过 → 上架）");
  const { ctx: c1, page: p1 } = await fresh();
  await login(p1, "13812340000");
  await p1.goto(BASE + "/#/publish");
  await p1.waitForSelector("#f-title", { timeout: 8000 });
  await p1.fill("#f-title", "高数论文代写包过");
  await p1.fill("#f-price", "30");
  await p1.fill("#f-desc", "专业代写，保证包过，先付定金");
  await p1.setInputFiles("#pub-file", path.resolve(__dirname, "fixture-item.png"));
  await p1.waitForSelector('.pslot.has-img img', { timeout: 10000 });
  await p1.waitForTimeout(300);
  await p1.click('[data-act="pub-submit"]');
  await p1.waitForFunction(() => location.hash.indexOf("#/goods/") === 0, { timeout: 10000 });
  await p1.waitForSelector(".d-title", { timeout: 8000 });
  await p1.waitForTimeout(500);
  const gid = (await p1.evaluate(() => location.hash)).replace("#/goods/", "");
  const detTxt = await p1.locator(".page").innerText();
  ok("命中风控发布后跳到详情并显示「待审核」+ 原因",
    /待审核/.test(detTxt) && /违规关键词/.test(detTxt) && /通过后才会公开展示/.test(detTxt),
    detTxt.split("\n").slice(0, 4).join(" | "));
  await shot(p1, "life-01-pending-detail");

  await p1.goto(BASE + "/#/me/publish");
  await p1.waitForSelector(".myg-card", { timeout: 8000 });
  await p1.waitForTimeout(600);
  const myCard = await p1.locator(".myg-card", { hasText: "代写" }).first().innerText();
  ok("「我的发布」卡片标「审核中」并写明风控原因",
    /审核中/.test(myCard) && /违规关键词/.test(myCard), myCard.split("\n").slice(0, 3).join(" | "));
  await shot(p1, "life-02-my-publish-reviewing");

  // 管理员通过
  const { ctx: cAdm, page: pAdm } = await fresh();
  await login(pAdm, "13000000000");
  await pAdm.goto(BASE + "/#/admin");
  await pAdm.waitForSelector("#adm-goods .adm-row", { timeout: 8000 });
  await pAdm.waitForTimeout(500);
  const row = pAdm.locator("#adm-goods .adm-row", { hasText: "高数论文代写包过" }).first();
  ok("管理端待办台出现这条待审核商品", (await row.count()) === 1);
  await row.locator('[data-approve="1"]').click();
  await pAdm.waitForFunction(() => !Array.from(document.querySelectorAll("#adm-goods .adm-row"))
    .some(r => /高数论文代写包过/.test(r.innerText)), null, { timeout: 10000 });
  ok("管理员点「通过」后该行从待办台移除",
    (await pAdm.locator("#adm-goods .adm-row", { hasText: "高数论文代写包过" }).count()) === 0);
  await shot(pAdm, "life-03-admin-approved");

  // 卖家回详情：已上架
  await p1.goto(BASE + "/#/goods/" + gid);
  await p1.waitForSelector(".d-title", { timeout: 8000 });
  await p1.waitForFunction(() => /在售/.test((document.querySelector(".page") || {}).innerText || ""), null, { timeout: 8000 });
  const detTxt2 = await p1.locator(".page").innerText();
  ok("审核通过后详情变为在售（可公开查看，无待审核横幅）",
    /在售/.test(detTxt2) && !/通过后才会公开展示/.test(detTxt2), detTxt2.split("\n").slice(0, 3).join(" | "));
  await shot(p1, "life-04-approved-onsale");

  /* ---------- 2. 下单占用 + 确定面交：公共地点下拉 / 时间必填 ---------- */
  console.log("\n[2] 下单占用 + 确定面交（地点下拉 + 时间）");
  await p1.goto(BASE + "/#/goods/G01");
  await p1.waitForSelector(".d-title", { timeout: 8000 });
  await p1.click('[data-act="buy"]');
  await p1.waitForSelector("#pay-meet-place", { timeout: 8000 });
  ok("收银台先让确认面交信息：地点是下拉选择（BR04）",
    (await p1.locator("#pay-meet-place option").count()) >= 5);
  ok("收银台要求选择约定面交时间（datetime-local，BR10 起算点）",
    (await p1.locator("#pay-meet-time").count()) === 1);
  const meetTxt = await p1.locator(".modal").innerText();
  ok("面交表单写明「仅限校内公共地点」与「24 小时自动取消」",
    /校内公共地点/.test(meetTxt) && /24 小时/.test(meetTxt), meetTxt.split("\n").slice(0, 3).join(" | "));
  await p1.selectOption("#pay-meet-place", "三食堂门口");
  const meetAt = await p1.evaluate(() => {
    const d = new Date(Date.now() + 3 * 3600 * 1000);
    const p = n => (n < 10 ? "0" : "") + n;
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  });
  await p1.fill("#pay-meet-time", meetAt);
  await shot(p1, "life-05-meet-select");

  await p1.click('[data-go="create"]');
  await p1.waitForSelector('[data-pay="campus"]', { timeout: 8000 });
  await p1.waitForTimeout(300);
  const sumTxt = await p1.locator(".modal").innerText();
  ok("订单摘要里显示所选公共地点与约定时间",
    /三食堂门口/.test(sumTxt) && /\d{4}-\d{2}-\d{2}/.test(sumTxt), sumTxt.split("\n").slice(0, 3).join(" | "));
  await p1.click('[data-pay="campus"]');
  await p1.waitForSelector('[data-go="pay"]:not([disabled])', { timeout: 5000 });
  await p1.click('[data-go="pay"]');
  await p1.waitForSelector('.pay-result .big:has-text("✅")', { timeout: 15000 });
  await p1.click('[data-go="close"]');
  await p1.waitForSelector(".page", { timeout: 8000 });
  await p1.waitForTimeout(800);
  const orderHash = await p1.evaluate(() => location.hash);
  const oid = orderHash.replace("#/order/", "");
  const oTxt = await p1.locator(".page").innerText();
  ok("P13 显示面交地点 + 时间，并写明 BR10 自动取消规则",
    /三食堂门口/.test(oTxt) && /24 小时双方均未确认/.test(oTxt) && /自动取消/.test(oTxt));
  ok("待面交订单有「确认收货」与「取消订单」按钮",
    (await p1.locator('[data-what="确认收货"]').count()) === 1 &&
    (await p1.locator('[data-what="取消订单"]').count()) === 1);
  await shot(p1, "life-06-order-pending-meet");

  /* ---------- 3. 单方确认 → 待收货 → 提醒对方 → 双方确认完成 ---------- */
  console.log("\n[3] 确定面交：单方确认 → 提醒对方 → 双方确认完成");
  await p1.click('[data-what="确认收货"]');
  await p1.waitForSelector("[data-confirm-ok]", { timeout: 5000 });
  ok("确认收货前弹二次确认层（写明放款后果）",
    /确认已经收到商品/.test(await p1.locator(".modal").innerText()) &&
    /单方确认不会立刻完成/.test(await p1.locator(".modal").innerText()));
  await p1.click("[data-confirm-ok]");
  await p1.waitForFunction(() => {
    const t = (document.querySelector(".page") || {}).innerText || "";
    return /待收货/.test(t) && /还没确认/.test(t) && /提醒对方/.test(t);
  }, null, { timeout: 12000 });
  await p1.waitForTimeout(300);
  const prTxt = await p1.locator(".page").innerText();
  ok("买家单方确认后进入待收货，并点名卖家还没确认",
    /待收货/.test(prTxt) && /还没确认/.test(prTxt), prTxt.split("\n").slice(0, 3).join(" | "));
  ok("订单详情显示「你是买家」角色徽标", /你是买家/.test(await p1.locator(".ord-role-badge").innerText()));
  const okChips = await p1.locator(".ord-ok-chip").allInnerTexts();
  ok("双方确认状态并排显示（买家已确认 / 卖家未确认）",
    okChips.some(t => /买家已确认/.test(t)) && okChips.some(t => /卖家未确认/.test(t)), okChips.join(" / "));
  ok("待收货显示自动完成时限提示", /自动完成并模拟放款/.test(prTxt));
  ok("待收货（已确认方）出现「提醒对方」按钮",
    (await p1.locator('[data-what="提醒对方"]').count()) === 1);
  await p1.click('[data-what="提醒对方"]');
  await p1.waitForTimeout(700);
  ok("点「提醒对方」给出反馈提示", /已提醒对方确认/.test(await p1.locator("#toast").innerText()),
    await p1.locator("#toast").innerText());
  await shot(p1, "life-07-pending-receive-remind");

  // 卖家确认交付 → 完成 + 商品已售出
  const { ctx: c2, page: p2 } = await fresh();
  await login(p2, "13912342210");
  await p2.goto(BASE + "/#/order/" + oid);
  await p2.waitForSelector(".page", { timeout: 8000 });
  await p2.waitForTimeout(800);
  ok("卖家在待收货订单里看到「确认已交付」",
    (await p2.locator('[data-what="确认已交付"]').count()) === 1);
  ok("卖家视角订单详情显示「你是卖家」", /你是卖家/.test(await p2.locator(".ord-role-badge").innerText()));
  await p2.click('[data-what="确认已交付"]');
  await p2.waitForSelector("[data-confirm-ok]", { timeout: 5000 });
  ok("确认已交付前弹二次确认层", /确认已经把商品交给买家/.test(await p2.locator(".modal").innerText()));
  await p2.click("[data-confirm-ok]");
  await p2.waitForTimeout(1400);
  const doneTxt = await p2.locator(".page").innerText();
  ok("双方确认后订单已完成并显示模拟放款", /已完成/.test(doneTxt) && /模拟放款/.test(doneTxt));
  await shot(p2, "life-08-order-done");

  await p2.goto(BASE + "/#/goods/G01");
  await p2.waitForSelector(".d-title", { timeout: 8000 });
  await p2.waitForTimeout(500);
  const soldTxt = await p2.locator(".page").innerText();
  ok("订单完成后商品详情显示「已售出」，没有立即购买入口",
    /已售出/.test(soldTxt) && (await p2.locator('[data-act="buy"]').count()) === 0,
    soldTxt.split("\n").slice(0, 4).join(" | "));
  await shot(p2, "life-09-goods-soldout");

  await p2.goto(BASE + "/#/me/publish");
  await p2.waitForSelector(".myg-card", { timeout: 8000 });
  await p2.waitForTimeout(600);
  const chips = await p2.locator(".wfilter .chip").allInnerTexts();
  ok("「我的发布」有「已售出」分组", chips.some(t => t.indexOf("已售出") >= 0), chips.join("/"));
  const soldCard = await p2.locator(".myg-card", { hasText: "同济高数" }).first().innerText();
  ok("已售出卡片标「已售出」且写明不可重新上架",
    /已售出/.test(soldCard) && /不可重新上架/.test(soldCard), soldCard.split("\n").slice(0, 3).join(" | "));
  ok("已售出卡片没有「重新上架」按钮",
    (await p2.locator('.myg-card', { hasText: "同济高数" }).locator('[data-to="onSale"]').count()) === 0);
  await shot(p2, "life-10-my-publish-sold");

  /* ---------- 4. 移动端：面交信息表单截图 ---------- */
  console.log("\n[4] 移动端面交信息表单（390×844）");
  const { ctx: cm, page: pm } = await fresh(390, 844);
  await login(pm, "13812340000");
  await pm.goto(BASE + "/#/goods/G15");
  await pm.waitForSelector(".d-title", { timeout: 8000 });
  await pm.click('[data-act="buy"]');
  await pm.waitForSelector("#pay-meet-place", { timeout: 8000 });
  await pm.waitForTimeout(300);
  ok("移动端面交表单有地点下拉与时间输入",
    (await pm.locator("#pay-meet-place").count()) === 1 && (await pm.locator("#pay-meet-time").count()) === 1);
  await shot(pm, "life-11-mobile-meet");
  await pm.click('[data-x="close"]');

  ok("全程无前端 JS 报错", jsErrors.length === 0, jsErrors.slice(0, 3).join(" ; "));

  const pass = results.filter(r => r.pass).length;
  const fail = results.length - pass;
  console.log("\n=========================================");
  console.log("通过 " + pass + " 项，失败 " + fail + " 项");
  console.log("=========================================");

  [c1, c2, cAdm, cm].forEach(c => c.close().catch(() => {}));   // 不 await：部分环境 close 会挂住
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("FATAL", e);
  process.exit(1);
});
