/* 双账号真实页面验证。使用独立的种子库，连接同一套 Spring Boot 服务。 */
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const fs = require("node:fs");
const path = require("node:path");
const base = (process.argv[2] || "http://127.0.0.1:8081").replace(/\/$/, "");
const out = process.env.SCREENSHOT_DIR || path.resolve(__dirname, "../artifacts/screenshots");
const photos = [1, 2].map(i => path.resolve(__dirname, "../frontend/img/goods/g03-" + i + ".jpg"));
const errors = [];
const pages = [];
fs.mkdirSync(out, { recursive: true });

async function open(browser, width, phone) {
  const page = await browser.newPage({
    viewport: { width, height: width < 500 ? 844 : 940 },
    hasTouch: width < 500, isMobile: width < 500, reducedMotion: "reduce"
  });
  pages.push(page);
  page.setDefaultTimeout(8000);
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => { if (r.status() >= 500) errors.push(r.url()); });
  if (phone) {
    await visit(page, "login", "#lg-phone");
    await page.fill("#lg-phone", phone);
    await page.fill("#lg-pwd", "123456");
    await page.check("#lg-agree");
    await page.click("#submit-btn");
    await page.waitForSelector(".campus-shelf .gcard");
  }
  return page;
}

async function visit(page, route, selector) {
  await page.goto(base + "/#/" + route);
  await page.waitForSelector(selector);
}

async function shot(p, label) {
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, label);
  await p.waitForSelector("#toast.show", { state: "detached" });
  await p.screenshot({ path: path.join(out, "market-" + label + ".png"), animations: "disabled" });
}

async function marketChecks(browser) {
  for (const width of [320, 390, 768, 1366]) {
    const p = await open(browser, width);
    await visit(p, "home", ".campus-shelf .gcard");
    const cols = await p.locator(".campus-shelf .col").evaluateAll(items =>
      items.filter(item => item.offsetTop === items[0].offsetTop).length);
    assert.equal(cols, width < 768 ? 2 : width < 992 ? 3 : 4);
    await p.click(width < 720 ? ".market-shortcut" : '.vnav [href="#/market"]');
    await p.waitForSelector("#market-trend svg");
    await p.waitForSelector("#market-share svg");
    await p.click('[data-days="7"]');
    await p.waitForSelector('[data-days="7"][aria-pressed="true"]');
    assert.equal(await p.locator("#market ol li").count(), 7);
    if (await p.locator('[data-anchor="latest"]').count()) {
      await p.click('[data-anchor="latest"]');
      await p.waitForSelector('[data-anchor="today"]');
    }
    await p.waitForSelector("#market-share svg path");
    await shot(p, "history-" + width);
    await p.click('[data-market-cat="CAT-BOOK"]');
    await p.waitForSelector(".campus-shelf .gcard");
    assert.match(await p.innerText(".need-active"), /在售/);
    await p.click('[data-act="need-clear"]');
    await p.waitForSelector(".need-active", { state: "detached" });
    await p.close();
  }
  const fallback = await open(browser, 390);
  await fallback.route("**/echarts.min.js", route => route.abort());
  await visit(fallback, "market", "#market details[open]");
  assert.equal(await fallback.locator("details ol li").count(), 30);
  await fallback.unroute("**/echarts.min.js");
  await fallback.locator(".market-tip [data-market-refresh]").click();
  await fallback.waitForSelector("#market-share svg");
  await fallback.close();
  console.log("[PASS] Bootstrap 2/3/4 列、四档宽度、行情日期、两张图、分类跳转与离线降级重试");
}

async function subscribe(buyer) {
  await buyer.click('.tabbar [data-nav="#/wants"]');
  await buyer.fill("#need-text", "熄灯后在上铺看书，怕影响室友，预算40元");
  await buyer.click('[data-act="need-suggest"]');
  await buyer.waitForSelector(".need-item");
  await shot(buyer, "01-suggest");
  await buyer.click('[data-act="need-draft"]');
  assert.equal(await buyer.inputValue("#f-title"), "充电夹灯");
  assert.equal(await buyer.inputValue("#f-pmax"), "40");
  await buyer.fill("#f-desc", "带调光，灯臂能弯曲");
  await buyer.click('[data-act="pub-submit"]');
  const w = buyer.locator(".want-card").filter({ hasText: "充电夹灯" });
  const id = await w.getAttribute("data-want-id");
  await w.locator("[data-want-match]").click();
  await buyer.waitForSelector("[data-alert-toggle=true]");
  assert.match(await buyer.innerText(".match-content"), /调光/);
  assert.match(await buyer.innerText(".match-content"), /暂时没有/);
  await buyer.click("[data-alert-toggle=true]");
  await buyer.waitForSelector("[data-alert-toggle=false]");
  await shot(buyer, "02-watch");
  await buyer.click("[data-match-close]");
  await buyer.reload();
  await w.locator("[data-want-match]").waitFor();
  assert.match(await w.innerText(), /提醒已开/);
  console.log("[PASS] 场景识别、确认求购、本人核对匹配条件、订阅并刷新回读");
  return id;
}

