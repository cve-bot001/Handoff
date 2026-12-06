const { chromium } = require("playwright-core");
const path = require("path");
const BASE = "http://127.0.0.1:8081";
const OUT = path.resolve(__dirname, "..", "artifacts/screenshots", "publish");
(async () => {
  const b = await chromium.launch({ channel: "msedge", headless: true });
  for (const [w, h, name] of [[390, 844, "gate-m"], [1440, 900, "gate-d"]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.goto(BASE + "/#/login");
    await p.waitForTimeout(600);
    if (await p.locator("#lg-phone").count()) {
      await p.click('[data-login-mode="password"]').catch(() => {});
      await p.waitForTimeout(200);
      await p.fill("#lg-phone", "15112348802");
      await p.fill("#lg-pwd", "123456");
      await p.check("#lg-agree");
      await p.click("#submit-btn");
      await p.waitForTimeout(1200);
    }
    await p.goto(BASE + "/#/publish");
    await p.waitForTimeout(900);
    await p.screenshot({ path: path.join(OUT, name + ".png"), fullPage: true });
    console.log(name, await p.evaluate(() => document.querySelector(".pub") ? "有 .pub" : "无 .pub"));
    await ctx.close();
  }
  await b.close();
})();
