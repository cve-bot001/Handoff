/* 底栏改造后的实拍：手机首页 / 求购广场（第二个页签高亮）/ 桌面首页顶部页签 */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");
const BASE = "http://127.0.0.1:8081";
const OUT = path.resolve(__dirname, "..", "artifacts/screenshots", "tabs");
const TAG = process.argv[2] || "t";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ channel: "msedge", headless: true });
  for (const [w, h, name, hash] of [
    [390, 844, "m-home", "/#/home"],
    [390, 844, "m-wants", "/#/wants"],
    [1440, 900, "d-home", "/#/home"],
    [1440, 900, "d-wants", "/#/wants"],
  ]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.goto(BASE + hash);
    await p.waitForTimeout(1500);
    await p.screenshot({ path: path.join(OUT, TAG + "-" + name + ".png") });
    const tabs = await p.evaluate(() => [...document.querySelectorAll(".tabbar .tab")].map(e => (e.className.includes("on") ? "*" : "") + e.textContent.trim()));
    console.log("  " + (TAG + "-" + name).padEnd(12) + " tabbar: " + (tabs.join(" | ") || "（无，桌面）"));
    await ctx.close();
  }
  await b.close();
  console.log("-> " + OUT);
})();
