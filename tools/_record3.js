/* 同窗集 · 功能演示录制（配音优先版）
   流程：先跑 tools/_tts.py 生成每段旁白；本脚本按每段旁白的实际时长安排画面停留，
   并把每段的开始时间写进 artifacts/video/timeline.json，供 tools/_build.py 把配音贴回画面对应位置。

   跑法：NODE_PATH=... node tools/_record3.js
*/
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

const BASE = "http://127.0.0.1:8081";
const ROOT = path.resolve(__dirname, "..");
const VID = path.join(ROOT, "artifacts/video");
const MOBILE = process.argv.includes("--mobile");
const SCENE_FILE = MOBILE ? "scenes-mobile.json" : "scenes.json";
const OUT_WEBM = path.join(VID, MOBILE ? "同窗集-功能演示-手机.webm" : "同窗集-功能演示-桌面.webm");
const TIMELINE = path.join(VID, MOBILE ? "timeline-mobile.json" : "timeline.json");
const VP = MOBILE ? { width: 390, height: 844 } : { width: 1280, height: 720 };

const SCENES = JSON.parse(fs.readFileSync(path.join(VID, SCENE_FILE), "utf8"));
const DUR = JSON.parse(fs.readFileSync(path.join(VID, "audio", MOBILE ? "durations-mobile.json" : "durations.json"), "utf8"));

const CSS = `
/* 桌面字幕压在底部；手机端固定操作条也在底部，字幕改到顶部，别把要讲的东西盖住 */
#__cap{position:fixed;left:0;right:0;z-index:2147483600;pointer-events:none;
  padding:16px 24px 12px;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;
  ${MOBILE
    ? "top:0;padding-top:14px;background:linear-gradient(180deg,rgba(18,16,12,.95),rgba(18,16,12,.78) 55%,rgba(18,16,12,0))"
    : "bottom:0;background:linear-gradient(180deg,rgba(18,16,12,0),rgba(18,16,12,.80) 45%,rgba(18,16,12,.93) 100%)"}}
#__cap .c-top{display:flex;align-items:center;gap:9px}
#__cap .c-no{font-size:10.5px;font-weight:800;letter-spacing:.12em;color:#FFD43B;
  border:1.4px solid #FFD43B;border-radius:5px;padding:0 6px;line-height:1.65}
#__cap .c-t{font-size:16px;font-weight:800;letter-spacing:.2px}
#__cap .c-s{margin:5px 0 0;font-size:12px;line-height:1.45;color:#EFE8DC;opacity:.9;max-width:92ch}
@keyframes __rip{0%{transform:translate(-50%,-50%) scale(.25);opacity:.95}100%{transform:translate(-50%,-50%) scale(2.4);opacity:0}}
#__rip{position:fixed;width:26px;height:26px;border-radius:50%;z-index:2147483601;pointer-events:none;
  border:2.4px solid #00C16E;background:rgba(0,193,110,.22);animation:__rip .48s ease-out forwards}
`;

let t0 = 0;
const elapsed = () => (Date.now() - t0) / 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function decorate(page) {
  await page.addStyleTag({ content: CSS }).catch(() => {});
}

async function cap(page, no, title, sub) {
  await page.evaluate(
    ({ no, title, sub }) => {
      let el = document.getElementById("__cap");
      if (!el) {
        el = document.createElement("div");
        el.id = "__cap";
        (document.body || document.documentElement).appendChild(el);
      }
      el.innerHTML =
        '<div class="c-top"><span class="c-no">' + no + "</span>" +
        '<span class="c-t">' + title + "</span></div>" +
        '<p class="c-s">' + sub + "</p>";
    },
    { no, title, sub }
  );
}

async function tap(page, sel, o) {
  const opt = o || {};
  const loc = page.locator(sel).first();
  /* 选择器写错时不要等默认 30s：先数一下，没有就跳过（否则整段画面会空转） */
  if ((await page.locator(sel).count()) === 0) {
    console.log("    ! 找不到 " + sel + "（已跳过）");
    return false;
  }
  await loc.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
  const box = await loc.boundingBox({ timeout: 1500 }).catch(() => null);
  if (!box) return false;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y, { steps: 12 });
  await sleep(opt.hover == null ? 200 : opt.hover);
  await page.evaluate(
    ({ x, y }) => {
      const d = document.createElement("div");
      d.id = "__rip";
      d.style.left = x + "px";
      d.style.top = y + "px";
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 500);
    },
    { x, y }
  );
  await page.mouse.down();
  await sleep(60);
  await page.mouse.up();
  await sleep(opt.after == null ? 500 : opt.after);
  return true;
}

async function hover(page, sel, hold) {
  if ((await page.locator(sel).count()) === 0) {
    console.log("    ! 找不到 " + sel + "（已跳过）");
    return false;
  }
  const loc = page.locator(sel).first();
  const box = await loc.boundingBox({ timeout: 1500 }).catch(() => null);
  if (!box) return false;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 });
  await sleep(hold || 500);
  return true;
}

