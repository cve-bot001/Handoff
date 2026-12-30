/* 发布页改版专项：草稿不丢 / 分类联动 / 预览跟随 / 编辑预填
   用法：node tools/_check_publish.js http://127.0.0.1:8081 */
const { chromium } = require("playwright-core");
const path = require("path");

const BASE = (process.argv[2] || "http://127.0.0.1:8081").replace(/\/$/, "");
const OUT = path.join(process.env.SCREENSHOT_DIR || path.resolve(__dirname, "..", "artifacts/screenshots"), "publish");
let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log("  [PASS] " + name + (detail ? "  -> " + detail : "")); }
  else { fail++; console.log("  [FAIL] " + name + (detail ? "  -> " + detail : "")); }
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", e => errs.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) errs.push(m.text()); });

  await page.goto(BASE + "/#/login");
  await page.waitForTimeout(500);
  if (await page.locator("#lg-phone").count()) {
    await page.click('[data-login-mode="password"]').catch(() => {});
    await page.waitForTimeout(200);
    await page.fill("#lg-phone", "13812340000");
    await page.fill("#lg-pwd", "123456");
    await page.check("#lg-agree");
    await page.click("#submit-btn");
    await page.waitForTimeout(1000);
  }

  console.log("\n[1] 草稿：换标签 / 换分类都不丢已填内容");
  await page.goto(BASE + "/#/publish");
  await page.waitForSelector("#f-title", { timeout: 8000 });
  await page.fill("#f-title", "iPad 第 9 代 64G 深空灰");
  await page.fill("#f-price", "1299");
  await page.fill("#f-desc", "电池健康 91%，屏幕无划痕，东校区图书馆门口面交。");

  await page.click('[data-tag="英语"]');
  await page.waitForTimeout(400);
  ok("换标签后标题还在", (await page.inputValue("#f-title")) === "iPad 第 9 代 64G 深空灰", await page.inputValue("#f-title"));
  ok("换标签后价格还在", (await page.inputValue("#f-price")) === "1299");
  ok("换标签后描述还在", (await page.inputValue("#f-desc")).indexOf("电池健康") === 0);
  ok("标签确实切到「英语」", (await page.locator('[data-tag="英语"].on').count()) === 1);

  const catOpts = await page.locator("#f-cat option").evaluateAll(ns => ns.map(n => n.value));
  await page.selectOption("#f-cat", catOpts[1]);
  await page.waitForTimeout(500);
  ok("换分类后标题还在（专属字段重绘不冲掉草稿）", (await page.inputValue("#f-title")) === "iPad 第 9 代 64G 深空灰");
  const labels = await page.locator(".pub-sec .field label").evaluateAll(ns => ns.map(n => n.textContent.trim()));
  ok("换分类后专属字段跟着变", catOpts[1] && labels.length > 3, labels.join("/"));

  console.log("\n[2] 预览：标题 / 价格 / 封面随输入变化");
  ok("预览标题跟随", (await page.locator('[data-pv="title"]').innerText()) === "iPad 第 9 代 64G 深空灰");
  ok("预览价格跟随", (await page.locator('[data-pv="price"]').innerText()).replace(/\s/g, "") === "¥1299",
    await page.locator('[data-pv="price"]').innerText());
  await page.fill("#f-price", "0");
  await page.waitForTimeout(200);
  ok("价格改成 0 预览跟到 ¥0", (await page.locator('[data-pv="price"]').innerText()).replace(/\s/g, "") === "¥0");

  await page.setInputFiles("#pub-file", path.resolve(__dirname, "fixture-item.png"));
  await page.waitForSelector('.pslot.has-img img', { timeout: 10000 });
  await page.waitForTimeout(300);
  ok("上传后槽位出现预览", (await page.locator(".pslot.has-img img").count()) === 1);
  ok("上传后右侧封面跟着换", (await page.locator('[data-pv="img"] img').count()) === 1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, "check-filled-uploaded.png") });

  console.log("\n[3] 提交 → 详情；编辑 → 预填 → 保存");
  await page.fill("#f-title", "发布页改版自检 0 元赠");
  await page.fill("#f-price", "0");
  await page.click('[data-act="pub-submit"]');
  await page.waitForSelector(".d-title", { timeout: 10000 });
  ok("发布成功并跳到详情", (await page.locator(".d-title").innerText()).indexOf("发布页改版自检") === 0);

  await page.goto(BASE + "/#/me");
  await page.waitForTimeout(800);
  await page.click('.hub-card[data-nav="#/me/publish"]');
  await page.waitForTimeout(600);
  const editBtn = page.locator("[data-edit-goods]").first();
  if (await editBtn.count()) {
    await editBtn.click();
    await page.waitForSelector("#f-title", { timeout: 10000 });
    ok("编辑页标题预填", (await page.inputValue("#f-title")).length > 3);
    ok("编辑页按钮是「保存修改」", /保存修改/.test(await page.locator('[data-act="pub-submit"]').innerText()));
    ok("编辑页不显示模式切换", (await page.locator(".pub-modes").count()) === 0);
    ok("编辑页分类只读", (await page.locator(".ro-box").count()) === 1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(OUT, "check-edit.png") });
  } else {
    ok("我的发布里有可编辑的商品", false);
  }

  ok("全程没有 JS 异常", errs.length === 0, errs.join(" | "));
  await browser.close();
  console.log("\n专项结果：" + pass + " 通过，" + fail + " 失败");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("专项脚本异常：" + e.message); process.exit(2); });