async function publish(seller) {
  await visit(seller, "publish", "#f-cat");
  await seller.selectOption("#f-cat", "CAT-DORM");
  await seller.click('[data-tag="小家电"]');
  await seller.fill("#f-title", "可调光的充电夹灯");
  await seller.fill("#f-desc", "灯臂可弯，三档亮度，夹子下方有一点磨损。");
  await seller.fill("#f-price", "39.888");
  await seller.click('[data-act="price-reference"]');
  await seller.waitForSelector('#price-reference:has-text("满 3 笔")');
  assert.match(await seller.innerText("#price-reference"), /小家电.*0 笔/);
  assert.equal(await seller.inputValue("#f-price"), "39.888");
  await seller.click('[data-act="pub-submit"]');
  await seller.waitForSelector('[data-f="price"].err');
  await seller.fill("#f-price", "39.99");
  for (let i = 0; i < photos.length; i++) {
    await seller.setInputFiles("#pub-file", photos[i]);
    await seller.waitForSelector('[data-mark-photo="' + i + '"]');
  }
  await seller.click('[data-mark-photo="1"]');
  await seller.waitForSelector("[data-save-marks]:enabled");
  const canvas = seller.locator(".marker-stage canvas");
  const first = await canvas.boundingBox();
  await seller.touchscreen.tap(first.x + first.width * 0.28, first.y + first.height * 0.53);
  await seller.click("[data-save-marks]");
  assert.match(await seller.innerText(".marker-feedback"), /说明/);
  await seller.fill(".marker-items input", "夹子下方轻微磨损");
  const box = await canvas.boundingBox();
  await seller.mouse.move(box.x + box.width * 0.28, box.y + box.height * 0.53);
  await seller.mouse.down();
  await seller.mouse.move(box.x + box.width * 0.67, box.y + box.height * 0.72, { steps: 5 });
  await seller.mouse.up();
  await seller.click("[data-add-center]");
  await seller.locator(".marker-remove").last().click();
  assert.equal(await seller.locator(".marker-items input").count(), 1);
  await shot(seller, "03-canvas");
  await seller.click("[data-save-marks]");
  await seller.reload();
  await seller.waitForSelector('[data-mark-photo="1"]');
  assert.equal(await seller.inputValue("#f-cat"), "CAT-DORM");
  assert.equal(await seller.innerText("[data-tag].on"), "小家电");
  const created = seller.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/api/goods"));
  await seller.click('[data-act="pub-submit"]');
  const response = await (await created).json();
  assert.equal(response.code, 0, response.message);
  const detail = response.data;
  assert.equal(detail.markers.length, 1);
  const mark = detail.markers[0];
  assert.equal(mark.imageUrl, detail.card.images[1]);
  assert.ok(Math.abs(mark.x - 6700) < 100 && Math.abs(mark.y - 7200) < 100, JSON.stringify(mark));
  await seller.waitForSelector("[data-check-mark]");
  const gid = detail.card.id;
  await visit(seller, "me/publish", '[data-edit-goods="' + gid + '"]');
  await seller.click('[data-edit-goods="' + gid + '"]');
  await seller.waitForSelector('[data-mark-photo="1"]');
  await seller.fill("#f-desc", "灯臂可弯，三档亮度可调光，夹子下方轻微磨损，图二有标注。");
  await seller.click('[data-act="pub-submit"]');
  await seller.waitForSelector("[data-check-mark]");
  await shot(seller, "04-published");
  console.log("[PASS] 价格小数校验、双图上传、触屏点按、拖动、说明必填、删除、草稿恢复、编辑保存");
  return gid;
}

