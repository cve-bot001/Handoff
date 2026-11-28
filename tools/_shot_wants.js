/* 求购广场重构后的实拍：手机 / 桌面（含「全部」「已关闭」两种筛选） */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");
const BASE = "http://127.0.0.1:8081";
const OUT = path.resolve(__dirname, "..", "artifacts/screenshots", "wants");
const TAG = process.argv[2] || "w";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ channel: "msedge", headless: true });
  for (const [w, h, name, filter] of [
    [390, 844, "m", null],
    [390, 844, "m-full", null],
    [1440, 900, "d", null],
    [1440, 900, "d-all", "all"],
  ]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.goto(BASE + "/#/wants");
    await p.waitForTimeout(1400);
    if (filter) {
      await p.click('[data-want-filter="' + filter + '"]');
      await p.waitForTimeout(600);
    }
    // 手机整页图要去掉贴底栏
    if (name.indexOf("full") >= 0) await p.addStyleTag({ content: ".tabbar{display:none!important}" });
    await p.screenshot({ path: path.join(OUT, TAG + "-" + name + ".png"), fullPage: name.indexOf("full") >= 0 });
    const d = await p.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
    console.log("  " + (TAG + "-" + name).padEnd(12) + w + "x" + h + (d[1] > d[0] ? "  ⚠ 溢出 " + (d[1] - d[0]) : ""));
    await ctx.close();
  }
  await b.close();
  console.log("-> " + OUT);
})();
