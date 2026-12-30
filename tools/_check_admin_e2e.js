/* ============================================================
 * _check_admin_e2e.js —— 治理与风控 · 管理端界面端到端验证
 *
 * 前置：先复位数据库（tools/verify_all.py 的 reset_db），服务在 8081。
 * 用法：
 *   BROWSER_CHANNEL 可选 chrome 或 webkit，默认使用 Edge。
 *   node tools/_check_admin_e2e.js http://127.0.0.1:8081
 * ============================================================ */
const { launchBrowser } = require("./_check_browser");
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
  const browser = await launchBrowser();
  async function fresh(w = 1440, h = 920) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on("pageerror", e => jsErrors.push("PAGEERROR " + e.message));
    page.on("console", m => {
      if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) jsErrors.push(m.text());
    });
    return { ctx, page };
  }
  const shot = (p, name) => p.screenshot({ path: path.join(OUT, name + ".png"), fullPage: false });

  /* ---------- 1. 管理员入口 ---------- */
  console.log("\n[1] 管理员入口与 P20 待办台");
  const { ctx: c1, page: p } = await fresh();
  await login(p, "13000000000");
  await p.goto(BASE + "/#/me");
  await p.waitForSelector(".me-head", { timeout: 8000 });
  await p.waitForTimeout(600);
  ok("管理员在「我的」看到管理端入口", (await p.locator('.mi[data-nav="#/admin"]').count()) === 1);
  await p.click('.mi[data-nav="#/admin"]');
  await p.waitForSelector(".adm-top", { timeout: 8000 });
  await p.waitForTimeout(900);
  ok("进入 #/admin 待办台", (await p.evaluate(() => location.hash)) === "#/admin");
  ok("管理端与用户端物理分离（无底部 Tab / 无站点页签行）",
    (await p.locator(".tabbar").count()) === 0 && (await p.locator(".vnav").count()) === 0);
  ok("顶栏显示「管理员 · 内置账号」与退出", /管理员 · 内置账号/.test(await p.locator(".adm-top").innerText()));
  const stats = await p.locator(".adm-stat b").allInnerTexts();
  ok("待办数字：待审核 2 / 待处置举报 3", stats[0] === "2" && stats[1] === "3", stats.join("/"));
  ok("左栏待审核商品 2 件（G16/G17）", (await p.locator("#adm-goods .adm-row").count()) === 2);
  ok("右栏待处理举报 3 组（G04 合并）", (await p.locator("#adm-reports .adm-row").count()) === 3);
  const repTxt = await p.locator("#adm-reports").innerText();
  ok("G04 合并显示「被举报 2 次」", /被举报 2 次/.test(repTxt));
  await shot(p, "adm-01-todos");

  /* ---------- 2. 审核：通过 G17 / 驳回 G16 ---------- */
  console.log("\n[2] 商品审核（通过 / 驳回）");
  const row17 = p.locator("#adm-goods .adm-row", { hasText: "iPhone 15 Pro" });
  await row17.locator('[data-approve="1"]').click();
  await p.waitForTimeout(1400);
  ok("通过 G17 后行移除（剩 1 件）", (await p.locator("#adm-goods .adm-row").count()) === 1);
  ok("待审核计数变 1", (await p.locator(".adm-stat b").first().innerText()) === "1");
  await p.locator('#adm-goods [data-approve="0"]').click();
  await p.waitForTimeout(500);
  ok("驳回打开原因弹层（预设 4 项＋自定义）",
    (await p.locator('.modal input[name="rj"]').count()) === 5);
  await p.check('input[name="rj"][value="__custom"]');
  await p.click("#adm-rj-ok");
  ok("其他原因留空时可见提示并聚焦输入框",
    await p.isVisible("#adm-rj-err") && await p.isVisible("#adm-rj-custom:focus") &&
    /至少 2 个字/.test(await p.innerText("#adm-rj-err")));
  await p.locator('input[name="rj"]').first().check();
  ok("切回预设原因后，收起自定义输入和提示",
    await p.isHidden("#adm-rj-custom") && await p.isHidden("#adm-rj-err"));
  await p.click("#adm-rj-ok");
  await p.waitForTimeout(1500);
  const gTxt = await p.locator(".adm-col").first().innerText();
  ok("驳回后左栏空态「暂无待审核商品」", /暂无待审核商品/.test(gTxt));
  await shot(p, "adm-02-todos-after-review");

  /* ---------- 3. P21 举报处置 ---------- */
  console.log("\n[3] 举报处置");
  const rowG01 = p.locator("#adm-reports .adm-row", { hasText: "同济高数" });
  await rowG01.locator('button[data-nav]').click();
  await p.waitForSelector("#adm-handle", { timeout: 8000 });
  await p.waitForTimeout(500);
  ok("进入 P21 举报处置页", (await p.evaluate(() => location.hash)).indexOf("#/admin/reports/") === 0,
    await p.evaluate(() => location.hash));
  ok("左栏有举报信息 / 同一对象的举报 / 被举报对象",
    /举报信息/.test(await p.locator(".adm-col").first().innerText()) &&
    /被举报对象/.test(await p.locator(".adm-col").first().innerText()));
  ok("未选动作前提交按钮不可点", await p.locator("#adm-rs-ok").isDisabled());
  const buttons = p.locator('input[name="adm-act"]');
  ok("四个处置选项都有可见的单选按钮", await buttons.count() === 4 &&
    await buttons.evaluateAll(items => items.every(el => el.offsetWidth >= 14 && el.offsetHeight >= 14)));
  await p.check('input[name="adm-act"][value="offShelf"]');
  await p.waitForTimeout(200);
  ok("选「下架商品」未填理由：提示需填理由且按钮仍不可点",
    (await p.locator("#adm-rs-ok").isDisabled()) && await p.isVisible("#adm-rs-reason-err") &&
    /至少 2 个字/.test(await p.locator("#adm-rs-reason-err").innerText()));
  await p.fill("#adm-rs-reason", "商品描述与实际不符，违规下架");
  await p.waitForTimeout(200);
  ok("填写理由后清除提示且提交按钮可点",
    await p.isHidden("#adm-rs-reason-err") && await p.isEnabled("#adm-rs-ok"));
  await shot(p, "adm-03-report-handle");
  await p.click("#adm-rs-ok");
  await p.waitForTimeout(1600);
  ok("处置成功后回 P20 待办台", (await p.evaluate(() => location.hash)) === "#/admin");
  ok("待处理举报减为 2 组", (await p.locator("#adm-reports .adm-row").count()) === 2);

  /* 已被处置的举报：直接打开应显示只读结果 */
  await p.goto(BASE + "/#/admin/reports/R01");
  await p.waitForTimeout(1200);
  const handledTxt = await p.locator(".adm-body").innerText();
  ok("已处置举报显示只读结果（处置动作 / 处置人 / 理由）",
    /已处置结果/.test(handledTxt) && /下架商品/.test(handledTxt) && /管理员/.test(handledTxt) && (await p.locator("#adm-handle").count()) === 0);

  /* 有进行中订单的 G04：下架项禁用 */
  await p.goto(BASE + "/#/admin/reports/R02");
  await p.waitForTimeout(1200);
  ok("G04 有进行中订单：下架商品项禁用并说明原因",
    (await p.locator('input[name="adm-act"][value="offShelf"]').isDisabled()) &&
    /暂不能下架/.test(await p.locator(".adm-body").innerText()));
  ok("G04 举报详情显示合并 2 条举报", /同一对象的举报/.test(await p.locator(".adm-body").innerText()) &&
    (await p.locator(".adm-rep-row").count()) === 2);
  await shot(p, "adm-04-report-disabled");

  /* ---------- 4. P22 用户管理 ---------- */
  console.log("\n[4] 用户管理 / 封禁 / 解禁");
  await p.goto(BASE + "/#/admin/users");
  await p.waitForSelector(".adm-table", { timeout: 8000 });
  await p.waitForTimeout(500);
  ok("用户列表 6 行（不含管理员）", (await p.locator(".adm-user-row").count()) === 6);
  await p.fill("#adm-q", "陈屿");
  await p.click("[data-adm-search]");
  await p.waitForTimeout(1100);
  ok("检索「陈屿」命中 1 行", (await p.locator(".adm-user-row").count()) === 1);
  await p.locator(".adm-user-row").first().click();
  await p.waitForSelector("#adm-user-detail .adm-user-kv", { timeout: 8000 });
  await p.waitForTimeout(400);
  const det = await p.locator("#adm-user-detail").innerText();
  ok("用户详情含学号 / 手机号（掩码）/ 进行中订单数（仅数量）",
    /学号/.test(det) && /手机号/.test(det) && /\*\*\*\*/.test(det) && /进行中订单数/.test(det));
  await shot(p, "adm-05-users-detail");
  await p.click("[data-adm-ban]");
  await p.waitForTimeout(400);
  ok("封禁弹窗：确认按钮默认不可点（需手输昵称）", await p.locator("#adm-ban-ok").isDisabled());
  await p.fill("#adm-ban-reason", "发布违规信息，多次提醒不改");
  await p.fill("#adm-ban-nick", "陈屿");
  await p.waitForTimeout(200);
  ok("输入完整昵称后确认按钮可点", !(await p.locator("#adm-ban-ok").isDisabled()));
  await p.click("#adm-ban-ok");
  await p.waitForTimeout(1800);
  const det2 = await p.locator("#adm-user-detail").innerText();
  ok("封禁成功：详情转为已封禁并出现「解禁」", /已被封禁/.test(det2) && (await p.locator("[data-adm-unban]").count()) === 1);
  await shot(p, "adm-06-user-banned");
  await p.click("[data-adm-unban]");
  await p.waitForTimeout(400);
  await p.click("#adm-unban-ok");
  await p.waitForTimeout(1800);
  const det3 = await p.locator("#adm-user-detail").innerText();
  ok("解禁成功：详情恢复「账号正常」", /账号正常/.test(det3) && (await p.locator("[data-adm-ban]").count()) === 1);

  /* 有进行中订单的用户 → 封禁被拒并点名笔数 */
  await p.fill("#adm-q", "周奕");
  await p.click("[data-adm-search]");
  await p.waitForTimeout(1100);
  await p.locator(".adm-user-row").first().click();
  await p.waitForSelector("#adm-user-detail .adm-user-kv", { timeout: 8000 });
  await p.waitForTimeout(400);
  await p.click("[data-adm-ban]");
  await p.waitForTimeout(400);
  await p.fill("#adm-ban-reason", "测试封禁有进行中订单的用户");
  await p.fill("#adm-ban-nick", "周奕");
  await p.waitForTimeout(200);
  await p.click("#adm-ban-ok");
  await p.waitForTimeout(1400);
  const banErr = await p.locator("#adm-ban-err").innerText();
  ok("封禁有进行中订单的用户被拒，弹窗点出笔数", /进行中的订单/.test(banErr) && /\d+\s*笔/.test(banErr), banErr);
  await p.click('[data-act="close-modal"]');
  await p.waitForTimeout(300);

  /* 检索无匹配 */
  await p.fill("#adm-q", "不存在的同学zz");
  await p.click("[data-adm-search]");
  await p.waitForTimeout(1000);
  ok("检索无匹配：空态「没有匹配的用户」＋「清空条件」",
    /没有匹配的用户/.test(await p.locator(".adm-users-list").innerText()) &&
    (await p.locator("[data-adm-clear]").count()) === 1);
  await p.click("[data-adm-clear]");
  await p.waitForTimeout(1000);
  ok("清空条件后恢复 6 行", (await p.locator(".adm-user-row").count()) === 6);
  await shot(p, "adm-07-users-list");

  /* ---------- 5. 非管理员访问 ---------- */
  console.log("\n[5] 普通用户访问管理端");
  const { ctx: c2, page: p2 } = await fresh(1280, 800);
  await login(p2, "13812340000");
  await p2.goto(BASE + "/#/me");
  await p2.waitForSelector(".me-head", { timeout: 8000 });
  await p2.waitForTimeout(500);
  ok("普通用户「我的」页没有管理端入口", (await p2.locator('.mi[data-nav="#/admin"]').count()) === 0);
  await p2.goto(BASE + "/#/admin");
  await p2.waitForTimeout(1200);
  ok("普通用户直达 #/admin 显示「无权访问」且无管理端导航",
    /无权访问/.test(await p2.locator("#app").innerText()) && (await p2.locator(".adm-tabs").count()) === 0);
  await shot(p2, "adm-08-forbidden");

  ok("无前端 JS 报错", jsErrors.length === 0, jsErrors.join(" | "));

  // 不 await 浏览器关闭：某些环境下 browser.close() 会挂住（e2e.js 同样处理），断言已跑完就直接汇总退出
  c1.close().catch(() => {}); c2.close().catch(() => {}); browser.close().catch(() => {});
  const fails = results.filter(r => !r.pass);
  console.log("\n=========================================");
  console.log("通过 %d 项，失败 %d 项", results.length - fails.length, fails.length);
  if (fails.length) fails.forEach(f => console.log("  [FAIL] " + f.name));
  console.log("=========================================");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
