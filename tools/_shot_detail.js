/* 详情页截图：手机首屏/整页、桌面整页、以及带面包屑的其它页（设置） */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

const BASE = "http://127.0.0.1:8081";
const TAG = process.argv[2] || "d";
const OUT = path.resolve(__dirname, "..", "artifacts/screenshots", "detail");
const GOODS = process.argv[3] || "G01";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ channel: "msedge", headless: true });
  const jobs = [
    [390, 844, "m", false, "/#/goods/" + GOODS],
    [390, 844, "m-full", true, "/#/goods/" + GOODS],
    [1440, 900, "d", false, "/#/goods/" + GOODS],
    [1440, 900, "d-full", true, "/#/goods/" + GOODS],
    [1440, 900, "d-settings", false, "/#/settings"],
    [1440, 900, "d-wants", false, "/#/wants"],
  ];
  for (const [w, h, name, full, hash] of jobs) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.goto(BASE + "/#/login");
    await p.waitForTimeout(500);
    if (await p.locator("#lg-phone").count()) {
      await p.click('[data-login-mode="password"]').catch(() => {});
      await p.waitForTimeout(200);
      await p.fill("#lg-phone", "13812340000");
      await p.fill("#lg-pwd", "123456");
      await p.check("#lg-agree");
      await p.click("#submit-btn");
      await p.waitForTimeout(1100);
    }
    await p.goto(BASE + hash);
    await p.waitForTimeout(1300);
    // 手机上操作条是 fixed 的，整页截图里会浮在中间；桌面它是文档流里的一块，不能藏
    if (full) await p.addStyleTag({ content: ".tabbar{display:none!important}" + (w < 720 ? ".actionbar{display:none!important}" : "") });
    await p.screenshot({ path: path.join(OUT, TAG + "-" + name + ".png"), fullPage: full });
    const d = await p.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
    console.log("  " + (TAG + "-" + name).padEnd(16) + w + "x" + h + (d[1] > d[0] ? "  ⚠ 溢出 " + (d[1] - d[0]) : ""));
    await ctx.close();
  }
  await b.close();
  console.log("-> " + OUT);
})();
