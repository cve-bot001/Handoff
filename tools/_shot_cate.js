/* 分类页截图：手机首屏 / 手机整页 / 桌面整页
   用法：NODE_PATH=D:\.workbuddy\node_modules <node> tools\_shot_cate.js [tag] */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

const BASE = "http://127.0.0.1:8081";
const TAG = process.argv[2] || "cate";
const OUT = path.resolve(__dirname, "..", "artifacts/screenshots", "cate");

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ channel: "msedge", headless: true });
  for (const [w, h, name, full] of [
    [390, 844, "m", false],
    [390, 844, "m-full", true],
    [1440, 900, "d", true],
  ]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.goto(BASE + "/#/cate");
    await p.waitForTimeout(1200);
    await p.waitForTimeout(400);
    if (full) await p.addStyleTag({ content: ".tabbar{display:none!important}" });
    await p.screenshot({ path: path.join(OUT, TAG + "-" + name + ".png"), fullPage: full });
    const d = await p.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
    console.log("  " + (TAG + "-" + name).padEnd(16) + w + "x" + h + (d[1] > d[0] ? "  ⚠ 溢出 " + (d[1] - d[0]) : ""));
    await ctx.close();
  }
  await b.close();
  console.log("-> " + OUT);
})();
