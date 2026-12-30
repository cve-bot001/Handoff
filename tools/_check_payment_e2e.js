/* ============================================================
 * _check_payment_e2e.js —— 模拟支付 · 界面端到端验证（P19 / P13 / P12）
 *
 * 前置：先复位数据库（tools/verify_all.py 的 reset_db），服务在 8081。
 * 用法：
 *   可用 BROWSER_CHANNEL=chrome 选择 Chrome，默认使用 Edge。
 *   node tools/_check_payment_e2e.js http://127.0.0.1:8081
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
  await page.waitForTimeout(800);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 920 } });
  const p = await ctx.newPage();
  p.on("pageerror", e => jsErrors.push("PAGEERROR " + e.message));
  p.on("console", m => {
    if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) jsErrors.push(m.text());
  });
  const shot = (name) => p.screenshot({ path: path.join(OUT, name + ".png"), fullPage: false });

  await login(p, "13812340000");

  /* ---------- 1. P19 收银台：摘要 / 初始置灰 / 选通道 / 支付成功 ---------- */
  console.log("\n[1] P19 收银台：订单摘要 + 初始未选置灰 + 支付中 + 成功回执");
  await p.goto(BASE + "/#/goods/G01");
  await p.waitForSelector(".d-title", { timeout: 8000 });
  await p.click('[data-act="buy"]');
  await p.waitForSelector("#pay-meet-place", { timeout: 8000 });
  await p.selectOption("#pay-meet-place", "图书馆一楼大厅");
  await p.click('[data-go="create"]');
  await p.waitForSelector('[data-pay="campus"]', { timeout: 8000 });
  await p.waitForTimeout(300);

  const modal1 = await p.locator(".modal").innerText();
  ok("收银台显示订单摘要（商品标题 + 订单号 + 面交信息）",
    /同济高数/.test(modal1) && /订单号 O/.test(modal1) && /面交/.test(modal1), modal1.split("\n").slice(0, 3).join(" | "));
  ok("金额与通道均标注「模拟」（BR14）",
    /模拟/.test(modal1) && /校园卡（模拟）/.test(modal1) && /微信（模拟）/.test(modal1) && /支付宝（模拟）/.test(modal1));
  ok("宣传说明：托管说明 + 不接真实支付通道",
    /不接入任何真实支付通道/.test(modal1) && /托管/.test(modal1));
  ok("初始未选支付方式 →「确认支付」不可点（P19 状态表）",
    await p.locator('[data-go="pay"]').isDisabled());
  await shot("pay-01-choose-disabled");

  await p.click('[data-pay="campus"]');
  await p.waitForSelector('[data-go="pay"]:not([disabled])', { timeout: 5000 });
  ok("选定通道后「确认支付」可点且该通道高亮",
    (await p.locator(".pay-opt.on").count()) === 1);
  await shot("pay-02-chosen");

  await p.click('[data-go="pay"]');
  await p.waitForTimeout(250);
  const payingTxt = await p.locator(".modal").innerText();
  ok("支付中出现加载态（约 1.5s，按钮不可再点）",
    /正在支付/.test(payingTxt) && (await p.locator('[data-go="pay"]').count()) === 0, payingTxt.split("\n")[0]);
  await p.waitForSelector('.pay-result .big:has-text("✅")', { timeout: 15000 });
  const okTxt = await p.locator(".modal").innerText();
  ok("成功回执：模拟支付成功 + 请求号 + 通道 + 托管说明",
    /模拟支付成功/.test(okTxt) && /PAY\d+/.test(okTxt) && /校园卡（模拟）/.test(okTxt) && /托管/.test(okTxt),
    okTxt.split("\n").slice(0, 3).join(" | "));
  await shot("pay-03-success");

  await p.click('[data-go="close"]');
  await p.waitForSelector(".page", { timeout: 8000 });
  await p.waitForTimeout(700);
  ok("成功回执点「回到订单详情」→ P13", (await p.evaluate(() => location.hash)).indexOf("#/order/") === 0,
    await p.evaluate(() => location.hash));
  const detailTxt = await p.locator(".page").innerText();
  ok("P13 显示待面交 + 资金已托管（模拟）+ 支付方式",
    /待面交/.test(detailTxt) && /资金已托管（模拟）/.test(detailTxt) && /校园卡（模拟）/.test(detailTxt));
  ok("P13 支付记录含成功回执（托管中）",
    /支付记录（模拟）/.test(detailTxt) && /支付成功 · 托管中/.test(detailTxt) && /回执号 PAY/.test(detailTxt));
  await shot("pay-04-order-detail-paid");

  /* ---------- 2. P13 取消已支付订单 → 模拟退款 ---------- */
  console.log("\n[2] P13 取消待面交（已支付）订单 → 模拟退款");
  await p.goto(BASE + "/#/order/O02");
  await p.waitForSelector(".page", { timeout: 8000 });
  await p.waitForTimeout(800);
  const o2Before = await p.locator(".page").innerText();
  ok("O02 详情有「取消订单」入口（待面交可取消，S43）",
    (await p.locator('[data-what="取消订单"]').count()) > 0, o2Before.slice(0, 80));
  await p.click('[data-what="取消订单"]');
  await p.waitForTimeout(1300);
  const o2After = await p.locator(".page").innerText();
  ok("取消后状态变已取消，并写明「已模拟退款」原路退回",
    /已取消/.test(o2After) && /已模拟退款/.test(o2After) && /原路退回买家/.test(o2After));
  ok("托管状态显示已原路退回，流水转「已模拟退款」",
    /已原路退回买家（模拟退款）/.test(o2After) && /已模拟退款/.test(o2After));
  await shot("pay-05-order-refunded");

  /* ---------- 3. P19：模拟支付失败 → 重选通道 → 成功，P13 留下两条回执 ---------- */
  console.log("\n[3] 模拟支付失败（402）→ 重新选择方式 → 成功");
  await p.goto(BASE + "/#/goods/G05");
  await p.waitForSelector(".d-title", { timeout: 8000 });
  await p.click('[data-act="buy"]');
  await p.waitForSelector("#pay-meet-place", { timeout: 8000 });
  await p.click('[data-go="create"]');
  await p.waitForSelector('[data-pay="campus"]', { timeout: 8000 });
  await p.click('[data-go="pay-fail"]');
  await p.waitForSelector(".err-detail", { timeout: 10000 });
  const failTxt = await p.locator(".modal").innerText();
  ok("失败回执：402 PAY_FAILED + 请求号 + 原因 + 仍待付款",
    /402 PAY_FAILED/.test(failTxt) && /请求号 PAY/.test(failTxt)
    && /通道返回失败/.test(failTxt) && /仍为待付款/.test(failTxt), failTxt.split("\n").slice(0, 4).join(" | "));
  ok("失败后提供「重新选择支付方式」重试入口",
    (await p.locator('[data-go="retry"]').count()) === 1);
  await shot("pay-06-fail");

  await p.click('[data-go="retry"]');
  await p.waitForSelector('[data-pay="wechat"]', { timeout: 5000 });
  ok("重试回到选通道页（初始仍未选、确认仍不可点）",
    await p.locator('[data-go="pay"]').isDisabled());
  await p.click('[data-pay="wechat"]');
  await p.waitForSelector('[data-go="pay"]:not([disabled])', { timeout: 5000 });
  await p.click('[data-go="pay"]');
  await p.waitForSelector('.pay-result .big:has-text("✅")', { timeout: 15000 });
  ok("换微信（模拟）重试成功", /微信（模拟）/.test(await p.locator(".modal").innerText()));
  await p.click('[data-go="close"]');
  await p.waitForSelector(".page", { timeout: 8000 });
  await p.waitForTimeout(800);
  const d2 = await p.locator(".page").innerText();
  ok("P13 支付记录同时保留失败回执与成功回执",
    /支付失败/.test(d2) && /支付成功 · 托管中/.test(d2) && /微信（模拟）/.test(d2)
    && /通道返回失败/.test(d2));
  await shot("pay-07-order-pay-records");

  /* ---------- 4. P12 订单列表：已退款订单带模拟退款标记 ---------- */
  console.log("\n[4] P12 订单列表状态");
  await p.goto(BASE + "/#/me/orders");
  await p.waitForSelector(".ord-list", { timeout: 8000 });
  await p.waitForTimeout(700);
  const listTxt = await p.locator(".page").innerText();
  ok("订单列表里已取消（模拟退款）订单标明「已模拟退款」",
    /已模拟退款/.test(listTxt) && /已取消/.test(listTxt));
  ok("列表金额旁带「模拟」标识", /模拟/.test(listTxt));
  await shot("pay-08-orders-list");

  /* ---------- 5. 移动端收银台截图 ---------- */
  console.log("\n[5] 移动端收银台（390×844）");
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const mp = await mctx.newPage();
  mp.on("pageerror", e => jsErrors.push("M-PAGEERROR " + e.message));
  await login(mp, "13812340000");
  await mp.goto(BASE + "/#/goods/G12");
  await mp.waitForSelector(".d-title", { timeout: 8000 });
  await mp.click('[data-act="buy"]');
  await mp.waitForSelector("#pay-meet-place", { timeout: 8000 });
  await mp.click('[data-go="create"]');
  await mp.waitForSelector('[data-pay="campus"]', { timeout: 8000 });
  await mp.waitForTimeout(300);
  ok("移动端收银台展示订单摘要与三个模拟通道",
    /订单号 O/.test(await mp.locator(".modal").innerText())
    && (await mp.locator(".pay-opt").count()) === 3);
  await mp.screenshot({ path: path.join(OUT, "pay-09-mobile-choose.png"), fullPage: false });
  await mp.click('[data-x="close"]');

  ok("全程无前端 JS 报错", jsErrors.length === 0, jsErrors.slice(0, 3).join(" ; "));

  const pass = results.filter(r => r.pass).length;
  const fail = results.length - pass;
  console.log("\n=========================================");
  console.log("通过 " + pass + " 项，失败 " + fail + " 项");
  console.log("=========================================");

  ctx.close().catch(() => {}); mctx.close().catch(() => {});   // 不 await：部分环境 close 会挂住
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("FATAL", e);
  process.exit(1);
});
