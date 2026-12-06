/* 同窗集 · 功能演示录屏
   用 Playwright 真开浏览器、真点真打字，录成 webm，再用 ffmpeg 转 mp4。
   画面右下角常驻字幕条（模块编号 ＋ 模块名 ＋ 一句话说明），
   点击处会有一圈涟漪，让"有人在操作"这件事看得见。
   跑法：NODE_PATH=... node tools/_record.js
*/
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

const BASE = "http://127.0.0.1:8081";
const ROOT = path.resolve(__dirname, "..");
const VIDEO = path.join(ROOT, "artifacts/video");
const RAW = path.join(VIDEO, "raw");
const SHOTS = path.join(ROOT, "artifacts/screenshots");

fs.mkdirSync(RAW, { recursive: true });

const CURSOR_CSS = `
#__cap{position:fixed;left:0;right:0;bottom:0;z-index:2147483600;pointer-events:none;
  padding:22px 26px 18px;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;
  background:linear-gradient(180deg,rgba(18,16,12,0) 0%,rgba(18,16,12,.86) 42%,rgba(18,16,12,.94) 100%)}
#__cap .c-top{display:flex;align-items:center;gap:10px}
#__cap .c-no{font-size:11.5px;font-weight:800;letter-spacing:.14em;color:#FFD43B;
  border:1.6px solid #FFD43B;border-radius:6px;padding:1px 8px;line-height:1.7}
#__cap .c-t{font-size:17.5px;font-weight:800;letter-spacing:.3px}
#__cap .c-s{margin:7px 0 0;font-size:13.5px;line-height:1.62;color:#F3EDE2;opacity:.94;max-width:78ch}
@keyframes __rip{0%{transform:translate(-50%,-50%) scale(.25);opacity:.95}
  100%{transform:translate(-50%,-50%) scale(2.5);opacity:0}}
#__rip{position:fixed;width:26px;height:26px;border-radius:50%;z-index:2147483601;pointer-events:none;
  border:2.4px solid #00C16E;background:rgba(0,193,110,.22);animation:__rip .5s ease-out forwards}
`;

let step = 0;
function log(msg) {
  step++;
  console.log(String(step).padStart(3, "0") + "  " + msg);
}

async function decorate(page) {
  await page.addStyleTag({ content: CURSOR_CSS }).catch(() => {});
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

/* 平滑移动鼠标 → 画一圈涟漪 → 按下抬起 */
async function tap(page, sel, opts) {
  const o = opts || {};
  const loc = page.locator(sel).first();
  await loc.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
  const box = await loc.boundingBox().catch(() => null);
  if (!box) return false;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y, { steps: o.steps || 16 });
  await page.waitForTimeout(o.hover || 260);
  await page.evaluate(
    ({ x, y }) => {
      const d = document.createElement("div");
      d.id = "__rip";
      d.style.left = x + "px";
      d.style.top = y + "px";
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 520);
    },
    { x, y }
  );
  await page.mouse.down();
  await page.waitForTimeout(70);
  await page.mouse.up();
  await page.waitForTimeout(o.after || 700);
  return true;
}

async function wheel(page, total, times) {
  const n = times || 4;
  for (let i = 0; i < n; i++) {
    await page.mouse.wheel(0, total / n);
    await page.waitForTimeout(180);
  }
}

async function type(page, sel, text, delay) {
  const loc = page.locator(sel).first();
  await loc.click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(180);
  await loc.fill("").catch(() => {});
  await loc.type(text, { delay: delay || 34 });
}

async function login(page, phone, pwd) {
  await page.goto(BASE + "/#/login");
  await page.waitForTimeout(700);
  if (await page.locator("#lg-phone").count()) {
    await page.click('[data-login-mode="password"]').catch(() => {});
    await page.waitForTimeout(250);
    await page.fill("#lg-phone", phone || "13812340000");
    await page.fill("#lg-pwd", pwd || "123456");
    await page.check("#lg-agree");
    await page.click("#submit-btn");
    await page.waitForFunction(() => location.hash !== "#/login", null, { timeout: 20000 });
    await page.waitForTimeout(900);
  }
}

async function go(page, hash) {
  await page.goto(BASE + "/" + hash);
  await page.waitForTimeout(1200);
  await decorate(page);
}

