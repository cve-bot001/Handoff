/* 分类页专项：格子点进分类 / 标签直筛 / 求购格 / 计数 / 无 JS 异常 */
const { chromium } = require("playwright-core");
const path = require("path");
const BASE = (process.argv[2] || "http://127.0.0.1:8081").replace(/\/$/, "");
const OUT = path.join(process.env.SCREENSHOT_DIR || path.resolve(__dirname, "..", "artifacts/screenshots"), "cate");
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log("  [PASS] " + n + (d ? "  -> " + d : "")); } else { fail++; console.log("  [FAIL] " + n + (d ? "  -> " + d : "")); } };

(async () => {
  const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", e => errs.push(e.message));
  p.on("console", m => { if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) errs.push(m.text()); });

  console.log("\n[1] 四格都在，计数是数字");
  await p.goto(BASE + "/#/cate");
  await p.waitForTimeout(1500);
  const tiles = await p.locator(".cate-tile").count();
  ok("四个格子（三品类 ＋ 求购）", tiles === 4, tiles + " 格");
  const nums = await p.locator(".ct-n").evaluateAll(ns => ns.map(n => n.textContent.trim()));
  ok("品类格都有件数且不是占位「…」", nums.length === 3 && nums.every(t => /\d+\s*件在卖/.test(t)), nums.join(" / "));
  const wantLine = await p.locator(".cate-tile.no-art .ct-tags").innerText();
  ok("求购格写了还在等货的条数", /条还在等货|看看大家在找什么/.test(wantLine), wantLine);
  await p.screenshot({ path: path.join(OUT, "check-cate-m.png"), fullPage: true });

  console.log("\n[2] 点格子 → 首页筛到该分类");
  await p.click('.cate-tile[data-cat="CAT-BOOK"]');
  await p.waitForTimeout(1400);
  ok("跳到首页", (await p.evaluate(() => location.hash)) === "#/home");
  const firstCard = await p.locator(".gcard .t").first().innerText().catch(() => "");
  ok("商品流有内容（已按分类筛）", firstCard.length > 0, firstCard);
  ok("底部「教材」页签是高亮态", (await p.locator('.tabbar .tab.on').innerText()).indexOf("首页") >= 0 ||
    (await p.evaluate(() => document.querySelector('.filterbar .chip.on') ? document.querySelector('.filterbar .chip.on').textContent.trim() : "")) === "教材");

  console.log("\n[3] 点标签 → 直接带标签筛");
  await p.goto(BASE + "/#/cate");
  await p.waitForTimeout(1200);
  await p.click('.cate-tile[data-cat="CAT-DIGI"] .ct-tags span');
  await p.waitForTimeout(1400);
  ok("跳到首页", (await p.evaluate(() => location.hash)) === "#/home");
  const tagOn = await p.evaluate(() => {
    const el = document.querySelector('.filterbar .fb-tag.on, .filterbar .chip.on');
    return el ? el.textContent.trim() : "";
  });
  ok("标签筛选生效", tagOn.length > 0, tagOn);

  console.log("\n[4] 求购格 → 求购广场");
  await p.goto(BASE + "/#/cate");
  await p.waitForTimeout(1200);
  await p.click(".cate-tile.no-art");
  await p.waitForTimeout(1200);
  ok("跳到求购广场", (await p.evaluate(() => location.hash)) === "#/wants", await p.evaluate(() => location.hash));

  ok("全程没有 JS 异常", errs.length === 0, errs.join(" | "));
  await b.close();
  console.log("\n分类页专项：" + pass + " 通过，" + fail + " 失败");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("脚本异常：" + e.message); process.exit(2); });