async function wheel(page, dy, steps) {
  const n = steps || 3;
  for (let i = 0; i < n; i++) {
    await page.mouse.wheel(0, dy / n);
    await sleep(150);
  }
}

async function typeInto(page, sel, text, delay) {
  const loc = page.locator(sel).first();
  await loc.click({ timeout: 4000 }).catch(() => {});
  await sleep(120);
  await loc.fill("").catch(() => {});
  await loc.type(text, { delay: delay || 30 });
}

async function go(page, hash) {
  await page.goto(BASE + "/" + hash);
  await sleep(900);
  await decorate(page);
}

/* ---------------- 各场景的动作 ---------------- */
const ACTS = {
  async intro(page) {
    await go(page, "#/home");
    await sleep(500);
    await wheel(page, 70, 2);
  },

  async map(page) {
    await hover(page, '[data-cat="CAT-BOOK"]', 700);
    await tap(page, '[data-cat="CAT-BOOK"]', { after: 800 });
    await tap(page, '[data-cat="all"]', { after: 600 });
    await hover(page, '[data-nav="#/wants"]', 700);
    await tap(page, '[data-nav="#/wants"]', { after: 900 });
    await tap(page, ".logo", { after: 900 });
  },

  async publish(page) {
    await go(page, "#/publish");
    /* 先把分类选成「同校数码」：专属字段跟着变，也和下面填的电源适配器对得上 */
    const cat = page.locator("#f-cat");
    if (await cat.count()) {
      await cat.selectOption("CAT-DIGI").catch(() => {});
      await sleep(700);
    }
    await typeInto(page, "#f-title", "ThinkPad 65W 电源适配器（含线）", 26);
    await typeInto(page, "#f-price", "85", 40);
    await typeInto(page, "#f-desc", "原装电源，接口无松动，线材完好。东校区图书馆门口面交，可当场试。", 16);
    const img = path.join(ROOT, "frontend", "img", "goods", "g13-1.jpg");
    if (fs.existsSync(img)) {
      await page.setInputFiles("#pub-file", img).catch(() => {});
      await sleep(900);
    }
    await hover(page, ".pub-pv", 900);          // 指一下右侧预览
    await wheel(page, 120, 2);
    await tap(page, '[data-act="pub-submit"]', { after: 1500 });
  },

  async home(page) {
    await go(page, "#/home");
    await sleep(400);
    await tap(page, '[data-cat="CAT-BOOK"]', { after: 800 });
    await tap(page, '[data-cat="CAT-DIGI"]', { after: 800 });
    await tap(page, '[data-cat="CAT-DORM"]', { after: 700 });
    await tap(page, '[data-cat="all"]', { after: 600 });
  },

  async detail(page) {
    /* 首页里有一份 0 尺寸的同名卡（给另一断点用的），必须只点可见的那张 */
    await tap(page, '[data-nav^="#/goods/"]:visible', { after: 1200 });
    await wheel(page, 150, 2);
    await tap(page, '[data-act="fav"]', { after: 700 });
    await tap(page, '[data-report="goods"]', { after: 700 });
    await page.keyboard.press("Escape").catch(() => {});
    await page.locator("[data-bg-x]").click({ timeout: 1800 }).catch(() => {});
    await sleep(400);
  },

  async chat(page) {
    await go(page, "#/messages");
    await tap(page, ".conv", { after: 1100 });
    await typeInto(page, "#chat-in", "电源还在吗？今晚七点图书馆门口可以面交吗？", 22);
    await sleep(300);
    await tap(page, "[data-chat-send]", { after: 900 });
  },

  async buy(page) {
    await go(page, "#/goods/G01");
    await tap(page, '[data-act="buy"]', { after: 900 });
    await page.waitForSelector("#pay-meet", { timeout: 6000 }).catch(() => {});
    await page.fill("#pay-meet", "图书馆一楼大厅 · 19:00").catch(() => {});
    await sleep(600);
    await tap(page, '[data-go="create"]', { after: 900 });
    await page.waitForSelector('[data-go="pay"]', { timeout: 6000 }).catch(() => {});
    await sleep(700);
    await tap(page, '[data-go="pay"]', { after: 600 });
    await page.waitForSelector('.pay-result .big:has-text("✅")', { timeout: 15000 }).catch(() => {});
    await sleep(900);
    await tap(page, '[data-go="close"]', { after: 900 });
  },

  async orders(page) {
    await go(page, "#/me/orders");
    await tap(page, '[data-order-role="buyer"]', { after: 800 });
    await tap(page, '[data-order-role="all"]', { after: 700 });
    await hover(page, '[data-order-status="pendingMeet"]', 600);
    await hover(page, ".ord-card", 700);
  },

  async credit(page) {
    await go(page, "#/me/credit");
    await wheel(page, 130, 2);
    await hover(page, ".ms-score", 700);
  },

  async wants(page) {
    await go(page, "#/wants");
    await tap(page, '[data-want-filter="all"]', { after: 900 });
    await hover(page, ".wc-price", 700);
    await tap(page, '[data-want-filter="open"]', { after: 700 });
    await tap(page, ".wp-add", { after: 1200 });
    await sleep(600);
    await go(page, "#/wants");
  },

  async me(page) {
    await go(page, "#/me");
    await hover(page, ".hub-card", 600);
    await tap(page, '.hub-card[data-nav="#/me/publish"]', { after: 1200 });
    await wheel(page, 90, 2);
    await go(page, "#/me");
    await hover(page, '.hub-card[data-nav="#/me/favs"]', 700);
  },

  /* ---- 手机版（390×844）---- */
  async m_home(page) {
    await go(page, "#/home");
    await sleep(400);
    await tap(page, '.tabbar .tab:nth-child(2)', { after: 900 });
    await sleep(600);
    await tap(page, '.tabbar .tab:nth-child(1)', { after: 800 });
    await wheel(page, 160, 2);
  },

  async m_detail(page) {
    /* 挑一件有实拍图的（G01），别落在"待补图"那件上，否则演示的是缺图提示 */
    await tap(page, '[data-nav="#/goods/G01"]:visible', { after: 1300 });
    await wheel(page, 260, 2);
    await sleep(500);
  },

  async m_me(page) {
    await go(page, "#/me");
    await sleep(500);
    await tap(page, '.hub-card[data-nav="#/me/orders"]', { after: 1200 });
    await sleep(600);
    /* 订单详情是 noTab 页，底部页签不存在：直接回「我的」（等同于点面包屑返回） */
    await go(page, "#/me");
    await sleep(700);
    await hover(page, '.hub-card[data-nav="#/me/favs"]', 800);
  },

  async outro(page) {
    await go(page, "#/home");
    await sleep(400);
  },
};

