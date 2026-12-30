/* 求购双端回归。需要独立种子库，沿用项目的 playwright-core。 */
const assert = require("node:assert/strict");
const { launchBrowser } = require("./_check_browser");
const base = process.argv[2] || "http://127.0.0.1:8081";

async function login(page, phone) {
  await page.fill("#lg-phone", phone);
  await page.fill("#lg-pwd", "123456");
  await page.check("#lg-agree");
  await page.click("#submit-btn");
}

async function visit(page, route, selector) {
  await page.goto(base + "/#/" + route);
  await page.waitForSelector(selector);
}

async function run() {
  const browser = await launchBrowser();
  const errors = [];
  async function fresh(width, height) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(7000);
    page.on("pageerror", err => errors.push(err.message));
    page.on("response", res => { if (res.status() >= 500) errors.push(res.url()); });
    return page;
  }
  try {
    const buyer = await fresh(390, 844);
    await visit(buyer, "wants", "#need-text");
    const requests = [];
    buyer.on("request", r => requests.push([r.method(), r.url(), r.postData()]));
    // 访客加载完页面后断网。只有主动查在售时，才允许带上识别出的条件。
    await buyer.context().setOffline(true);
    await buyer.fill("#need-text", "显示器底座占满书桌，预算80元");
    await buyer.click('[data-act="need-suggest"]');
    assert.match(await buyer.innerText("#need-output"), /单臂显示器支架/);
    await buyer.click('[data-mount="desk"]');
    assert.match(await buyer.innerText(".need-item"), /增高架/);
    assert.match(await buyer.innerText(".need-budget"), /¥80/);
    await buyer.click('[data-mount="clip"]');
    assert.match(await buyer.innerText(".need-item"), /单臂显示器支架/);
    const privateMarker = "LOCAL-ONLY-QX";
    await buyer.fill("#need-text", "宿舍衣柜塞不下了，预算 20-30 元 " + privateMarker);
    await buyer.press("#need-text", "Enter");
    assert.match(await buyer.innerText("#need-output"), /折叠收纳箱/);
    assert.equal(requests.length, 0, "识别应当在浏览器本地完成");
    await buyer.context().setOffline(false);
    await buyer.click('[data-act="need-search"]');
    await buyer.waitForSelector('.gcard[data-nav="#/goods/G05"]');
    assert.equal(await buyer.inputValue("#filter-q"), "收纳箱");
    assert.match(await buyer.innerText(".need-active"), /¥20 – ¥30/);
    await buyer.click('[data-sort="priceDesc"]');
    await buyer.waitForSelector('.gcard[data-nav="#/goods/G05"]');
    const lastFeed = requests.map(([, url]) => new URL(url)).filter(url => url.searchParams.get("q") === "收纳箱").pop();
    assert.equal(lastFeed.searchParams.get("status"), "onSale");
    assert.equal(lastFeed.searchParams.get("minPrice"), "20");
    assert.equal(lastFeed.searchParams.get("maxPrice"), "30");
    assert.equal(lastFeed.searchParams.get("sort"), "priceDesc");
    await buyer.click('[data-act="need-clear"]');
    await buyer.waitForSelector('.gcard[data-nav="#/goods/G05"]');
    assert.equal(await buyer.locator(".need-active").count(), 0);
    assert.ok(!JSON.stringify(requests).includes(privateMarker), "原句不应发往服务器");
    const storage = await buyer.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    assert.ok(!storage.includes(privateMarker), "原句不应留在浏览器存储");
    console.log("[PASS] 断网识别、私密原句不进入查询与存储、主动搜索和在售商品结果");

    await visit(buyer, "wants", "#need-text");
    await buyer.fill("#need-text", "随便看看");
    await buyer.click('[data-act="need-suggest"]');
    assert.match(await buyer.innerText("#need-output"), /手动写求购/);
    await buyer.fill("#need-text", "熄灯后在上铺看书，怕影响室友，预算 20 到 40 元");
    assert.equal(await buyer.innerText("#need-output"), "");
    await buyer.click('[data-act="need-suggest"]');
    assert.match(await buyer.innerText("#need-output"), /充电夹灯/);
    await buyer.click('[data-act="need-search"]');
    await buyer.waitForSelector('.empty [data-act="need-draft"]');
    assert.match(await buyer.innerText(".empty"), /暂时没有符合条件/);
    await buyer.click('[data-act="need-draft"]');
    await login(buyer, "13812340000");
    await buyer.waitForSelector("#f-pmin");
    assert.equal(await buyer.inputValue("#f-title"), "充电夹灯");
    assert.equal(await buyer.inputValue("#f-pmin"), "20");
    assert.equal(await buyer.inputValue("#f-pmax"), "40");
    assert.equal(await buyer.inputValue("#f-desc"), "");
    await buyer.fill("#f-desc", "调光 <暖色> & USB");
    await buyer.click('[data-mode="sell"]');
    assert.equal(await buyer.inputValue("#f-title"), "");
    assert.equal(await buyer.inputValue("#f-desc"), "");
    await buyer.click('[data-mode="want"]');
    assert.equal(await buyer.inputValue("#f-desc"), "调光 <暖色> & USB");
    assert.ok(!requests.some(([method, url]) => method === "POST" && url.endsWith("/api/wants")));
    await buyer.fill("#f-title", "可调光的充电夹灯");
    await buyer.fill("#f-pmin", "50");
    await buyer.click('[data-act="pub-submit"]');
    assert.match(await buyer.innerText('[data-f="price"] .emsg'), /最低价/);
    await buyer.fill("#f-pmin", "15");
    await buyer.click('[data-act="pub-submit"]');
    await buyer.waitForSelector('[data-want-filter="mine"].on');
    const own = buyer.locator('.want-card').filter({ hasText: "可调光的充电夹灯" });
    assert.equal(await own.locator(".wc-desc").innerText(), "调光 <暖色> & USB");
    assert.equal(await buyer.locator('[data-label="夹灯"]').count(), 0);
    const posts = requests.filter(([method, url]) => method === "POST" && url.endsWith("/api/wants"));
    assert.equal(posts.length, 1);
    assert.deepEqual(JSON.parse(posts[0][2]), { title: "可调光的充电夹灯", description: "调光 <暖色> & USB", rangeMin: 15, rangeMax: 40 });
    console.log("[PASS] 访客登录回跳、双模式草稿、编辑确认、原句不公开和本人排除");

    const seller = await fresh(1366, 900);
    await visit(seller, "publish", "#lg-phone");
    await login(seller, "13912342210");
    await seller.fill("#f-title", "转让一盏床头夹灯");
    await seller.click('[data-act="seller-needs"]');
    await seller.waitForSelector("#seller-needs-output li");
    assert.match(await seller.innerText("#seller-needs-output"), /1 位同学在找「夹灯」/);
    assert.match(await seller.innerText("#seller-needs-output"), /¥15 — ¥40/);
    await seller.fill("#f-title", "同济高数第七版");
    assert.equal(await seller.textContent("#seller-needs-output"), "");
    await visit(seller, "wants", "#need-text");
    assert.equal(await seller.locator('[data-want-id="W01"]').count(), 1);
    await seller.click('[data-act="need-campus"]');
    assert.equal(await seller.locator('[data-want-id="W01"]').count(), 0);
    await seller.click('[data-label="夹灯"]');
    assert.equal(await seller.locator(".want-card").count(), 1);
    await seller.click("[data-want-chat]");
    await seller.fill("#chat-in", "我有一盏可调光的，能在图书馆面交。");
    assert.match(await seller.innerText(".chat-ctx"), /¥15 — ¥40/);
    await seller.click(".chat-ctx summary");
    assert.match(await seller.innerText(".chat-ctx"), /调光 <暖色> & USB/);
    await Promise.all([
      seller.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/messages") && r.ok()),
      seller.click("[data-chat-send]")
    ]);
    await buyer.reload();
    await own.waitFor();
    assert.equal(await own.locator(".wc-resp b").innerText(), "1");
    await seller.click('[data-act="open-bargain"]');
    assert.match(await seller.innerText("[data-quote] h3"), /求购报价/);
    assert.match(await seller.innerText("[data-quote] .m-sub"), /¥15 — ¥40/);
    await seller.fill("#bg-price", "32.50");
    await seller.click("[data-bg-go]");
    await seller.waitForSelector(".bargain-card");
    assert.match(await seller.innerText(".bargain-card"), /我的报价/);
    assert.match(await seller.innerText(".bargain-card"), /32[.]50/);
    assert.equal(await seller.locator("[data-bargain-order]").count(), 0);
    await buyer.goto(seller.url());
    await buyer.waitForSelector(".bargain-card");
    assert.match(await buyer.innerText(".bargain-card"), /对方报价/);
    assert.match(await buyer.innerText(".bargain-card"), /32[.]50/);
    assert.equal(await buyer.locator("[data-bargain-order]").count(), 0);
    await visit(buyer, "wants", "#need-text");
    assert.equal(await own.locator(".wc-resp b").innerText(), "1");
    await visit(seller, "wants", "#need-text");
    await seller.click('[data-want-filter="open"]');
    await seller.click('[data-want-chat="W02"]');
    await seller.waitForSelector("#chat-in");
    assert.match(await seller.innerText(".chat-ctx"), /显示器支架/);
    await own.locator('[data-act="want-status"]').click();
    await buyer.click("[data-wc-ok]");
    await own.locator('[data-open="true"]').waitFor();
    await visit(seller, "wants", "#need-text");
    assert.equal(await seller.locator('[data-label="夹灯"]').count(), 0);
    await seller.click('[data-want-filter="closed"]');
    assert.equal(await seller.locator('[data-want-chat]').count(), 0);
    await own.locator('[data-open="true"]').click();
    await own.locator('[data-open="false"]').waitFor();
    await seller.reload();
    await seller.waitForSelector('[data-label="夹灯"]');
    console.log("[PASS] 卖家查需求、校区筛选、真实回应、双端报价、关闭移出与恢复");

    const student = await fresh(320, 700);
    await visit(student, "home", ".gcard:not(.skel)");
    await student.fill("#filter-q", "上铺夜读，预算0元");
    await student.press("#filter-q", "Enter");
    await student.click('[data-act="need-draft"]');
    await login(student, "15112348802");
    await student.fill("#vf-no", "202512340981");
    await student.click('[data-act="do-verify"]');
    await student.waitForSelector("#f-pmax");
    assert.equal(await student.inputValue("#f-pmax"), "0");
    assert.equal(await student.inputValue("#f-pmin"), "");
    await student.click('[data-act="pub-submit"]');
    await student.waitForSelector('[data-want-filter="mine"].on');
    assert.match(await student.innerText(".wp-grid"), /¥0/);
    for (const page of [buyer, seller, student]) {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    assert.deepEqual(errors, []);
    console.log("[PASS] 搜索无结果、认证回跳、可不填说明、零元预算和双端布局");
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