async function transact(buyer, seller, wid, gid) {
  await buyer.setViewportSize({ width: 1366, height: 940 });
  const match = buyer.locator('[data-want-match="' + wid + '"]');
  await match.click();
  await buyer.waitForSelector('[data-match-id="' + gid + '"]');
  await shot(buyer, "05-matches");
  await buyer.click("[data-match-close]");
  // Wait for an actual notification, even on a default 15 s scan interval.
  const deadline = Date.now() + 35000;
  await visit(buyer, "messages", ".notice-entry");
  await buyer.click(".notice-entry");
  const notice = buyer.locator(".notice-row").filter({ hasText: "到货提醒" });
  while (Date.now() < deadline) {
    await buyer.waitForSelector(".notice-row");
    if (await notice.count()) break;
    await buyer.waitForTimeout(750);
    await buyer.reload();
  }
  assert.equal(await notice.count(), 1);
  await notice.click();
  await buyer.waitForSelector("[data-check-mark]");
  assert.ok(buyer.url().endsWith("#/goods/" + gid));
  await buyer.click('[data-thumb="1"]');
  await buyer.click("[data-check-mark]");
  await buyer.waitForFunction(() => document.querySelector(".marker-feedback")?.textContent === "");
  assert.match(await buyer.innerText(".marker-description"), /轻微磨损/);
  assert.equal(await buyer.locator("[data-save-marks]").count(), 0);
  await shot(buyer, "06-check");
  await buyer.click("[data-marker-close]");
  console.log("[PASS] 新在售命中、站内到货通知、点开实物、切图、跨端只读验货");

  await visit(seller, "wants", '[data-want-chat="' + wid + '"]');
  await seller.click('[data-want-chat="' + wid + '"]');
  await seller.waitForSelector("#chat-in");
  await seller.click('[data-act="open-bargain"]');
  await seller.waitForSelector('#bg-goods option[value="' + gid + '"]', { state: "attached" });
  await seller.selectOption("#bg-goods", gid);
  assert.equal(await seller.inputValue("#bg-price"), "39.99");
  await seller.fill("#bg-price", "32.50");
  await seller.click("[data-bg-go]");
  await seller.waitForSelector(".offer-item");
  assert.equal(await seller.locator("[data-bargain-order]").count(), 0);
  const chatHash = new URL(seller.url()).hash;
  await visit(buyer, "messages", ".notice-entry");
  await buyer.click('.conv[data-nav="' + chatHash + '"]');
  await buyer.waitForSelector("[data-bargain-order]");
  await shot(buyer, "07-offer");
  await buyer.click("[data-bargain-order]");
  await buyer.waitForSelector(".pay-agreed");
  assert.match(await buyer.innerText(".pay-agreed strong"), /32\.50/);
  await buyer.selectOption("#pay-meet-place", "三食堂门口");
  await buyer.click('[data-go="create"]');
  await buyer.waitForSelector('[data-pay="campus"]');
  assert.match(await buyer.innerText(".modal"), /32\.50/);
  await buyer.click('[data-pay="campus"]');
  await buyer.click('[data-go="pay"]');
  await buyer.waitForSelector('.pay-result .big:has-text("✅")', { timeout: 15000 });
  await buyer.click('[data-go="close"]');
  await buyer.click('[data-what="确认收货"]');
  await buyer.click("[data-confirm-ok]");
  await buyer.waitForSelector('[data-what="提醒对方"]');
  await seller.reload();
  await seller.click('.bargain-card [data-nav^="#/order/"]');
  await seller.click('[data-what="确认已交付"]');
  await seller.click("[data-confirm-ok]");
  await seller.waitForSelector('[data-what="去评价"]');
  await buyer.reload();
  await buyer.waitForSelector('[data-what="去评价"]');
  await shot(buyer, "08-done");
  await visit(buyer, "wants", '[data-want-filter="mine"]');
  await buyer.click('[data-want-filter="mine"]');
  await buyer.waitForSelector('.want-card.closed[data-want-id="' + wid + '"]');
  console.log("[PASS] 卖家选择实物、议价入单、真实回读、模拟支付、买卖双方确认、求购自动关闭");

  await buyer.click('.vnav [href="#/market"]');
  await buyer.waitForSelector("#market-trend svg");
  await buyer.click('[data-days="7"]');
  await buyer.waitForSelector('[data-days="7"][aria-pressed="true"]');
  await buyer.waitForSelector("#market-share svg");
  const summary = await buyer.innerText(".market-kpis");
  assert.match(summary, /32\.50/);
  assert.match(await buyer.locator(".market-legend li").filter({ hasText: "宿舍大件" }).innerText(), /1 单/);
  await shot(buyer, "09-trade");
  await buyer.setViewportSize({ width: 320, height: 760 });
  await buyer.waitForFunction(() => document.querySelector("#market-trend svg").getBoundingClientRect().width < 300);
  await shot(buyer, "10-resize");
  console.log("[PASS] 当天成交金额及分类联动、ECharts 随视口缩放");

  await visit(buyer, "goods/G01", ".d-title");
  await buyer.locator('.actionbar [data-act="chat"]').first().click();
  await buyer.click('[data-act="open-bargain"]');
  await buyer.fill("#bg-price", "25.50");
  await buyer.click("[data-bg-go]");
  await buyer.waitForSelector('.bargain-card .offer-state:has-text("待卖家同意")');
  await visit(seller, "messages", ".conv");
  await seller.click('.conv[data-nav="' + new URL(buyer.url()).hash + '"]');
  await seller.click("[data-accept-offer]");
  await buyer.waitForSelector("[data-bargain-order]", { timeout: 12000 });
  await buyer.click("[data-bargain-order]");
  assert.match(await buyer.innerText(".pay-agreed strong"), /25\.50/);
  await visit(buyer, "market", "#market-share svg");
  assert.equal(await buyer.locator(".pay-modal").count(), 0, "离开会话不得残留上一页的收银台");
  console.log("[PASS] 买家出价、卖家同意、议定价同步及离开页面自动关闭收银台");
}

