/* ============================================================
 * _check_complete_e2e.js —— 功能补全界面端到端验证
 *   P23 审计日志页面 / 修改密码弹层 / 求购编辑与关闭 /
 *   浏览历史 / 发布草稿箱
 *
 * 前置：先复位数据库，服务在 8081。
 * 用法：
 *   可用 BROWSER_CHANNEL=chrome 选择 Chrome，默认使用 Edge。
 *   node tools/_check_complete_e2e.js http://127.0.0.1:8081
 * ============================================================ */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

const BASE = (process.argv[2] || "http://127.0.0.1:8081").replace(/\/$/, "");
const OUT = process.env.SCREENSHOT_DIR || path.resolve(__dirname, "..", "artifacts/screenshots");
const results = [];
let jsErrors = [];

function ok(name, cond, detail) {
  results.push({ name, pass: !!cond });
  console.log((cond ? "  [PASS] " : "  [FAIL] ") + name + (detail === undefined ? "" : "  -> " + detail));
}

async function login(page, phone) {
  await page.goto(BASE + "/#/login");
  await page.waitForTimeout(500);
  const mode = page.locator('[data-login-mode="password"]');
  if (await mode.count()) await mode.click();
  await page.fill("#lg-phone", phone);
  await page.fill("#lg-pwd", "123456");
  await page.check("#lg-agree");
  await page.click("#submit-btn");
  await page.waitForFunction(() => location.hash !== "#/login", { timeout: 8000 });
  await page.waitForTimeout(800);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  async function fresh(w = 1440, h = 920) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on("pageerror", e => jsErrors.push("PAGEERROR " + e.message));
    page.on("console", m => {
      if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) jsErrors.push(m.text());
    });
    return { ctx, page };
  }

  /* ---------- 1. P23 审计日志页面（管理员） ---------- */
  console.log("\n[1] P23 审计日志页面");
  const { ctx: c1, page: p } = await fresh();
  await login(p, "13000000000");
  await p.goto(BASE + "/#/admin");
  await p.waitForSelector(".adm-top", { timeout: 8000 });
  await p.waitForTimeout(600);
  ok("管理端导航出现「审计日志」页签", (await p.locator('.adm-tab[data-nav="#/admin/audits"]').count()) === 1);
  await p.click('.adm-tab[data-nav="#/admin/audits"]');
  await p.waitForSelector(".adm-audit-table", { timeout: 8000 });
  await p.waitForTimeout(400);
  ok("进入 #/admin/audits", (await p.evaluate(() => location.hash)) === "#/admin/audits");
  const rowCount = await p.locator(".adm-audit-row:not(.adm-audit-th)").count();
  ok("审计表格渲染出记录", rowCount > 0, rowCount + " 行");
  await p.fill("#adm-audit-path", "/api/auth");
  await p.click("[data-adm-audit-search]");
  await p.waitForTimeout(900);
  const reqTxt = await p.locator(".adm-audit-table").innerText();
  ok("按路径过滤生效（/api/auth）", /\/api\/auth/.test(reqTxt));
  await p.click("[data-adm-audit-clear]");
  await p.waitForTimeout(900);
  ok("清空条件后恢复全量列表", (await p.locator(".adm-audit-row:not(.adm-audit-th)").count()) > 0);
  await p.screenshot({ path: path.join(OUT, "complete-01-audits.png") });
  c1.close().catch(() => {});

  /* ---------- 2. 普通用户：设置/修改密码弹层 + 无权访问审计页 ---------- */
  console.log("\n[2] 修改密码弹层与权限");
  const { ctx: c2, page: u } = await fresh();
  await login(u, "13812340000");
  await u.goto(BASE + "/#/settings");
  await u.waitForSelector(".set-hero", { timeout: 8000 });
  await u.waitForTimeout(500);
  ok("设置页出现「修改密码」入口", (await u.locator('[data-act="change-password"]').count()) === 1);
  await u.click('[data-act="change-password"]');
  await u.waitForSelector(".modal #pw-old", { timeout: 5000 });
  await u.fill("#pw-old", "wrongpwd");
  await u.fill("#pw-new", "abc123456");
  await u.fill("#pw-again", "abc123456");
  await u.click("[data-pw-submit]");
  await u.waitForTimeout(900);
  const oldErr = await u.locator('.modal .field[data-f="old"] .emsg').innerText();
  ok("当前密码错误时弹层给出字段红字", /当前密码/.test(oldErr), oldErr);
  await u.click('.modal [data-act="close-modal"]');
  await u.waitForTimeout(300);
  ok("关闭修改密码弹层", (await u.locator(".modal #pw-old").count()) === 0);

  await u.goto(BASE + "/#/admin/audits");
  await u.waitForTimeout(1200);
  const denied = await u.locator("body").innerText();
  ok("普通用户直达审计页显示「无权访问」", /无权访问/.test(denied));

  /* ---------- 3. 求购编辑 / 关闭 ---------- */
  console.log("\n[3] 求购编辑与关闭");
  await u.goto(BASE + "/#/wants");
  await u.waitForSelector(".wp-hero", { timeout: 8000 });
  await u.waitForTimeout(500);
  await u.click(".wp-pub");
  await u.waitForSelector("#f-title", { timeout: 8000 });
  await u.waitForTimeout(400);
  await u.fill("#f-title", "E2E补全测试：宿舍台灯");
  await u.fill("#f-desc", "测试求购描述内容够五个字");
  await u.fill("#f-pmin", "10");
  await u.fill("#f-pmax", "50");
  await u.click('[data-act="pub-submit"]');
  await u.waitForFunction(() => location.hash === "#/wants", { timeout: 8000 });
  await u.waitForSelector(".wp-grid", { timeout: 8000 });
  await u.waitForTimeout(600);
  const card = u.locator(".want-card", { hasText: "E2E补全测试：宿舍台灯" });
  ok("新求购出现在求购广场", (await card.count()) >= 1);
  ok("自己的求购带「编辑 / 关闭」按钮",
    (await card.locator("[data-want-edit]").count()) === 1 && (await card.locator("[data-want-close]").count()) === 1);

  await card.locator("[data-want-edit]").click();
  await u.waitForSelector(".modal #we-title", { timeout: 5000 });
  await u.fill("#we-title", "E2E补全测试：宿舍台灯改");
  await u.fill("#we-min", "20");
  await u.fill("#we-max", "80");
  await u.click("[data-we-submit]");
  await u.waitForTimeout(1200);
  const edited = u.locator(".want-card", { hasText: "E2E补全测试：宿舍台灯改" });
  ok("编辑后卡片标题已更新", (await edited.count()) >= 1);

  await edited.locator("[data-want-close]").click();
  await u.waitForSelector("[data-wc-ok]", { timeout: 5000 });
  await u.click("[data-wc-ok]");
  await u.waitForTimeout(1200);
  await u.click('[data-want-filter="closed"]');
  await u.waitForTimeout(600);
  const closedCard = u.locator(".want-card", { hasText: "E2E补全测试：宿舍台灯改" });
  ok("关闭后卡片标记为已关闭", (await closedCard.count()) === 1 && /已关闭/.test(await closedCard.innerText()));
  await u.screenshot({ path: path.join(OUT, "complete-02-want-closed.png") });

  /* ---------- 4. 浏览历史 ---------- */
  console.log("\n[4] 浏览历史");
  await u.goto(BASE + "/#/goods/G01");
  await u.waitForSelector(".detail-hero, .d-hero, [data-act='fav'], .btn", { timeout: 8000 });
  await u.waitForTimeout(800);
  await u.goto(BASE + "/#/me");
  await u.waitForSelector(".me-head", { timeout: 8000 });
  await u.waitForTimeout(500);
  ok("个人中心有「浏览历史」入口", (await u.locator('.mi[data-nav="#/history"]').count()) === 1);
  await u.click('.mi[data-nav="#/history"]');
  await u.waitForSelector(".fav-grid", { timeout: 8000 });
  await u.waitForTimeout(500);
  const histTxt = await u.locator(".fav-grid").innerText();
  ok("浏览历史里记录了刚看的商品", /同济高数|G01/.test(histTxt), histTxt.slice(0, 60));
  await u.screenshot({ path: path.join(OUT, "complete-03-history.png") });

  /* ---------- 5. 发布草稿箱 ---------- */
  console.log("\n[5] 发布草稿箱");
  await u.goto(BASE + "/#/publish");
  await u.waitForSelector("#f-title", { timeout: 8000 });
  await u.waitForTimeout(500);
  if ((await u.locator("#f-price").count()) === 0) {
    await u.click('.pub-mode[data-mode="sell"]');
    await u.waitForSelector("#f-price", { timeout: 5000 });
    await u.waitForTimeout(400);
  }
  await u.fill("#f-title", "草稿箱测试标题");
  await u.fill("#f-desc", "草稿箱测试描述内容够五个字");
  await u.fill("#f-price", "88");
  await u.waitForTimeout(300);
  await u.goto(BASE + "/#/home");
  await u.waitForTimeout(800);
  await u.goto(BASE + "/#/publish");
  await u.waitForSelector("#f-title", { timeout: 8000 });
  await u.waitForTimeout(800);
  const restoredTitle = await u.inputValue("#f-title");
  const restoredPrice = await u.inputValue("#f-price");
  ok("重新进入发布页恢复草稿标题", restoredTitle === "草稿箱测试标题", restoredTitle);
  ok("重新进入发布页恢复草稿价格", restoredPrice === "88", restoredPrice);
  ok("发布页提供「清空草稿」按钮", (await u.locator('[data-act="clear-draft"]').count()) === 1);
  await u.click('[data-act="clear-draft"]');
  await u.waitForTimeout(900);
  ok("清空草稿后标题为空", (await u.inputValue("#f-title")) === "");
  c2.close().catch(() => {});

  /* ---------- 汇总 ---------- */
  const failed = results.filter(r => !r.pass);
  browser.close().catch(() => {});   // 不 await：部分环境 close 会挂住
  console.log("\n=========================================");
  console.log("通过 " + (results.length - failed.length) + " 项，失败 " + failed.length + " 项");
  if (failed.length) failed.forEach(f => console.log("  - " + f.name));
  console.log("脚本异常（pageerror / console 脚本错误）" + jsErrors.length + " 条");
  jsErrors.slice(0, 10).forEach(e => console.log("  ! " + e));
  console.log("=========================================");
  process.exit(failed.length || jsErrors.length ? 1 : 0);
})().catch(e => {
  console.error("E2E 崩了：", e);
  process.exit(2);
});