/* ---------------- 桌面版：主片 ---------------- */
async function shootDesktop(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: RAW, size: { width: 1280, height: 720 } },
    deviceScaleFactor: 1
  });
  const page = await ctx.newPage();
  const video = page.video();
  await login(page);
  await decorate(page);

  /* 00 片头 */
  await go(page, "#/home");
  await cap(page, "00", "同窗集 · 校园二手交易平台",
    "成都东软学院「Java Web 应用开发」期中项目　·　HTML5 双端（手机 / 桌面）");
  await page.waitForTimeout(3200);
  log("片头");

  /* 01 首页 */
  await cap(page, "01", "首页 · 先给商品，再给分类",
    "首屏就是商品流：大图 + 标题 + 价格 + 成色标签。顶部一条筛选带按品类切换，右侧可按专业、成色继续收窄。");
  await page.waitForTimeout(2400);
  await tap(page, '[data-cat="CAT-BOOK"]', { after: 1600 });
  await cap(page, "01", "首页 · 按品类筛选",
    "切到「教材」：整条商品流只留这一类。品类不是入口跳转，而是同一页内的筛选，来回切不丢滚动位置。");
  await page.waitForTimeout(2200);
  await tap(page, '[data-cat="CAT-DIGITAL"]', { after: 1500 });
  await page.waitForTimeout(1800);
  await tap(page, '[data-cat="all"]', { after: 1200 });
  log("首页");

  /* 02 商品详情 */
  await tap(page, '[data-nav^="#/goods/"]', { after: 1900 });
  await cap(page, "02", "商品详情 · 一屏说清能不能买",
    "左边主图 ＋ 缩略条，右边标题、价格、成色参数、卖家信誉。操作按钮就在价格下面：收藏、聊一聊、立即购买。");
  await page.waitForTimeout(2400);
  await wheel(page, 280, 3);
  await cap(page, "02", "商品详情 · 分类参数与卖家",
    "每个品类有自己的专属字段（教材看版次、数码看电池健康），下面接卖家信誉与「资金托管」说明。");
  await page.waitForTimeout(2200);
  await tap(page, '[data-act="fav"]', { after: 1400 });
  await cap(page, "02", "商品详情 · 收藏与举报",
    "收藏即时入库，个人中心的「我的收藏」会跟着变；有问题点举报，走同一套工单。");
  await tap(page, '[data-report="goods"]', { after: 1100 });
  await page.waitForTimeout(1600);
  await page.keyboard.press("Escape").catch(() => {});
  await page.locator("[data-bg-x]").click({ timeout: 2500 }).catch(() => {});
  await page.waitForTimeout(700);
  log("详情");

  /* 03 发布闲置 */
  await go(page, "#/publish");
  await cap(page, "03", "发布闲置 · 四段填完就能挂上去",
    "模式票根先选「我要卖 / 我要求购」，下面是带编号的四段：实拍图 → 这是什么 → 定个价 → 补充说明。");
  await page.waitForTimeout(2400);
  await tap(page, '[data-mode="want"]', { after: 1500 });
  await cap(page, "03", "发布 · 切到求购",
    "同一个页面承担两种发布：切「求购」后图集消失、编号重排，字段跟着模式换，避免两套表单各写一遍。");
  await page.waitForTimeout(2200);
  await tap(page, '[data-mode="sell"]', { after: 1200 });

  await type(page, "#f-title", "ThinkPad 65W 电源适配器（含线）");
  await page.waitForTimeout(400);
  await type(page, "#f-price", "85");
  await page.waitForTimeout(300);
  await type(page, "#f-desc", "去年买的原装电源，接口无松动，线材完好。东校区图书馆门口面交，可当场试。");
  await page.waitForTimeout(500);
  const img = path.join(ROOT, "frontend", "img", "goods", "g13-1.jpg");
  if (fs.existsSync(img)) {
    await page.setInputFiles("#pub-file", img).catch(() => {});
    await page.waitForTimeout(1400);
  }
  await cap(page, "03", "发布 · 右侧实时预览",
    "右栏「发布后长这样」跟着打字实时变：封面、标题、价格。不用发出去再回来改。");
  await page.waitForTimeout(2600);
  await wheel(page, 240, 2);
  await cap(page, "03", "发布 · 价格是本页最重的元素",
    "¥ 与输入框合成一张价签，聚焦时换绿色硬投影；没传图会进「待补图」，72 小时内必须补（BR07）。");
  await page.waitForTimeout(2200);
  await tap(page, '[data-act="pub-submit"]', { after: 2600 });
  log("发布闲置");

  /* 04 求购广场 */
  await go(page, "#/wants");
  await cap(page, "04", "求购广场 · 一堵需求墙",
    "一条需求一张纸片：价位是主角，署名与响应数垫底。页头三枚计数贴纸都是实时算的，不是写死的文案。");
  await page.waitForTimeout(2800);
  await tap(page, '[data-want-filter="all"]', { after: 1600 });
  await cap(page, "04", "求购广场 · 筛选与排序",
    "进行中 / 全部 / 已关闭，外加「响应最多」排序；已关闭的纸片整体降一档，不跟还在等货的抢注意力。");
  await page.waitForTimeout(2300);
  await tap(page, '[data-want-filter="open"]', { after: 1200 });
  await tap(page, ".wp-add", { after: 2000 });
  await cap(page, "04", "求购广场 · 墙尾直接发一条",
    "墙尾那张虚线空位卡既是补位，也是第二处发布入口——点进去就是求购模式的发布页。");
  await page.waitForTimeout(1900);
  await type(page, "#f-title", "求一本《计算机网络》第七版");
  await page.waitForTimeout(300);
  await type(page, "#f-pmin", "20");
  await type(page, "#f-pmax", "35");
  await page.waitForTimeout(300);
  await type(page, "#f-desc", "要第七版，有笔记也行，最好是上学期用过的。可当面验收。");
  await page.waitForTimeout(600);
  await cap(page, "04", "求购 · 价位写成区间",
    "求购允许只填一边，或者写成 20—35 的区间；没有分类专属字段，说明写在正文里就够。");
  await page.waitForTimeout(2000);
  await tap(page, '[data-act="pub-submit"]', { after: 2600 });
  log("求购广场");

  /* 05 私聊 */
  await go(page, "#/messages");
  await cap(page, "05", "私聊 · 会话列表",
    "会话按最后一条消息排序，未读数在底栏角标上也有一份。点开任意一条进入单聊。");
  await page.waitForTimeout(2300);
  await tap(page, ".conv", { after: 1900 });
  await cap(page, "05", "私聊 · 卡片式消息",
    "自己发的靠右、对方靠左；顶部挂当前商品，聊着不会忘了在聊哪一件。");
  await page.waitForTimeout(2000);
  await type(page, "#chat-in", "电源还在吗？今晚七点图书馆门口可以面交吗？", 26);
  await page.waitForTimeout(500);
  await tap(page, "[data-chat-send]", { after: 1700 });
  await cap(page, "05", "私聊 · 发出即入库",
    "发出去就落库并回填气泡；对方在「消息」里能看到未读角标。");
  await page.waitForTimeout(2000);
  log("私聊");

  /* 06 订单 */
  await go(page, "#/me/orders");
  await cap(page, "06", "我的订单 · 身份与状态两道筛",
    "身份用分段控件（全部 / 我买到的 / 我卖出的），状态六个标签一行横滑，不再换行吃掉半屏。");
  await page.waitForTimeout(2400);
  await tap(page, '[data-order-role="seller"]', { after: 1600 });
  await page.waitForTimeout(1600);
  await tap(page, ".ord-card", { after: 2000 });
  await cap(page, "06", "订单详情 · 模拟托管",
    "金额旁一直标着「模拟」，订单详情写清下一步该干什么：待付款 → 待面交 → 待收货 → 已完成。");
  await page.waitForTimeout(2400);
  log("订单");

  /* 07 个人中心 ＋ 四子页 */
  await go(page, "#/me");
  await cap(page, "07", "个人中心 · 一总览 ＋ 四子页",
    "资料卡下面是四个可点的数字，再往下四张入口卡。页面本身不放列表，点进去才是各自的一页。");
  await page.waitForTimeout(2600);
  await tap(page, '.hub-card[data-nav="#/me/publish"]', { after: 2000 });
  await cap(page, "07", "我的发布 · 上架 / 补图 / 编辑 / 删除",
    "每件商品一张三段式卡：状态筛选在顶，待补图的警告整条通栏，四个操作平分一行。");
  await page.waitForTimeout(2400);
  await go(page, "#/me");
  await tap(page, '.hub-card[data-nav="#/me/favs"]', { after: 2000 });
  await cap(page, "07", "我的收藏 · 失效项也不悄悄消失",
    "卡片墙；已售出或下架的压暗一半并盖一枚贴纸说明原因，回头还能找到当时看中的那件。");
  await page.waitForTimeout(2400);
  await go(page, "#/me");
  await tap(page, '.hub-card[data-nav="#/me/credit"]', { after: 2000 });
  await cap(page, "07", "信誉明细 · 分数与流水分开看",
    "上面一张分数卡，下面流水与评价各收在一张纸里，行间虚线分隔——不是每条都套一个描边盒子。");
  await page.waitForTimeout(2400);
  log("个人中心");

  /* 08 设置与通知 */
  await go(page, "#/settings");
  await cap(page, "08", "设置 · 账号、通知、隐私分区",
    "同一个表单里按组切开，危险操作（注销）单独一块，不跟常规开关混在一起。");
  await page.waitForTimeout(2300);
  await go(page, "#/notices");
  await cap(page, "08", "系统通知 · 有历史、可一键已读",
    "订单、审核、举报三类通知都留档；未读角标与「全部已读」共用同一个计数。");
  await page.waitForTimeout(2300);
  log("设置与通知");

  /* 09 片尾 */
  await go(page, "#/home");
  await cap(page, "09", "同窗集 · 五个模块，一条闭环",
    "首页 → 详情 → 私聊 → 订单 → 信誉：发布与求购是两条入口，托管与评价是信任的两端。　Spring Boot ＋ MySQL ＋ 原生 HTML5 双端。");
  await page.waitForTimeout(3600);
  log("片尾");

  /* 关页面 → 录像落盘到临时目录 → 拷贝出来。不要用 saveAs（会挂），
     也不要等到 browser.close()（临时目录会被清） */
  const out = path.join(VIDEO, "同窗集-功能演示-桌面.webm");
  const tmpPath = await video.path();
  await page.waitForTimeout(400);
  await page.close();
  await new Promise(function (r) { setTimeout(r, 900); });
  fs.copyFileSync(tmpPath, out);
  await ctx.close();
  return out;
}

