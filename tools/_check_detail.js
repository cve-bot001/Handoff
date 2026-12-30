/* 详情页专项：图集结构 / 操作条落位 / 返回键 / 双端 */
const { chromium } = require("playwright-core");
const path = require("path");
const BASE = (process.argv[2] || "http://127.0.0.1:8081").replace(/\/$/, "");
const OUT = path.join(process.env.SCREENSHOT_DIR || path.resolve(__dirname, "..", "artifacts/screenshots"), "detail");
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log("  [PASS] " + n + (d ? "  -> " + d : "")); } else { fail++; console.log("  [FAIL] " + n + (d ? "  -> " + d : "")); } };

(async () => {
  const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  const errs = [];

  /* ---------------- 桌面 ---------------- */
  const dctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const d = await dctx.newPage();
  d.on("pageerror", e => errs.push("desktop " + e.message));
  d.on("console", m => { if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) errs.push("desktop " + m.text()); });
  // 先登录：设置页要认人
  await d.goto(BASE + "/#/login");
  await d.waitForTimeout(600);
  if (await d.locator("#lg-phone").count()) {
    await d.click('[data-login-mode="password"]').catch(() => {});
    await d.waitForTimeout(200);
    await d.fill("#lg-phone", "13812340000");
    await d.fill("#lg-pwd", "123456");
    await d.check("#lg-agree");
    await d.click("#submit-btn");
    await d.waitForTimeout(1200);
  }

  await d.goto(BASE + "/#/goods/G01");
  await d.waitForSelector(".d-title", { timeout: 8000 });
  await d.waitForTimeout(600);

  console.log("\n[1] 桌面：两栏、图集、操作条在信息栏里");
  const st = await d.evaluate(() => {
    const bar = document.querySelector(".actionbar");
    const inCol = !!document.querySelector(".d-info .actionbar");
    const cs = bar ? getComputedStyle(bar) : null;
    const media = document.querySelector(".d-media").getBoundingClientRect();
    const main = document.querySelector(".g-main").getBoundingClientRect();
    const info = document.querySelector(".d-info").getBoundingClientRect();
    return {
      inCol, pos: cs && cs.position,
      mainW: Math.round(main.width), mainH: Math.round(main.height),
      mediaBottom: Math.round(media.bottom), infoBottom: Math.round(info.bottom),
      pageCols: getComputedStyle(document.querySelector(".detail-cols")).gridTemplateColumns,
    };
  });
  ok("操作条挂在信息栏里（不再是贴在 body 上的浮层）", st.inCol === true);
  ok("操作条是文档流里的 static（不是 fixed）", st.pos === "static", st.pos);
  ok("主图桌面为 1:1", Math.abs(st.mainW - st.mainH) <= 2, st.mainW + "×" + st.mainH);
  ok("两栏布局生效", /px/.test(st.pageCols) && st.pageCols.split(" ").length === 2, st.pageCols);
  ok("两栏高度相当（差 < 260px）", Math.abs(st.mediaBottom - st.infoBottom) < 260,
    "图 " + st.mediaBottom + " / 信息 " + st.infoBottom);

  console.log("\n[2] 返回键：详情 / 设置 / 求购 都能回上一层");
  const backText = await d.locator(".crumb-bar .cb-back").first().innerText();
  ok("返回键带「返回」两字（不是只剩一个箭头）", backText.replace(/\s/g, "").indexOf("返回") >= 0, backText.trim());
  const backBox = await d.locator(".crumb-bar .cb-back").first().boundingBox();
  ok("返回键高度 ≥ 34（点得中）", backBox.height >= 34, Math.round(backBox.height) + "px");
  await d.goto(BASE + "/#/goods/G01");
  await d.waitForTimeout(700);
  await d.locator(".crumb-bar .cb-back").first().click();
  await d.waitForTimeout(800);
  ok("详情页点返回 → 首页", (await d.evaluate(() => location.hash)) === "#/home", await d.evaluate(() => location.hash));
  await d.goto(BASE + "/#/settings");
  await d.waitForTimeout(700);
  await d.locator(".crumb-bar .cb-back").first().click();
  await d.waitForTimeout(800);
  ok("设置页点返回 → 个人中心", (await d.evaluate(() => location.hash)) === "#/me", await d.evaluate(() => location.hash));

  console.log("\n[3] 手机：操作条仍然是贴底那条");
  const mctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const m = await mctx.newPage();
  m.on("pageerror", e => errs.push("mobile " + e.message));
  await m.goto(BASE + "/#/goods/G01");
  await m.waitForSelector(".d-title", { timeout: 8000 });
  await m.waitForTimeout(600);
  const mst = await m.evaluate(() => {
    const bar = document.querySelector(".actionbar");
    const r = bar.getBoundingClientRect();
    const main = document.querySelector(".g-main").getBoundingClientRect();
    const cols = getComputedStyle(document.querySelector(".detail-cols")).display;
    return { pos: getComputedStyle(bar).position, bottom: Math.round(r.bottom),
      vh: innerHeight, mainRatio: +(main.width / main.height).toFixed(2), cols,
      barBtns: document.querySelectorAll(".actionbar button").length,
      barHasMain: !!document.querySelector(".actionbar .btn") };
  });
  ok("手机操作条 fixed", mst.pos === "fixed", mst.pos);
  ok("贴在视口底部", Math.abs(mst.bottom - mst.vh) <= 2, mst.bottom + " / " + mst.vh);
  ok("手机主图 4:3", Math.abs(mst.mainRatio - 1.33) < 0.06, String(mst.mainRatio));
  ok("单栏（不是两栏）", mst.cols !== "grid", mst.cols);
  ok("手机操作条里有按钮（收藏/聊一聊/主操作）", mst.barBtns >= 2 && mst.barHasMain === true,
    mst.barBtns + " 个按钮");

  ok("全程没有 JS 异常", errs.length === 0, errs.join(" | "));
  await b.close();
  console.log("\n详情页专项：" + pass + " 通过，" + fail + " 失败");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("脚本异常：" + e.message); process.exit(2); });
