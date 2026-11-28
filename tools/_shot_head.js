/* 桌面端几档宽度 + 编辑态 + 未认证态的连拍，看页头在不同屏宽下的表现 */
const { chromium } = require("playwright-core");
const path = require("path");
const BASE = "http://127.0.0.1:8081";
const OUT = path.resolve(__dirname, "..", "artifacts/screenshots", "publish");

async function login(page, phone) {
  await page.goto(BASE + "/#/login");
  await page.waitForTimeout(500);
  if (!(await page.locator("#lg-phone").count())) return;
  await page.click('[data-login-mode="password"]').catch(() => {});
  await page.waitForTimeout(200);
  await page.fill("#lg-phone", phone);
  await page.fill("#lg-pwd", "123456");
  await page.check("#lg-agree");
  await page.click("#submit-btn");
  await page.waitForTimeout(1100);
}

(async () => {
  const b = await chromium.launch({ channel: "msedge", headless: true });

  for (const [w, h, name] of [[1024, 800, "w1024"], [1280, 800, "w1280"]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    await login(p, "13812340000");
    await p.goto(BASE + "/#/publish");
    await p.waitForTimeout(800);
    await p.screenshot({ path: path.join(OUT, name + ".png") });
    const ov = await p.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
    console.log(name, ov[1] > ov[0] ? "⚠ 横向溢出 " + (ov[1] - ov[0]) : "无溢出");
    await ctx.close();
  }

  // 编辑态：从「我的发布」进第一件
  {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await login(p, "13812340000");
    await p.goto(BASE + "/#/me");
    await p.waitForTimeout(900);
    await p.click('[data-metab="publish"]');
    await p.waitForTimeout(700);
    const btn = p.locator("[data-edit-goods]").first();
    if (await btn.count()) {
      await btn.click();
      await p.waitForSelector("#f-title", { timeout: 8000 });
      await p.waitForTimeout(600);
      await p.evaluate(() => window.scrollTo(0, 0));
      await p.screenshot({ path: path.join(OUT, "edit-d.png") });
      console.log("edit-d ok");
    } else console.log("edit-d: 没找到可编辑商品");
    await ctx.close();
  }

  // 未认证态
  {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await login(p, "15112348802");
    await p.goto(BASE + "/#/publish");
    await p.waitForTimeout(900);
    await p.screenshot({ path: path.join(OUT, "gate-d.png"), fullPage: true });
    console.log("gate-d ok");
    await ctx.close();
  }

  await b.close();
})();