/* ---------------- 手机版：副片 ---------------- */
async function shootMobile(browser) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: RAW, size: { width: 390, height: 844 } },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true
  });
  const page = await ctx.newPage();
  const video = page.video();
  await login(page);
  await decorate(page);

  await go(page, "#/home");
  await cap(page, "M1", "手机端 · 底栏五个页签",
    "首页 / 求购广场 / 发布 / 消息 / 我的。第二个页签从「分类」换成了求购广场——分类能力首页的筛选带已经有了。");
  await page.waitForTimeout(2800);

  await tap(page, '[data-nav^="#/goods/"]', { after: 1900 });
  await cap(page, "M2", "手机端 · 商品详情",
    "主图 4:3、缩略条在下面；操作条固定在底部，正文底部留了 86px，不压住最后一行字。");
  await page.waitForTimeout(2500);
  await wheel(page, 300, 3);
  await page.waitForTimeout(1800);

  await go(page, "#/wants");
  await cap(page, "M3", "手机端 · 求购广场",
    "一条需求一屏可见两条；纸片高矮自然错落，墙尾一张虚线空位卡收尾。");
  await page.waitForTimeout(2500);

  await go(page, "#/publish");
  await cap(page, "M4", "手机端 · 发布页",
    "手机上没有右侧预览栏（那栏只在 ≥960 出现），四段照样是四张编号纸片。");
  await type(page, "#f-title", "宿舍折叠衣架 十只装");
  await page.waitForTimeout(400);
  await type(page, "#f-price", "12");
  await page.waitForTimeout(1200);

  await go(page, "#/me");
  await cap(page, "M5", "手机端 · 个人中心",
    "四个数字可点，下面 2×2 四张竖版入口卡；点进去是独立的一页，返回回到这里。");
  await page.waitForTimeout(2600);
  await tap(page, '.hub-card[data-nav="#/me/orders"]', { after: 2000 });
  await cap(page, "M5", "手机端 · 我的订单",
    "三段式卡：单号与状态一行、图与标题一行、金额与操作一行。手机上终于是读得下去的两列，而不是被挤成一列。");
  await page.waitForTimeout(2500);

  const out = path.join(VIDEO, "同窗集-功能演示-手机.webm");
  const tmpPath = await video.path();
  await page.waitForTimeout(400);
  await page.close();
  await new Promise(function (r) { setTimeout(r, 900); });
  fs.copyFileSync(tmpPath, out);
  await ctx.close();
  return out;
}

(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const d = await shootDesktop(browser);
    console.log("桌面：", d);
  } catch (e) {
    console.log("桌面录制出错：", e.message);
  }
  try {
    const m = await shootMobile(browser);
    console.log("手机：", m);
  } catch (e) {
    console.log("手机录制出错：", e.message);
  }
  await browser.close();
  console.log("done");
})();
