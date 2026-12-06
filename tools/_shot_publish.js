/* 发布页截图：手机首屏 / 手机整页 / 桌面整页
   用法：NODE_PATH=D:\.workbuddy\binaries\node\workspace/node_modules <node> tools\_shot_publish.js [tag] */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

const BASE = "http://127.0.0.1:8081";
const TAG = process.argv[2] || "before";
const OUT = path.resolve(__dirname, "..", "artifacts/screenshots", "publish");
const PHONE = "13812340000";
const PASSWORD = "123456";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: "msedge", headless: true });

  async function login(page) {
    await page.goto(BASE + "/#/login");
    await page.waitForTimeout(500);
    // 已登录会直接跳走
    if (!(await page.locator("#lg-phone").count())) return;
    await page.click('[data-login-mode="password"]').catch(() => {});
    await page.waitForTimeout(200);
    await page.fill("#lg-phone", PHONE);
    await page.fill("#lg-pwd", PASSWORD);
    await page.check("#lg-agree");
    await page.click("#submit-btn");
    await page.waitForTimeout(1200);
  }

  async function shoot(w, h, suffix, full, mode, fill) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await login(page);
    await page.goto(BASE + "/#/publish");
    if (mode) {
      await page.waitForSelector('[data-mode="' + mode + '"]', { timeout: 5000 }).catch(() => {});
      await page.click('[data-mode="' + mode + '"]').catch(() => {});
    }
    if (fill) {
      await page.fill("#f-title", "iPad 第 9 代 64G 深空灰 含 20W 原装头");
      await page.fill("#f-price", "1299");
      await page.fill("#f-desc", "去年买的，电池健康 91%，屏幕无划痕，背板有轻微使用痕迹。东校区图书馆门口面交。");
      const img = path.resolve(__dirname, "..", "frontend", "img", "goods", "g13-1.jpg");
      await page.setInputFiles("#pub-file", img).catch(() => {});
      await page.waitForSelector(".pslot.has-img img", { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(400);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(700);
    if (full) await page.addStyleTag({ content: ".tabbar,.actionbar{display:none!important}" });
    await page.screenshot({ path: path.join(OUT, TAG + "-" + suffix + ".png"), fullPage: full });
    const d = await page.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
    console.log("  " + (TAG + "-" + suffix).padEnd(22) + w + "x" + h + (d[1] > d[0] ? "  ⚠ 横向溢出 " + (d[1] - d[0]) + "px" : ""));
    await ctx.close();
  }

  await shoot(390, 844, "m", false, null);
  await shoot(390, 844, "m-full", true, null, null, true);
  await shoot(1440, 900, "d", true, null);
  await shoot(1440, 900, "d-filled", false, null, true);
  await shoot(390, 844, "m-filled-full", true, null, true);
  await shoot(390, 844, "m-want", true, "want");
  await shoot(1440, 900, "d-want", true, "want");
  await browser.close();
  console.log("完成 -> " + OUT);
})().catch(e => { console.error("截图失败：", e.message); process.exit(1); });