(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });

  /* 先登录一次拿 storageState：正式录制从首页开始，不让登录框出现在片子里 */
  const ctx0 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p0 = await ctx0.newPage();
  await p0.goto(BASE + "/#/login");
  await sleep(600);
  if (await p0.locator("#lg-phone").count()) {
    await p0.click('[data-login-mode="password"]').catch(() => {});
    await sleep(200);
    await p0.fill("#lg-phone", "13812340000");
    await p0.fill("#lg-pwd", "123456");
    await p0.check("#lg-agree");
    await p0.click("#submit-btn");
    await p0.waitForFunction(() => location.hash !== "#/login", null, { timeout: 20000 });
    await sleep(700);
  }
  const state = await ctx0.storageState();
  await ctx0.close();

  const ctx = await browser.newContext(Object.assign({
    viewport: VP,
    storageState: state,
    recordVideo: { dir: path.join(VID, "raw"), size: VP },
    deviceScaleFactor: MOBILE ? 2 : 1,
  }, MOBILE ? { isMobile: true, hasTouch: true } : {}));
  const page = await ctx.newPage();
  const video = page.video();
  t0 = Date.now();                       // 录像从上下文创建那一刻起算
  await decorate(page);

  const timeline = [];
  for (const sc of SCENES) {
    const start = elapsed();
    await cap(page, sc.id, sc.title, sc.sub);
    const narr = DUR[sc.id] || 8;
    const actStart = elapsed();
    try {
      const fn = (MOBILE ? ACTS["m_" + sc.acts] : ACTS[sc.acts]) || ACTS[sc.acts];
      if (fn) await fn(page);
    } catch (e) {
      console.log("  ! 场景动作出错", sc.id, e.message);
    }
    const actCost = elapsed() - actStart;
    if (actCost > narr + 2) console.log("    ! 动作耗时 " + actCost.toFixed(1) + "s，超过配音", sc.id);
    await decorate(page);
    await cap(page, sc.id, sc.title, sc.sub);
    const target = narr + (sc.tail == null ? 0.6 : sc.tail);
    while (elapsed() - start < target) await sleep(120);
    const end = elapsed();
    timeline.push({ id: sc.id, start: round(start), end: round(end), narr: narr });
    console.log(
      "  " + sc.id + "  画面 " + round(start).toFixed(1) + "–" + round(end).toFixed(1) +
      "s（" + round(end - start).toFixed(1) + "s）｜配音 " + narr.toFixed(1) + "s"
    );
  }

  const tmpPath = await video.path();
  await sleep(300);
  await page.close();
  await sleep(1000);
  fs.copyFileSync(tmpPath, OUT_WEBM);
  fs.writeFileSync(TIMELINE, JSON.stringify(timeline, null, 1), "utf8");
  await ctx.close();
  await browser.close();
  console.log("done ->", OUT_WEBM);
})();

function round(n) {
  return Math.round(n * 1000) / 1000;
}
