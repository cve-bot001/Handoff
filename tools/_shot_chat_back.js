/* 聊天页顶栏返回的实拍（确认图标换成描边箭头后没把布局搞坏） */
const { chromium } = require("playwright-core");
const path = require("path");
const BASE = "http://127.0.0.1:8081";
const OUT = path.resolve(__dirname, "..", "artifacts/screenshots", "detail");
(async () => {
  const b = await chromium.launch({ channel: "msedge", headless: true });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.goto(BASE + "/#/login");
  await p.waitForTimeout(600);
  if (await p.locator("#lg-phone").count()) {
    await p.click('[data-login-mode="password"]').catch(() => {});
    await p.waitForTimeout(200);
    await p.fill("#lg-phone", "13812340000");
    await p.fill("#lg-pwd", "123456");
    await p.check("#lg-agree");
    await p.click("#submit-btn");
    await p.waitForTimeout(1200);
  }
  await p.goto(BASE + "/#/messages");
  await p.waitForTimeout(1200);
  const conv = p.locator(".conv").first();
  if (await conv.count()) { await conv.click(); await p.waitForTimeout(1200); }
  await p.screenshot({ path: path.join(OUT, "chat-back-m.png") });
  console.log("chat ok");
  await b.close();
})();