// 用两个已登录的真实会话再成交四单，让行情与发布定价读取同一批数据库记录。
async function checkPricing(buyer, seller) {
  const catalog = [
    ["CAT-DORM", "小家电", "自习阅读灯", 20, "g03-1"],
    ["CAT-DORM", "小家电", "可折叠桌灯", 49, "g03-2"],
    ["CAT-BOOK", "高数", "高等数学旧教材", 0, "g01-1"],
    ["CAT-DIGI", "耳机", "自用头戴式耳机", 180, "g12-1"]
  ];
  for (const product of catalog) {
    const card = await seller.evaluate(async ([cat, tag, title, price, picture]) => {
      const photo = await (await fetch("img/goods/" + picture + ".jpg")).blob();
      const file = new File([photo], picture + ".jpg", { type: "image/jpeg" });
      const { url } = await window.api.uploads(file);
      const result = await window.api.goods.publish({
        cat, tag, title, price, description: "课程测试商品，用于验证同类成交统计", images: [url]
      });
      return result.card;
    }, product);
    assert.equal(card.status, "onSale");
    const order = await buyer.evaluate(async id => {
      const date = new Date(Date.now() + 86400000);
      const meetAt = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") +
        "-" + String(date.getDate()).padStart(2, "0") + " 14:30";
      const deal = await window.api.orders.create(id, "三食堂门口", meetAt);
      await window.api.orders.pay(deal.id, "campus");
      await window.api.orders.confirm(deal.id);
      return deal.id;
    }, card.id);
    assert.equal((await seller.evaluate(id => window.api.orders.confirm(id), order)).status, "done");
  }
  await buyer.setViewportSize({ width: 1366, height: 1100 });
  // 刷新中仍可阅读上一份报告，等新响应和新图都就绪再断言。
  const refreshed = buyer.waitForResponse(r => new URL(r.url()).pathname === "/api/market");
  await buyer.click(".market-bar [data-market-refresh]");
  assert.equal((await (await refreshed).json()).data.count, 5);
  await buyer.waitForSelector('#market[aria-busy="false"] #market-share svg');
  const kpis = await buyer.locator(".market-kpis .col").allInnerTexts();
  assert.match(kpis[0], /完成交易\s*5\s*单/);
  assert.match(kpis[1], /281\.50/);
  assert.match(kpis[2], /免费赠送\s*1\s*单/);
  assert.match(await buyer.locator(".market-legend li").filter({ hasText: "宿舍大件" }).innerText(), /60\.0%/);
  assert.match(await buyer.innerText(".market-reference"), /32\.50/);
  await shot(buyer, "11-mix");
  await visit(seller, "publish", "#f-cat");
  await seller.selectOption("#f-cat", "CAT-DORM");
  await seller.click('[data-tag="小家电"]');
  await seller.fill("#f-price", "36.80");
  await seller.click('[data-act="price-reference"]');
  await seller.waitForSelector("#price-reference strong");
  assert.match(await seller.innerText("#price-reference"), /3 笔.*32\.50/);
  assert.equal(await seller.inputValue("#f-price"), "36.80");
  await seller.click('[data-tag="收纳"]');
  assert.doesNotMatch(await seller.innerText("#price-reference"), /32\.50/);
  console.log("[PASS] 三类共五单，收费、赠送和占比正确，卖家查价不改写输入，切换标签重置参考");
}

async function run() {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
  try {
    await marketChecks(browser);
    const buyer = await open(browser, 390, "13812340000");
    const seller = await open(browser, 390, "13912342210");
    const wid = await subscribe(buyer);
    const gid = await publish(seller);
    await transact(buyer, seller, wid, gid);
    await checkPricing(buyer, seller);
    assert.deepEqual(errors, []);
  } catch (err) {
    for (const [n, p] of pages.entries()) {
      if (!p.isClosed()) await p.screenshot({ path: path.join(out, "market-debug-" + n + ".png") }).catch(() => {});
    }
    throw err;
  } finally {
    await browser.close();
  }
}

run().catch(err => { console.error(err); process.exitCode = 1; });
