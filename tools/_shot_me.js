/* 个人中心与四个子页的连拍：手机整页 + 桌面整页 */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");
const BASE = "http://127.0.0.1:8081";
const OUT = path.resolve(__dirname, "..", "artifacts/screenshots", "me");
const TAG = process.argv[2] || "m";
const PAGES = [
  ["me", "#/me"],
  ["publish", "#/me/publish"],
  ["orders", "#/me/orders"],
  ["favs", "#/me/favs"],
  ["credit", "#/me/credit"],
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ channel: "msedge", headless: true });

  const sizes = [[390, 844, "m"], [1440, 900, "d"]];
  for (const [w, h, tag] of sizes) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    // 登录
    await p.goto(BASE + "/#/login");
    await p.waitForTimeout(700);
    if (await p.locator("#lg-phone").count()) {
      await p.click('[data-login-mode="password"]').catch(() => {});
      await p.waitForTimeout(200);
      await p.fill("#lg-phone", "13812340000");
      await p.fill("#lg-pwd", "123456");
      await p.check("#lg-agree");
      await p.click("#submit-btn");
      /* 登录是异步的：它成功后会自己跳一次（会把我们先前的 goto 顶掉）。
         必须等「离开登录页」再继续，否则截到的是首页 */
      await p.waitForFunction(() => location.hash !== "#/login", null, { timeout: 15000 });
      await p.waitForSelector(".tabbar", { timeout: 10000 }).catch(() => {});
      await p.waitForTimeout(600);
    }
    for (const [name, hash] of PAGES) {
      await p.goto(BASE + "/" + hash);
      await p.waitForTimeout(1300);
      await p.addStyleTag({ content: ".tabbar{display:none!important}" });
      await p.screenshot({ path: path.join(OUT, TAG + "-" + tag + "-" + name + ".png"), fullPage: true });
      const d = await p.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
      console.log("  " + (TAG + "-" + tag + "-" + name).padEnd(20) + w + "x" + h + (d[1] > d[0] ? "  ⚠ 溢出" : ""));
    }
    await ctx.close();
  }
  await b.close();
  console.log("-> " + OUT);
})();
