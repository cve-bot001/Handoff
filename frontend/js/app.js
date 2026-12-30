/* ============================================================
 * app.js —— 同窗集（实现层）
 *
 * 主流程：登录 → 首页商品流 → 商品详情 → 发布 → 私聊 → 个人中心 → 订单/模拟收银台
 * 数据全部来自后端真实接口（见 js/api.js），页面骨架与配色严格对齐《同窗集-页面设计详情/底图》。
 *
 * 落进代码里的口径（对应《页面设计规范.md》与《01-横切规则与状态总表.md》）：
 *  - 未录入 null 显示「—」＋「新同学」，绝不定格成 0（U04 陈屿）；真实的 0 要显示成 ¥0（G15）；
 *  - 凡涉及资金流的金额旁都带「模拟」标识（BR14）；
 *  - 校验失败：红边之下必有红字，且点名到字段；输入一律保留；
 *  - 模拟支付可失败（Q09）：402 ＋ 请求号 ＋ 可重试，失败是「有回执的失败」，不是一句「操作失败」；
 *  - 加载中 / 空结果 / 失败是三种不同画法，且不只靠颜色区分（图标＋文案＋出路各不相同）；
 *  - 议价 3 轮上限（BR13）；单商品同时只有一个有效订单（Q06）；
 *  - 身份只认服务端会话：前端任何地方都不声明「我是谁」（BR01／BR11）。
 * ============================================================ */
(function () {
  "use strict";

  var app = document.getElementById("app");

  /* ============================================================
   * 一、全局状态
   * ============================================================ */
  var S = {
    me: null,          // 当前登录用户（UserView）；null = 访客（S01：访客可浏览）
    meView: null,      // /api/me 的聚合结果（四个数字、通知、两个未读数）
    categories: [],    // /api/meta/categories（发布页字段随分类联动都由它驱动，前端不写死字段名）
    meetPlaces: [],    // /api/meta/meet-places（BR04 校内公共面交地点白名单）
    badges: { m: 0, n: 0 },
    cateCounts: null,  // 分类页各品类的在卖件数（发一次货就作废重取）
    pending: null,     // 被拦截的页面：登录成功后回到它（S01 异常验收，不是丢回首页）
    bootError: null
  };

  /* 页内局部状态：同页内切换不该丢（与底图「回到原页、保留输入」的口径一致） */
  var ui = {
    homeCat: "all",
    homeQ: "",          // 首页搜索关键词（后端 q 参数，标题/描述 LIKE）
    homeAvailable: false,
    homeNeed: null,     // 用户主动选择找物建议后，用原预算搜在售商品
    homeTag: "",        // 首页标签筛选（后端 tag 参数）
    homeSort: "latest",
    scrollFeed: false,  // 点分类/排序/搜索后把商品区滚进视野，别让人以为没反应
    homeCaret: null,    // 输入框光标位置：重排后还回原位，不在中间改字时光标跳末尾
    lastCompact: false, // 上一帧是否是「筛选态」：进入筛选时自动滚到商品区
    myGoodsFilter: "all",  // 我的发布：全部 / 在售 / 待补图 / 交易中 / 已下架（前端过滤，最多 50 条）
    orderRole: "all",     // 订单：全部 / 我买到的 / 我卖出的（后端 role 参数）
    orderStatus: "all",   // 订单：五档状态筛选（前端过滤，订单量小）
    homeItems: [],        // 首页已加载的商品（累积，用于「加载更多」）
    homePage: 0,
    homeTotal: 0,
    homeKey: "",          // 当前筛选组合；变了就重置累积
    homeQuery: null,
    wantFilter: "open",   // 求购页：进行中 / 全部 / 已关闭 / 我的
    wantSort: "latest",   // 求购页：最新 / 响应最多
    wantCache: [],        // 求购列表缓存（筛选排序在前端做，不重复请求）
    wantLocal: false,     // 仅汇总本校区公开需求
    wantGroup: "",        // 从汇总展开的物品
    needText: "",         // 只在求购广场当前页保留
    needResult: null,
    pendingWant: null,    // 登录和认证期间仅保留待确认品名和预算
    pubMode: "sell",
    pubTag: "",
    pubMarkers: [],
    pubImages: [],      // 发布页已上传成功的商品图 url（≤3，与后端 MAX_IMAGES 一致）
    pubDraft: null,     // 发布页草稿（标题/价格/描述/专属字段）：整页重绘时据此回填，不丢输入
    otherDraft: null,   // 两种发布模式各自保留草稿，避免把求购说明带到出售页
    editId: null,       // 正在编辑的商品 id（非空时发布页切成编辑模式）
    editData: null,     // 编辑时预加载的详情（避免表单先空后填）
    chatId: null,
    chatTimer: null,     // 聊天轮询定时器（离开会话必须停，否则后台一直请求）
    from: null,          // 进入商品详情时的来处列表（首页/分类/求购…）
    sellerFrom: null,    // 进入卖家主页时的上一页（通常是商品详情）
    lastRoute: null,     // 上一次渲染的路由：同页重渲染时不再跳回顶部
    loginMode: "password"
  };

  var renderToken = 0;   // 请求时序保护：慢响应不许覆盖后到的新页面

  /* ============================================================
   * 二、小工具
   * ============================================================ */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function money(text) {
    // 后端给的是「已格式化好的金额文本」（¥0 / ¥1,180 / —），这里只把 ¥ 拆出来单独上色
    var t = String(text == null ? "—" : text);
    if (t.charAt(0) === "¥") return '<span class="cur">¥</span>' + esc(t.slice(1));
    return esc(t);
  }
  function el(html) {
    var d = document.createElement("div");
    d.innerHTML = html.trim();
    return d.firstElementChild;
  }
  function toast(msg) {
    var t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove("show"); }, 2400);
  }

  var ICONS = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H6m5-6-6 6 6 6"/></svg>',
    book: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="8" y="7" width="32" height="34" rx="3"/><line x1="16" y1="16" x2="32" y2="16"/><line x1="16" y1="23" x2="32" y2="23"/><line x1="16" y1="30" x2="26" y2="30"/></svg>',
    tablet: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="10" y="6" width="28" height="36" rx="4"/><line x1="19" y1="36" x2="29" y2="36"/></svg>',
    lamp: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M14 30 L24 10 L34 30 Z"/><line x1="24" y1="30" x2="24" y2="40"/><line x1="16" y1="40" x2="32" y2="40"/></svg>',
    box: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M8 16 L24 8 L40 16 L40 34 L24 42 L8 34 Z"/><path d="M8 16 L24 24 L40 16"/><line x1="24" y1="24" x2="24" y2="42"/></svg>',
    bike: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="11" cy="33" r="7"/><circle cx="37" cy="33" r="7"/><path d="M11 33 L20 18 L32 18 L37 33 M20 18 L27 33"/></svg>',
    earphone: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 28 V22 a12 12 0 0 1 24 0 v6"/><rect x="9" y="26" width="7" height="12" rx="3"/><rect x="32" y="26" width="7" height="12" rx="3"/></svg>',
    headphone: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M10 30 V26 a14 14 0 0 1 28 0 v4"/><rect x="7" y="28" width="8" height="13" rx="3"/><rect x="33" y="28" width="8" height="13" rx="3"/></svg>',
    plug: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="14" y="6" width="20" height="24" rx="4"/><line x1="20" y1="30" x2="20" y2="40"/><line x1="28" y1="30" x2="28" y2="40"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 11 L12 4 L20 11 V20 H4 Z"/></svg>',
    want: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10.2v3.6a1 1 0 0 0 1 1h2.2l5.3 3.2V6L7.2 9.2H5a1 1 0 0 0-1 1Z"/><path d="M16.2 9.6a3.6 3.6 0 0 1 0 4.8"/><path d="M18.8 7a7.2 7.2 0 0 1 0 10"/></svg>',
    cate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>',
    msg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5 H20 V17 H9 L4 21 Z"/></svg>',
    me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21 C4 16 20 16 20 21"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5 H20 V16 H9 L4 20 Z"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 20 C5 14 4 9 7.5 6.5 C10 5 12 7 12 8.5 C12 7 14 5 16.5 6.5 C20 9 19 14 12 20 Z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="6"/><line x1="16" y1="16" x2="21" y2="21"/></svg>'
  };

  /* 封面符号：后端 cover 字段是符号名，这里转成「类目色底 ＋ 大号符号」（观感增强，规格底图仍是灰框） */
  var PH = {
    book_stack: "📚", box: "📦", tablet: "📱", lamp: "💡", bike: "🚲",
    earphone: "🎧", headphone: "🎧", plug: "🔌", washer: "🧺"
  };
  var PH_CAT = {
    book_stack: "book", box: "dorm", tablet: "digi", lamp: "dorm", bike: "dorm",
    earphone: "digi", headphone: "digi", plug: "digi", washer: "dorm"
  };
  /* 封面符号 → 站点内的真实照片。
     用于「只有 cover 符号、没有 images 数组」的地方：订单快照、聊天上下文卡片。
     （商品自己的实拍图优先，见 imgbox 的第一分支） */
  var PHOTO = {
    book_stack: "/img/goods/g01-1.jpg", box: "/img/goods/g05-1.jpg",
    tablet: "/img/goods/g04-1.jpg", lamp: "/img/goods/g03-1.jpg",
    bike: "/img/goods/g06-1.jpg", earphone: "/img/goods/g07-1.jpg",
    headphone: "/img/goods/g12-1.jpg", washer: "/img/goods/g11-1.jpg"
  };
  /**
   * 封面渲染：有实拍图（goods.images）直接用 <img>；没有才走「影棚背景纸」占位
   * （多层渐变＋高光＋斜纹＋大号商品符号，别让卡片看起来像没做完）。
   * cover 是后端的符号名，未知符号走线性图标（虚线加号槽也是这条路）。
   */
  function imgbox(cover, cls, images) {
    if (images && images.length) {
      return '<div class="imgbox real ' + (cls || "") + '">' +
        '<img src="' + esc(images[0]) + '" alt="商品实拍图" loading="lazy"></div>';
    }
    if (PHOTO[cover]) {   // 只有符号名时给真实照片，别在订单/聊天里退回占位图
      return '<div class="imgbox real ' + (cls || "") + '">' +
        '<img src="' + PHOTO[cover] + '" alt="商品图" loading="lazy"></div>';
    }
    if (!PH[cover]) {   // 未知封面 / 虚线加号槽：保留线性图标，不硬编一个 emoji 出来
      return '<div class="imgbox ' + (cls || "") + '">' + (ICONS[cover] || ICONS.box) + "</div>";
    }
    return '<div class="imgbox cat-' + PH_CAT[cover] + " " + (cls || "") + '"><span class="ph">' + PH[cover] + "</span></div>";
  }

  /* ============================================================
   * 确定性头像
   *
   * 为什么是「生成」而不是「上传」：后端只给了 peerAvatarText（昵称首字），
   * 库里没有任何头像图，本项目也没有图片上传。所以这里按「昵称 ＋ 用户 id」
   * 生成一张确定性的几何头像 —— 同一个人永远得到同一张图，不需要后端、
   * 不需要网络、不占存储。取色限制在方案 C 的纸色调色板附近，
   * 十条色相都压过饱和，避免一屏头像互相打架。
   *
   * 形状（方块 / 圆点 / 圆角块）与图案都由哈希决定，
   * 所以即便两个人撞了颜色，图案也不会一样。
   * ============================================================ */
  var AV_COLORS = [
    ["#A74444", "#F7E7E7"], ["#A9762F", "#FAF2E6"], ["#4A6B54", "#E9F1EC"],
    ["#3F5B7A", "#EAF0F6"], ["#6B5580", "#F0EAF4"], ["#6E6B3A", "#F1F0E4"],
    ["#A9663E", "#F8EDE6"], ["#4F6E70", "#E8F1F1"], ["#8E4A5E", "#F6E9EE"],
    ["#5C5A55", "#F0EFEC"]
  ];
  function hash32(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h >>> 0;
  }
  /** 返回一张 5×5 左右镜像的确定性头像（内联 SVG，随主题走）
   *  badge 有值时在右上角挂一个未读角标（.avatar 本身是 position:relative） */
  function avatarHtml(name, seed, cls, badge) {
    var key = String(seed || name || "?");
    var h = hash32(key);
    var pal = AV_COLORS[h % AV_COLORS.length];
    var fg = pal[0], bg = pal[1];
    var shape = h % 3;                       // 0 方块 / 1 圆点 / 2 圆角块
    // 取哈希里的 15 位决定 5×5 的左半 3 列（其余镜像）
    var bits = (h >>> 3) ^ (h >>> 11);
    var cell = 11.6, x0 = 21, y0 = 21;
    var out = "";
    for (var r = 0; r < 5; r++) {
      for (var c = 0; c < 3; c++) {
        var idx = r * 3 + c;
        if (!((bits >>> (idx % 15)) & 1)) continue;
        var cols = (c === 2) ? [2] : [c, 4 - c];   // 第 3 列是中线，不镜像
        for (var k = 0; k < cols.length; k++) {
          var cc = cols[k];
          var x = x0 + cc * cell, y = y0 + r * cell, s = cell - 1.6;
          if (shape === 1) {
            out += '<circle cx="' + (x + s / 2).toFixed(1) + '" cy="' + (y + s / 2).toFixed(1) +
                   '" r="' + (s / 2).toFixed(1) + '"/>';
          } else if (shape === 2) {
            out += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + s.toFixed(1) +
                   '" height="' + s.toFixed(1) + '" rx="3"/>';
          } else {
            out += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + s.toFixed(1) +
                   '" height="' + s.toFixed(1) + '"/>';
          }
        }
      }
    }
    if (!out) {   // 极小概率：一个格子都没亮，补一个中心点，别给一张纯色图
      out = '<circle cx="50" cy="50" r="13"/>';
    }
    return '<div class="avatar ' + (cls || "") + '" title="' + esc(name || "") + '" aria-label="' +
      esc(name || "") + '的头像"><svg viewBox="0 0 100 100" role="img">' +
      '<circle cx="50" cy="50" r="50" fill="' + bg + '"/>' +
      '<g fill="' + fg + '" opacity=".92">' + out + "</g></svg>" +
      (badge ? '<span class="dot">' + esc(badge) + "</span>" : "") + "</div>";
  }


  /* 状态标签：颜色分级只是辅助，文案才是主角（不许只靠颜色区分） */
  var GOODS_TAG = {
    onSale: "ok", reserved: "warn", soldOut: "neutral", offShelf: "neutral", needPhoto: "danger"
  };
  var ORDER_TAG = {
    pendingPay: "warn", pendingMeet: "info", pendingReceive: "warn", done: "ok", canceled: "neutral"
  };
  function statusTag(status, label, kind) {
    var map = kind === "order" ? ORDER_TAG : GOODS_TAG;
    var cls = map[status] || "neutral";
    return '<span class="tag ' + cls + '">' + esc(label || status) + "</span>";
  }
  function repBadge(u) {
    // 「未录入 ≠ 0 分」：null → 破折号 ＋ 新同学；真实的 0 → 走数值分级
    if (!u) return "";
    if (u.reputation == null) {
      return '<span class="tag neutral">信誉 — · 新同学</span>';
    }
    var cls = u.reputation >= 80 ? "ok" : (u.reputation >= 60 ? "info" : "danger");
    return '<span class="tag ' + cls + '">信誉 ' + u.reputation + " · " + esc(u.level || "") + "</span>";
  }

  /* ---------- 顶栏账号菜单：把「我是谁」与「设置入口」放在一处 ----------
     数据全部来自 /api/me 的会话结果；没登录就不生成这个面板。 */
  function userPopHtml() {
    if (!S.me) return "";
    var u = S.me;
    var st = (S.meView && S.meView.stats) || {};
    function num(v) { return v == null ? "—" : v; }
    var verify = u.verify === "verified"
      ? '<span class="tag ok">' + esc(u.verifyLabel || "已认证") + "</span>"
      : '<span class="tag warn">' + esc(u.verifyLabel || "未认证") + "</span>";
    return '<div class="user-pop" id="user-pop" hidden>' +
      '<div class="up-head">' + avatarHtml(u.nickname, u.id, "lg") +
        '<div class="up-id"><b>' + esc(u.nickname) + '</b>' +
          '<div class="up-badges">' + verify + '<span>' + esc(u.campus || "") + "</span></div>" +
          '<div class="up-rep">' + repBadge({ reputation: u.reputation, level: u.level }) + "</div>" +
        "</div></div>" +
      '<div class="up-stats">' +
        "<div><b>" + num(st.onSale) + "</b><span>在售</span></div>" +
        "<div><b>" + num(st.doneOrders) + "</b><span>成交</span></div>" +
        "<div><b>" + num(st.favorites) + "</b><span>收藏</span></div>" +
        "<div><b>" + (u.reputation == null ? "—" : u.reputation) + "</b><span>信誉</span></div>" +
      "</div>" +
      '<div class="up-menu">' +
        '<button data-nav="#/me"><span class="ic">👤</span>个人中心</button>' +
        '<button data-nav="#/me/publish"><span class="ic">📦</span>我的发布</button>' +
        '<button data-nav="#/me/orders"><span class="ic">🧾</span>我的订单</button>' +
        '<button data-nav="#/me/favs"><span class="ic">♡</span>我的收藏</button>' +
      "</div>" +
      '<div class="up-list">' +
        '<button data-nav="#/settings"><span class="ic">⚙️</span>账户设置<span class="sub">›</span></button>' +
        '<button data-nav="#/seller/' + esc(u.id) + '"><span class="ic">🏠</span>我的主页<span class="sub">›</span></button>' +
        '<button data-act="logout" class="danger"><span class="ic">🚪</span>退出登录<span class="sub">›</span></button>' +
      "</div></div>";
  }

  /* ---------- 三种状态：加载中 / 空结果 / 失败（画法各不相同，且都给出路） ---------- */
  function blockLoading(text) {
    return '<div class="empty"><div class="ic">⏳</div><b>' + esc(text || "正在加载…") + "</b>" +
      '<div style="color:var(--text3);font-size:14px">数据来自服务端，请稍候</div></div>';
  }
  function blockEmpty(icon, title, hint, actHtml) {
    return '<div class="empty"><div class="ic">' + icon + "</div><b>" + esc(title) + "</b>" +
      (hint ? '<div style="color:var(--text3);font-size:14px">' + esc(hint) + "</div>" : "") +
      (actHtml ? '<div class="act">' + actHtml + "</div>" : "") + "</div>";
  }
  function blockError(e, retryAct) {
    return '<div class="empty"><div class="ic">⚠️</div><b>加载失败</b>' +
      '<div style="color:var(--text2);font-size:14px">' + esc(e && e.message ? e.message : "请稍后重试") + "</div>" +
      '<div class="act"><button class="btn ghost sm" data-act="' + (retryAct || "retry") + '">重试</button></div></div>';
  }

  /* ============================================================
   * 三、外壳
   * ============================================================ */
  function shell(inner, opt) {
    opt = opt || {};

    var who = S.me ? S.me.nickname : null;
    var avatar = S.me
      ? '<button class="avbtn" data-act="user-menu" title="账号菜单" aria-label="账号菜单" aria-haspopup="true">' +
        avatarHtml(who, S.me.id, "", S.badges.n) + "</button>"
      : '<button class="avbtn" data-nav="#/login" title="去登录" aria-label="去登录">' + avatarHtml("登") + "</button>";

    var topbar =
      '<div class="topbar">' +
      (opt.home
        ? '<span class="logo">同</span><span class="brand">同窗集</span>' +
          '<span class="spacer"></span><button class="market-shortcut" data-nav="#/market">校园行情 ↗</button>'
        : (opt.bare ? '<span class="logo">同</span><span class="brand">同窗集</span>'
                    : '<button class="tb-btn" data-nav="' + esc(opt.back || parentOf(location.hash)) + '">' + ICONS.back + '返回</button><b>' + esc(opt.title || "") + "</b>")) +
      '<span class="spacer"></span>' +
      (opt.search !== false && !opt.home ? '<button class="tb-btn" data-act="search">' + ICONS.search + " 搜索</button>" : "") +
      avatar +
      "</div>";
    if (opt.noTop) topbar = "";   // 聊天页自带页内顶栏（返回＋头像＋昵称），不需要全局那条

    /* 桌面 v1 顶部导航（CSS ≥720px 才显示）：主行＝logo＋居中大搜索＋消息＋发布＋头像；
       页签行＝分类＋求购。账号入口（我的发布/设置/退出）只在点头像弹出的菜单里，不再重复。 */
    var vnav = "";
    if (!opt.noTop) {
      var vSearch = opt.home
        ? '<div class="vsearch">' + ICONS.search +
          '<input id="home-q" placeholder="搜教材、数码、宿舍大件…" value="' + esc(ui.homeQ || "") + '" aria-label="搜索商品">' +
          '<button data-act="home-search">搜索</button></div>'
        : "";
      var msgDot = S.badges.m ? '<span class="dot">' + S.badges.m + "</span>" : "";
      var onHome = location.hash.indexOf("#/home") === 0;
      var onWants = location.hash.indexOf("#/wants") === 0;
      var catTabs = '<a data-cat="all" data-home-reset class="' + (onHome && ui.homeCat === "all" ? "on" : "") + '">首页</a>' +
        S.categories.map(function (c) {
          return '<a data-cat="' + esc(c.id) + '" class="' + (onHome && ui.homeCat === c.id ? "on" : "") + '">' + esc(c.name) + "</a>";
        }).join("") +
        '<a data-nav="#/wants" class="' + (onWants ? " on" : "") + '">求购广场</a>' +
        '<a href="#/market" class="' + (location.hash === "#/market" ? "on" : "") + '">校园行情</a>';
      vnav = '<div class="vnav"><div class="vwrap vnav-main">' +
        '<div class="logo" data-nav="#/home" data-home-reset><span class="logo-mark">同</span>' +
        '<span class="logo-txt"><b>同窗集</b><i>校园好物流转</i></span></div>' +
        vSearch +
        '<div class="nav-act">' +
        '<span class="icon-btn" data-nav="#/messages" title="消息">' + ICONS.chat + msgDot + "</span>" +
        '<button class="btn-pub" data-nav="#/publish">' + ICONS.plus + "发布闲置</button>" +
        avatar +
        "</div></div>" +
        /* 页签行在所有站点页都渲染：否则各页顶部高度不一样，内容起始位置忽上忽下 */
        '<div class="vwrap vnav-tabs">' + catTabs + "</div>" + "</div>";
    }

    /* 第二个页签 2026-11-16 由「分类」换成「求购广场」：
       分类能力首页的筛选带已经有了，求购却只能在首页底部找一条入口，
       位置让给真正缺入口的那个。 */
    var tabs = [
      ["#/home", "home", "首页"], ["#/wants", "want", "求购广场"], ["FAB", "plus", "发布"],
      ["#/messages", "chat", "消息"], ["#/me", "me", "我的"]
    ];
    var tabbar = '<div class="tabbar">' + tabs.map(function (t) {
      if (t[0] === "FAB") {
        return '<div class="fab-slot"><button class="fab" data-nav="#/publish" aria-label="发布">' + ICONS.plus + "</button></div>";
      }
      /* 必须精确到「这一页」：不能只比前缀——"#/messages" 也是以 "#/me" 开头，
         结果点「消息」时「消息」和「我的」同时高亮（2026-11-16 cave 报的） */
      var h = location.hash || "#/home";
      var on = (h === t[0] || h.indexOf(t[0] + "/") === 0) ? " on" : "";
      var bdg = t[0] === "#/messages" && S.badges.m ? '<span class="bdg">' + S.badges.m + "</span>" : "";
      var homeReset = t[0] === "#/home" ? " data-home-reset" : "";
      return '<button class="tab' + on + '" data-nav="' + t[0] + '"' + homeReset + ">" +
        ICONS[t[1]] + esc(t[2]) + bdg + "</button>";
    }).join("") + "</div>";

    var crumbHtml = opt.crumb;
    if (opt.crumb !== false && !crumbHtml && !opt.home && !opt.noTop && opt.title) {
      crumbHtml = autoCrumb(opt.title);
    }

    var body = opt.raw ? inner
      : '<div class="page' + (opt.noTab ? " no-tab" : "") + (opt.home ? " home-page" : "") +
        (opt.navTabs ? " has-tabs" : "") + '">' +
        (crumbHtml ? '<div class="crumb-bar">' + crumbHtml + "</div>" : "") + inner + "</div>";
    app.innerHTML = vnav + topbar + body + (opt.noTab ? "" : tabbar) + userPopHtml();

    if (opt.after) opt.after();
  }

  /* ============================================================
   * 四、接口调用与错误处理
   * ============================================================ */
  function needLogin(h) {
    return h === "#/publish" || h.indexOf("#/edit/") === 0 || h === "#/messages" ||
      h === "#/notices" ||
      h.indexOf("#/chat") === 0 ||
      h.indexOf("#/me") === 0 || h === "#/credit" ||
      h === "#/settings" || h === "#/history" || h.indexOf("#/order/") === 0 ||
      h.indexOf("#/admin") === 0;   // 管理端：未登录先引导登录，非管理员由服务端 403
  }
  /**
   * 页面父级：所有「返回」都回父页面，不再用 history.back()。
   * 浏览器历史在直达链接、刷新、登录跳转之后不可控（轻则回到登录页，重则 about:blank），
   * 所以父级必须显式推导出来。详情/卖家页的父级是「来处列表」，其余是固定层级。
   */
  function parentOf(h) {
    h = h || location.hash || "#/home";
    /* 卖家主页是从商品详情（或列表）点进去的：父级就是上一页；
       商品详情的父级是「来处列表」，不随详情互跳而改变 */
    if (h.indexOf("#/seller/") === 0) return ui.sellerFrom || ui.from || "#/home";
    if (h.indexOf("#/goods/") === 0) return ui.from || "#/home";
    if (h.indexOf("#/chat") === 0) return "#/messages";
    if (h === "#/notices") return "#/messages";
    if (h.indexOf("#/me/") === 0) return "#/me";         // 我的发布 / 订单 / 收藏 / 信誉 → 个人中心
    if (h === "#/settings" || h === "#/history" || h.indexOf("#/order/") === 0 || h.indexOf("#/edit/") === 0) return "#/me";
    if (h.indexOf("#/admin/") === 0) return "#/admin";
    if (h === "#/admin") return "#/me";
    return "#/home";
  }

  /** 替换当前历史条目再渲染：登录成功、保存成功这类「完成态」用它，返回不会退回已完成的表单 */
  function replaceHash(h) {
    if (location.hash === h) { route(); return; }
    if (history.replaceState) history.replaceState(null, "", h);
    else location.hash = h;
    route();
  }

  function nav(h) {
    if (needLogin(h) && !S.me) {
      S.pending = h;                       // 记住本来要去哪，登录后送回来（S01）
      toast("这个动作需要先登录");
      location.hash = "#/login";
      return;
    }
    /* 进详情/卖家页时记住来处（首页/分类/求购/聊天…），返回才有确定的目的地；
       详情之间互相跳转不覆盖来处，避免「返回」一层层退商品 */
    if (h.indexOf("#/seller/") === 0 && location.hash.indexOf("#/seller/") !== 0) {
      ui.sellerFrom = location.hash || "#/home";          // 卖家主页：回上一页（多半是商品详情）
    }
    if (h.indexOf("#/goods/") === 0 && !/^#\/(goods|seller)\//.test(location.hash || "#/home")) {
      ui.from = location.hash || "#/home";                // 商品详情：回来源列表
    }
    if (location.hash === h) {   // 已在同一页（例如从消息页点同一个会话）：手动重渲染
      route();
      return;
    }
    location.hash = h;
  }
  /** 统一的失败处理：401 一律回到登录页并记住来处；其余把后端那句人话原样说给用户 */
  function fail(e, prefix) {
    if (e && e.isAuth) {
      clearSessionState();
      S.pending = location.hash;
      location.hash = "#/login";
      toast("登录状态已失效，请重新登录");
      return;
    }
    toast((prefix ? prefix + "：" : "") + (e && e.message ? e.message : "操作失败"));
  }
  function refreshBadges() {
    if (!S.me) { S.badges = { m: 0, n: 0 }; return Promise.resolve(); }
    var userId = S.me.id;
    return api.me.view().then(function (v) {
      if (!S.me || S.me.id !== userId) return;
      S.meView = v;
      S.me = v.user;
      S.badges = { m: v.unreadMessages, n: v.unreadNotices };
    }).catch(function () { /* 徽标刷新失败不打断主流程 */ });
  }

  /* WebSocket 实时推送回调钩子：ws.js 只做「叫醒」，拉库与渲染仍走这里 */
  window.__tcj = {
    refreshBadges: refreshBadges,
    syncChat: function () { syncChatMessages(); },
    syncOrder: function () {
      // 正在看订单详情时，收到通知（如对方确认 / 超时）自动刷新，不用手动 F5
      var h = location.hash || "";
      if (h.indexOf("#/order/") === 0) route();
    },
    onWsStatus: function (up) { ui.wsOnline = !!up; }
  };

  /* ============================================================
   * 五、P01 登录与注册
   *   密码登录或注册，种子账号仅供隔离演示环境使用。
   *   第三方登录整体撤下（cave 拍板）：Q03 本就未接入，挂着「敬请期待」反而占地方。
   *   布局：桌面左图右表（图上压刊头），手机上图收成顶部横幅。
   * ============================================================ */
  /* ============================================================
   * P01 登录与注册 —— 表单校验链（第五周《用户登录功能前端实现》教学点全部落地）
   *   ① <form novalidate>：关浏览器原生提示，JS 统一校验
   *   ② 校验函数返回错误文案（'' = 通过）
   *   ③ 字段级错误 role="alert" ＋ aria-invalid 同步给读屏器
   *   ④ 提交时一次性展示全部错误，焦点跳到第一个出错字段
   *   ⑤ 提交中状态：按钮禁用＋文案，防重复提交
   *   ⑥ input 时清掉该字段的旧错误；blur 时就地校验，问题尽早暴露
   *   ⑦ 显示/隐藏密码切换（aria-pressed）
   *   ⑧ 整体提示 role="status" aria-live="polite"
   * 与课件示例的差别：账号校验走真实后端（fetch），不在前端写死演示账号。
   * ============================================================ */
  var FORM_RULES = {
    "lg-phone": function (v) {
      if (!v) return "请输入手机号";
      if (!/^1[3-9]\d{9}$/.test(v)) return "手机号需为 11 位数字（1 开头）";
      return "";
    },
    "lg-nick": function (v) {
      if (!v) return "请输入昵称";
      if (!/^[\u4e00-\u9fa5A-Za-z0-9_]{2,12}$/.test(v)) return "昵称需为 2—12 个字（中文、字母、数字或下划线）";
      return "";
    },
    "lg-pwd": function (v) {
      if (!v) return "请输入密码";
      if (v.length < 6 || v.length > 32) return "密码需为 6—32 位";
      return "";
    }
  };

  function loginPage() {
    /* 已登录还打开登录页，说明是从历史里退回来的：直接送回原目标或首页 */
    if (S.me) {
      var back = S.pending || "#/home";
      S.pending = null;
      replaceHash(back);
      return;
    }
    var mode = ui.loginMode;
    var isReg = mode === "register";

    var tabs = [["password", "密码登录"], ["register", "注册"]]
      .map(function (t) {
        return '<button data-login-mode="' + t[0] + '" class="' + (mode === t[0] ? "on" : "") + '">' + t[1] + "</button>";
      }).join("");

    var phone = '<div class="field" data-f="phone"><label for="lg-phone">手机号</label>' +
      '<input id="lg-phone" name="username" type="tel" inputmode="numeric" maxlength="11" autocomplete="username" placeholder="11 位手机号，例 13812340000">' +
      '<div class="emsg" role="alert"></div></div>';

    var pwdRow = '<div class="field" data-f="pwd"><label for="lg-pwd">密码</label>' +
      '<div class="pwd-row">' +
      '<input id="lg-pwd" name="password" type="password" autocomplete="' + (isReg ? "new-password" : "current-password") + '" placeholder="6—32 位">' +
      '<button type="button" class="pwd-toggle" id="toggle-password" aria-label="显示密码" aria-pressed="false">显示</button></div>' +
      '<div class="emsg" role="alert"></div></div>';

    /* 用户协议（含校园交易公约）：登录与注册都必须勾选（cave 2026-10-19 的口径） */
    var agree = '<label class="agree"><input type="checkbox" id="lg-agree">' +
      "<span>我已阅读并同意<a class=\"agr-link\" data-act=\"show-agreement\">《同窗集用户协议》</a>" +
      '<span class="agr-sub">（含校园交易公约）</span></span></label>' +
      '<div class="emsg" id="lg-agree-err">请先阅读并勾选同意《同窗集用户协议》</div>';

    var fields;
    if (mode === "password") {
      fields = phone + pwdRow;
    } else {
      fields = phone +
        '<div class="field" data-f="nickname"><label for="lg-nick">昵称</label>' +
        '<input id="lg-nick" name="nickname" maxlength="12" autocomplete="nickname" placeholder="2—12 个字">' +
        '<div class="emsg" role="alert"></div></div>' +
        '<div class="field" data-f="campus"><label for="lg-campus">校区</label>' +
        '<select id="lg-campus" name="campus"><option>东校区</option><option>西校区</option></select>' +
        '<div class="emsg" role="alert"></div></div>' +
        pwdRow;
    }

    app.innerHTML =
      '<div class="login-wrap">' +
      /* 左：实拍图 ＋ 刊头（logo 的落点）；手机上收成顶部横幅 */
      '<div class="login-art">' +
        '<div class="la-brand"><span class="la-logo">同</span>' +
          '<div><b>同窗集</b><span>TONGCHUANGJI · 校园好物流转</span></div></div>' +
        '<div class="la-quote"><p>同窗之间，把闲置交给下一个需要的人。</p>' +
          '<span>教材 · 宿舍大件 · 同校数码 ／ 仅校内面交</span></div>' +
      "</div>" +
      /* 右：干净的表单纸面 */
      '<div class="login-form"><div class="lf-inner">' +
        '<div class="lf-kicker">' + (isReg ? "CREATE ACCOUNT" : "SIGN IN") + "</div>" +
        '<h1 class="lf-title">' + (isReg ? "加入同窗集" : "欢迎回来") + "</h1>" +
        '<p class="lf-sub">校园二手交易 · 资金平台托管（模拟）</p>' +
        '<div class="seg">' + tabs + "</div>" +
        '<form id="login-form" class="form-wrap" novalidate>' + fields + agree +
          '<button type="submit" class="btn fill" id="submit-btn" style="width:100%">' +
            (isReg ? "注册并登录" : "登录") + "</button>" +
          '<p class="form-msg" id="form-message" role="status" aria-live="polite"></p>' +
          '<div class="hint" style="text-align:center;margin-top:10px">' +
            (isReg ? "新用户默认未认证，发布与私聊前需完成学生认证"
                   : "演示账号 13812340000（林晚）／13912342210（周奕），密码 123456") + "</div>" +
        "</form>" +
        '<div class="lf-browse"><a href="javascript:;" data-nav="#/home">先随便逛逛 ›</a></div>' +
      "</div></div></div>";

    /* 常态用户：登录页自动回填上次登录的手机号（只便利输入，不参与身份判断） */
    if (!isReg) {
      try {
        var lastPhone = localStorage.getItem("tcj_last_phone");
        if (lastPhone) document.getElementById("lg-phone").value = lastPhone;
      } catch (e) { /* 隐私模式读不到就算了 */ }
    }

    bindLoginForm(isReg);
  }

  /* 登录/注册表单的事件绑定：submit / input / blur / 显示密码。
     每次渲染都重新绑（页面是整树重绘的，旧监听随旧 DOM 一起丢弃）。 */
  function bindLoginForm(isReg) {
    var form = document.getElementById("login-form");
    if (!form) return;
    var submitBtn = document.getElementById("submit-btn");
    var formMsg = document.getElementById("form-message");

    function fieldIds() {
      return isReg ? ["lg-phone", "lg-nick", "lg-pwd"] : ["lg-phone", "lg-pwd"];
    }
    function setErr(id, msg) {
      var input = document.getElementById(id);
      var box = input.closest(".field");
      box.querySelector(".emsg").textContent = msg;
      box.classList.toggle("err", !!msg);
      input.setAttribute("aria-invalid", msg ? "true" : "false");
    }
    function validateField(id) {
      var input = document.getElementById(id);
      var v = id === "lg-pwd" ? input.value : input.value.trim();   // 密码不 trim，空格也是密码的一部分
      var msg = FORM_RULES[id](v);
      setErr(id, msg);
      return msg;
    }

    /* submit：一次性展示全部错误（含协议闸门），焦点跳到第一个出错的地方 */
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      formMsg.textContent = "";
      var firstBad = null;
      fieldIds().forEach(function (id) {
        if (validateField(id) && !firstBad) firstBad = document.getElementById(id);
      });
      var agreeOk = agreed();
      document.getElementById("lg-agree-err").style.display = agreeOk ? "none" : "block";
      if (!firstBad && !agreeOk) firstBad = document.getElementById("lg-agree");
      if (firstBad) { firstBad.focus(); return; }

      /* 提交中状态：禁用＋文案，接口回来才恢复 —— 防手抖双击发两单 */
      submitBtn.disabled = true;
      submitBtn.textContent = isReg ? "注册中…" : "登录中…";
      var req = isReg
        ? api.auth.register({
            phone: document.getElementById("lg-phone").value.trim(),
            nickname: document.getElementById("lg-nick").value.trim(),
            campus: document.getElementById("lg-campus").value,
            password: document.getElementById("lg-pwd").value
          })
        : api.auth.login(document.getElementById("lg-phone").value.trim(),
                         document.getElementById("lg-pwd").value);

      req.then(function (me) {
        formMsg.textContent = "";
        if (!isReg) {
          try { localStorage.setItem("tcj_last_phone", document.getElementById("lg-phone").value.trim()); } catch (e) {}
        }
        afterLogin(me);
      }).catch(function (e) {
        if (e.status === 400 && e.data && typeof e.data === "object") {
          /* 服务端逐字段点名（@Valid）→ 映射到前端字段就地标红 */
          var map = { phone: "lg-phone", nickname: "lg-nick", password: "lg-pwd" };
          Object.keys(e.data).forEach(function (k) { if (map[k]) setErr(map[k], e.data[k]); });
          formMsg.textContent = "请按上面的红字提示修改后再提交";
        } else {
          formMsg.textContent = e.message || (isReg ? "注册失败，请重试" : "账号或密码错误，请重试");
        }
      }).then(function () {
        submitBtn.disabled = false;
        submitBtn.textContent = isReg ? "注册并登录" : "登录";
      });
    });

    /* input：改了就清该字段的旧错误；blur：离开就地校验 */
    fieldIds().forEach(function (id) {
      var input = document.getElementById(id);
      input.addEventListener("input", function () {
        var box = input.closest(".field");
        if (box.classList.contains("err")) setErr(id, "");
        formMsg.textContent = "";
      });
      input.addEventListener("blur", function () {
        validateField(id);
      });
    });

    /* 显示/隐藏密码（aria-pressed 同步，切完把焦点还给输入框） */
    var pwdInput = document.getElementById("lg-pwd");
    document.getElementById("toggle-password").addEventListener("click", function () {
      var hidden = pwdInput.type === "password";
      pwdInput.type = hidden ? "text" : "password";
      this.textContent = hidden ? "隐藏" : "显示";
      this.setAttribute("aria-label", hidden ? "隐藏密码" : "显示密码");
      this.setAttribute("aria-pressed", String(hidden));
      pwdInput.focus();
    });
  }

  /* 表单内字段的就地报错（发布页等也在用） */
  function fieldError(name, msg) {
    var box = document.querySelector('[data-f="' + name + '"]');
    if (!box) { toast(msg); return; }
    box.classList.add("err");
    var m = box.querySelector(".emsg");
    if (m) m.textContent = msg;
    box.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /* 登录/注册前的协议闸门：submit 里统一校验 */
  function agreed() {
    var c = document.getElementById("lg-agree");
    return !!(c && c.checked);
  }

  /* 《同窗集用户协议》：把原来的「用户协议」与「校园交易公约」合并成一份，全文弹层阅读 */
  function showAgreement() {
    var paras = [
      ["一、账号与实名认证", "同窗集仅面向本校在读学生开放。一人一号，注册账号须绑定本人手机号。发布商品、发起私聊前须完成学生认证；未认证用户无法使用上述功能（规则 BR01）。"],
      ["二、校园交易公约", "1. 本平台仅限本校学生之间交易，不接受校外人员与商家入驻。\n2. 交易方式仅限校内公共地点当面交割，不提供邮寄与跑腿（规则 BR04）。\n3. 交易时应当面验货：数码产品当场开机查验，图书当场核对版本与品相。"],
      ["三、资金托管（模拟）", "平台提供资金托管功能，买家付款后货款由平台保管，买家确认收货后才会打给卖家。注意：本平台为课程项目，托管为模拟功能，不发生任何真实资金流转。"],
      ["四、信誉分", "交易完成后双方互相评价，信誉分累积并公开可见（未产生评价时显示「新同学」，未录入不等于 0 分）。信誉分是其他同学判断是否交易的重要依据。"],
      ["五、商品信息责任", "卖家对商品描述的真实性负责，须如实标注成色、瑕疵与配件情况。已进入交易的商品在托管期内不得擅自转卖他人。"],
      ["六、联系方式的保护", "手机号等联系方式在订单进入托管后才向交易对方可见；其余场景下他人无法看到你的联系方式（规则 BR12）。"],
      ["七、禁止行为", "禁止发布违法违规商品、虚假信息、非本人所有的物品；禁止引导脱离平台私下转账——脱离平台交易产生的损失由交易双方自行承担。"],
      ["八、协议的说明", "本协议为《同窗集》课程项目演示文本，与真实平台条款形制一致，供教学演示使用。勾选「我已阅读并同意」即表示你已阅读并接受以上全部内容。"]
    ];
    var mask = document.createElement("div");
    mask.className = "modal-mask";
    mask.id = "agr-mask";
    mask.innerHTML = '<div class="modal agr-modal"><h3>同窗集用户协议</h3>' +
      '<div class="m-sub">含《校园交易公约》· 请在勾选前完整阅读</div>' +
      '<div class="agr-body">' + paras.map(function (p) {
        return "<h4>" + p[0] + "</h4><p>" + esc(p[1]) + "</p>";
      }).join("") + "</div>" +
      '<button class="btn fill" style="width:100%;margin-top:14px" data-act="close-agreement">我已读完</button></div>';
    app.appendChild(mask);
  }

  function afterLogin(me) {
    S.me = me;
    if (window.TCJ_WS) window.TCJ_WS.sync(true);
    var back = S.pending;               // 被拦截的页面优先（S01 异常验收）
    S.pending = null;
    return refreshBadges().then(function () {
      /* replace 而不是 push：登录页那条历史被目标页顶掉，登录后按返回不会再回到登录页。
         replaceHash 内部只调用一次 route()，不再和 hashchange 撞成双重渲染。 */
      replaceHash(back || "#/home");
      toast("欢迎回来，" + me.nickname);
    });
  }

  /* ============================================================
   * 六、首页商品流（P03）—— 首页优先给商品，社区只做辅助入口（铁律①）
   *
   * 卡片是 F1「热卖卡」（cave 2026-10-14 定）：图 1:1 主导、价格比标题大、
   * 热度（浏览/想要）进卡、卖家头像＋信誉垫底、hover 浮出「想要/聊一聊」。
   * 依据：闲鱼商品卡解剖 ＋ 电商网格规范（见 artifacts/style-demo/index-feed.html）。
   * 角标只做有数据依据的：0 元送（价格=0 推得）与状态角标；
   * 「新上/急出」需要后端字段，不硬造。
   * ============================================================ */
  /* ---------- v1 首页桌面区块（设计稿：hero／悬浮卡舞台／品类入口卡／信任条／页脚） ----------
     数据口径：hero 统计只用真实计数；设计稿里编的数字（4,286 件、0.4% 纠纷率）一律不搬。
     这些区块只在桌面展示（CSS <720px 隐藏），手机首页保持「分类页签＋商品流」的紧凑形态。 */
  var CAT_COPY = {
    "CAT-BOOK": { ic: "📘", p: "按课程与专业找教材和笔记，毕业清书、开学找书都在这。" },
    "CAT-DORM": { ic: "🪑", p: "桌子、小冰箱、收纳、自行车——本栋楼自提最划算。" },
    "CAT-DIGI": { ic: "🎧", p: "手机、平板、耳机。当面验机再付款，卖家跑不了。" }
  };

  function v1Hero(stats, hot) {
    var tags = [];
    S.categories.forEach(function (c) {
      (c.tags || []).forEach(function (t) { if (tags.indexOf(t) < 0 && tags.length < 6) tags.push(t); });
    });
    var stage;
    if (hot && hot.length) {
      var slots = [["fc1", ""], ["fc2", "最多人浏览"], ["fc3", ""]];
      stage = '<div class="stage">' + hot.slice(0, 3).map(function (g, i) {
        var sl = slots[i];
        return '<div class="fcard ' + sl[0] + '" data-nav="#/goods/' + esc(g.id) + '">' +
          (sl[1] ? '<span class="badge">' + sl[1] + "</span>" : "") +
          '<div class="fimg">' + imgbox(g.cover, "", g.images) + "</div>" +
          '<div class="fbody"><h4>' + esc(g.title) + "</h4>" +
          '<div class="fp"><b>' + money(g.priceText) + "</b></div>" +
          '<span class="fcap">' + esc(g.campus) + " · 校内面交</span></div></div>";
      }).join("") + "</div>";
    } else {
      stage = '<div class="stage"></div>';
    }
    return '<div class="vwrap"><section class="hero">' +
      "<div>" +
      '<span class="pill"><span class="ic">🛡</span>仅限本校同学 · 学号实名认证</span>' +
      "<h1>学长学姐的好东西<br><em>半价</em>归你</h1>" +
      '<p class="hero-sub">教材、宿舍大件、数码好物——校园里流通最多的三样东西。<b>同校面交，下楼就能拿</b>，不用等快递。</p>' +
      '<div class="hero-tags"><span class="lbl">热门关键词</span>' +
      tags.map(function (t) { return '<span class="ht" data-home-q="' + esc(t) + '">' + esc(t) + "</span>"; }).join("") +
      "</div>" +
      '<div class="hero-stats">' +
      "<div><b>" + stats.onsale + "<i>件</i></b><span>在售好物</span></div>" +
      "<div><b>" + stats.wants + "<i>条</i></b><span>求购中</span></div>" +
      "<div><b>" + S.categories.length + "<i>类</i></b><span>商品分类</span></div>" +
      "<div><b>2<i>个</i></b><span>校区互通</span></div>" +
      "</div></div>" + stage + "</section></div>";
  }

  function v1Cats() {
    return '<div class="vwrap"><div class="sec-head"><div><h2>你想找什么</h2>' +
      "<p>三大品类随你挑，点开就是这一类的全部在卖。</p></div></div>" +
      '<div class="vcats">' + S.categories.map(function (c) {
        var cp = CAT_COPY[c.id] || { ic: "📦", p: c.name + "类目下的好物。" };
        var catKey = String(c.id).replace("CAT-", "").toLowerCase();
        return '<div class="vcat" data-cat="' + esc(c.id) + '">' +
          '<div class="vcat-art has-img"><img src="/img/cats/' + esc(catKey) +
          '.jpg" alt="' + esc(c.name) + '专区" loading="lazy"></div>' +
          '<div class="vcat-body"><h3>' + esc(c.name) + '<span class="go">→</span></h3>' +
          "<p>" + cp.p + "</p>" +
          '<div class="vcat-tags">' + (c.tags || []).map(function (t) {
            return '<span data-home-tag="' + esc(t) + '" data-tag-cat="' + esc(c.id) + '">' + esc(t) + "</span>";
          }).join("") +
          "</div></div></div>";
      }).join("") +
        "</div></div>";
  }

  /* 信任条：四条全部对应真实业务规则，不写做不到的承诺（Q01 资金流是模拟，就明说模拟） */
  function v1Trust() {
    var items = [
      ["🛡", "学号实名", "认证后才能发布与私聊，校外人员进不来"],
      ["📍", "同校面交", "只做校内当面交易，不跑腿不快递"],
      ["⭐", "信誉分", "每单互评累积，分数在卖家主页公开可见"],
      ["🤝", "托管资金（模拟）", "先模拟托管，面交确认后结算"]
    ];
    return '<div class="vwrap"><div class="vtrust">' + items.map(function (t) {
      return '<div class="t"><div class="vt-ic">' + t[0] + "</div><div><h4>" + t[1] + "</h4><p>" + t[2] + "</p></div></div>";
    }).join("") + "</div></div>";
  }

  function v1Foot() {
    return '<footer class="vfoot"><div class="vwrap vfoot-in">' +
      "<p>同窗集 · 校园好物流转 &nbsp;|&nbsp; 仅限本校学号认证用户交易 &nbsp;|&nbsp; 数据来自服务端真实接口</p>" +
      '<nav><span data-act="show-agreement">交易规则</span><span data-act="show-meetmap">面交点地图</span>' +
      '<span data-act="show-report">举报与申诉</span><span data-act="show-contact">联系我们</span></nav></div></footer>';
  }

  /* ---------- 首页筛选区（分类 / 标签 / 排序 / 关键词 / 结果计数） ----------
     一条筛选带把「我在看什么、筛到了什么」说清楚：
     分类走 data-cat（与顶部页签同一个状态），标签走后端 tag 参数，
     排序只有后端真的支持的四种，不摆做不到的选项。 */
  function allTags() {
    var out = [];
    S.categories.forEach(function (c) {
      (c.tags || []).forEach(function (t) {
        if (out.indexOf(t) < 0) out.push(t);
      });
    });
    return out;
  }

  function homeFilterBar(total) {
    var cat = ui.homeCat;
    var q = (ui.homeQ || "").trim();
    var catObj = S.categories.filter(function (c) { return c.id === cat; })[0];
    var tagPool = cat === "all" ? allTags() : (catObj ? (catObj.tags || []) : []);
    if (ui.homeTag && tagPool.indexOf(ui.homeTag) < 0) tagPool = [ui.homeTag].concat(tagPool);

    var chips = '<button class="fb-chip' + (cat === "all" ? " on" : "") + '" data-cat="all">全部</button>' +
      S.categories.map(function (c) {
        return '<button class="fb-chip' + (cat === c.id ? " on" : "") + '" data-cat="' + esc(c.id) + '">' +
          esc(c.name) + "</button>";
      }).join("");

    var tagChips = tagPool.length && (cat !== "all" || ui.homeTag)
      ? '<div class="fb-tags"><span class="fb-label">标签</span>' +
        tagPool.map(function (t) {
          return '<button class="fb-tag' + (ui.homeTag === t ? " on" : "") + '" data-home-tag="' +
            esc(t) + '">' + esc(t) + "</button>";
        }).join("") +
        (ui.homeTag ? '<button class="fb-tag fb-tag-off" data-home-tag="">不限</button>' : "") +
        "</div>"
      : "";

    var sorts = [["latest", "最新"], ["hot", "最多想要"], ["priceAsc", "价格 ↑"], ["priceDesc", "价格 ↓"]];
    var sortHtml = '<div class="fb-sort">' + sorts.map(function (s) {
      var on = (ui.homeSort || "latest") === s[0];
      return '<button class="' + (on ? "on" : "") + '" data-sort="' + s[0] + '">' + s[1] + "</button>";
    }).join("") + "</div>";

    /* 当前筛选已经由分类 chip / 标签 chip / 排序按钮 / 搜索框自己表达，
       这里只留结果数与「清除」；再重复一遍文字会把这一行挤成两行。 */
    var hasFilter = ui.homeAvailable || cat !== "all" || !!ui.homeTag || !!q || (ui.homeSort || "latest") !== "latest";

    return '<div class="filterbar" id="home-filter"><div class="fb-in">' +
      '<div class="fb-top">' +
        '<div class="fb-search">' + ICONS.search +
          '<input id="filter-q" placeholder="搜教材、数码、宿舍大件…" value="' + esc(q) + '" aria-label="搜索商品">' +
          '<button data-act="home-search">搜索</button></div>' +
      "</div>" +
      '<div class="fb-cats">' + chips + "</div>" +
      tagChips +
      (ui.homeAvailable ? '<div class="need-active"><span>只看在售</span>' +
        '<button class="chip" data-act="need-clear">显示全部状态</button></div>' : '') +
      (ui.homeNeed ? '<div class="need-active"><span>在售商品' + (S.me ? ' · 已排除自己' : '') +
        (budgetText(ui.homeNeed.range) ? ' · ' + esc(budgetText(ui.homeNeed.range)) : '') + '</span>' +
        '<button class="chip" data-act="need-clear">切回普通搜索</button></div>' : '') +
      '<div class="fb-foot">' + sortHtml +
        '<div class="fb-meta"><span>共 <b>' + (total == null ? "—" : total) + "</b> 件</span>" +
          (hasFilter
            ? '<button class="fb-clear" data-act="clear-filters" title="清除筛选">清除</button>'
            : "") +
        "</div>" +
      "</div></div></div>";
  }

  /* 首屏骨架：与商品卡同版式，别让筛选带下面空一块 */
  function feedSkeleton() {
    var cards = "";
    for (var i = 0; i < 8; i++) {
      cards += '<div class="gcard skel" aria-hidden="true"><div class="sk-img"></div>' +
        '<div class="sk-body"><span class="sk-line w70"></span><span class="sk-line w40"></span>' +
        '<span class="sk-line w55"></span></div></div>';
    }
    return '<div class="grid">' + cards + "</div>";
  }

  /* ============================================================
   * 六、首页商品流（P03）—— 首页优先给商品，社区只做辅助入口（铁律①）
   * ============================================================ */
  /* 首页商品卡：render 与「加载更多」共用同一份结构，避免追加的卡片和首屏长得不一样 */
  function homeCard(g) {
    /* 角标：0 元送 > 状态角标，一卡只出一个 */
    var badge = g.price === 0 && g.status === "onSale"
      ? '<span class="cover-bdg free">0 元送</span>'
      : (g.status !== "onSale"
        ? '<span class="cover-bdg st ' + esc(g.status) + '">' + esc(g.statusLabel) + "</span>"
        : "");
    var rep = g.sellerRep == null ? "新同学" : "信誉 " + g.sellerRep;
    return '<div class="col"><div class="gcard" data-nav="#/goods/' + esc(g.id) + '">' +
      '<div class="gcover">' + badge +
        '<button class="glove" data-fav="' + esc(g.id) + '" aria-label="收藏">' + ICONS.heart + "</button>" +
        imgbox(g.cover, "", g.images) + "</div>" +
      '<div class="info">' +
        '<div class="t">' + esc(g.title) + "</div>" +
        '<div class="prow"><span class="p price">' + money(g.priceText) + '</span>' +
          '<span class="ptag">' + esc(g.tag || "") + "</span></div>" +
        '<div class="heat"><span>👁 ' + g.views + " 浏览</span><span>♡ " + g.asks + " 人想要</span></div>" +
        '<div class="seller-line">' + avatarHtml(g.sellerName, g.sellerId, "sm") +
          '<span class="nm">' + esc(g.sellerName) + '</span><span class="rep">' + rep + "</span></div>" +
      "</div>" +
      '<div class="quick"><button data-fav="' + esc(g.id) + '">♡ 想要</button>' +
        '<button data-chat-goods="' + esc(g.id) + '">💬 聊一聊</button></div>' +
      "</div></div>";
  }

  function feedBottom(loaded, total) {
    if (loaded < total) {
      return '<div class="endhint"><button class="btn ghost" data-act="home-more">加载更多（还有 ' +
        (total - loaded) + " 件）</button></div>";
    }
    return '<div class="endhint">已显示全部 ' + total + " 件</div>";
  }

  /** 加载下一页：只换 #home-feed 的内容，不重绘整页，滚动位置不跳 */
  function loadMoreHome() {
    if (!ui.homeQuery) return;
    var btn = document.querySelector('[data-act="home-more"]');
    if (btn) { btn.disabled = true; btn.textContent = "加载中…"; }

    var keyNow = ui.homeKey;
    api.goods.list(Object.assign({}, ui.homeQuery, { page: ui.homePage + 1 })).then(function (page) {
      // 请求期间用户换了筛选/排序：这批结果作废，别续到新列表后面
      if (ui.homeKey !== keyNow) return;
      var seen = {};
      ui.homeItems.forEach(function (g) { seen[g.id] = 1; });
      (page.items || []).forEach(function (g) { if (!seen[g.id]) ui.homeItems.push(g); });
      ui.homePage = page.page || ((ui.homePage || 1) + 1);
      ui.homeTotal = page.total == null ? ui.homeTotal : page.total;

      var box = document.getElementById("home-feed");
      if (box) {
        box.innerHTML = '<div class="row row-cols-2 row-cols-md-3 row-cols-lg-4 g-3 campus-shelf">' + ui.homeItems.map(homeCard).join("") + "</div>" +
          feedBottom(ui.homeItems.length, ui.homeTotal);
      }
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = "加载更多"; }
      fail(e, "加载更多失败");
    });
  }

  function viewHome() {
    var token = ++renderToken;
    var cat = ui.homeCat;
    var q = (ui.homeQ || "").trim();
    if (ui.homeNeed && ui.homeNeed.topic.query !== q) ui.homeNeed = null;
    var need = ui.homeNeed;
    var query = {
      cat: cat === "all" ? null : cat, tag: ui.homeTag || null, q: q || null,
      sort: ui.homeSort || "latest", status: need || ui.homeAvailable ? "onSale" : "onSale,reserved,needPhoto",
      page: 1, size: 20
    };
    if (need) {
      query.minPrice = need.range.min;
      query.maxPrice = need.range.max;
      query.excludeMine = true;
    }
    /* 筛选态（分类/标签/关键词）把营销区块收起来：筛选带和商品直接顶到导航下面，
       否则桌面端 hero 太高，点分类后首屏看起来毫无变化。 */
    /* 筛选组合变了就把「已加载」清空，否则加载更多会把上一个筛选的商品续进来 */
    var feedKey = JSON.stringify(query);
    if (ui.homeKey !== feedKey) {
      ui.homeKey = feedKey;
      ui.homeItems = [];
      ui.homePage = 0;
      ui.homeTotal = 0;
    }

    var compact = ui.homeAvailable || cat !== "all" || !!ui.homeTag || !!q;
    var wasCompact = ui.lastCompact;
    if (compact && !wasCompact) ui.scrollFeed = true;
    if (!compact && wasCompact) ui.scrollFeed = false;   // 回到首页视图时直接回顶，不留在半截
    ui.lastCompact = compact;
    /* 搜索时输入框会被整页重渲染冲掉，记下要还焦点（不打断打字） */
    var keepFocus = !!ui.homeFocus;
    function paint(html) {
      shell(html, { home: true });   // 首页顶栏带搜索框（v1 桌面导航）
      /* 桌面首页 hero 很高：点分类/排序后如果什么都不滚，用户会以为按钮没反应。
         离开筛选态（回到全部/清空搜索）时直接回顶。 */
      if (!compact && wasCompact) {
        ui.scrollFeed = false;
        window.scrollTo(0, 0);
      } else if (ui.scrollFeed) {
        ui.scrollFeed = false;
        var fb = document.getElementById("home-filter");
        if (fb) {
          var top = fb.getBoundingClientRect().top + window.scrollY -
            (window.innerWidth >= 720 ? 118 : 66);
          if (window.scrollY < top - 40) window.scrollTo(0, Math.max(0, top));
        }
      }
      if (!keepFocus) return;
      var caret = ui.homeCaret;
      ui.homeCaret = null;
      var boxes = document.querySelectorAll("#home-q, #filter-q");
      for (var i = 0; i < boxes.length; i++) {
        if (!boxes[i].offsetParent) continue;
        boxes[i].focus();
        var len = boxes[i].value.length;
        var a = caret && caret[0] != null ? Math.min(caret[0], len) : len;
        var b = caret && caret[1] != null ? Math.min(caret[1], len) : len;
        try { boxes[i].setSelectionRange(a, b); } catch (e2) {}
        break;
      }
    }

    var notices = S.meView && S.meView.unreadNotices
      ? '<div class="notice"><span class="n-ico">🔒</span><p>' +
        S.meView.notices.filter(function (n) { return !n.read; })
          .map(function (n) { return esc(n.text); }).join('<span class="sep">·</span>') + "</p></div>"
      : "";

    function v1Sections() {
      return v1Hero(S.v1stats || { onsale: "—", wants: "—" }, S.v1hot) + v1Cats() + v1Trust();
    }
    function v1Block() {
      return compact ? "" : v1Sections();
    }

    /* v1 桌面区块：先按缓存画（首屏不等请求），数据到齐后由 render() 重排 */
    paint(v1Block() + homeFilterBar(null) + notices + feedSkeleton());

    /* 真实计数与热门三件：在售总数（status=onSale 的 total）、求购条数、按热度前三。
       hero 统计没有一条是编的：在售/求购来自接口，分类数来自元数据。 */
    var lastPage = null;
    var statsP = Promise.all([
      api.goods.list({ status: "onSale", page: 1, size: 3, sort: "hot" }),
      api.wants().catch(function () { return null; })
    ]).then(function (rs) {
      S.v1stats = { onsale: rs[0].total, wants: rs[1] ? rs[1].filter(function (w) { return w.open; }).length : "—" };
      S.v1hot = rs[0].items || [];
      return true;
    });

    function render(page) {
      var items = ui.homeItems && ui.homeItems.length ? ui.homeItems : (page.items || []);
      var grid = items.map(homeCard).join("");

      var inner;
      if (items.length) {
        inner = '<div id="home-feed"><div class="row row-cols-2 row-cols-md-3 row-cols-lg-4 g-3 campus-shelf">' + grid + "</div>" +
          feedBottom(items.length, page.total) + "</div>";
      } else if (q) {
        inner = blockEmpty("🔍", need ? '暂时没有符合条件的「' + q + '」在售' : '没有找到「' + q + '」相关的商品', "",
          needResultHtml(need || demand.suggest(q), true));
      } else if (ui.homeTag) {
        inner = blockEmpty("🏷️", '没有「' + ui.homeTag + '」标签的商品',
          "换个标签，或回到全部看看别的同学在卖什么",
          '<button class="btn ghost sm" data-act="clear-filters">清除筛选</button>');
      } else if (cat !== "all") {
        inner = blockEmpty("📦", "这个分类还没有商品",
          "换个分类看看，或者你来发第一件（发布时可传实拍图，不传走 72 小时待补图）",
          '<button class="btn ghost sm" data-act="clear-filters">看全部商品</button>');
      } else {
        inner = blockEmpty("📦", "还没有商品", "第一件闲置等你来挂上来",
          '<button class="btn ghost sm" data-nav="#/publish">去发布</button>');
      }

      var sortName = ui.homeSort === "hot" ? "最多人想要"
        : ui.homeSort === "priceAsc" ? "价格从低到高"
        : ui.homeSort === "priceDesc" ? "价格从高到低" : "最新发布";
      var secHead = '<div class="vwrap"><div class="sec-head"><div><h2>' + sortName + "</h2>" +
        "<p>本校同学发布的商品 · 共 " + page.total + " 件</p></div></div></div>";

      paint(v1Block() + (compact ? "" : secHead) + homeFilterBar(page.total) +
        notices + inner + v1Foot());
    }

    /* 统计到得比主列表晚时，若页面已渲染且用户没在输入框里打字，就补一次重排 */
    statsP.then(function () {
      if (token !== renderToken || !lastPage) return;
      var box = document.querySelector("#home-q, #filter-q");
      if (keepFocus && box && document.activeElement === box) return;
      render(lastPage);
    });

    api.goods.list(query)
      .then(function (page) {
        if (token !== renderToken) return;
        lastPage = page;
        ui.homeItems = page.items || [];
        ui.homePage = page.page || 1;
        ui.homeTotal = page.total || 0;
        ui.homeQuery = query;
        render(page);
      })
      .catch(function (e) {
        if (token !== renderToken) return;
        paint(v1Block() + homeFilterBar(null) + notices + blockError(e));
      });
  }

  /* ============================================================
   * 七、商品详情（P06）
   * ============================================================ */
  /** 子页面面包屑：返回 ＋ 首页 / 分类 / 当前页（桌面端显示） */
  function crumbBarHtml(catId, catName, cur) {
    return '<button class="cb-back" data-nav="' + esc(parentOf(location.hash)) + '" aria-label="返回上一页">'
      + ICONS.back + " 返回</button>" +
      '<a class="cb-link" data-nav="#/home">首页</a>' +
      (catId && catName
        ? '<span class="cb-sep">/</span><a class="cb-link" data-cat="' + esc(catId) + '">' + esc(catName) + "</a>"
        : "") +
      '<span class="cb-sep">/</span><span class="cb-cur">' + esc(cur || "") + "</span>";
  }

  /** 通用面包屑：没有自定义 crumb 的二级页也保证有「返回 + 首页」两条路（仅桌面显示） */
  function autoCrumb(cur) {
    return '<button class="cb-back" data-nav="' + esc(parentOf(location.hash)) + '" aria-label="返回上一页">' +
      ICONS.back + " 返回</button>" +
      '<a class="cb-link" href="javascript:;" data-nav="#/home" data-home-reset>首页</a>' +
      '<span class="cb-sep">/</span><span class="cb-cur">' + esc(cur || "") + "</span>";
  }

  function viewDetail(id) {
    var token = ++renderToken;
    shell(blockLoading("正在打开商品…"), { title: "商品详情", noTab: true, search: false });

    api.goods.detail(id).then(function (d) {
      if (token !== renderToken) return;
      var g = d.card;
      var s = d.seller || {};
      var own = g.mine;
      if (!own) pushHistory(g);

      /* 状态横幅：每种状态都要说清「现在能不能买、该干什么」 */
      var banner = "";
      if (d.activeHint) {
        var cls = g.status === "needPhoto" ? "danger" : (g.status === "reserved" ? "warn" : "info");
        banner = '<div class="banner ' + cls + '"><span>!</span><span><b>交易进行中</b>' + esc(d.activeHint) + "</span></div>";
      } else if (g.status === "needPhoto") {
        banner = '<div class="banner danger"><span>!</span><span><b>待补图</b>发布后 72 小时内未补实物图将自动下架。</span></div>';
      } else if (g.status === "soldOut") {
        banner = '<div class="banner neutral"><span>·</span><span><b>已售出</b>看看卖家的其他在售商品吧。</span></div>';
      } else if (g.status === "pendingReview") {
        banner = '<div class="banner info"><span>·</span><span><b>待审核</b>' +
          esc(g.auditNote || "等待管理员审核") + "，通过后才会公开展示。</span></div>";
      } else if (g.status === "offShelf") {
        banner = '<div class="banner neutral"><span>·</span><span><b>已下架</b>' +
          esc(g.auditNote ? "下架/审核原因：" + g.auditNote : "这件商品暂时不卖了。") + "</span></div>";
      }
      /* 风控提示（S33）：价格显著低于同类 → 详情页显著提示，但不禁用购买 */
      if (d.riskTip) {
        banner += '<div class="banner warn risk-tip"><span>!</span><span><b>价格异常，请注意核实</b>' +
          esc(d.riskTip) + "</span></div>";
      }

      var kv = (d.spec || []).map(function (sp) {
        return "<div>" + esc(sp.label) + "</div><div>" + esc(sp.value || "—") + "</div>";
      }).join("") || '<div>暂无</div><div>—</div>';

      var actions;
      if (own) {
        var ownAct = (g.status === "onSale" || g.status === "reserved" || g.status === "needPhoto")
            ? '<button class="btn ghost" data-act="goods-off" data-id="' + esc(g.id) + '">下架</button>'
            : (g.status === "offShelf"
                ? '<button class="btn ghost" data-act="goods-on" data-id="' + esc(g.id) + '">' +
                  (g.auditNote ? "重新提交审核" : "重新上架") + "</button>"
                : "");
        actions = ownAct + '<button class="btn fill" data-act="mine-share">去我的发布管理</button>';
      } else {
        var favBtn = '<button class="icon-act" data-act="fav" data-id="' + esc(g.id) + '">' + ICONS.heart +
          "<span>" + (d.favorited ? "已收藏" : "收藏") + "</span></button>";
        var chatBtn = '<button class="btn ghost" data-act="chat" data-id="' + esc(g.id) + '">' + ICONS.chat + "聊一聊</button>";
        if (g.status === "onSale") {
          actions = favBtn + chatBtn + '<button class="btn fill" data-act="buy" data-id="' + esc(g.id) + '">立即购买</button>';
        } else {
          actions = favBtn + chatBtn + '<button class="btn fill" disabled>' + esc(g.statusLabel) + "，暂不可拍</button>";
        }
        actions += '<button class="tb-btn" data-report="goods" data-rid="' + esc(g.id) + '">举报</button>';
      }

      /* 图集：主图 ＋ 缩略条。
         原来是两张 4:3 大图竖着叠（桌面上一列 700px 高，右栏只有 500），
         左边空、右边挤，页面重心整个歪掉；现在主图 1:1（手机 4:3），
         卖家传的第二张缩成 76px 的缩略图，跟在主图下面。 */
      var hasImgs = g.images && g.images.length;
      var markers = d.markers || [];
      var thumbs = !hasImgs || g.images.length === 1 ? "" : g.images.map(function (url, index) {
        return '<button data-thumb="' + index + '" aria-pressed="' + (index === 0) + '" aria-label="查看第 ' + (index + 1) +
          ' 张图">' + imgbox(g.cover, "g-thumb", [url]) + '</button>';
      }).join("");
      var defects = markers.length ? '<section class="defects"><h3>卖家标注了 ' + markers.length + ' 处瑕疵</h3>' +
        markers.map(function (point, i) {
          var imageIndex = g.images.indexOf(point.imageUrl);
          return '<button data-check-mark="' + i + '"><b>图 ' + (imageIndex + 1) + '</b><span>' + esc(point.note) +
            '</span><span aria-hidden="true">↗</span></button>';
        }).join("") + '</section>' : "";
      var gNote = !hasImgs
        ? '<div class="g-note">卖家还未上传实物图，可先私聊要求补拍；72 小时内不补将自动下架</div>'
        : (g.images.length < 2 ? '<div class="g-note">卖家只传了一张，想看细节可以私聊要图。</div>' : "");

      shell(
        '<div class="detail-cols">' +
        '<div class="d-media">' +
        '<div class="gallery">' +
        imgbox(g.cover, "g-main", hasImgs ? [g.images[0]] : null) +
        (thumbs ? '<div class="g-thumbs">' + thumbs + "</div>" : "") +
        "</div>" + defects + gNote +
        "</div>" +
        '<div class="d-info">' + banner +
        '<div class="d-title">' + esc(g.title) + "</div>" +
        '<div class="d-price-row"><span class="price">' + money(g.priceText) + "</span>" +
        statusTag(g.status, g.statusLabel) + "</div>" +
        /* 桌面上操作按钮就在价格下面（买之前先看到价，再看得到「立即购买」）；
           手机上它仍然是贴底那条 bar */
        '<div class="d-actions"></div>' +
        '<div class="d-desc">' + esc(d.description || "（卖家没写描述）") + "</div>" +
        '<div class="sect">分类参数</div><div class="card" style="padding:4px 14px"><div class="kv">' + kv + "</div></div>" +
        '<div class="d-stats">' + g.views + " 浏览 · " + g.asks + " 人想要 · 发布于 " + esc((d.createdAt || "").slice(5, 10)) + "</div>" +
        '<div class="seller card" data-nav="#/seller/' + esc(s.id) + '">' +
        avatarHtml(s.nickname, s.id) +
        '<div class="who"><b>' + esc(s.nickname) + '</b><div class="sub">' + repBadge(s) + "</div>" +
        '<div class="sub">' + esc(s.campus) + " · " + esc(s.verify || "") + "</div></div>" +
        '<span class="arrow">›</span></div>' +
        '<div class="hint" style="margin-top:12px">' + esc(d.escrowText || "") + "</div>" +
        "</div></div>",
        { title: "商品详情", noTab: true, search: false, crumb: crumbBarHtml(g.cat, g.catName, g.title) });

      if (hasImgs) {
        var gallery = document.querySelector(".d-media");
        var main = gallery.querySelector(".g-main");
        var currentPhoto = 0;
        main.tabIndex = 0; main.setAttribute("role", "button"); main.setAttribute("aria-label", "放大实拍并查看标注");
        function inspect(index, selected) {
          var url = g.images[index];
          var marked = markers.filter(function (m) { return m.imageUrl === url; });
          photoMarkers.open({ url: url, points: marked, index: Math.max(0, marked.indexOf(selected)) });
        }
        main.onclick = function () { inspect(currentPhoto); };
        main.onkeydown = function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inspect(currentPhoto); }
        };
        gallery.querySelectorAll("[data-thumb]").forEach(function (btn) {
          btn.onclick = function () {
            currentPhoto = Number(btn.dataset.thumb);
            main.querySelector("img").src = g.images[currentPhoto];
            gallery.querySelectorAll("[data-thumb]").forEach(function (b) { b.setAttribute("aria-pressed", b === btn); });
          };
        });
        gallery.querySelectorAll("[data-check-mark]").forEach(function (btn) {
          btn.onclick = function () {
            var point = markers[Number(btn.dataset.checkMark)];
            inspect(g.images.indexOf(point.imageUrl), point);
          };
        });
      }
      var bar = document.createElement("div");
      bar.className = "actionbar";
      bar.innerHTML = actions;
      var host = document.querySelector(".d-actions");
      (host || app).appendChild(bar);
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e, "retry-detail"), { title: "商品详情", noTab: true, search: false });
      app.dataset.retryId = id;
    });
  }

  /* ============================================================
   * 八、模拟收银台（P19）
   *   确认面交信息 → 生成订单（待付款）→ 选通道（初始未选，按钮不可点）
   *   → 支付中置灰防连点 → 成功回到订单详情 / 失败给 402 回执可换方式重试
   *   全程标注「模拟」（BR14），不接任何真实支付通道；支付记录与退款 / 放款见 P13。
   * ============================================================ */
  var PAY_METHODS = [
    { v: "campus", label: "校园卡（模拟）", desc: "校园卡余额 · 演示" },
    { v: "wechat", label: "微信（模拟）", desc: "微信支付 · 演示" },
    { v: "alipay", label: "支付宝（模拟）", desc: "支付宝 · 演示" }
  ];
  function payMethodLabel(v) {
    for (var i = 0; i < PAY_METHODS.length; i++) {
      if (PAY_METHODS[i].v === v) return PAY_METHODS[i].label;
    }
    return v === "mock_fail" ? "失败演示通道（模拟）" : (v || "—");
  }
  /* 默认面交时间：约两小时后的整点（datetime-local 格式），用户仍可改 */
  function defaultMeetTime() {
    var d = new Date(Date.now() + 2 * 3600 * 1000);
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
    function p(n) { return (n < 10 ? "0" : "") + n; }
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  function openPay(goods, order, quote) {
    if (document.querySelector(".pay-modal")) return;
    var mask = el('<div class="modal-mask"></div>');
    var method = null;      // 初始不预选：P19 要求「未选支付方式，确认支付不可点」
    var busy = false;

    function render(html) { mask.innerHTML = '<div class="modal pay-modal">' + html + "</div>"; }

    function orderSummary() {
      return '<div class="pay-order">' + imgbox(order.goodsCover) +
        '<div class="po-b"><b>' + esc(order.goodsTitle || ("订单 " + order.id)) + "</b>" +
        '<span class="meta">订单号 ' + esc(order.id) + " · 面交 " + esc(order.meetPlace || "—") + "</span></div>" +
        '<div class="po-p">' + money(order.amountText) + "<i>模拟</i></div></div>";
    }

    function body() {
      if (!order) {
        var places = (S.meetPlaces && S.meetPlaces.length) ? S.meetPlaces
          : ["图书馆一楼大厅", "图书馆门口", "一食堂门口", "二食堂门口", "三食堂门口",
             "教学楼 A 座门口", "体育馆东门", "六号楼楼下"];
        var placeOpts = places.map(function (p) {
          return '<option value="' + esc(p) + '">' + esc(p) + "</option>";
        }).join("");
        return "<h3>确认面交信息</h3>" +
          '<div class="pay-agreed"><b>' + esc(goods.title) + '</b><div>' +
          (quote ? '议定价 <strong>' + money2(quote.price) + '</strong> <s>挂牌 ' + money2(goods.price) + '</s>'
            : '商品价格 <strong>' + money2(goods.price) + '</strong>') + '</div></div>' +
          '<div class="m-sub">下单后商品将为你预留 30 分钟，请按时完成模拟支付。</div>' +
          '<div class="field" data-f="meet-place"><label for="pay-meet-place">面交地点（仅限校内公共地点）</label>' +
          '<select id="pay-meet-place">' + placeOpts + "</select><div class=\"emsg\"></div></div>" +
          '<div class="field" data-f="meet-time"><label for="pay-meet-time">约定面交时间（超过该时间 24 小时双方均未确认将自动取消）</label>' +
          '<input id="pay-meet-time" type="datetime-local" value="' + defaultMeetTime() + '"><div class="emsg"></div></div>' +
          '<button class="btn fill" style="width:100%" data-go="create">生成订单并去支付</button>' +
          '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-x="close">取消</button></div>';
      }
      if (order.status !== "pendingPay") {
        var paid = order.status === "pendingMeet" || order.status === "pendingReceive" || order.status === "done";
        return "<h3>模拟收银台</h3>" + orderSummary() +
          '<div class="pay-result"><div class="big">' + (paid ? "✅" : "⚠️") + "</div>" +
          '<div class="t">' + (paid ? "该订单已支付" : "该订单已取消") + "</div>" +
          '<div class="s">' + (paid ? "资金已进入托管（模拟），无需重复付款" : "订单已结束，无法继续支付") + "</div></div>" +
          '<button class="btn fill" style="width:100%;margin-top:16px" data-go="close">回到订单详情</button>';
      }
      var opts = PAY_METHODS.map(function (m) {
        return '<div class="pay-opt' + (method === m.v ? " on" : "") + '" data-pay="' + m.v + '">' +
          '<span class="radio"></span><span class="po-name">' + m.label + "</span>" +
          '<span class="po-desc">' + m.desc + "</span></div>";
      }).join("");
      return "<h3>模拟收银台</h3>" + orderSummary() +
        '<div class="m-sub">应付金额 <b class="price" style="font-size:18px">' + money(order.amountText) +
        '</b> · <span class="sim-tag">模拟</span>（不发生真实扣款）</div>' +
        '<div class="pay-opts">' + opts + "</div>" +
        '<div class="pay-note">支付后资金进入平台托管（模拟），买卖双方都确认后才会结算给卖家；在此之前取消会原路退回（模拟退款）。</div>' +
        '<div class="pay-disc">本平台为课程演示环境，不接入任何真实支付通道。</div>' +
        '<button class="btn fill" style="width:100%;margin-top:8px" data-go="pay"' + (method ? "" : " disabled") + ">确认支付</button>" +
        '<div style="text-align:center;margin-top:12px"><a href="javascript:;" data-go="pay-fail">演示一次支付失败</a></div>' +
        '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-x="close">暂不支付</button></div>';
    }

    function paying(text) {
      render('<div class="pay-result"><div class="big">⏳</div><div class="t">' + text + "</div>" +
        '<div class="s">正在请求模拟通道，请稍候（不要重复点击）</div></div>');
    }
    function ok(r) {
      var ml = r.methodLabel || payMethodLabel(r.method || method);
      if (r.order) order = r.order;
      render('<div class="pay-result"><div class="big">✅</div><div class="t">模拟支付成功</div>' +
        '<div class="s">' + esc(r.requestNo || order.id) + " · " + esc(ml) + " · " + money(order.amountText) +
        " 已托管（模拟）<br>面交双方确认后才会划转给卖家</div></div>" +
        '<button class="btn fill" style="width:100%;margin-top:16px" data-go="close">回到订单详情</button>');
    }
    function bad(r) {
      if (r && r.order) order = r.order;
      // 失败是有回执的失败：请求号 + 原因 + 出路，而不是一句「操作失败」（Q09）
      render('<div class="pay-result"><div class="big">⚠️</div><div class="t">模拟支付失败</div>' +
        '<div class="s">订单仍为待付款，资金未变动，可以换一种支付方式重试</div></div>' +
        '<div class="err-detail">错误码 402 PAY_FAILED ｜ 请求号 ' + esc(r.requestNo || "—") + "<br>" +
        esc(r.failReason || "支付通道返回失败") + "<br>" + esc(r.hint || "") + "</div>" +
        '<button class="btn fill" style="width:100%;margin-top:16px" data-go="retry">重新选择支付方式</button>' +
        '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-x="close">暂不支付</button></div>');
    }
    function netFail(msg) {
      render('<div class="pay-result"><div class="big">⚠️</div><div class="t">支付没有完成</div>' +
        '<div class="s">' + esc(msg) + "</div></div>" +
        '<button class="btn fill" style="width:100%;margin-top:16px" data-go="retry">返回重试</button>' +
        '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-x="close">暂不支付</button></div>');
    }

    function createOrder() {
      if (busy) return;
      var placeEl = document.getElementById("pay-meet-place");
      var timeEl = document.getElementById("pay-meet-time");
      var place = placeEl ? (placeEl.value || "").trim() : "";
      var meetAt = timeEl ? (timeEl.value || "").trim() : "";
      if (!place) { toast("请选择面交地点"); return; }
      if (!meetAt) { toast("请选择约定面交时间"); return; }
      if (new Date(meetAt.replace(" ", "T")).getTime() <= Date.now()) {
        toast("面交时间必须晚于当前时间");
        return;
      }
      busy = true;
      paying("正在生成订单…");
      api.orders.create(goods.id, place, meetAt, quote ? quote.id : undefined).then(function (o) {
        order = o;
        busy = false;
        render(body());
      }).catch(function (e) {
        busy = false;
        // 409 = 已有在途订单 / 商品状态不允许；把后端那句话原样说清楚
        render('<div class="pay-result"><div class="big">⚠️</div><div class="t">无法下单</div>' +
          '<div class="s">' + esc(e.message) + "</div></div>" +
          '<div style="text-align:center;margin-top:16px"><button class="tb-btn" data-x="close">知道了</button></div>');
      });
    }

    function doPay(forceFail) {
      if (busy) return;
      if (!forceFail && !method) { toast("请先选择一种支付方式"); return; }
      var chosen = forceFail ? "mock_fail" : method;
      busy = true;
      paying(forceFail ? "演示失败通道…" : "正在支付…");
      // P19：模拟支付中约 1.5s，期间按钮置灰/不可再点，防止重复提交
      setTimeout(function () {
        if (!mask.isConnected) return;
        api.orders.pay(order.id, chosen).then(function (r) {
          busy = false;
          ok(r);
          refreshBadges();
        }).catch(function (e) {
          busy = false;
          if (e.isPayFail && e.data) bad(e.data);
          else netFail(e.message);
        });
      }, 1100);
    }

    render(body());
    document.body.appendChild(mask);

    mask.addEventListener("click", function (ev) {
      var opt = ev.target.closest("[data-pay]");
      if (opt) {
        if (busy) return;
        method = opt.getAttribute("data-pay");
        render(body());
        return;
      }
      var go = ev.target.closest("[data-go]");
      if (go) {
        if (go.disabled) return;
        var a = go.getAttribute("data-go");
        if (a === "create") createOrder();
        else if (a === "pay") doPay(false);
        else if (a === "pay-fail") doPay(true);
        else if (a === "retry") { method = null; render(body()); }
        else if (a === "close") { mask.remove(); nav("#/order/" + order.id); }
        return;
      }
      if (ev.target.closest("[data-x]")) {
        if (busy) return;
        mask.remove();
        refreshBadges();
        route();
      }
    });
  }

  /* ============================================================
   * 九、发布（P08）——「我要卖」与「我要求购」两种模式
   *   分类专属字段全部由 /api/meta/categories 驱动，前端不写死任何字段名，
   *   所以「字段随分类联动」是真的联动，不是两套写死的表单切换。
   * ============================================================ */
  function curCat() {
    return S.categories.filter(function (c) { return c.id === ui.pubCat; })[0] || S.categories[0];
  }

  /* 发布页页头：返回并进标题行。原来是「‹ 返回 ＋ 首页 / 发布闲置」单占一条，
     挂在内容左上角，既和下面的 h1 重复，又比内容栏靠左，看着像贴错位置的标签。 */
  function pubHeadHtml(title, sub, backHref, narrow) {
    /* 箭头用描边 SVG 而不是文字「←」：文字箭头在 900 字重下依旧细，和黑描边的方钮不搭 */
    return '<div class="pub-head' + (narrow ? " narrow" : "") + '">' +
      '<button class="pub-back" data-nav="' + esc(backHref) + '" aria-label="返回上一页">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H6m5-6-6 6 6 6" ' +
        'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      "</button>" +
      '<div class="pub-ht"><h1>' + esc(title) + "</h1>" +
        "<p>" + esc(sub) + "</p></div>" +
      (narrow ? "" : '<span class="ph-note">' + (ui.editId ? "修改需保存后生效" : "草稿保存在本机") +
        (ui.editId ? "" : ' · <button class="tb-btn" data-act="clear-draft" style="padding:0 4px">清空草稿</button>') +
        "</span>") +
    "</div>";
  }

  /* 发布页草稿：切分类、换标签、切模式都会整页重绘，
     输入必须先落到 ui.pubDraft，否则「填了一半换个标签」就白填了。
     2026-12-28：同时写 localStorage（草稿箱），关掉页面再回来也能接着填；
     草稿保留表单、已上传图片的站内地址和标注。编辑已有商品时不覆盖新发布草稿。 */
  function draftKey() { return "tcj_pub_draft_v2:" + (S.me ? S.me.id : "guest") + ":" + ui.pubMode; }

  function loadPubDraft() {
    try { return JSON.parse(localStorage.getItem(draftKey()) || "null"); } catch (e) { return null; }
  }

  function savePubDraft() {
    if (!ui.pubDraft || ui.editId) return;
    try {
      localStorage.setItem(draftKey(), JSON.stringify({
        mode: ui.pubMode, draft: ui.pubDraft, savedAt: Date.now(),
        listing: ui.pubMode === "sell" ? {
          cat: ui.pubCat, tag: ui.pubTag, images: ui.pubImages, markers: ui.pubMarkers
        } : null
      }));
    } catch (e) { /* 隐私模式或配额满：草稿箱降级为仅内存草稿，不影响发布 */ }
  }

  function clearPubDraft() {
    try { localStorage.removeItem(draftKey()); } catch (e) {}
  }

  function ensureDraft(edit) {
    if (ui.pubDraft) return ui.pubDraft;
    var d = { title: "", price: "", pmin: "", pmax: "", desc: "", fields: {} };
    if (edit) {
      d.title = edit.card.title || "";
      d.price = edit.card.price == null ? "" : String(Number(edit.card.price));
      d.desc = edit.description || "";
      (edit.spec || []).forEach(function (sp) { d.fields[sp.key] = sp.value; });
    } else {
      if (ui.pubMode === "sell") { ui.pubImages = [null, null, null]; ui.pubMarkers = []; }
      if (ui.pubMode === "want" && ui.pendingWant) {
        var want = ui.pendingWant;
        d.title = want.title && want.title.length < 4 ? "求购：" + want.title : want.title;
        d.pmin = want.range.min == null ? "" : String(want.range.min);
        d.pmax = want.range.max == null ? "" : String(want.range.max);
        ui.pendingWant = null;
      } else {
        var saved = loadPubDraft();
        if (saved && saved.mode === ui.pubMode && saved.draft) {
          d = saved.draft;
          if (!d.fields) d.fields = {};
          if (ui.pubMode === "sell" && saved.listing) {
            var listing = saved.listing;
            if (Array.isArray(listing.images)) {
              ui.pubImages = [0, 1, 2].map(function (i) {
                var url = listing.images[i];
                return typeof url === "string" && /^\/uploads\/g\/[A-Za-z0-9_-]+\.(?:png|jpe?g|webp|gif)$/.test(url) ? url : null;
              });
            }
            ui.pubMarkers = Array.isArray(listing.markers) ? listing.markers.filter(function (m) {
              return m && m.imageUrl && ui.pubImages.includes(m.imageUrl) && typeof m.note === "string" &&
                Number.isInteger(m.x) && Number.isInteger(m.y);
            }) : [];
          }
          if (d.title || d.desc || d.price || d.pmin || d.pmax || (ui.pubMode === "sell" && ui.pubImages.some(Boolean))) toast("已恢复上次未发布的草稿");
        }
      }
    }
    ui.pubDraft = d;
    return d;
  }

  /* 右侧「发布后长这样」：标题 / 价格 / 封面随输入即时变化，纯本地渲染，不提交任何东西 */
  function paintPreview() {
    var titleEl = document.querySelector('[data-pv="title"]');
    if (!titleEl) return;                  // 不在发布页（或窄屏把侧栏藏了）
    var d = ui.pubDraft || {};
    var isSell = ui.pubMode === "sell";

    var t = (d.title || "").trim();
    titleEl.textContent = t || (isSell ? "标题会显示在这里" : "求购标题会显示在这里");

    var priceEl = document.querySelector('[data-pv="price"]');
    if (priceEl) {
      if (isSell) {
        var p = Number(d.price);
        priceEl.textContent = (d.price !== "" && d.price != null && isFinite(p)) ? "¥" + p : "¥ —";
      } else {
        var lo = d.pmin !== "" && d.pmin != null ? "¥" + Number(d.pmin) : "";
        var hi = d.pmax !== "" && d.pmax != null ? "¥" + Number(d.pmax) : "";
        priceEl.textContent = (lo || hi) ? ((lo || "¥?") + " — " + (hi || "¥?")) : "价位待定";
      }
    }

    var tagEl = document.querySelector('[data-pv="tag"]');
    if (tagEl) tagEl.textContent = isSell ? (ui.pubTag || "未分类") : "求购";

    var imgEl = document.querySelector('[data-pv="img"]');
    if (imgEl) {
      var url = (ui.pubImages || [])[0];
      if (url) {
        imgEl.innerHTML = '<img src="' + esc(url) + '" alt="">';
        imgEl.classList.add("has");
      } else {
        imgEl.innerHTML = "<span>还没选图</span>";
        imgEl.classList.remove("has");
      }
    }
  }

  // 主动查价只请求匿名统计。切换分类会重建节点，旧响应不能写入新表单。
  function showPriceReference(button) {
    var output = document.getElementById("price-reference");
    var category = ui.pubCat, tag = ui.pubTag;
    if (!output || !tag) return;
    button.disabled = true;
    output.textContent = "正在查询近 30 天的成交…";
    api.market({ days: 30 }).then(function (report) {
      if (!output.isConnected) return;
      var ref = report.references.find(function (r) {
        return r.categoryId === category && r.tag === tag;
      });
      output.textContent = "「" + tag + "」近 30 天有 " + (ref ? ref.samples : 0) + " 笔付费成交。";
      if (!ref || ref.median == null) {
        output.append("满 3 笔后显示中位价。");
      } else {
        var value = document.createElement("strong");
        value.textContent = "中位价 ¥" + Number(ref.median).toFixed(2);
        output.append(value, "，请结合版本和成色定价。");
      }
    }).catch(function () {
      output.textContent = "暂时查不到成交价，可以重试或自行定价。";
    }).finally(function () { button.disabled = false; });
  }

  function viewPublish() {
    if (!S.me) { nav("#/publish"); return; }

    /* 编辑模式（P9）：先把详情取回来，再按发布页同一套表单预填，
       避免「编辑」另写一套表单导致两处校验口径分叉 */
    if (ui.editId && !ui.editData) {
      var editId = ui.editId;
      shell(blockLoading("正在加载商品…"), { title: "编辑商品", noTab: true, search: false });
      api.goods.detail(editId).then(function (d) {
        if (ui.editId !== editId) return;
        ui.editData = d;
        ui.pubDraft = null;                  // 编辑是一次新的填写：草稿从这件商品重新起
        ui.pubMode = "sell";
        ui.pubCat = d.card.cat;
        ui.pubTag = d.card.tag;
        ui.pubMarkers = d.markers || [];
        ui.pubImages = (d.card.images || []).slice(0, 3);
        while (ui.pubImages.length < 3) ui.pubImages.push(null);
        viewPublish();
      }).catch(function (e) {
        shell(blockError(e), { title: "编辑商品", noTab: true, search: false });
      });
      return;
    }

    if (!curCat()) {
      shell(blockLoading("正在加载分类…"), { title: "发布", noTab: true, search: false });
      loadMeta().then(function () { viewPublish(); });
      return;
    }

    if (!ui.pubDraft && !ui.editId && ui.pubMode === "sell") {
      var saved = loadPubDraft();
      if (saved && saved.listing && S.categories.some(function (cat) { return cat.id === saved.listing.cat; })) {
        ui.pubCat = saved.listing.cat;
        ui.pubTag = saved.listing.tag;
      }
    }
    var c = curCat();
    if (c.tags.indexOf(ui.pubTag) < 0) ui.pubTag = c.tags[0] || "";

    /* 未认证先把门槛说在前面（服务端也会拦，这里只是不让用户白填一遍） */
    if (S.me.verify !== "verified") {
      shell(
        '<div class="pub">' +
          pubHeadHtml("发布前先认证", "过认证只要一个学号；认证失败也不影响继续浏览。", "#/home", true) +
          '<div class="pub-gate">' +
            '<span class="pg-ic">!</span>' +
            "<div><h2>先过学生认证再发布</h2>" +
            "<p>未认证不能发布商品与私聊。只需学号，认证失败也不影响继续浏览。</p></div>" +
          "</div>" +
          '<div class="form-wrap">' +
            '<div class="field"><label for="vf-no">学号（8—12 位数字）</label>' +
            '<input id="vf-no" inputmode="numeric" placeholder="例 20231234"><div class="emsg"></div></div>' +
            '<div class="field"><label for="vf-grade">年级（选填）</label><input id="vf-grade" placeholder="例 2023 级"></div>' +
            '<div class="field"><label for="vf-major">专业（选填）</label><input id="vf-major" placeholder="例 计算机科学与技术"></div>' +
            '<button class="btn fill" style="width:100%" data-act="do-verify">提交学生认证</button></div>' +
        "</div>",
        { title: "发布", noTab: true, search: false, crumb: false });
      return;
    }

    var isSell = ui.pubMode === "sell";
    var edit = ui.editData;
    var draft = ensureDraft(edit);

    /* 卖：01 图 → 02 基本信息 → 03 价格 → 04 补充；求购省掉图，编号整体前移 */
    var stepPhoto = "01";
    var stepBasic = isSell ? "02" : "01";
    var stepPrice = isSell ? "03" : "02";
    var stepDesc = isSell ? "04" : "03";

    /* 分段编号：页面内的层级索引（01/02/03…），不是业务规则编号。
       编号显式传进来，不靠计数器——下面几块的拼装顺序和显示顺序并不一致 */
    function secHead(no, title, sub) {
      return '<div class="pub-h"><span class="pub-n">' + no + "</span>" +
        "<h2>" + title + "</h2>" +
        (sub ? '<span class="pub-hs">' + sub + "</span>" : "") + "</div>";
    }

    var tags = c.tags.map(function (t) {
      return '<button class="chip' + (ui.pubTag === t ? " on" : "") + '" data-tag="' + esc(t) + '">' + esc(t) + "</button>";
    }).join("");

    var catField = isSell
      ? '<div class="field"><label for="f-cat">分类</label>' +
        (edit
          ? '<div class="ro-box"><b>' + esc(c.name) + '</b>' +
            '<span class="hint" style="display:inline;margin-left:8px">分类不可改；要换分类请下架重发</span></div>'
          : '<select id="f-cat">' +
            S.categories.map(function (x) {
              return '<option value="' + esc(x.id) + '"' + (x.id === ui.pubCat ? " selected" : "") + ">" + esc(x.name) + "</option>";
            }).join("") + "</select>") +
        "</div>"
      : "";

    /* 分类专属字段：字段名 / 选项全部来自 /api/meta/categories，前端不写死 */
    var fields = c.fields.map(function (f) {
      var v = draft.fields[f.key] || "";
      if (f.options && f.options.length) {
        return '<div class="field"><label>' + esc(f.label) + '</label><select data-k="' + esc(f.key) + '">' +
          f.options.map(function (o) {
            return "<option" + (o === v ? " selected" : "") + ">" + esc(o) + "</option>";
          }).join("") + "</select></div>";
      }
      return '<div class="field"><label>' + esc(f.label) + '</label>' +
        '<input type="text" data-k="' + esc(f.key) + '" value="' + esc(v) + '" placeholder="选填，如实填写"></div>';
    }).join("");

    var priceBlock = isSell
      ? '<section class="pub-sec">' + secHead(stepPrice, "定个价", "写 0 就是送") +
        '<div class="field" data-f="price"><label for="f-price">价格</label>' +
          '<div class="pub-price"><span class="cur">¥</span>' +
            '<input id="f-price" type="number" min="0" max="99999999.99" step="0.01" inputmode="decimal" value="' + esc(draft.price) + '" placeholder="0">' +
            '<span class="unit">元</span></div>' +
          '<div class="emsg"></div>' +
          '<div class="hint">0 元表示免费赠送。付款和结算均为模拟操作。</div>' +
        '</div><div class="pub-reference">' +
          '<button type="button" class="btn ghost sm" data-act="price-reference" aria-controls="price-reference">查同类成交价</button>' +
          '<span id="price-reference" role="status">按「' + esc(ui.pubTag) + '」近 30 天的付费成交统计</span>' +
        "</div></section>"
      : '<section class="pub-sec">' + secHead(stepPrice, "期望价位", "可只填一边") +
        '<div class="field" data-f="price"><label>多少钱能接受</label>' +
          '<div class="pub-range">' +
            '<input id="f-pmin" type="number" min="0" step="0.01" aria-label="最低预算" inputmode="decimal" value="' + esc(draft.pmin) + '" placeholder="最低">' +
            '<span class="dash">—</span>' +
            '<input id="f-pmax" type="number" min="0" step="0.01" aria-label="最高预算" inputmode="decimal" value="' + esc(draft.pmax) + '" placeholder="最高">' +
          "</div>" +
          '<div class="emsg"></div>' +
          '<div class="hint">两边留空表示面议，最高填 0 表示只接受赠送。</div>' +
        "</div></section>";

    var photoBlock = isSell
      ? '<section class="pub-sec">' + secHead(stepPhoto, "拍张实拍图", "第一张当封面") +
        '<div class="field">' +
          '<div class="photos pub-photos">' + pubSlotsHtml() + "</div>" +
          '<input type="file" id="pub-file" accept="image/jpeg,image/png,image/webp" hidden>' +
          '<div class="hint">支持 JPG / PNG / WebP，单张 ≤5MB。不传也能发，但会进「待补图」，72 小时内必须补。</div>' +
        "</div></section>"
      : "";

    var basicBlock =
      '<section class="pub-sec">' + secHead(stepBasic, isSell ? "这是什么" : "求购什么",
        isSell ? "分类决定下面的专属字段" : "一句话说清要什么") +
        catField +
        (isSell
          ? '<div class="field"><label>标签（选一个）</label><div class="subbar pub-tags" style="margin:0">' + tags + "</div></div>"
          : "") +
        '<div class="field" data-f="title"><label for="f-title">标题</label>' +
          '<input id="f-title" maxlength="40" value="' + esc(draft.title) + '" placeholder="' +
            (isSell ? "例：iPad 第 9 代 64G 深空灰（4—40 字）" : "例：求一本《数据结构》严蔚敏版（4—40 字）") +
          '"><div class="emsg"></div></div>' +
        (isSell && !edit ? '<div class="seller-needs"><button class="btn ghost sm" data-act="seller-needs">看看本校区谁在求购</button>' +
          '<div id="seller-needs-output" aria-live="polite"></div></div>' : "") +
      "</section>";

    var descBlock =
      '<section class="pub-sec">' + secHead(stepDesc, "补充说明",
        isSell ? "成色、瑕疵、面交地点" : "选填，发布后公开可见") +
        (isSell ? '<div class="pub-2col">' + fields + "</div>" : "") +
        '<div class="field" data-f="desc"><label for="f-desc">描述</label>' +
          '<textarea id="f-desc" maxlength="200" placeholder="' +
            (isSell ? "成色、瑕疵、面交地点……（5—200 字）" : "可补充版本、尺寸或成色，请勿填写联系方式（最多 200 字）") + '">' +
          esc(draft.desc) + '</textarea><div class="emsg"></div></div>' +
      "</section>";

    var mainBlocks = isSell
      ? photoBlock + basicBlock + priceBlock + descBlock
      : basicBlock + priceBlock + descBlock;

    var submitBlock =
      '<div class="pub-submit">' +
        '<button class="btn fill pub-go" data-act="pub-submit">' +
        (edit ? "保存修改" : (isSell ? "发布商品" : "发布求购")) + "</button>" +
        '<p class="pub-fine">提交即代表同意《校园交易公约》：仅校内面交</p>' +
      "</div>";

    var cover = (ui.pubImages || [])[0];
    var aside =
      '<aside class="pub-aside">' +
        '<div class="pub-pv">' +
          '<div class="pv-cap"><b>发布后长这样</b><span>列表里的一张卡</span></div>' +
          '<div class="pv-card">' +
            (isSell
              ? '<div class="pv-img' + (cover ? " has" : "") + '" data-pv="img">' +
                (cover ? '<img src="' + esc(cover) + '" alt="">' : "<span>还没选图</span>") + "</div>"
              : "") +
            '<div class="pv-body">' +
              '<span class="pv-tag" data-pv="tag">' + esc(isSell ? (ui.pubTag || "未分类") : "求购") + "</span>" +
              '<b class="pv-title" data-pv="title">' + esc(draft.title || (isSell ? "标题会显示在这里" : "求购标题会显示在这里")) + "</b>" +
              '<span class="pv-price" data-pv="price">—</span>' +
            "</div>" +
          "</div>" +
          '<p class="pv-note">只在本机预览，不会提交任何内容。</p>' +
        "</div>" +
        '<div class="pub-meet">' +
          "<b>在哪儿面交</b>" +
          "<p>东校区图书馆门口、一食堂后门，都是人多的地方。</p>" +
          '<button class="btn ghost sm" data-act="show-meetmap">看面交点地图</button>' +
        "</div>" +
        '<div class="pub-tips">' +
          "<b>发布前看一眼</b>" +
          "<ul>" +
            (isSell
              ? "<li><i>1</i>实拍、光线正常，成交快得多</li>" +
                "<li><i>2</i>不传图会进「待补图」，72 小时内必须补</li>" +
                "<li><i>3</i>只做校内面交，别留校外地址</li>"
              : "<li><i>1</i>写清书名、版本、第几版，别人才知道你说的是哪一本</li>" +
                "<li><i>2</i>价位写区间比写死一个数更容易被响应</li>" +
                "<li><i>3</i>只做校内面交，别留校外地址</li>") +
          "</ul>" +
        "</div>" +
      "</aside>";

    shell(
      '<div class="pub">' +
        pubHeadHtml(
            edit ? "编辑商品" : (isSell ? "发布闲置" : "发布求购"),
            edit ? "改完点保存。分类不可改，要换分类请下架重发。"
                 : (isSell ? "四段填完就能挂上去：先图后价，别人才看得懂。"
                           : "核对品名、规格和预算。点击发布后，标题、价位和说明将公开显示在求购广场。"),
            edit ? "#/me" : parentOf("#/publish"), false) +
        (edit ? "" :
          '<div class="pub-modes">' +
            '<button class="pub-mode' + (isSell ? " on" : "") + '" data-mode="sell">' +
              '<span class="pm-no">卖</span>' +
              '<span class="pm-t"><b>我要卖</b><i>把闲置挂上去</i></span></button>' +
            '<button class="pub-mode' + (isSell ? "" : " on") + '" data-mode="want">' +
              '<span class="pm-no">求</span>' +
              '<span class="pm-t"><b>我要求购</b><i>缺什么发个帖</i></span></button>' +
          "</div>") +
        '<div class="pub-grid">' +
          '<div class="pub-main">' + mainBlocks + submitBlock + "</div>" +
          aside +
        "</div>" +
      "</div>",
      { title: edit ? "编辑商品" : "发布", noTab: true, search: false, crumb: false });

    paintPreview();
  }

  /** 发布页三个图槽：有图显预览＋可移除，没图是加号槽。只重画槽位，不动表单其它输入 */
  function pubSlotsHtml() {
    return [0, 1, 2].map(function (i) {
      return pubSlotHtml(i);
    }).join("");
  }
  function pubSlotHtml(i) {
    var url = ui.pubImages[i] || "";
    if (url) {
      var count = ui.pubMarkers.filter(function (p) { return p.imageUrl === url; }).length;
      return '<div class="pslot has-img" data-slot="' + i + '">' +
        '<img src="' + esc(url) + '" alt="已选商品图">' +
        '<button type="button" class="mark-photo" data-mark-photo="' + i + '">' +
          (count ? count + ' 处瑕疵 · 编辑' : '标注瑕疵') + '</button>' +
        '<button class="ps-del" data-pub-del="' + i + '" aria-label="移除这张图">×</button></div>';
    }
    return '<div class="pslot' + (ui.pubUploading === i ? " uploading" : "") + '" data-slot="' + i + '">' +
      '<button class="ps-add" data-pub-pick="' + i + '" aria-label="选择图片"' +
      (ui.pubUploading === i ? " disabled" : "") + ">" + ICONS.plus +
      '<span>' + (ui.pubUploading === i ? "上传中…" : "实拍图") + "</span></button></div>";
  }
  function paintPubSlot(i) {
    paintPreview();                       // 封面变了，右侧预览跟着换
    var slot = document.querySelector('[data-slot="' + i + '"]');
    if (slot) {
      slot.outerHTML = pubSlotHtml(i);
      return;
    }
    // 兜底：找不到槽位（理论上不该发生）就整组重画
    var wrap = document.querySelector(".photos");
    if (wrap) wrap.innerHTML = pubSlotsHtml();
  }

  function pickPubImage(i) {
    ui.pubPick = i;
    var inp = document.getElementById("pub-file");
    if (!inp) return;
    inp.value = "";
    inp.click();
  }

  /** 个人中心「补图」：选一张 → 上传 → 追加到该商品（BR07 的另一半） */
  function addPhoto(goodsId) {
    ui.addPhotoFor = goodsId;
    var inp = document.getElementById("pub-file") || createHiddenFileInput();
    inp.value = "";
    inp.click();
  }
  function createHiddenFileInput() {
    var d = document.createElement("input");
    d.type = "file";
    d.id = "pub-file";
    d.accept = "image/jpeg,image/png,image/webp";
    d.hidden = true;
    document.body.appendChild(d);
    return d;
  }

  function submitPublish() {
    if (ui.pubUploading != null) { toast("请等图片上传完成"); return; }
    var currentSubmit = document.querySelector('[data-act="pub-submit"]');
    if (!currentSubmit || currentSubmit.disabled) return;
    var titleBox = document.querySelector('[data-f="title"]');
    var priceBox = document.querySelector('[data-f="price"]');
    var descBox = document.querySelector('[data-f="desc"]');
    [titleBox, priceBox, descBox].forEach(function (b) {
      if (b) { b.classList.remove("err"); var m = b.querySelector(".emsg"); if (m) m.textContent = ""; }
    });

    var title = (document.getElementById("f-title").value || "").trim();
    var desc = (document.getElementById("f-desc").value || "").trim();
    var bad = false;

    function mark(box, msg) {
      bad = true;
      box.classList.add("err");
      var m = box.querySelector(".emsg");
      if (m) m.textContent = msg;
    }

    if (title.length < 4 || title.length > 40) {
      mark(titleBox, title.length ? "标题需要 4—40 个字（当前 " + title.length + " 个），请补全关键信息" : "标题不能为空");
    }
    if (ui.pubMode === "sell" && (desc.length < 5 || desc.length > 200)) {
      mark(descBox, desc.length ? "描述需要 5—200 个字（当前 " + desc.length + " 个）" : "请写一句商品描述");
    } else if (desc.length > 200) {
      mark(descBox, "求购说明最多 200 个字");
    }

    if (ui.pubMode === "sell") {
      var raw = document.getElementById("f-price").value;
      var p = Number(raw);
      if (raw === "" || !isFinite(p) || p < 0) {
        mark(priceBox, raw === "" ? "请填写商品价格" : "价格不能是负数（0 元表示免费赠送）");
      } else if (!document.getElementById("f-price").validity.valid) {
        mark(priceBox, "商品价格最多 8 位整数、2 位小数");
      }
    } else {
      var a = document.getElementById("f-pmin").value, b = document.getElementById("f-pmax").value;
      var lo = a === "" ? null : Number(a), hi = b === "" ? null : Number(b);
      if (lo !== null && hi !== null && lo > hi) mark(priceBox, "期望区间不成立：最低价不能高于最高价");
      else if (lo !== null && lo < 0) mark(priceBox, "期望价不能是负数");
      else if (hi !== null && hi < 0) mark(priceBox, "期望价不能是负数");
      else if (!document.getElementById("f-pmin").validity.valid || !document.getElementById("f-pmax").validity.valid ||
               lo >= 100000000 || hi >= 100000000) mark(priceBox, "期望价最多 8 位整数、2 位小数");
    }

    if (bad) {
      toast("请按红字提示修改（输入已保留）");
      var first = document.querySelector(".field.err");
      if (first) first.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    if (ui.pubMode === "sell") {
      var fields = {};
      Array.prototype.forEach.call(document.querySelectorAll("[data-k]"), function (n) {
        fields[n.getAttribute("data-k")] = n.value;
      });
      var payload = {
        title: title, tag: ui.pubTag,
        price: Number(document.getElementById("f-price").value),
        description: desc,
        images: (ui.pubImages || []).filter(Boolean),
        markers: ui.pubMarkers.filter(function (m) { return ui.pubImages.includes(m.imageUrl); }),
        fields: fields
      };
      // 编辑不带 cat：分类不可改，后端也不接受这个字段
      currentSubmit.disabled = true;
      var save = ui.editId
        ? api.goods.update(ui.editId, payload)
        : api.goods.publish(Object.assign({ cat: ui.pubCat, cover: null }, payload));

      save.then(function (d) {
        if (!currentSubmit.isConnected) return;
        S.cateCounts = S.v1stats = null;
        if (ui.editId) {
          var editedId = ui.editId;
          ui.editId = null; ui.editData = null; ui.pubImages = []; ui.pubDraft = null;
          toast(d && d.card && d.card.status === "pendingReview" ? "已保存修改，商品进入待审核" : "已保存修改");
          ui.from = "#/me/publish";             // 从我的发布进来编辑的：新详情页的父级仍是我的发布
          replaceHash("#/goods/" + editedId);   // 表单已完成：返回不该再退回编辑页
          return;
        }
        var pst = d.card.status;
        toast(pst === "pendingReview"
          ? "已提交审核（" + (d.card.auditNote || "命中风控规则") + "），通过后才会展示"
          : (pst === "needPhoto" ? "发布成功：" + d.card.title + "（待补图，72 小时内补）"
            : "发布成功：" + d.card.title + "，已进入首页商品流"));
        ui.pubImages = [null, null, null]; ui.pubMarkers = [];
        ui.pubDraft = null;                  // 发布完成，下一件从空白开始
        clearPubDraft();
        S.cateCounts = null;                 // 分类页的「在卖几件」得重算
        ui.from = "#/home";
        replaceHash("#/goods/" + d.card.id);
      }).catch(function (e) {
        currentSubmit.disabled = false;
        if (!currentSubmit.isConnected) return;
        // 服务端校验失败时 data 是 {字段: 提示}，点名到字段（与前端校验同一套话术）
        if (e.status === 400 && e.data && typeof e.data === "object") {
          if (e.data.title) mark(titleBox, e.data.title);
          if (e.data.description) mark(descBox, e.data.description);
          toast(e.message);
        } else fail(e, ui.editId ? "保存失败" : "发布失败");
      });
    } else {
      var submit = document.querySelector('[data-act="pub-submit"]');
      submit.disabled = true;
      api.publishWant({
        title: title,
        description: desc || null,
        rangeMin: lo,
        rangeMax: hi
      }).then(function (w) {
        toast("求购已发布到求购广场：" + w.title);
        S.cateCounts = S.v1stats = null;
        if (!submit.isConnected) return;
        ui.pubDraft = null;
        ui.wantFilter = "mine";
        ui.wantGroup = "";
        ui.wantSort = "latest";
        clearPubDraft();
        replaceHash("#/wants");
      }).catch(function (e) {
        submit.disabled = false;
        if (e.status === 400 && e.data && e.data.title) mark(titleBox, e.data.title);
        else if (e.status === 400 && e.data && e.data.description) mark(descBox, e.data.description);
        else if (e.status === 400 && e.data && (e.data.range || e.data.rangeMin || e.data.rangeMax)) {
          mark(priceBox, e.data.range || e.data.rangeMin || e.data.rangeMax);
        }
        else fail(e, "发布求购失败");
      });
    }
  }

  function doVerify() {
    var no = (document.getElementById("vf-no").value || "").trim();
    if (!/^\d{8,12}$/.test(no)) { fieldError("vf-no", "学号应为 8—12 位数字"); return; }
    api.auth.verify({
      studentNo: no,
      grade: (document.getElementById("vf-grade").value || "").trim(),
      major: (document.getElementById("vf-major").value || "").trim()
    }).then(function (me) {
      S.me = me;
      if (S.meView) S.meView.user = me;
      toast("认证通过，现在可以发布与私聊了");
      viewPublish();
    }).catch(function (e) { fail(e, "认证失败"); });
  }

  /* ============================================================
   * 十、消息（P10）与私聊（P11）
   *
   * 上一版把「会话列表」和「对话」塞进了同一个页面，那不像任何一个真实的 IM：
   * 会话列表属于 P10 消息页，聊天页只该是一对一的对话。这一版拆开了：
   *   #/messages → 会话列表（点击进 #/chat/{convId}）
   *   #/chat/{id} → 只有这一场对话
   *
   * 聊天页的结构参考抖音私信：页内顶栏（返回＋对方头像＋昵称/在线＋主页入口）、
   * 商品上下文条、按 5 分钟分组的时间线、对方消息带头像而自己不重复头像、
   * 底部圆角输入条。配色与字体仍走方案 C（纸色＋砖红＋衬线标题），不另起一套。
   *
   * 口径不变：议价 3 轮上限（BR13）、议价不自动成交（Q06）、BR04 校内面交、
   * 未认证对方给风险提示 —— 这些是业务规则，不因换布局而改。
   * ============================================================ */
  var chatCache = { list: [], page: null };
  var EMOJIS = ["🙂", "😄", "😅", "👍", "🙏", "🎉", "😭", "🤔", "❤️", "👌"];

  /* ---------- P10 消息页：会话列表 ---------- */
  function convRowHtml(x, active) {
    var topic = x.goodsId ? (x.goodsTitle || "商品已删除") : (x.wantTitle || "求购话题");
    if (x.wantId) topic = x.wantId + " · " + topic;
    var last = x.lastText ? String(x.lastText) : "";
    if (x.lastType === "bargain") last = "【议价】" + last;
    return '<div class="conv' + (active ? " on" : "") + '" data-nav="#/chat/' + esc(x.id) + '">' +
      avatarHtml(x.peerName, x.peerId) +
      '<div class="conv-main">' +
        '<div class="conv-line"><span class="conv-name">' + esc(x.peerName) +
          (x.peerOnline ? ' <span class="tag ok">在线</span>' : "") + "</span>" +
          '<span class="conv-time">' + esc(x.lastAtText || "") + "</span></div>" +
        '<div class="conv-prev"><p>' + esc(last || "（还没有消息，去打个招呼）") + "</p>" +
          (x.unread ? '<span class="bdg">' + x.unread + "</span>" : "") + "</div>" +
        (x.goodsId || x.wantTitle
          ? '<div class="conv-good">' + (x.goodsId ? ICONS.chat : "🧾") +
            "<b>" + esc(topic) + "</b>" +
            (x.goodsPrice != null ? '<span class="gp">' + money2(x.goodsPrice) + "</span>" : "") + "</div>"
          : "") +
      "</div></div>";
  }

  /* 消息页顶部的系统通知入口：通知不再只做「未读合并卡」，历史都在 #/notices */
  function noticeEntryHtml() {
    var n = (S.meView && S.meView.unreadNotices) || 0;
    return '<div class="notice-entry" data-nav="#/notices">' +
      '<span class="ne-ico">🔔</span>' +
      '<div class="ne-txt"><b>系统通知</b><span>' +
      (n ? n + " 条未读" : "认证结果、订单动态、举报处置") + "</span></div>" +
      '<span class="ne-go">›</span></div>';
  }

  function viewMessages() {
    if (!S.me) { nav("#/messages"); return; }
    var token = ++renderToken;
    shell(blockLoading("正在加载会话…"), { title: "消息", search: false });

    api.conversations.list().then(function (list) {
      if (token !== renderToken) return;
      chatCache.list = list || [];
      if (!chatCache.list.length) {
        shell(noticeEntryHtml() + blockEmpty("💬", "还没有任何消息",
          "在商品详情点「聊一聊」就会开一个会话；这里不会自动冒出人来找你"),
          { title: "消息", search: false });
        return;
      }
      var unread = chatCache.list.reduce(function (a, c) { return a + (c.unread || 0); }, 0);
      shell(
        noticeEntryHtml() +
        '<div class="sect" style="margin-top:4px">会话' +
        '<span class="more">' + (unread ? unread + " 条未读" : "全部已读") + "</span></div>" +
        '<div class="rows">' + chatCache.list.map(function (c) { return convRowHtml(c); }).join("") + "</div>",
        // 注意：map(convRowHtml) 会把数组下标当 active 传进去，列表里第 2 条起会被误标成「选中」
        { title: "消息", search: false });
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e), { title: "消息", search: false });
    });
  }

  /* 系统通知历史（P10 的通知区）：全部通知，未读高亮，可一键标已读 */
  function viewNotices() {
    if (!S.me) { nav("#/notices"); return; }
    var token = ++renderToken;
    shell(blockLoading("正在加载通知…"),
      { title: "系统通知", noTab: true, search: false, back: "#/messages" });

    api.me.notices().then(function (list) {
      if (token !== renderToken) return;
      var arr = list || [];
      var unread = arr.filter(function (n) { return !n.read; }).length;

      var head = arr.length
        ? '<div class="sect" style="margin-top:4px">全部通知' +
          '<span class="more">' + (unread ? unread + " 条未读" : "全部已读") + "</span></div>" +
          (unread
            ? '<div style="text-align:right;margin-bottom:8px">' +
              '<button class="btn ghost sm" data-act="notices-read">全部标为已读</button></div>'
            : "")
        : "";

      var rows = arr.length
        ? '<div class="rows">' + arr.map(function (n) {
            /* 通知正文里带订单号/商品号（O02、G08）时给出对应页面，没有号的就只读 */
            var mm = String(n.text || "").match(/(?:^|[^A-Za-z0-9])([OG]\d{2,})(?![A-Za-z0-9])/);
            var go = mm ? (mm[1].charAt(0) === "O" ? "#/order/" : "#/goods/") + mm[1] : "";
            return '<div class="list-entry notice-row' + (n.read ? "" : " unread") + (go ? " linkable" : "") + '"' +
              (go ? ' data-nav="' + go + '" role="link" tabindex="0"' : "") + '>' +
              '<div class="body"><div class="t" style="font-weight:' + (n.read ? 400 : 600) + '">' +
              esc(n.text) + "</div>" +
              '<div class="meta">' + esc(n.atText || "") + (go ? " · 点开查看" : "") + "</div></div>" +
              (n.read ? "" : '<span class="n-dot" aria-label="未读"></span>') + "</div>";
          }).join("") + "</div>"
        : blockEmpty("🔔", "还没有系统通知", "认证结果、订单动态、举报处置会出现在这里");

      shell(head + rows, { title: "系统通知", noTab: true, search: false, back: "#/messages" });
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e), { title: "系统通知", noTab: true, search: false, back: "#/messages" });
    });
  }

  /* ---------- P11 聊天页：一对一对话 ---------- */
  function viewChat(convId) {
    if (!S.me) { nav("#/messages"); return; }
    var token = ++renderToken;
    if (convId) ui.chatId = convId;
    shell(blockLoading("正在打开会话…"), { noTab: true, noTop: true, raw: true, search: false });

    var target = convId || ui.chatId;
    var cached = chatCache.list.some(function (c) { return c.id === target; });
    var pre = cached ? Promise.resolve(chatCache.list) : api.conversations.list();
    pre.then(function (list) {
      if (token !== renderToken) return;
      if (list) chatCache.list = list || [];
      var sel = target ? chatCache.list.find(function (c) { return c.id === target; }) : chatCache.list[0];
      if (!sel) {
        /* 可能从旧链接进来或会话已被删；给一条明确的出路，不要白屏 */
        shell(blockEmpty("💬", "找不到这个会话", "它可能已经不在你的消息列表里了",
          '<button class="btn fill sm" data-nav="#/messages">回到消息</button>'),
          { title: "私聊", noTab: true, search: false, back: "#/messages" });
        return;
      }
      ui.chatId = sel.id;
      // 消息加载完再挂输入框，避免第二次渲染清掉用户刚输入的首条回应。
      return loadMessages(sel.id, token);
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e), { title: "私聊", noTab: true, search: false, back: "#/messages" });
    });
  }

  /** 时间线的解析：后端给 "2026-10-12T13:52"，统一成毫秒，用于 5 分钟分组 */
  function parseAt(a) {
    if (!a) return NaN;
    var s = String(a).replace(" ", "T");
    if (s.length === 16) s += ":00";
    var t = Date.parse(s);
    return isNaN(t) ? NaN : t;
  }

  function textMsgHtml(m, head) {
    var me = m.mine;
    return '<div class="mrow' + (me ? " me" : "") + '">' +
      (me ? "" : avatarHtml(head && head.peerName, head && head.peerId, "sm")) +
      '<div class="mcol"><div class="bubble">' + esc(m.text) + "</div></div></div>";
  }

  function bargainMsgHtml(m, head, sel) {
    var me = m.mine;
    var o = m.offer;
    var buyer = o && S.me && o.buyerId === S.me.id;
    var bySeller = o && o.sellerId === m.fromId;
    var status = "参考报价";
    var acts = "";
    var note = sel.goodsId ? "这条历史议价没有锁定成交价格。" : "未关联实物，报价仅供协商，不占用商品。";
    if (o) {
      var link = '<button class="offer-item" data-nav="#/goods/' + esc(o.goodsId) + '">查看实物 · ' + esc(o.goodsTitle) + ' ↗</button>';
      note = link;
      if (o.orderId) {
        status = "已下单";
        acts = '<button class="btn sm ghost" data-nav="#/order/' + esc(o.orderId) + '">查看订单 ' + esc(o.orderId) + '</button>';
      } else if (!o.usable) {
        status = m.state === "rejected" ? "已被新报价替代" : "已失效";
      } else {
        var ready = bySeller || m.state === "accepted";
        status = ready ? "待买家下单" : "待卖家同意";
        note += '<span>有效至 ' + esc(o.expiresAt.replace("T", " ").slice(0, 16)) + ' · 下单前不留货</span>';
        if (ready && buyer) {
          acts = '<button class="btn sm fill" data-bargain-order="' + esc(m.id) + '">按 ' + money2(m.price) + ' 下单</button>';
        } else if (!ready && !buyer) {
          acts = '<button class="btn sm fill" data-accept-offer="' + esc(m.id) + '">同意此价</button>';
        }
      }
    }
    return '<div class="mrow' + (me ? " me" : "") + '">' +
      (me ? "" : avatarHtml(head && head.peerName, head && head.peerId, "sm")) +
      '<div class="mcol" style="max-width:84%"><div class="bargain-card">' +
        '<div class="bc-head">' + ICONS.chat + (sel.goodsId ? (me ? "我的议价" : "对方议价") :
          (me ? "我的报价" : "对方报价")) + '<span class="tag neutral">第 ' + m.round + ' 轮</span></div>' +
        '<div class="bc-price price">' + money2(m.price) + '</div>' +
        '<b class="offer-state">' + status + '</b>' +
        (sel.goodsId ? '<div class="bc-text">' + esc(m.text) + '</div>' : '') +
        '<div class="bc-note">' + note + '</div>' + (acts ? '<div class="bc-acts">' + acts + '</div>' : '') +
      '</div></div></div>';
  }

  function chatBodyHtml(messages, head, sel) {
    if (!messages.length) {
      return '<div class="empty" style="padding:40px 0 24px"><b>还没有消息</b>' +
        '<div style="color:var(--text3);font-size:14px">发第一条打个招呼吧</div></div>';
    }
    var out = "", prevT = null;
    messages.forEach(function (m) {
      var t = parseAt(m.at);
      var needTime = (prevT === null) || (!isNaN(t) && t - prevT > 5 * 60 * 1000);
      if (needTime) out += '<div class="chat-time"><span>' + esc(m.atText || "") + "</span></div>";
      if (!isNaN(t)) prevT = t;
      out += m.type === "bargain" ? bargainMsgHtml(m, head, sel) : textMsgHtml(m, head);
    });
    return out;
  }

  /** 顶部「关于哪件东西」的常驻上下文条 —— 随时知道在聊什么，也能直接去下单 */
  function chatCtxHtml(sel, want) {
    if (!sel.goodsId) {
      var info = want ? esc(sel.wantId) + ' · ' + esc(want.rangeText) +
        ' · <span id="chat-want-state">' + (want.open ? "进行中" : "已关闭，原聊天可继续") + '</span>' : "求购话题";
      return sel.wantTitle
        ? '<div class="chat-ctx"><span class="ctx-ico">🧾</span>' +
          '<div class="ctx-txt"><b>' + esc(sel.wantTitle) + '</b><span>' + info + '</span>' +
          (want && want.description ? '<details><summary>求购说明</summary>' + esc(want.description) + '</details>' : '') +
          '</div></div>'
        : "";
    }
    var ico = (sel.goodsCover && PH[sel.goodsCover]) ? PH[sel.goodsCover] : "📦";
    return '<div class="chat-ctx"><span class="ctx-ico">' + ico + "</span>" +
      '<div class="ctx-txt"><b>' + esc(sel.goodsTitle || "商品") + "</b>" +
      "<span>正在聊这件 · 校内面交</span></div>" +
      (sel.goodsPrice != null ? '<span class="ctx-price">' + money2(sel.goodsPrice) + "</span>" : "") +
      '<button class="btn fill sm" data-nav="#/goods/' + esc(sel.goodsId) + '">看商品</button></div>';
  }

  function chatDockHtml(sel, used, limit, verified) {
    var hasGoods = !!sel.goodsId;
    var risk = verified ? "只在校内公共地点面交，不要先转账（公约 BR04）"
      : "对方尚未完成学生认证，注意交易风险";
    return '<div class="chat-dock">' +
      '<div class="chat-foot">' +
      (hasGoods || sel.wantId
        ? '<span class="rounds">议价 ' + used + "/" + limit + "</span>" +
          '<button class="btn ghost sm" data-act="open-bargain"' +
          (used >= limit ? " disabled" : "") + ">" +
          (used >= limit ? "已用满 " + limit + " 轮" : hasGoods ? "出价议价" : "求购报价") + "</button>"
        : '<span class="rounds">自由话题</span>') +
      '<span class="hint">' + esc(risk) + "</span></div>" +
      '<div class="emoji-row" id="emoji-row" hidden>' +
        EMOJIS.map(function (e) { return '<button data-emoji="' + e + '">' + e + "</button>"; }).join("") +
      "</div>" +
      '<div class="chat-toolbar">' +
        '<button class="tb-ico" data-act="chat-emoji" aria-label="表情">🙂</button>' +
        '<input id="chat-in" placeholder="说点什么…（Enter 发送）" maxlength="300" ' +
          'aria-label="输入消息">' +
        '<button class="send" data-chat-send>发送</button>' +
      "</div></div>";
  }

  function renderChat(sel, page) {
    var head = page ? page.head : sel;
    var messages = page ? page.messages : [];
    var verified = page ? page.counterpartVerified : true;
    var used = page ? page.myBargainUsed : 0;
    var limit = page ? page.bargainLimit : 3;
    var riskHint = page ? page.riskHint : null;
    var name = head ? head.peerName : "";
    var pid = head ? head.peerId : "";

    /* 桌面双栏：左侧常驻会话列表（<720px 由 CSS 隐藏），右侧对话区。
       IM 惯例（微信网页版/Telegram Web）：列表常驻，就不存在「怎么返回」的问题。 */
    var side = '<aside class="chat-side">' +
      '<div class="cs-head"><b>消息</b><span>' + chatCache.list.length + " 个会话</span></div>" +
      '<div class="cs-list">' +
        chatCache.list.map(function (c) { return convRowHtml(c, c.id === sel.id); }).join("") +
      "</div></aside>";

    shell(
      '<div class="chat-wrap">' + side +
      '<div class="chat-main">' +
        '<div class="chat-top">' +
          '<button class="back" data-nav="#/messages" aria-label="返回消息列表"><span class="bk-ico">' + ICONS.back + '</span><span class="bk-txt">返回</span></button>' +
          '<div class="ct-main">' + avatarHtml(name, pid, "sm") +
            '<div class="ct-name"><b>' + esc(name) + "</b><span>" +
              (head && head.peerOnline ? "在线" : "离线") +
              (head && head.peerCampus ? " · " + esc(head.peerCampus) : "") +
            "</span></div></div>" +
          (pid ? '<button class="ct-home" data-nav="#/seller/' + esc(pid) + '">主页 ›</button>' : "") +
        "</div>" +
        chatCtxHtml(sel, page.want) +
        (!verified
          ? '<div class="chat-tip"><span>对方还没有完成学生认证，站内信请只用于约见面</span></div>'
          : "") +
        (riskHint
          ? '<div class="chat-tip warn chat-risk-tip" role="alert"><span>⚠ ' + esc(riskHint) + "</span></div>"
          : "") +
        '<div class="chat-body" id="chat-body">' + chatBodyHtml(messages, head, sel) + "</div>" +
        chatDockHtml(sel, used, limit, verified) +
      "</div></div>",
      { noTab: true, noTop: true, raw: true, search: false });

    var box = document.getElementById("chat-body");
    if (box) box.scrollTop = box.scrollHeight;
    var inp = document.getElementById("chat-in");
    if (inp) inp.focus();
    startChatPoll();
  }

  /* ---------- 聊天轮询（5 秒） ----------
     为什么用轮询而不是 WebSocket：本项目的部署形态是一个 jar 单机跑，
     轮询不需要额外协议与服务端连接管理；消息量小，5 秒延迟对「约面交」的场景够用。
     离开会话页 / 标签页不可见时都不发请求。 */
  function stopChatPoll() {
    if (ui.chatTimer) {
      clearInterval(ui.chatTimer);
      ui.chatTimer = null;
    }
  }

  /** 增量拉取当前会话消息：WS 推送与 5 秒轮询共用，只有新消息才动 DOM */
  function syncChatMessages() {
    if (!ui.chatId || document.hidden) return;
    if (location.hash.indexOf("#/chat") !== 0) return;
    var convId = ui.chatId;
    api.conversations.messages(convId).then(function (page) {
      if (location.hash.indexOf("#/chat") !== 0 || ui.chatId !== convId) return;
      var state = document.getElementById("chat-want-state");
      if (state && page.want) state.textContent = page.want.open ? "进行中" : "已关闭，原聊天可继续";
      var prev = chatCache.page;
      var prevLast = prev && prev.messages && prev.messages.length
        ? prev.messages[prev.messages.length - 1].id : null;
      var nowLast = page.messages && page.messages.length
        ? page.messages[page.messages.length - 1].id : null;
      chatCache.page = page;
      // 同一条报价的状态可独立变化，不能只比较最后一条消息的编号。
      function revisions(p) {
        return p && p.messages.filter(function (x) { return x.offer; }).map(function (x) {
          return [x.id, x.state, x.offer.usable, x.offer.orderId].join("/");
        }).join("|");
      }
      if (prevLast === nowLast && revisions(prev) === revisions(page)) return;

      var sel = chatCache.list.filter(function (c) { return c.id === ui.chatId; })[0] || {};
      var box = document.getElementById("chat-body");
      if (!box) return;
      var stick = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
      box.innerHTML = chatBodyHtml(page.messages, page.head, sel);
      if (stick) box.scrollTop = box.scrollHeight;
      refreshBadges();
    }).catch(function () {
      // 刷新失败静默：网络抖一下就弹 toast 会很吵，下一拍再试
    });
  }

  function startChatPoll() {
    stopChatPoll();
    ui.chatTimer = setInterval(function () {
      if (!ui.chatId || document.hidden) return;
      if (location.hash.indexOf("#/chat") !== 0) { stopChatPoll(); return; }
      syncChatMessages();
    }, 5000);
  }

  /** 会话里的金额（BigDecimal 过来的纯数字）——统一走「整数不带小数、0 显示 0」的口径 */
  function money2(v) {
    if (v == null || v === "") return "—";
    var n = Number(v);
    if (!isFinite(n)) return esc(v);
    return Number.isInteger(n)
      ? '<span class="cur">¥</span>' + n
      : '<span class="cur">¥</span>' + n.toFixed(2);
  }

  function loadMessages(convId, token) {
    return api.conversations.messages(convId).then(function (page) {
      if (token !== renderToken || ui.chatId !== convId) return;
      var input = document.getElementById("chat-in");
      var draft = input && input.value;
      chatCache.page = page;
      refreshBadges();
      renderChat(chatCache.list.filter(function (c) { return c.id === convId; })[0] || {}, page);
      if (draft) document.getElementById("chat-in").value = draft;
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e), { title: "私聊", noTab: true, search: false, back: "#/messages" });
    });
  }

  function doSend() {
    var input = document.getElementById("chat-in");
    if (!input) return;
    var txt = (input.value || "").trim();
    if (!txt) return;
    var button = document.querySelector("[data-chat-send]");
    if (button.disabled) return;
    button.disabled = true;
    var token = renderToken;
    var convId = ui.chatId;
    api.conversations.send(convId, txt).then(function () {
      if (token !== renderToken || ui.chatId !== convId) return;
      var box = document.getElementById("chat-body");
      var stick = !box || (box.scrollHeight - box.scrollTop - box.clientHeight < 90);
      if (input.value.trim() === txt) input.value = "";
      return loadMessages(convId, token).then(function () {
        if (token !== renderToken || ui.chatId !== convId) return;
        var el2 = document.getElementById("chat-in");
        if (el2) el2.focus();
        var b2 = document.getElementById("chat-body");
        /* 只有当用户本来就在底部时才自动滚到底，别把正在翻记录的人拽走 */
        if (b2 && stick) b2.scrollTop = b2.scrollHeight;
      });
    }).catch(function (e) {
      button.disabled = false;
      if (token === renderToken && ui.chatId === convId) fail(e, "发送失败");
    });
  }

  function openBargain() {
    var sel = chatCache.list.filter(function (c) { return c.id === ui.chatId; })[0];
    if (!sel) return;
    var token = renderToken;
    var want = chatCache.page && chatCache.page.want;
    var mask = el('<div class="modal-mask" data-closable="1" data-quote></div>');
    function render(msg) {
      var subject = want ? '「' + esc(sel.wantTitle) + '」的期望价位为 ' + esc(want.rangeText) +
        '。每人最多出价 3 轮，报价不会下单或占用商品。' : '围绕「' + esc(sel.goodsTitle || "这件商品") + '」出价' +
        (sel.goodsPrice != null ? "，挂牌 " + money2(sel.goodsPrice) : "") + '。每人最多出价 3 轮，不会自动成交。';
      mask.innerHTML = '<div class="modal"><h3>' + (want ? '求购报价' : '出价议价') + '</h3>' +
        '<div class="m-sub">' + subject + '</div>' +
        (want && want.open && !want.mine ?
          '<div class="field"><label for="bg-goods">关联我的在售商品</label>' +
          '<select id="bg-goods"><option value="">只聊价格，不关联商品</option></select>' +
          '<div class="hint" id="bg-help">正在查找在售商品…</div></div>' : '') +
        '<div class="field" data-f="bp"><label for="bg-price">你的出价（元）</label>' +
        '<input id="bg-price" type="number" min="0" max="99999999.99" step="0.01" inputmode="decimal" placeholder="' +
        (want ? '0 元表示赠送' : '不能高于挂牌价') + '"><div class="emsg"></div></div>' +
        (msg ? '<div class="err-detail">' + esc(msg) + "</div>" : "") +
        '<button class="btn fill" style="width:100%" data-bg-go>发出这轮出价</button>' +
        '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-bg-x>取消</button></div></div>';
    }
    function loadListings(page) {
      var select = mask.querySelector("#bg-goods");
      if (!select) return;
      var help = mask.querySelector("#bg-help");
      api.me.goods({ status: "onSale", page: page, size: 40 }).then(function (list) {
        if (!select.isConnected) return;
        list.items.forEach(function (item) {
          if (item.status !== "onSale") return;
          var option = new Option(item.title + " · " + item.priceText, item.id);
          option.dataset.price = String(item.price);
          select.add(option);
        });
        help.textContent = select.options.length > 1 ? "关联后买家可以按本次报价下单，有效期 24 小时。" : "暂无在售商品。可先发布闲置，再回来关联。";
        if (list.hasMore) loadListings(page + 1);
      }).catch(function () { help.textContent = "暂时无法加载商品，仍可发送参考价。"; });
      select.onchange = function () {
        var item = select.selectedOptions[0];
        var amount = mask.querySelector("#bg-price");
        amount.value = item.dataset.price || "";
        amount.max = item.dataset.price || "99999999.99";
      };
    }
    render("");
    document.body.appendChild(mask);
    loadListings(1);
    mask.addEventListener("click", function (ev) {
      if (ev.target.closest("[data-bg-x]")) { mask.remove(); return; }
      if (ev.target.closest("[data-bg-go]")) {
        var field = mask.querySelector("#bg-price");
        var raw = field.value;
        var p = Number(raw);
        if (raw === "" || !field.validity.valid) {
          var b = mask.querySelector('[data-f="bp"]');
          b.classList.add("err");
          b.querySelector(".emsg").textContent = field.validity.rangeOverflow ? "出价不能高于商品挂牌价" :
            "请填写不小于 0 的出价，最多 8 位整数、2 位小数";
          return;
        }
        ev.target.closest("[data-bg-go]").disabled = true;
        var attached = mask.querySelector("#bg-goods");
        api.conversations.bargain(sel.id, p, (attached && attached.value) || undefined).then(function (message) {
          mask.remove();
          if (token !== renderToken || ui.chatId !== sel.id) return;
          toast("第 " + message.round + " 轮出价已发出");
          loadMessages(sel.id, token);
        }).catch(function (e) {
          mask.querySelector("[data-bg-go]").disabled = false;
          mask.querySelector('[data-f="bp"]').classList.add("err");
          mask.querySelector(".emsg").textContent = e.message || "发送失败，请稍后重试";
        });
      }
    });
  }

  /* ============================================================
   * 十一、个人中心（P14）＋ 四个独立子页
   *   2026-11-17：这四块原来是个人中心里的四个页签 —— 一页里既放资料又放列表，
   *   切页签滚动位置跟着乱，「返回」也说不清该退回哪。现在拆成四条独立路由：
   *     #/me            总览（资料卡 ＋ 四个数字 ＋ 四个入口 ＋ 更多）
   *     #/me/publish    我的发布（状态筛选 ＋ 上下架/编辑/删除/补图）
   *     #/me/orders     我的订单（角色 ＋ 五档状态）
   *     #/me/favs       我的收藏（卡片墙，失效项也保留）
   *     #/me/credit     信誉明细（分数卡 ＋ 流水 ＋ 评价）
   * ============================================================ */
  var ME_PAGES = {
    publish: { path: "#/me/publish", name: "我的发布" },
    orders: { path: "#/me/orders", name: "我的订单" },
    favs: { path: "#/me/favs", name: "我的收藏" },
    credit: { path: "#/me/credit", name: "信誉明细" }
  };

  /** /api/me 的聚合结果缓存一次：顶栏头像、角标、四个数字都吃它 */
  function meData() {
    return S.meView ? Promise.resolve(S.meView) : api.me.view().then(function (v) {
      S.meView = v; S.me = v.user; S.badges = { m: v.unreadMessages, n: v.unreadNotices };
      return v;
    });
  }

  function viewMe() {
    if (!S.me) { nav("#/me"); return; }
    var token = ++renderToken;
    shell(blockLoading("正在加载个人中心…"), { title: "个人中心", search: false });

    meData().then(function (v) {
      if (token !== renderToken) return;
      var u = v.user, st = v.stats || {};
      var rep = u.reputation == null ? "—" : u.reputation;

      var head =
        '<div class="me-head">' + avatarHtml(u.nickname, u.id, "lg") +
        '<div class="who"><b>' + esc(u.nickname) + "</b>" +
        '<div class="sub">' +
        (u.verify === "verified"
          ? '<span class="tag ok">' + esc(u.verifyLabel) + (u.studentNo ? " · 学号 " + esc(u.studentNo) : "") + "</span>"
          : '<span class="tag warn">' + esc(u.verifyLabel) + "（发布/私聊前需认证）</span>") +
        "<span>" + esc(u.campus) + "</span></div>" +
        '<div class="sub">' + repBadge({ reputation: u.reputation, level: u.level }) + "</div></div>" +
        '<button class="me-set" data-nav="#/settings" aria-label="设置" title="设置">⚙️</button></div>';

      /* 四个数字本身就是入口：点「收藏」直接进收藏页，不用再去下面找 */
      var stats = '<div class="me-stats">' +
        '<button class="st" data-nav="#/me/publish"><b>' + (st.onSale || 0) + "</b><span>在售</span></button>" +
        '<button class="st" data-nav="#/me/orders"><b>' + (st.doneOrders || 0) + "</b><span>完成交易</span></button>" +
        '<button class="st" data-nav="#/me/favs"><b>' + (st.favorites || 0) + "</b><span>收藏</span></button>" +
        '<button class="st" data-nav="#/me/credit"><b>' + rep + "</b><span>信誉分</span></button></div>";

      var hub = [
        ["publish", "📦", (st.onSale || 0) + " 件在售"],
        ["orders", "🧾", (st.doneOrders || 0) + " 笔已完成"],
        ["favs", "♡", (st.favorites || 0) + " 件收藏"],
        ["credit", "★", "信誉分 " + rep]
      ].map(function (x) {
        /* 竖版卡：图标与箭头一行，名称与实情在下。横版在宽屏上会空出一大段 */
        return '<button class="hub-card" data-nav="' + ME_PAGES[x[0]].path + '">' +
          '<span class="hc-top"><span class="hc-ic">' + x[1] + "</span>" +
            '<span class="hc-go" aria-hidden="true">→</span></span>' +
          '<span class="hc-t"><b>' + ME_PAGES[x[0]].name + "</b><i>" + x[2] + "</i></span>" +
        "</button>";
      }).join("");

      var menu = '<div class="sect">更多</div><div class="menu">' +
        '<div class="mi" data-act="verify"><span class="ic">🏫</span>学生认证<span class="sub">' +
        esc(u.verifyLabel) + (u.joined ? " · " + esc(u.joined) + " 加入" : "") + "</span></div>" +
        (S.me.id ? '<div class="mi" data-nav="#/seller/' + esc(S.me.id) + '">我的主页（别人看到的我）<span class="sub">›</span></div>' : "") +
        '<div class="mi" data-nav="#/history"><span class="ic">🕘</span>浏览历史<span class="sub">看过的商品</span></div>' +
        '<div class="mi" data-nav="#/settings"><span class="ic">⚙️</span>设置<span class="sub">账号 · 通知 · 隐私</span></div>' +
        (u.role === "admin"
          ? '<div class="mi" data-nav="#/admin"><span class="ic">🛡️</span>管理端<span class="sub">待办台 · 举报处置 · 用户管理 · 审计日志</span></div>'
          : "") +
        '<div class="mi" data-act="logout"><span class="ic">🚪</span>退出登录<span class="sub">›</span></div>' +
        "</div>";

      shell(head + stats + '<div class="sect">我的</div><div class="me-hub">' + hub + "</div>" + menu,
        { title: "个人中心", search: false });
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e), { title: "个人中心", search: false });
    });
  }

  /** 四个子页共用一套壳：先确认身份、拿聚合数据（顶栏与角标要用），再交给各自的 loader 画内容 */
  function viewMeSub(key) {
    var p = ME_PAGES[key];
    if (!S.me) { nav(p.path); return; }
    var token = ++renderToken;
    /* 面包屑第一格写「个人中心」而不是「首页」：返回键与它指向同一个地方，读着才不别扭 */
    var opts = { title: p.name, noTab: true, search: false,
      crumb: '<button class="cb-back" data-nav="#/me" aria-label="返回个人中心">' +
          ICONS.back + " 返回</button>" +
        '<a class="cb-link" data-nav="#/me">个人中心</a>' +
        '<span class="cb-sep">/</span><span class="cb-cur">' + esc(p.name) + "</span>" };

    shell(blockLoading("正在加载" + p.name + "…"), opts);
    meData().then(function () {
      if (token !== renderToken) return;
      shell('<div id="me-body">' + blockLoading("正在加载…") + "</div>", opts);
      if (key === "publish") loadMyGoods(token);
      else if (key === "orders") loadMyOrders(token);
      else if (key === "favs") loadFavs(token);
      else loadCredit(api.me.credit(), token);
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e), opts);
    });
  }

  function meBody(html) {
    var box = document.getElementById("me-body");
    if (box) box.innerHTML = html;
  }

  /* 子页顶部的小工具条：左边一句实情（几条、什么口径），右边一个动作 */
  function msBar(left, right) {
    return '<div class="ms-bar"><div class="ms-left">' + left + "</div>" +
      (right || "") + "</div>";
  }

  /* ---------- 我的发布 ---------- */
  function loadMyGoods(token) {
    api.me.goods({ page: 1, size: 50 }).then(function (page) {
      if (token !== renderToken) return;
      var items = page.items || [];
      var counts = {};
      items.forEach(function (g) { counts[g.status] = (counts[g.status] || 0) + 1; });

      var chips = [["all", "全部"], ["onSale", "在售"], ["needPhoto", "待补图"],
        ["reserved", "交易中"], ["pendingReview", "审核中"], ["soldOut", "已售出"],
        ["offShelf", "已下架"]].map(function (f) {
        var n = f[0] === "all" ? items.length : (counts[f[0]] || 0);
        if (f[0] !== "all" && !n) return "";      // 没有这类就别占位
        return '<button class="chip' + (ui.myGoodsFilter === f[0] ? " on" : "") +
          '" data-mygoods-filter="' + f[0] + '">' + f[1] + (n ? " " + n : "") + "</button>";
      }).join("");

      var bar = msBar('<div class="wfilter">' + chips + "</div>",
        '<button class="btn sm fill" data-nav="#/publish">＋ 发布闲置</button>');

      var shown = ui.myGoodsFilter === "all"
        ? items
        : items.filter(function (g) { return g.status === ui.myGoodsFilter; });

      if (!items.length) {
        meBody(bar + blockEmpty("📦", "你还没有发布过商品", "发布后可在这里管理上下架、补图与删除",
          '<button class="btn fill sm" data-nav="#/publish">去发布</button>'));
        return;
      }
      if (!shown.length) {
        meBody(bar + blockEmpty("🔎", "这个状态下没有商品", "换个筛选看看",
          '<button class="btn ghost sm" data-mygoods-filter="all">看全部</button>'));
        return;
      }

      /* 我的发布卡：三段式。原来是「图 ｜ 正文（含按钮）｜ 价与状态」，
         手机上一列只剩 160px，标题顶到价格上、三个按钮溢出卡外（2026-11-17 重排）。 */
      meBody(bar + '<div class="myg-list">' + shown.map(function (g) {
        var warn = g.status === "needPhoto"
          ? '<div class="mg-note danger">待补图：' +
            (g.photoLeft == null ? "72 小时计时中" : "还剩 " + g.photoLeft + " 小时") + "，超时将自动下架</div>"
          : (g.status === "pendingReview"
            ? '<div class="mg-note danger">审核中：' + esc(g.auditNote || "等待管理员审核") + "，通过后才会展示在商品流中</div>"
            : (g.status === "offShelf" && g.auditNote
              ? '<div class="mg-note danger">下架/审核原因：' + esc(g.auditNote) +
                '。修改后会重新提交审核，或点「重新提交审核」再送审。</div>'
              : (g.status === "soldOut"
                ? '<div class="mg-note">已售出：不可重新上架，如需出售请重新发布</div>'
                : (g.offShelfAt ? '<div class="mg-note">曾下架：' + esc(g.offShelfAt) + "</div>" : ""))));

        /* 卖家操作：编辑 / 下架或重新上架 / 删除（有进行中订单时后端会 409，前端不藏按钮，让用户知道为什么不行） */
        var canDown = g.status === "onSale" || g.status === "needPhoto";
        var acts = '<div class="mg-acts">' +
          (g.status === "needPhoto"
            ? '<button class="btn sm fill" data-addimg="' + esc(g.id) + '">补图</button>' : "") +
          (g.status !== "soldOut"
            ? '<button class="btn sm ghost" data-edit-goods="' + esc(g.id) + '">编辑</button>' : "") +
          (g.status === "offShelf"
            ? '<button class="btn sm ghost" data-gstatus="' + esc(g.id) + '" data-to="onSale">' +
              (g.auditNote ? "重新提交审核" : "重新上架") + "</button>"
            : (canDown ? '<button class="btn sm ghost" data-gstatus="' + esc(g.id) + '" data-to="offShelf">下架</button>' : "")) +
          '<button class="btn sm ghost danger" data-del-goods="' + esc(g.id) + '">删除</button>' +
          "</div>";

        return '<article class="myg-card" data-nav="#/goods/' + esc(g.id) + '">' +
          '<div class="mg-mid">' + imgbox(g.cover, "", g.images) +
            '<div class="mg-b"><b class="mg-t">' + esc(g.title) + "</b>" +
              '<span class="mg-meta">' + g.views + " 浏览 · " + g.asks + " 人想要 · " + esc(g.catName) + "</span>" +
              '<div class="mg-prow"><span class="mg-p">' + money(g.priceText) + "</span>" +
                '<span class="mg-st">' + statusTag(g.status, g.statusLabel) + "</span></div>" +
            "</div>" +
          "</div>" + warn + acts + "</article>";
      }).join("") + "</div>");
    }).catch(function (e) { if (token === renderToken) meBody(blockError(e)); });
  }

  /* ---------- 我的发布：编辑 / 上下架 / 删除（P9） ---------- */

  function openEditGoods(id) {
    ui.editId = id;
    ui.editData = null;
    nav("#/edit/" + id);
  }

  /** 列表里直接上下架，不跳详情页；成功后只重画「我的发布」这一块 */
  function changeGoodsInline(id, status) {
    api.goods.changeStatus(id, status).then(function (d) {
      var st = d && d.card ? d.card.status : status;
      toast(st === "pendingReview" ? "已提交审核，通过后自动上架"
        : (status === "offShelf" ? "已下架" : "已重新上架"));
      loadMyGoods(renderToken);
    }).catch(function (e) { fail(e, "改状态失败"); });
  }

  function confirmDeleteGoods(id) {
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    mask.innerHTML = '<div class="modal"><h3>删除这件商品？</h3>' +
      '<div class="m-sub">删除后它会从我的发布、首页和别人的收藏里消失，<b>不能恢复</b>。' +
      '如果还有进行中的订单，需要先把订单处理完。</div>' +
      '<button class="btn fill" style="width:100%" id="dg-ok">确认删除</button>' +
      '<div style="text-align:center;margin-top:10px">' +
      '<button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);
    mask.querySelector("#dg-ok").addEventListener("click", function () {
      var btn = this;
      btn.disabled = true;
      btn.textContent = "删除中…";
      api.goods.remove(id).then(function () {
        mask.remove();
        toast("已删除");
        loadMyGoods(renderToken);
      }).catch(function (e) {
        mask.remove();
        fail(e, "删除失败");
      });
    });
  }

  /* ---------- 举报（用户侧，P21 入口） ---------- */
  var REPORT_REASONS = [
    ["fake", "虚假描述 / 货不对板"],
    ["offsitePay", "诱导私下转账"],
    ["harassment", "骚扰或辱骂"],
    ["prohibited", "违禁物品"],
    ["other", "其他"]
  ];

  function showReportDialog(targetType, targetId) {
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    var reason = "fake";
    var what = targetType === "goods" ? "这件商品" : (targetType === "order" ? "这笔订单" : "这个用户");

    mask.innerHTML = '<div class="modal"><h3>举报' + what + "</h3>" +
      '<div class="m-sub">举报会留档给管理员核实。恶意举报同样会影响你的信誉。</div>' +
      '<div class="field"><label>原因</label>' +
      REPORT_REASONS.map(function (r) {
        return '<label class="radio-row"><input type="radio" name="rp" value="' + r[0] + '"' +
          (reason === r[0] ? " checked" : "") + ">" + r[1] + "</label>";
      }).join("") + "</div>" +
      '<div class="field" data-f="rp-detail"><label>具体情况（5—300 字）</label>' +
      '<textarea id="rp-detail" maxlength="300" placeholder="发生了什么？涉及哪件商品、哪笔订单、哪个时间点？"></textarea>' +
      '<div class="emsg"></div></div>' +
      '<button class="btn fill" style="width:100%" id="rp-ok">提交举报</button>' +
      '<div style="text-align:center;margin-top:10px">' +
      '<button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);

    mask.addEventListener("change", function (ev) {
      if (ev.target.name === "rp") reason = ev.target.value;
    });

    mask.addEventListener("click", function (ev) {
      var btn = ev.target.closest("#rp-ok");
      if (!btn) return;
      var detail = (document.getElementById("rp-detail").value || "").trim();
      var box = mask.querySelector('[data-f="rp-detail"]');
      if (detail.length < 5) {
        box.classList.add("err");
        box.querySelector(".emsg").textContent = "请至少写 5 个字说明情况";
        return;
      }
      btn.disabled = true;
      btn.textContent = "提交中…";
      api.me.report(targetType, targetId, reason, detail).then(function () {
        mask.remove();
        toast("举报已提交，管理员核实后会处理");
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "提交举报";
        box.classList.add("err");
        box.querySelector(".emsg").textContent = e.message || "提交失败，请稍后再试";
      });
    });
  }

  function loadMyOrders(token) {
    api.orders.list(ui.orderRole).then(function (list) {
      if (token !== renderToken) return;

      var counts = {};
      list.forEach(function (o) { counts[o.status] = (counts[o.status] || 0) + 1; });
      var shown = ui.orderStatus === "all"
        ? list
        : list.filter(function (o) { return o.status === ui.orderStatus; });

      var bar0 = msBar("<b>" + list.length + "</b> 笔订单 · " +
        (ui.orderRole === "all" ? "买到的和卖出的都在这里"
          : (ui.orderRole === "buyer" ? "只看我买到的" : "只看我卖出的")), "");

      /* 身份用分段控件（三个固定选项），状态用可横滑的标签条：
         手机上两组 chip 叠着会吃掉半屏，状态还有 6 个，只能换行（2026-11-17）。 */
      var roleBar = '<div class="of-roles">' +
        [["all", "全部"], ["buyer", "我买到的"], ["seller", "我卖出的"]].map(function (r) {
          return '<button class="' + (ui.orderRole === r[0] ? "on" : "") +
            '" data-order-role="' + r[0] + '">' + r[1] + "</button>";
        }).join("") + "</div>";

      var stBar = '<div class="of-stats">' +
        [["all", "全部"], ["pendingPay", "待付款"], ["pendingMeet", "待面交"],
         ["pendingReceive", "待收货"], ["done", "已完成"], ["canceled", "已取消"]].map(function (s) {
          var n = s[0] === "all" ? list.length : (counts[s[0]] || 0);
          return '<button class="chip' + (ui.orderStatus === s[0] ? " on" : "") +
            '" data-order-status="' + s[0] + '">' + s[1] +
            (n ? " " + n : "") + "</button>";
        }).join("") + "</div>";
      var bar = bar0 + '<div class="ord-filters">' + roleBar + stBar + "</div>";

      if (!list.length) {
        meBody(bar + blockEmpty("🧾", "还没有订单", "去首页挑一件，或在商品详情点「立即购买」"));
        return;
      }
      if (!shown.length) {
        meBody(bar + blockEmpty("🔎", "这个状态下没有订单", "换个状态看看，或者点「全部」"));
        return;
      }

      /* 订单卡：三段式。原来是「图 ｜ 正文 ｜ 侧栏（价＋状态＋两个按钮）」一行塞四样东西，
         手机上一列只剩 120px，标题断成四行、按钮挤成两个小方块（2026-11-17 重排）。 */
      meBody(bar + '<div class="ord-list">' + shown.map(function (o) {
        var sub = o.status === "pendingMeet"
          ? esc(o.meetPlace || "—") + " · " + (o.escrowed ? "资金已托管（模拟）" : "未托管") +
            " · 对方手机 " + esc(o.contactPhone || "—")
          : o.status === "pendingReceive" ? esc(o.pendingHint || o.meetPlace || "—")
          : o.status === "canceled" ? (o.canceledBy === "buyer" ? "买家取消 · "
              : (o.canceledBy === "seller" ? "卖家取消 · "
                : (o.canceledBy === "system" ? "系统取消 · " : ""))) + esc(o.cancelReason || "已取消") +
            (o.refunded ? " · 已模拟退款" : (o.paidAt ? "" : " · 未支付，无需退款"))
          : o.status === "pendingPay" ? esc(o.meetPlace || "—") + " · 未支付会自动取消并释放商品"
          : o.status === "done" && o.settledAt ? esc(o.meetPlace || "—") + " · 已模拟放款"
          : esc(o.meetPlace || "—");
        var acts = (o.actionPrimary ? '<button class="btn sm fill" data-order-act="' + esc(o.id) + '" data-what="' +
            esc(o.actionPrimary) + '">' + esc(o.actionPrimary) + "</button>" : "") +
          (o.actionSecondary ? '<button class="btn sm ghost" data-order-act="' + esc(o.id) + '" data-what="' +
            esc(o.actionSecondary) + '">' + esc(o.actionSecondary) + "</button>" : "");
        return '<article class="ord-card" data-nav="#/order/' + esc(o.id) + '">' +
          '<div class="oc-top">' +
            '<span class="oc-id">' + esc(o.id) + "</span>" +
            '<span class="oc-role">' + (o.role === "buyer" ? "我买到的" : "我卖出的") + "</span>" +
            '<span class="oc-date">' + esc(o.createdAt) + "</span>" +
            '<span class="oc-st">' + statusTag(o.status, o.statusLabel, "order") + "</span>" +
          "</div>" +
          '<div class="oc-mid">' + imgbox(o.goodsCover) +
            '<div class="oc-b"><b class="oc-t">' + esc(o.goodsTitle) + "</b>" +
            '<span class="oc-meta">对方 ' + esc(o.peerName) + "</span>" +
            '<span class="oc-note">' + sub + "</span></div>" +
          "</div>" +
          '<div class="oc-foot">' +
            '<div class="oc-p">' + money(o.amountText) + '<i>模拟</i></div>' +
            '<div class="oc-acts">' + acts + "</div>" +
          "</div></article>";
      }).join("") + "</div>");
    }).catch(function (e) { if (token === renderToken) meBody(blockError(e)); });
  }

  /* ---------- 我的收藏：卡片墙 ----------
     收藏是「我在看什么」，不是「我买过什么」，所以走商品卡的形状；
     失效项也留着（灰掉 ＋ 一行说明），不悄悄消失。 */
  function loadFavs(token) {
    api.me.favorites().then(function (list) {
      if (token !== renderToken) return;
      var deadN = list.filter(function (g) { return g.status !== "onSale"; }).length;

      if (!list.length) {
        meBody(blockEmpty("🤍", "还没有收藏", "在商品详情点「收藏」就会出现在这里",
          '<button class="btn fill sm" data-nav="#/home">去逛逛</button>'));
        return;
      }

      var bar = msBar("共 <b>" + list.length + "</b> 件收藏" +
        (deadN ? ' · 其中 <b>' + deadN + "</b> 件已失效" : ""),
        '<span class="ms-hint">失效的商品也保留，方便回头找</span>');

      meBody(bar + '<div class="fav-grid">' + list.map(function (g) {
        var off = g.status !== "onSale";
        return '<button class="fav-card' + (off ? " off" : "") + '" data-nav="#/goods/' + esc(g.id) + '">' +
          '<span class="fc-art">' + imgbox(g.cover) +
            (off ? '<span class="fc-dead">已失效（' + esc(g.statusLabel) + '）</span>' : "") + "</span>" +
          '<span class="fc-b"><b class="fc-t">' + esc(g.title) + "</b>" +
            '<i class="fc-m">' + (off ? "商品还在，可点进去看"
              : esc(g.catName) + " · " + esc(g.sellerName)) + "</i>" +
            (off ? "" : '<span class="fc-p price">' + money(g.priceText) + "</span>") +
          "</span></button>";
      }).join("") + "</div>");
    }).catch(function (e) { if (token === renderToken) meBody(blockError(e)); });
  }

  /* ---------- 信誉明细：一张分数卡 ＋ 流水 ＋ 评价 ----------
     流水原来是「每条一个 .row」，每行都带描边与硬投影，四行看下来像叠了四层纸；
     现在收成「一张纸 ＋ 虚线分隔」，空状态也从一个大方块换成一行小字。 */
  function loadCredit(promise, token) {
    promise.then(function (c) {
      if (token !== renderToken) return;

      var ledger = (c.ledger || []).map(function (l) {
        var plus = l.delta >= 0;
        return '<div class="led-row">' +
          '<div class="lr-b"><b>' + esc(l.item) + "</b>" +
            '<span class="lr-t">' + esc(l.atText) + "</span></div>" +
          '<span class="lr-d ' + (plus ? "up" : "down") + '">' + (plus ? "+" : "") + l.delta + "</span>" +
        "</div>";
      }).join("");

      var revs = (c.reviews || []).map(function (r) {
        return '<div class="led-row rev">' +
          '<div class="lr-b">' +
            '<b class="lr-stars">' + "★".repeat(r.stars) +
              '<i>' + "★".repeat(5 - r.stars) + "</i></b>" +
            (r.text ? '<span class="lr-text">' + esc(r.text) + "</span>" : "") +
            '<span class="lr-t">' + esc(r.fromName) + " · " + esc(r.atText) + "</span></div>" +
        "</div>";
      }).join("");

      var empt = function (txt) { return '<div class="list-empty">' + txt + "</div>"; };

      var score =
        '<div class="ms-score">' +
          '<div class="sc-num"><b>' + (c.reputation == null ? "—" : c.reputation) + "</b><i>分</i></div>" +
          '<div class="sc-t"><b>' + esc(c.level || "暂无等级") + "</b>" +
            "<span>" + esc(c.note || "") + "</span></div>" +
        "</div>";

      meBody(score +
        '<div class="sect">信誉流水（' + (c.ledger || []).length + "）</div>" +
        '<div class="led-card">' +
          (ledger || empt("还没有流水 —— 完成第一笔交易就会有了")) + "</div>" +
        '<div class="sect">收到的评价（' + (c.reviews || []).length + "）</div>" +
        '<div class="led-card">' +
          (revs || empt(c.reputation == null
            ? "还没有评价 —— 完成第一笔交易后就会有了"
            : "还没有同学给你留评价")) + "</div>");
    }).catch(function (e) { if (token === renderToken) meBody(blockError(e)); });
  }

  /* ============================================================
   * 十一（续）、设置（P18）
   *   四组设置：账号 / 通知 / 隐私 / 关于 + 危险区。
   *   通知与手机号可见范围写服务端 users 表；换设备登录仍然生效。
   *   注销采用匿名化：有进行中订单会被 409 拦住，成功后清会话回登录页。
   * ============================================================ */
  var settingsView = null;

  function viewSettings() {
    if (!S.me) { nav("#/settings"); return; }
    var token = ++renderToken;
    var viewP = S.meView ? Promise.resolve(S.meView) : api.me.view().then(function (v) {
      S.meView = v; S.me = v.user;
      S.badges = { m: v.unreadMessages, n: v.unreadNotices };
      return v;
    });

    shell(blockLoading("正在加载设置…"), { title: "设置", back: "#/me", search: false });
    Promise.all([viewP, api.me.settings()]).then(function (rs) {
      if (token !== renderToken) return;
      settingsView = { view: rs[0], settings: rs[1] };
      paintSettings(settingsView);
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e), { title: "设置", back: "#/me", search: false });
    });
  }

  function paintSettings(v) {
    var view = (v && v.view) || { user: S.me };
    var u = view.user || S.me;
    var s = (v && v.settings) || {
      notifyMessage: true, notifyOrder: true, notifySystem: true,
      phoneVisibility: "deal", campus: u.campus, activeOrders: 0
    };
    var n = { message: s.notifyMessage, order: s.notifyOrder, system: s.notifySystem };
    var allOff = !n.message && !n.order && !n.system;
    var active = s.activeOrders || 0;
    var campus = s.campus || u.campus || "—";

    function srow(o) {
      return '<div class="set-row' + (o.cls ? " " + o.cls : "") + '">' +
        (o.ic ? '<span class="sr-ic">' + o.ic + "</span>" : "") +
        '<div class="sr-main"><b>' + o.title + "</b>" + (o.sub ? "<span>" + o.sub + "</span>" : "") + "</div>" +
        (o.right || "") + "</div>";
    }
    function sw(key, label, desc) {
      var on = !!n[key];
      return '<div class="set-row"><div class="sr-main"><b>' + label + "</b><span>" + desc + "</span></div>" +
        '<button class="sw' + (on ? " on" : "") + '" role="switch" aria-checked="' + on +
        '" aria-label="' + label + '" data-pref="' + key + '"></button></div>';
    }

    var verify = u.verify === "verified"
      ? '<span class="tag ok">' + esc(u.verifyLabel || "已认证") + "</span>"
      : '<span class="tag warn">' + esc(u.verifyLabel || "未认证") + "</span>";

    var account =
      '<div class="set-group"><div class="set-gt">账号</div><div class="set-card">' +
      srow({
        ic: "📱", title: "手机号",
        sub: "用于登录与找回账号，这里只显示脱敏号码",
        right: '<span class="sr-val">' + esc(u.phone || "—") + "</span>"
      }) +
      srow({
        ic: "🏫", title: "校区",
        sub: "校园面交范围" + (active > 0 ? "；有 " + active + " 笔进行中的订单，面交地点按原约定" : ""),
        right: '<span class="sr-val" style="display:flex;align-items:center;gap:8px">' +
          esc(campus) + '<button class="btn sm ghost" data-act="edit-campus">修改</button></span>'
      }) +
      srow({
        ic: "🎓", title: "学生认证",
        sub: (u.studentNo ? "学号 " + esc(u.studentNo) + " · " : "") +
          (u.grade || u.major ? esc((u.grade || "") + " " + (u.major || "")).trim() : "认证后才能在站内发布与私聊"),
        right: '<span class="sr-val" style="display:flex;align-items:center;gap:8px">' + verify +
          (u.verify === "verified" ? "" : '<button class="btn sm fill" data-act="verify">去认证</button>') +
          "</span>"
      }) +
      srow({
        ic: "🕘", title: "加入时间",
        sub: "账号创建时间",
        right: '<span class="sr-val">' + esc(u.joined || "—") + "</span>"
      }) +
      "</div></div>";

    var security =
      '<div class="set-group"><div class="set-gt">账号安全</div><div class="set-card">' +
      '<button class="set-row as-btn" data-act="change-password"><span class="sr-ic">🔑</span>' +
      '<div class="sr-main"><b>修改密码</b><span>验证当前密码后设置新密码，修改后当前登录保持有效</span></div>' +
      '<span class="sr-arrow">›</span></button>' +
      "</div></div>";

    var notify =
      '<div class="set-group"><div class="set-gt">通知</div>' +
      (allOff
        ? '<div class="banner neutral" style="margin-bottom:10px"><span>·</span><span><b>已关闭全部通知</b>可能错过订单动态。需要时随时可以再打开。</span></div>'
        : "") +
      '<div class="set-card">' +
      sw("message", "新消息", "有人给你发私聊或议价时提醒") +
      sw("order", "订单动态", "待付款、待面交、待收货等状态变化") +
      sw("system", "系统通知", "认证结果、举报处置及已订阅的到货提醒") +
      "</div>" +
      '<div class="set-note">开关已保存到账号，换设备登录仍然生效；站内提醒的实际推送范围以系统能力为准。</div></div>';

    var visOpts = [
      ["deal", "交易达成后可见", "默认：订单进入「待面交」后，买卖双方互看手机号"],
      ["campus", "仅认证同校可见", "只有同校且已认证的同学能看到你的号码"],
      ["none", "不公开", "其余场景不展示；交易达成后仍按 BR12 向对方公开"]
    ];
    var privacy =
      '<div class="set-group"><div class="set-gt">隐私</div><div class="set-card">' +
      '<div class="set-row"><div class="sr-main"><b>手机号可见范围</b>' +
      "<span>偏好已保存到账号；任何选项都不影响订单达成后交易双方互看</span></div></div>" +
      '<div class="vis-opts">' + visOpts.map(function (o) {
        var on = s.phoneVisibility === o[0];
        return '<button class="vis-opt' + (on ? " on" : "") + '" data-vis="' + o[0] + '">' +
          '<span class="radio"></span><span class="vt"><b>' + o[1] + "</b><i>" + o[2] + "</i></span></button>";
      }).join("") + "</div></div></div>";

    var about =
      '<div class="set-group"><div class="set-gt">关于</div><div class="set-card">' +
      srow({ ic: "📦", title: "版本", sub: "同窗集 · 校园二手交易平台", right: '<span class="sr-val">v1.0.0</span>' }) +
      '<button class="set-row as-btn" data-act="show-agreement"><span class="sr-ic">📄</span>' +
      '<div class="sr-main"><b>用户协议</b><span>注册前勾选的那一份，可随时回看</span></div><span class="sr-arrow">›</span></button>' +
      '<button class="set-row as-btn" data-act="show-privacy"><span class="sr-ic">🔐</span>' +
      '<div class="sr-main"><b>隐私政策</b><span>手机号、学号与交易信息的可见范围</span></div><span class="sr-arrow">›</span></button>' +
      '<button class="set-row as-btn" data-act="open-feedback"><span class="sr-ic">💬</span>' +
      '<div class="sr-main"><b>问题反馈</b><span>遇到问题？把页面与时间点告诉我们</span></div><span class="sr-arrow">›</span></button>' +
      '<button class="set-row as-btn" data-act="reset-settings"><span class="sr-ic">↺</span>' +
      '<div class="sr-main"><b>恢复默认设置</b><span>通知开关与手机号可见范围回到默认值</span></div><span class="sr-arrow">›</span></button>' +
      "</div></div>";

    var danger =
      '<div class="set-group"><div class="set-gt">账号操作</div><div class="set-card">' +
      '<button class="set-row as-btn" data-act="logout"><span class="sr-ic">🚪</span>' +
      '<div class="sr-main"><b>退出登录</b><span>回到登录页，随时可以再登录</span></div><span class="sr-arrow">›</span></button>' +
      '<button class="set-row as-btn danger" data-act="delete-account"><span class="sr-ic">⚠️</span>' +
      '<div class="sr-main"><b>注销账号</b><span>不可逆：账号将匿名化，无法再登录' +
      (active > 0 ? "（还有 " + active + " 笔进行中订单，暂不可注销）" : "") +
      "</span></div><span class=\"sr-arrow\">›</span></button>" +
      "</div></div>";

    shell(
      '<div class="set-hero"><h1>设置</h1><p>账号资料、通知与隐私偏好</p></div>' +
      account + security + notify + privacy + about + danger,
      { title: "设置", back: "#/me", search: false });
  }

  function showInfo(title, paras) {
    var mask = document.createElement("div");
    mask.className = "modal-mask";
    mask.setAttribute("data-closable", "1");
    mask.innerHTML = '<div class="modal agr-modal"><h3>' + esc(title) + "</h3>" +
      '<div class="agr-body">' + paras.map(function (p) {
        return "<h4>" + esc(p[0]) + "</h4><p>" + esc(p[1]) + "</p>";
      }).join("") + "</div>" +
      '<button class="btn fill" style="width:100%;margin-top:14px" data-act="close-modal">知道了</button></div>';
    app.appendChild(mask);
  }

  function showMeetMap() {
    showInfo("校内面交点地图", [
      ["图书馆一楼大厅", "最常用：光线好、有座位，适合验书与验数码。约在服务台附近，别在楼梯口挡路。"],
      ["各宿舍楼下门厅", "大件（桌子、小冰箱、自行车）优先在楼下交易，买家可以直接搬走。"],
      ["教学楼 A 区门厅", "课间顺路交易的首选；人流大，记得当面验货再付款。"],
      ["操场看台", "晚上人少时的备选点；不建议单独在偏僻角落交易。"],
      ["规则提醒", "仅限校内公共地点当面交割，不邮寄、不跑腿。交易前先确认对方学生认证状态。"]
    ]);
  }

  function showReport() {
    showInfo("举报与申诉", [
      ["什么情况可以举报", "虚假描述、货不对板、诱导私下转账、骚扰、违禁物品，或其他违反校园交易公约的行为。"],
      ["怎么举报", "在商品详情或订单详情联系对方与管理员，并保留聊天记录；也可以到「设置 → 问题反馈」提交订单号、页面与时间点。"],
      ["处理流程", "管理员核实后会下架商品、驳回举报或冻结账号；涉及资金托管的订单会先暂停划转（模拟）。"],
      ["本版说明", "管理端（P20—P22）尚未接入用户端，本页只说明举报口径；提交入口目前走问题反馈。"]
    ]);
  }

  function showContact() {
    showInfo("联系我们", [
      ["项目说明", "同窗集是课程项目，不提供真实客服与资金服务；页面上的支付与托管均为模拟。"],
      ["问题反馈", "登录后到「设置 → 问题反馈」提交问题描述、页面地址与出现时间，管理员会在工作日内处理。"],
      ["校园管理员", "如涉及账号安全或线下纠纷，请同时联系所在学院辅导员或校园保卫处。"],
      ["数据与隐私", "手机号、学号与交易记录的可见范围见《隐私政策》；需要更正信息可通过问题反馈提出。"]
    ]);
  }

  function showPrivacy() {
    var paras = [
      ["一、我们收集什么", "为完成校园实名交易，同窗集会收集你的手机号、昵称、校区与学号认证信息；商品与订单信息用于撮合交易与售后处理。"],
      ["二、手机号怎么展示", "手机号默认仅在订单进入「待面交」后向交易对方展示；其余场景只显示脱敏号码（如 138****0000）。无论你在设置里选择哪种可见范围，都不影响已达成订单的双方互看。"],
      ["三、学号与认证资料", "学号用于确认本校在读身份，认证通过后只读保存；其他同学只能看到「已认证」徽章，看不到完整学号。"],
      ["四、找物与提醒", "「一句话找物」在本机识别用途和预算。主动搜索时会提交查询条件，确认发布后求购信息公开。到货提醒默认关闭，开启后按公开求购和同校区在售商品匹配，不使用私聊或浏览历史。可在我的求购中关闭。"],
      ["五、本机记录与账号偏好", "浏览历史和未发布草稿保存在本机，可分别清空。上传图片时文件会先保存到服务器。通知开关和手机号可见范围随账号保存。"],
      ["六、联系与申诉", "如对信息展示有异议，可通过问题反馈联系管理员；核实后我们会更正或删除相应信息。"]
    ];
    var mask = document.createElement("div");
    mask.className = "modal-mask";
    mask.setAttribute("data-closable", "1");
    mask.innerHTML = '<div class="modal agr-modal"><h3>隐私政策</h3>' +
      '<div class="m-sub">同窗集课程项目演示文本</div>' +
      '<div class="agr-body">' + paras.map(function (p) {
        return "<h4>" + p[0] + "</h4><p>" + esc(p[1]) + "</p>";
      }).join("") + "</div>" +
      '<button class="btn fill" style="width:100%;margin-top:14px" data-act="close-modal">我知道了</button></div>';
    app.appendChild(mask);
  }

  /* 学生认证（P02）：已认证只读展示；未认证给一个能真正提交的表单。
     接口沿用 /api/auth/verify，成功后直接刷新当前页，不把用户丢回首页。 */
  function showVerify() {
    var u = S.me || {};
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    var verified = u.verify === "verified";
    var body = verified
      ? '<div class="pay-result" style="padding:6px 0 10px"><div class="big">🎓</div>' +
        '<div class="t">已完成学生认证</div>' +
        '<div class="s">学号 ' + esc(u.studentNo || "—") +
        (u.grade || u.major ? "<br>" + esc((u.grade || "") + " " + (u.major || "")).trim() : "") +
        "<br>认证后可以在站内发布商品与发起私聊</div></div>" +
        '<button class="btn fill" style="width:100%;margin-top:10px" data-act="close-modal">知道了</button>'
      : '<h3>学生认证</h3>' +
        '<div class="m-sub">仅限本校在读学生。学号只用于核验身份，不会展示给其他同学。</div>' +
        '<div class="field" data-f="sv-no"><label for="sv-no">学号</label>' +
        '<input id="sv-no" maxlength="12" placeholder="8—12 位数字" autocomplete="off"><div class="emsg"></div></div>' +
        '<div class="field" data-f="sv-grade"><label for="sv-grade">年级（选填）</label>' +
        '<input id="sv-grade" maxlength="16" placeholder="如 2023级" autocomplete="off"><div class="emsg"></div></div>' +
        '<div class="field" data-f="sv-major"><label for="sv-major">专业（选填）</label>' +
        '<input id="sv-major" maxlength="32" placeholder="如 软件工程" autocomplete="off"><div class="emsg"></div></div>' +
        '<div class="form-msg" role="status" aria-live="polite"></div>' +
        '<button class="btn fill" style="width:100%" data-act="verify-submit">提交认证</button>' +
        '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">取消</button></div>';
    mask.innerHTML = '<div class="modal">' + body + "</div>";
    document.body.appendChild(mask);

    function err(name, msg) {
      var box = mask.querySelector('[data-f="' + name + '"]');
      if (!box) return;
      box.classList.add("err");
      box.querySelector(".emsg").textContent = msg;
    }
    mask.addEventListener("click", function (ev) {
      if (!ev.target.closest('[data-act="verify-submit"]')) return;
      var no = (mask.querySelector("#sv-no").value || "").trim();
      var msg = mask.querySelector(".form-msg");
      mask.querySelectorAll(".field").forEach(function (f) { f.classList.remove("err"); });
      if (!/^\d{8,12}$/.test(no)) {
        err("sv-no", "学号应为 8—12 位数字");
        return;
      }
      var btn = ev.target.closest('[data-act="verify-submit"]');
      btn.disabled = true;
      btn.textContent = "认证中…";
      msg.textContent = "";
      api.auth.verify({
        studentNo: no,
        grade: (mask.querySelector("#sv-grade").value || "").trim(),
        major: (mask.querySelector("#sv-major").value || "").trim()
      }).then(function (me) {
        S.me = me;
        if (S.meView) S.meView.user = me;
        mask.remove();
        toast("认证通过，现在可以发布与私聊了");
        route();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "提交认证";
        if (e.status === 400 && e.data && e.data.studentNo) err("sv-no", e.data.studentNo);
        msg.textContent = e.message || "认证失败，请稍后重试";
        if (e.isAuth) fail(e, "认证失败");
      });
    });
  }

  function saveSettings(payload, okMsg) {
    api.me.updateSettings(payload).then(function (s) {
      if (settingsView) {
        settingsView.settings = s;
        paintSettings(settingsView);
      }
      toast(okMsg || "设置已保存");
    }).catch(function (e) { fail(e, "保存设置失败"); });
  }

  function showCampus() {
    var cur = (settingsView && settingsView.settings && settingsView.settings.campus) ||
      (S.me && S.me.campus) || "东校区";
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    mask.innerHTML = '<div class="modal"><h3>修改校区</h3>' +
      '<div class="m-sub">校区决定你在首页看到的范围；进行中的订单仍按原面交约定继续。</div>' +
      ["东校区", "西校区"].map(function (c) {
        return '<button class="vis-opt' + (cur === c ? " on" : "") + '" data-campus-pick="' + c + '">' +
          '<span class="radio"></span><span class="vt"><b>' + c + "</b>" +
          "<i>" + (c === "东校区" ? "主校区，图书馆与宿舍区集中" : "西校区，教学楼与实验楼集中") + "</i></span></button>";
      }).join("") +
      '<div class="form-msg" role="status" aria-live="polite"></div>' +
      '<button class="btn fill" style="width:100%;margin-top:8px" data-campus-save disabled>保存校区</button>' +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);
    var picked = cur;
    function sync() {
      mask.querySelectorAll("[data-campus-pick]").forEach(function (b) {
        b.classList.toggle("on", b.getAttribute("data-campus-pick") === picked);
      });
      var btn = mask.querySelector("[data-campus-save]");
      btn.disabled = picked === cur;
    }
    mask.addEventListener("click", function (ev) {
      var pick = ev.target.closest("[data-campus-pick]");
      if (pick) { picked = pick.getAttribute("data-campus-pick"); sync(); return; }
      var save = ev.target.closest("[data-campus-save]");
      if (!save) return;
      var msg = mask.querySelector(".form-msg");
      save.disabled = true;
      save.textContent = "保存中…";
      api.me.updateCampus(picked).then(function (u) {
        S.me = u;
        if (S.meView) S.meView.user = u;
        if (settingsView) {
          settingsView.view.user = u;
          settingsView.settings.campus = u.campus;
        }
        mask.remove();
        paintSettings(settingsView);
        toast("校区已更新为 " + u.campus);
      }).catch(function (e) {
        save.disabled = false;
        save.textContent = "保存校区";
        if (msg) msg.textContent = e.message || "保存失败，请重试";
      });
    });
    sync();
  }

  function showFeedback() {
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    mask.innerHTML = '<div class="modal"><h3>问题反馈</h3>' +
      '<div class="m-sub">写清页面与操作步骤，管理员才能复现。本条反馈会保存到服务端。</div>' +
      '<div class="field" data-f="fb"><label for="fb-text">反馈内容</label>' +
      '<textarea id="fb-text" maxlength="300" placeholder="例如：在设置页点保存校区没有反应，出现时间 10:20"></textarea>' +
      '<div class="emsg"></div></div>' +
      '<div class="form-msg" role="status" aria-live="polite"></div>' +
      '<button class="btn fill" style="width:100%" data-fb-submit>提交反馈</button>' +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-fb-submit]");
      if (!btn) return;
      var box = mask.querySelector("#fb-text");
      var msg = mask.querySelector(".form-msg");
      var text = (box.value || "").trim();
      if (text.length < 5) {
        var f = mask.querySelector('[data-f="fb"]');
        f.classList.add("err");
        f.querySelector(".emsg").textContent = "反馈内容至少 5 个字";
        return;
      }
      btn.disabled = true;
      btn.textContent = "提交中…";
      api.me.feedback(text).then(function () {
        mask.remove();
        toast("反馈已提交，感谢你的帮助");
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "提交反馈";
        msg.textContent = e.message || "提交失败，请稍后重试";
      });
    });
  }

  function showDeleteAccount() {
    var active = (settingsView && settingsView.settings && settingsView.settings.activeOrders) || 0;
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    if (active > 0) {
      mask.innerHTML = '<div class="modal"><h3>暂时不能注销</h3>' +
        '<div class="m-sub">你还有 <b>' + active + '</b> 笔进行中的订单</div>' +
        '<div class="banner warn"><span>!</span><span><b>先完成或取消订单</b>' +
        "有进行中的订单时注销会把对方卡在半路，所以这里必须拦住。</span></div>" +
        '<button class="btn fill" style="width:100%;margin-top:14px" data-act="delete-orders">查看我的订单</button>' +
        '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">知道了</button></div></div>';
      document.body.appendChild(mask);
      return;
    }
    mask.innerHTML = '<div class="modal"><h3>注销账号</h3>' +
      '<div class="m-sub">这是不可逆操作。注销后手机号与昵称会被匿名化，无法再登录。</div>' +
      '<div class="banner danger"><span>!</span><span><b>历史订单与评价仍会保留</b>' +
      "但会显示为「已注销用户」，这是为了保证交易另一方的记录完整。</span></div>" +
      '<div class="field" data-f="del"><label for="del-confirm">请输入「我确认注销」</label>' +
      '<input id="del-confirm" autocomplete="off" placeholder="我确认注销"><div class="emsg"></div></div>' +
      '<div class="form-msg" role="status" aria-live="polite"></div>' +
      '<button class="btn fill" style="width:100%;background:var(--danger);box-shadow:none" data-del-submit disabled>确认注销</button>' +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);
    var input = mask.querySelector("#del-confirm");
    var btn = mask.querySelector("[data-del-submit]");
    input.addEventListener("input", function () {
      btn.disabled = input.value.trim() !== "我确认注销";
    });
    mask.addEventListener("click", function (ev) {
      if (!ev.target.closest("[data-del-submit]")) return;
      var msg = mask.querySelector(".form-msg");
      btn.disabled = true;
      btn.textContent = "注销中…";
      api.me.deleteAccount().then(function () {
        mask.remove();
        clearSessionState();
        toast("账号已注销");
        location.hash = "#/login";
        route();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "确认注销";
        msg.textContent = e.message || "注销失败，请稍后重试";
      });
    });
  }

  /* ============================================================
   * 十二、订单详情（P13）
   * ============================================================ */
  function viewOrder(id) {
    if (!S.me) { nav("#/order/" + id); return; }
    var token = ++renderToken;
    shell(blockLoading("正在打开订单…"), { title: "订单详情", noTab: true, search: false });

    Promise.all([
      api.orders.detail(id),
      api.orders.payments(id).catch(function () { return []; })
    ]).then(function (res) {
      if (token !== renderToken) return;
      var o = res[0];
      var payList = res[1] || [];

      var steps = [["pendingPay", "待付款"], ["pendingMeet", "待面交"], ["pendingReceive", "待收货"], ["done", "已完成"]];
      var cancelled = o.status === "canceled";
      var idx = steps.map(function (s) { return s[0]; }).indexOf(o.status);
      var flow;
      if (cancelled) {
        var refundNote = o.refunded
          ? "已模拟退款 " + money(o.amountText) + " 原路退回买家（模拟退款）"
          : (o.paidAt ? "模拟退款处理中" : "订单未支付，未产生资金变动");
        var byNote = o.canceledBy === "buyer" ? "由买家取消"
          : (o.canceledBy === "seller" ? "由卖家取消"
            : (o.canceledBy === "system" ? "系统超时取消" : ""));
        flow = '<div class="banner neutral"><span>·</span><span><b>已取消</b>' +
          (byNote ? "（" + esc(byNote) + "）" : "") + " " + esc(o.cancelReason || "") +
          " · " + refundNote + "</span></div>";
      } else {
        flow = '<div class="subbar" style="margin-bottom:12px">' + steps.map(function (s, i) {
          var cls = i < idx ? "chip" : (i === idx ? "chip on" : "chip");
          var mark = i < idx ? "✓ " : (i === idx ? "● " : "");
          return '<span class="' + cls + '">' + mark + s[1] + "</span>";
        }).join("") + "</div>";
      }

      var fundText = o.refunded
        ? "已原路退回买家（模拟退款）"
        : (o.settledAt ? "已模拟放款给卖家（模拟放款）"
          : (o.escrowed ? "资金已托管（模拟）· 双方确认后结算给卖家" : "尚未支付 / 尚未托管（模拟）"));

      var meetRule = "";
      if (o.status === "pendingMeet") {
        meetRule = '<div class="meta">自动取消：超过约定面交时间 24 小时双方均未确认，将自动取消并模拟退款</div>';
      } else if (o.status === "pendingReceive") {
        meetRule = '<div class="meta">待收货：' + esc(o.pendingHint || "已有一方确认，等待另一方确认") +
          (o.receiveDueAt ? "（最晚 " + esc(o.receiveDueAt) + " 自动完成并模拟放款）" : "") +
          "（此阶段不触发未确认自动取消）</div>";
      }
      var contact = '<div class="card" style="padding:12px 14px;margin-bottom:12px">' +
        '<div class="meta">面交：' + esc(o.meetPlace || "—") + "</div>" + meetRule +
        '<div class="meta">对方：' + esc(o.peerName) + "（" + esc(o.peerCampus || "") + "）" +
        repBadge({ reputation: o.peerReputation, level: "" }) + "</div>" +
        '<div class="meta">联系方式：<b>' + esc(o.contactPhone || "—") + "</b> · " + esc(o.contactHint || "") + "</div>" +
        '<div class="meta">支付方式：' + esc(o.payMethodLabel || "未支付（模拟收银台选择）") +
          (o.payRequestNo ? " · 回执号 " + esc(o.payRequestNo) : "") + "</div>" +
        '<div class="meta">托管状态：<b>' + esc(fundText) + "</b></div>" +
        (o.paidAt ? '<div class="meta">付款时间：' + esc(o.paidAt) + "</div>" : "") +
        (o.refundedAt ? '<div class="meta">模拟退款时间：' + esc(o.refundedAt) + "</div>" : "") +
        (o.settledAt ? '<div class="meta">模拟放款时间：' + esc(o.settledAt) + "</div>" : "") +
        "</div>";

      var canCancel = (o.status === "pendingPay" || o.status === "pendingMeet") && o.actionSecondary !== "取消订单";
      var myOk = o.role === "buyer" ? o.buyerOk : o.sellerOk;
      var peerOk = o.role === "buyer" ? o.sellerOk : o.buyerOk;
      var canRemind = o.status === "pendingReceive" && myOk && !peerOk;
      var canUrge = o.status === "pendingPay" && o.role === "seller";
      var ops = (o.actionPrimary ? '<button class="btn fill" data-order-act="' + esc(o.id) + '" data-what="' +
          esc(o.actionPrimary) + '">' + esc(o.actionPrimary) + "</button>" : "") +
        (o.actionSecondary ? '<button class="btn ghost" data-order-act="' + esc(o.id) + '" data-what="' +
          esc(o.actionSecondary) + '">' + esc(o.actionSecondary) + "</button>" : "") +
        (canRemind ? '<button class="btn ghost" data-order-act="' + esc(o.id) + '" data-what="提醒对方">提醒对方</button>' : "") +
        (canUrge ? '<button class="btn ghost" data-order-act="' + esc(o.id) + '" data-what="提醒买家付款">提醒买家付款</button>' : "") +
        (canCancel ? '<button class="btn ghost" data-order-act="' + esc(o.id) + '" data-what="取消订单">取消订单</button>' : "") +
        '<button class="tb-btn" data-report="order" data-rid="' + esc(o.id) + '">举报</button>';

      var banner;
      if (o.refunded) {
        banner = '<div class="banner neutral"><span>·</span><span>订单已取消，模拟资金 ' + money(o.amountText) +
          " 已原路退回买家（模拟退款）。</span></div>";
      } else if (o.settledAt) {
        banner = '<div class="banner info"><span>·</span><span>双方已确认完成，托管资金已模拟放款给卖家。</span></div>';
      } else if (o.escrowed) {
        banner = '<div class="banner info"><span>·</span><span>资金由平台托管（模拟），双方确认完成后才会结算给卖家。</span></div>';
      } else {
        banner = '<div class="banner info"><span>·</span><span>订单尚未支付，金额为模拟资金，不产生真实扣款。</span></div>';
      }

      var track = '<div class="sect">订单轨迹</div><div class="rows">' +
        '<div class="list-entry"><div class="body"><div class="t" style="font-weight:400">下单</div>' +
        '<div class="meta">' + esc(o.createdAt) + " · " + (o.role === "buyer" ? "你买入" : "你卖出") + "</div></div></div>" +
        (o.paidAt ? '<div class="list-entry"><div class="body"><div class="t" style="font-weight:400">模拟支付成功，资金已托管</div>' +
          '<div class="meta">' + esc(o.paidAt) + (o.payMethodLabel ? " · " + esc(o.payMethodLabel) : "") +
          (o.payRequestNo ? " · 回执号 " + esc(o.payRequestNo) : "") + "</div></div></div>" : "") +
        (o.refundedAt ? '<div class="list-entry"><div class="body"><div class="t" style="font-weight:400">订单取消，模拟资金原路退回买家</div>' +
          '<div class="meta">' + esc(o.refundedAt) + " · 模拟退款 " + money(o.amountText) + "</div></div></div>" : "") +
        '<div class="list-entry"><div class="body"><div class="t" style="font-weight:400">买方确认：' +
        (o.buyerOk ? "已确认" : "未确认") + " ｜ 卖方确认：" + (o.sellerOk ? "已确认" : "未确认") + "</div>" +
        '<div class="meta">单方确认不等于完成 —— 两边都确认才转为已完成</div></div></div>' +
        (o.settledAt ? '<div class="list-entry"><div class="body"><div class="t" style="font-weight:400">双方确认完成，模拟放款给卖家</div>' +
          '<div class="meta">' + esc(o.settledAt) + " · 模拟放款 " + money(o.amountText) + "</div></div></div>" : "") +
        (cancelled ? '<div class="list-entry"><div class="body"><div class="t" style="font-weight:400">订单已取消</div>' +
          '<div class="meta">' + esc(o.cancelReason || "") + "</div></div></div>" : "") +
        "</div>";

      var payRows = payList.length
        ? payList.map(function (p) {
            var at = p.status === "failed" ? p.createdAt
              : p.status === "refunded" ? (p.refundedAt || p.createdAt)
              : p.status === "settled" ? (p.settledAt || p.createdAt)
              : (p.paidAt || p.createdAt);
            return '<div class="list-entry"><div class="body"><div class="t" style="font-weight:400">' +
              esc(p.methodLabel || p.method) + " · " + money(p.amountText) + " · " + esc(p.statusLabel || p.status) + "</div>" +
              '<div class="meta">' + esc(at || "") + " · 回执号 " + esc(p.id) +
              (p.failReason ? " · 原因：" + esc(p.failReason) : "") + "</div></div></div>";
          }).join("")
        : '<div class="list-entry"><div class="body"><div class="meta">还没有支付记录 —— 待付款订单点「去支付」后会在这里留下回执。</div></div></div>';

      shell(
        '<div class="card" style="padding:14px;margin-bottom:12px">' +
        '<div class="d-price-row"><span class="price">' + money(o.amountText) + "</span>" +
        statusTag(o.status, o.statusLabel, "order") + "</div>" +
        '<div class="d-title" data-nav="#/goods/' + esc(o.goodsId) + '" style="cursor:pointer">' + esc(o.goodsTitle) + "</div>" +
        '<div class="meta">订单号 ' + esc(o.id) + " · " + esc(o.createdAt) + "</div>" +
        '<div class="ord-role-row">' +
          '<span class="ord-role-badge ' + (o.role === "buyer" ? "buyer" : "seller") + '">' +
            (o.role === "buyer" ? "你是买家" : "你是卖家") + "</span>" +
          '<span class="ord-ok-chip' + (o.buyerOk ? " on" : "") + '">买家' + (o.buyerOk ? "已确认" : "未确认") + "</span>" +
          '<span class="ord-ok-chip' + (o.sellerOk ? " on" : "") + '">卖家' + (o.sellerOk ? "已确认" : "未确认") + "</span>" +
        "</div>" +
        '<div class="hint" style="margin-top:8px">金额为模拟资金：不产生真实扣款，双方确认后才视为完成。</div></div>' +
        flow + contact + banner +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">' + ops + "</div>" +
        track +
        '<div class="sect">支付记录（模拟）</div><div class="rows">' + payRows + "</div>",
        { title: "订单详情", noTab: true, search: false, back: "#/me" });
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e), { title: "订单详情", noTab: true, search: false });
    });
  }

  /* ============================================================
   * 十三、卖家主页（P07）／分类与求购广场（P04 / P16）
   * ============================================================ */
  function viewSeller(uid) {
    var token = ++renderToken;
    shell(blockLoading("正在加载卖家主页…"), { title: "卖家主页", noTab: true, search: false });

    Promise.all([
      api.goods.list({ seller: uid, page: 1, size: 30 }),
      api.userCredit(uid).catch(function () { return null; })
    ]).then(function (r) {
      if (token !== renderToken) return;
      var page = r[0], credit = r[1];
      var u = (credit && credit.user) || { id: uid, nickname: "已注销用户", campus: "" };
      var items = (page.items || []).filter(function (g) { return g.status === "onSale"; });
      var revs = (credit && credit.reviews) || [];

      var revHtml = revs.length
        ? revs.map(function (rv) {
            return '<div class="list-entry"><div class="body"><div class="t" style="font-weight:400">' +
              "★".repeat(rv.stars) + '<span style="color:var(--text3)">' + "★".repeat(5 - rv.stars) + "</span> " +
              esc(rv.text || "") + '</div><div class="meta">' + esc(rv.fromName) + " · " + esc(rv.atText) + "</div></div></div>";
          }).join("")
        : blockEmpty("·", "还没有评价",
            credit && credit.reputation == null ? "未录入 —— 完成第一笔交易后就会有了" : "");

      shell(
        '<div class="me-head">' + avatarHtml(u.nickname || "?", u.id, "lg") +
        '<div class="who"><b>' + esc(u.nickname) + "</b>" +
        '<div class="sub">' + repBadge({ reputation: credit ? credit.reputation : null, level: credit ? credit.level : "" }) + "</div>" +
        '<div class="sub">' + esc(u.campus) + " · " + esc(u.verify || "") + "</div></div></div>" +
        '<div class="sect">在售（' + items.length + "）</div>" +
        (items.length
          ? '<div class="row row-cols-2 row-cols-md-3 row-cols-lg-4 g-3 campus-shelf">' + items.map(function (g) {
              return '<div class="col"><div class="gcard" data-nav="#/goods/' + esc(g.id) + '">' + imgbox(g.cover, "", g.images) +
                '<div class="info"><div class="t">' + esc(g.title) + '</div><div class="p price">' +
                money(g.priceText) + "</div></div></div></div>";
            }).join("") + "</div>"
          : blockEmpty("·", "暂无在售商品", "这位同学现在没有在卖的东西")) +
        '<div class="sect">收到的评价（' + revs.length + "）</div><div class=\"rows\">" + revHtml + "</div>",
        { title: "卖家主页", noTab: true, search: false });
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e), { title: "卖家主页", noTab: true, search: false });
    });
  }

  /* ---------- P04 分类浏览（只做分类；求购已独立成 P16） ----------
     2026-11-16 重做：手机端原来是四张通栏大卡（16:9 大图 + 三段文案 + 标签云），
     四个品类要翻一屏半，扫一眼比不出来。改成 2×2 货架格：
     一行两格，每格「图 + 名 + 在卖几件 + 两个标签」，一屏看完全部品类。 */
  var CATE_DESC = {
    "CAT-BOOK": "按课程与专业找教材、笔记",
    "CAT-DORM": "桌子、收纳、小家电",
    "CAT-DIGI": "手机、平板、耳机、配件"
  };

  function viewCate() {
    if (!S.categories.length) {
      shell(blockLoading("正在加载分类…"), { title: "分类", search: false });
      loadMeta().then(viewCate);
      return;
    }
    paintCate();
    if (!S.cateCounts) loadCateCounts();
  }

  /* 每个品类各取一个 total（size=1 只要计数），外加求购广场还在找的条数。
     数量拿不到就显示「…」，宁可留白也不编数字。 */
  function loadCateCounts() {
    var jobs = S.categories.map(function (c) {
      return api.goods.list({ cat: c.id, status: "onSale,reserved,needPhoto", page: 1, size: 1 })
        .then(function (r) { return r.total; })
        .catch(function () { return null; });
    });
    jobs.push(api.wants().then(function (ws) {
      return (ws || []).filter(function (w) { return w.open; }).length;
    }).catch(function () { return null; }));

    Promise.all(jobs).then(function (ns) {
      S.cateCounts = ns;
      if ((location.hash || "").indexOf("#/cate") === 0) paintCate();
    });
  }

  function paintCate() {
    shell(catePageHtml(), { title: "分类", search: false, navTabs: true });
  }

  function catePageHtml() {
    var n = S.cateCounts || [];
    var wantN = n[S.categories.length];

    var tiles = S.categories.map(function (c, i) {
      var key = String(c.id).replace("CAT-", "").toLowerCase();
      var tags = c.tags || [];
      var head = tags.slice(0, 2);
      var rest = tags.length - head.length;
      return '<div class="cate-tile" data-cat="' + esc(c.id) + '">' +
        '<div class="ct-art"><img src="/img/cats/' + esc(key) + '.jpg" alt="' + esc(c.name) + '" loading="lazy">' +
          '<span class="ct-n">' + (n[i] == null ? "…" : n[i] + " 件在卖") + "</span></div>" +
        '<div class="ct-body">' +
          '<div class="ct-h"><h3>' + esc(c.name) + '</h3><span class="ct-go">→</span></div>' +
          "<p>" + esc(CATE_DESC[c.id] || (c.name + "类目下的好物。")) + "</p>" +
          '<div class="ct-tags">' + head.map(function (t) {
            return '<span data-home-tag="' + esc(t) + '" data-tag-cat="' + esc(c.id) + '">' + esc(t) + "</span>";
          }).join("") + (rest > 0 ? '<span class="more">+' + rest + "</span>" : "") + "</div>" +
        "</div></div>";
    }).join("");

    /* 第 4 格：求购广场。它不是第四个品类（所以不配品类图），
       但「想买却没有人在卖」确实是从这个页面长出去的一条路 */
    var wantTile =
      '<div class="cate-tile no-art" data-nav="#/wants">' +
        '<div class="ct-art"><span class="ct-ico">📣</span></div>' +
        '<div class="ct-body">' +
          '<div class="ct-h"><h3>求购广场</h3><span class="ct-go">→</span></div>' +
          "<p>想买的没人卖？发一条，有货的同学来聊</p>" +
          '<div class="ct-tags"><span class="more">' +
            (wantN == null ? "看看大家在找什么" : wantN + " 条还在等货") + "</span></div>" +
        "</div></div>";

    return '<div class="cate">' +
      '<div class="cate-head"><h1>你想找什么</h1>' +
        "<p>三大品类里，本校同学正在卖的都摆在架上了。</p></div>" +
      '<div class="cate-grid">' + tiles + wantTile + "</div>" +
      '<p class="cate-foot">没找到想要的？<a href="javascript:;" data-nav="#/wants">去求购广场发一条</a>，有货的同学会来聊。</p>' +
    "</div>";
  }

  function budgetText(range) {
    return range.min != null && range.max != null ? "¥" + range.min + " – ¥" + range.max
      : range.max != null ? (range.max === 0 ? "只接受赠送" : "最高 ¥" + range.max)
      : range.min != null ? "最低 ¥" + range.min : "";
  }

  /* 识别只在浏览器内进行。首页的关键词沿用已有的商品搜索接口。 */
  function needResultHtml(result, fromHome) {
    if (!result) return "";
    var budget = budgetText(result.range);
    var invalid = result.range.min != null && result.range.max != null && result.range.min > result.range.max;
    var query = result.topic && result.topic.query;
    var canSearch = query && !invalid && (!fromHome || ui.homeQ !== query || ui.homeCat !== "all" || ui.homeTag);
    var followUp = !fromHome && result.mount ? '<div class="need-mount" role="group" aria-label="桌沿能夹装吗？">桌沿能夹装吗？' +
      [["clip", "能夹"], ["desk", "不能夹"]].map(function (option) {
        var selected = result.mount === option[0];
        return '<button class="chip' + (selected ? ' on' : '') + '" data-act="need-mount" data-mount="' + option[0] +
          '" aria-pressed="' + selected + '">' + option[1] + '</button>';
      }).join("") + '</div>' : "";
    return '<div class="need-result">' +
      (result.title ? '<div class="need-item">' + (result.direct ? "识别为" : "可以试试") +
        ' <strong>' + esc(result.title) + '</strong></div>' : "") +
      (budget ? '<span class="need-budget">' + esc(budget) + '</span>' : "") +
      '<p>' + (invalid ? "最低价高于最高价，请调整预算后再搜。" : esc(result.tip)) + '</p>' + followUp + '<div class="need-actions">' +
      (canSearch ? '<button class="btn ghost sm" data-act="need-search">查在售「' + esc(query) + '」</button>' : "") +
      '<button class="btn fill sm" data-act="need-draft">' + (result.title ? "填入求购草稿" : "手动写求购") + '</button>' +
      (fromHome ? '<button class="btn ghost sm" data-act="clear-q">清除搜索</button>' : "") +
      '</div></div>';
  }

  function needFormHtml() {
    return '<div class="need-panel">' +
      '<label for="need-text">一句话找物</label>' +
      '<div class="need-input"><input id="need-text" maxlength="160" autocomplete="off" value="' + esc(ui.needText) +
        '" placeholder="如：熄灯后想看书，40 元以内">' +
      '<button class="btn fill" data-act="need-suggest">帮我找</button></div>' +
      '<p class="need-note">本机识别用途和预算，原句不会带入公开求购。</p>' +
      '<div id="need-output" aria-live="polite">' + needResultHtml(ui.needResult, false) + '</div></div>';
  }

  function showNeedSuggestion(canClamp) {
    var box = document.getElementById("need-text");
    ui.needText = box.value;
    if (!box.value.trim()) { box.focus(); toast("先写一句想解决的问题，或直接填物品名"); return; }
    ui.needResult = demand.suggest(box.value, canClamp);
    document.getElementById("need-output").innerHTML = needResultHtml(ui.needResult, false);
  }

  function startWant(result) {
    ui.pendingWant = result ? { title: result.title, range: result.range } : null;
    ui.pubMode = "want";
    ui.pubTag = "";
    ui.pubDraft = ui.editId = ui.editData = null;
    nav("#/publish");
  }

  /* 卖家主动查看公开求购。只拉取已有列表，草稿与筛选都在浏览器内处理。 */
  function checkSellerNeeds(button) {
    var output = document.getElementById("seller-needs-output");
    var box = document.getElementById("f-title");
    var title = box.value.trim();
    var campus = S.me.campus;
    var label = demand.labelFor(title.replace(/^(?:出售|转让|出闲置)/, ""));
    button.disabled = true;
    output.textContent = "正在查看公开求购…";
    api.wants().then(function (list) {
      if (!output.isConnected || title !== box.value.trim()) return;
      var groups = demand.summarize(list, campus);
      if (!label) {
        output.textContent = (title ? "还没认出标题里的物品。" : "填入物品名可查同类求购。") +
          (groups.length ? campus + "正在找的有「" + groups.slice(0, 4).map(function (g) {
            return g.label + " · " + g.count + " 人";
          }).join("」「") + "」。" : "本校区暂时没有可归类的求购。");
        return;
      }
      var group = groups.find(function (g) { return g.label === label; });
      if (!group) {
        output.textContent = campus + "暂无标题能归入「" + label + "」的其他同学的公开求购。";
        return;
      }
      var rows = list.filter(function (w) { return group.ids.indexOf(w.id) >= 0; });
      output.innerHTML = '<p><b>' + esc(campus) + '有 ' + group.count + ' 位同学在找「' + esc(label) + '」</b>，请先核对具体规格。</p>' +
        '<ul>' + rows.slice(0, 3).map(function (w) {
          return '<li>' + esc(w.title) + ' · ' + esc(w.rangeText) + (w.description ? ' · ' + esc(w.description) : '') + '</li>';
        }).join('') + '</ul>' + (rows.length > 3 ? '<p>仅列出最近 3 条，完整需求可在求购广场查看。</p>' : '');
    }).catch(function () {
      if (output.isConnected && title === box.value.trim()) output.textContent = "暂时读不到求购，可以继续填写或重试。";
    }).finally(function () { button.disabled = false; });
  }

  function demandGroupsHtml(groups, campus) {
    return '<div class="need-panel"><div class="need-head"><h2>有人正缺</h2>' +
      (S.me && S.me.campus ? '<button class="chip' + (campus ? ' on' : '') + '" data-act="need-campus" aria-pressed="' + !!campus + '">只看' + esc(S.me.campus) + '</button>' : '') +
      '</div><p class="need-note">按进行中的公开求购标题归类，同一人同类只计一次，' + (S.me ? '已排除自己。' : '不含搜索次数。') + '</p>' +
      '<div class="need-groups">' + (groups.length ? groups.map(function (g) {
        var selected = ui.wantGroup === g.label;
        return '<button class="chip' + (selected ? ' on' : '') + '" data-act="need-group" data-label="' + esc(g.label) + '" aria-pressed="' + selected + '">' +
          esc(g.label) + ' <strong>' + g.count + ' 人</strong></button>';
      }).join("") : '<span>暂时没有可归类的公开求购</span>') + '</div></div>';
  }

  /* ---------- P16 求购广场（独立页） ----------
     为什么要独立：求购不是第四个品类，它解决的是「想买但没有人在卖」。
     挂在分类页尾巴上、又占着导航栏一个位置，两头都不对——
     导航栏该只放品类，求购做成首页的频道入口 + 自己的页面。 */
  function viewWants() {
    var token = ++renderToken;
    shell(blockLoading("正在加载求购…"), { title: "求购广场", search: false, navTabs: true, crumb: false });

    api.wants().then(function (list) {
      if (token !== renderToken) return;
      ui.wantCache = list || [];
      renderWants();
    }).catch(function (e) {
      if (token !== renderToken) return;
      shell(blockError(e), { title: "求购广场", search: false, navTabs: true, crumb: false });
    });
  }

  /* 求购广场（P16）—— 2026-11-16 重构
     原来是一行行的「列表条目」：标题和价格挤在同一行，三条需求读起来像收件箱。
     广场应该是「需求墙」：一条需求一张纸片，价格是主角，署名与响应数垫底，
     停上去纸片抬起来。底部那行小字代替原来那条大 banner。 */
  function renderWants() {
    var all = ui.wantCache || [];
    var campus = ui.wantLocal && S.me ? S.me.campus : "";
    var groups = demand.summarize(all, campus);
    var group = groups.find(function (g) { return g.label === ui.wantGroup; });
    if (!group) ui.wantGroup = "";
    if (!S.me && ui.wantFilter === "mine") ui.wantFilter = "open";

    var visible = campus ? all.filter(function (w) { return w.byCampus === campus; }) : all;
    var openN = visible.filter(function (w) { return w.open; }).length;
    var respN = visible.reduce(function (s, w) { return s + (w.responders || 0); }, 0);
    var shown = visible.filter(function (w) {
      if (group) return group.ids.indexOf(w.id) !== -1;
      if (ui.wantFilter === "mine") return w.mine;
      return ui.wantFilter === "all" ? true : (ui.wantFilter === "closed" ? !w.open : w.open);
    });
    if (ui.wantSort === "hot") {
      shown = shown.slice().sort(function (a, b) { return (b.responders || 0) - (a.responders || 0); });
    }

    function stat(label, n, unit) {
      return '<div class="st"><b>' + n + "<i>" + unit + "</i></b><span>" + label + "</span></div>";
    }

    var hero =
      '<section class="wp-hero">' +
        '<div class="wp-ht">' +
          '<span class="wp-kicker">需求墙 · WANTED</span>' +
          "<h1>求购广场</h1>" +
          "<p>写下想解决的问题，或直接贴出求购。有合适的闲置，就找同学聊聊。</p>" +
        "</div>" +
        '<button class="btn fill wp-pub" data-act="want-pub">＋ 发布求购</button>' +
        '<div class="wp-stats">' +
          stat("还在等货", openN, " 条") +
          stat("累计响应", respN, " 次") +
          stat("已关闭", visible.length - openN, " 条") +
        "</div>" +
      "</section>";

    var filters = [["open", "进行中", openN], ["all", "全部", visible.length], ["closed", "已关闭", visible.length - openN]];
    if (S.me) filters.push(["mine", "我的求购", visible.filter(function (w) { return w.mine; }).length]);
    var bar = '<div class="wp-bar">' +
      '<div class="wfilter">' +
      filters.map(function (f) {
        return '<button class="chip' + (!group && ui.wantFilter === f[0] ? " on" : "") +
          '" data-want-filter="' + f[0] + '">' + f[1] + (f[2] ? " " + f[2] : "") + "</button>";
      }).join("") + "</div>" +
      '<div class="wsort">' +
      '<button class="' + (ui.wantSort !== "hot" ? "on" : "") + '" data-want-sort="latest">最新</button>' +
      '<button class="' + (ui.wantSort === "hot" ? "on" : "") + '" data-want-sort="hot">响应最多</button>' +
      "</div></div>";

    /* 墙上的最后一张「空位」：既把不满一行的格子补满，也是第二处发布入口 */
    var addTile = '<button class="wp-add" data-act="want-pub">' +
      '<span class="wa-plus">＋</span>' +
      "<b>贴一条需求</b>" +
      "<i>想要什么写一句，有货的同学会来聊</i></button>";

    var body = shown.length
      ? '<div class="wp-grid row row-cols-1 row-cols-md-2 row-cols-lg-3 g-3">' +
        shown.map(wantCardHtml).concat(addTile).map(function (html) { return '<div class="col">' + html + '</div>'; }).join("") + "</div>"
      : blockEmpty("📣",
          all.length ? "这个筛选下没有求购" : "还没有人贴需求",
          all.length ? "换个筛选看看，或者你自己贴一条" : "想要什么就贴一条，有货的同学会来聊",
          campus ? '<button class="btn ghost sm" data-act="need-campus">查看全校</button>' : all.length
            ? '<button class="btn ghost sm" data-want-filter="all">看全部</button>'
            : '<button class="btn fill sm" data-act="want-pub">贴一条求购</button>');

    var panels = '<section class="row g-3 mb-3"><div class="col-12 col-lg-6">' + needFormHtml() +
      '</div><div class="col-12 col-lg-6">' + demandGroupsHtml(groups, campus) + '</div></section>';
    var active = group ? '<p class="need-active">' + esc(group.label) + ' · ' + group.count + ' 位同学，' + shown.length + ' 条求购' +
      '<button class="chip" data-want-filter="open">清除物品筛选 ×</button></p>' : "";
    shell(hero + panels + bar + active + body +
      '<p class="wp-note">请先在站内核对规格和成色，再约校内公共地点面交。关闭求购后，已有聊天仍可继续。</p>',
      /* 求购已是顶栏/底栏的一级页签，桌面再挂一条「← 返回 首页 / 求购广场」会跟导航打架 */
      { title: "求购广场", search: false, navTabs: true, crumb: false });
  }

  /* 一张需求纸片：求购章 ＋ 日期 ＋ 状态 → 标题 → 价位 → 落款（谁要的、多少人响应）→ 主操作 */
  function wantCardHtml(w) {
    var title = String(w.title || "").replace(/^求购[：:]\s*/, "");
    var st = w.open
      ? '<span class="wc-st">进行中</span>'
      : '<span class="wc-st off">已关闭</span>';

    var cta;
    if (w.open && !w.mine) {
      cta = '<button class="btn fill wc-cta" data-want-chat="' + esc(w.id) + '">我有货，聊聊</button>';
    } else if (w.mine) {
      cta = w.open
        ? '<button class="btn fill wc-cta" data-want-match="' + esc(w.id) + '">' +
          (w.alertEnabled ? '看匹配 · 提醒已开' : '看匹配与到货提醒') + '</button>' +
          '<div class="wc-own-acts"><button class="btn ghost sm" data-want-edit="' + esc(w.id) + '">编辑</button>' +
          '<button class="btn ghost sm" data-want-close="' + esc(w.id) + '" data-act="want-status" data-open="false">关闭求购</button></div>'
        : '<button class="btn ghost wc-cta" data-act="want-status" data-id="' + esc(w.id) + '" data-open="true">重新开放求购</button>';
    } else {
      cta = '<span class="wc-own">求购已关闭，暂不接受新会话</span>';
    }

    return '<article class="want-card' + (w.open ? "" : " closed") + '" data-want-id="' + esc(w.id) + '">' +
      '<div class="wc-top">' +
        '<span class="wc-stamp">求购</span>' +
        (w.createdAtText ? '<span class="wc-date">' + esc(w.createdAtText) + "</span>" : "") +
        st +
      "</div>" +
      '<h3 class="wc-title">' + esc(title) + "</h3>" +
      (w.description ? '<p class="wc-desc">' + esc(w.description) + '</p>' : '') +
      '<div class="wc-price">' + esc(w.rangeText || "价位待定") + "</div>" +
      '<div class="wc-phint">' + (w.rangeText ? "愿意出的价位" : "还没写价位，聊的时候再谈") + "</div>" +
      '<div class="wc-foot">' +
        '<span class="wc-who">' + avatarHtml(w.byName, w.byUserId, "sm") +
          "<span>" + esc(w.byName) + (w.byCampus ? " · " + esc(w.byCampus) : "") + "</span></span>" +
        '<span class="wc-resp"><b>' + (w.responders || 0) + "</b> 人响应</span>" +
      "</div>" + cta + "</article>";
  }

  function changeWantStatus(id, button) {
    var open = button.getAttribute("data-open") === "true";
    button.disabled = true;
    api.setWantOpen(id, open).then(function () {
      S.cateCounts = S.v1stats = null;
      if (location.hash !== "#/wants") return;
      ui.wantFilter = "mine";
      ui.wantGroup = "";
      toast(open ? "求购已重新开放" : "已关闭求购，已有聊天仍可继续");
      viewWants();
    }).catch(function (e) {
      button.disabled = false;
      fail(e, "更新求购状态失败");
    });
  }

  /* ============================================================
   * 十四、路由
   * ============================================================ */
  /* ============================================================
   * 管理端（P20 待办台 / P21 举报处置 / P22 用户管理）
   *   - 与用户端物理分离（BR16）：入口只在「我的」对管理员显示，不出现底部 Tab / 页签行；
   *   - 所有权限由服务端判定（普通用户直连接口 403 且无数据），前端只负责「无权访问」的画法；
   *   - P20 待办为零 ≠ 加载失败；P21 已被他人处置 ≠ 提交失败；P22 检索无匹配 ≠ 用户库为空。
   * ============================================================ */
  var admState = {
    userQ: "", userFilter: "all", users: [], usersSel: null, userDetail: null, detail: null,
    auditActor: "", auditPath: "", auditPage: 1, auditTotal: 0, auditRows: []
  };
  var ADM_REJECT_REASONS = ["商品信息与实际不符", "涉及违禁或违规内容", "价格异常，疑似诈骗", "图片或描述不符合规范"];

  function admShell(inner, active, title) {
    var navs = [["todos", "待办台", 'data-nav="#/admin"'],
      ["reports", "举报处置", 'data-nav="#/admin"'],
      ["users", "用户管理", 'data-nav="#/admin/users"'],
      ["audits", "审计日志", 'data-nav="#/admin/audits"']];
    var tabsHtml = navs.map(function (n) {
      return '<button class="adm-tab' + (active === n[0] ? " on" : "") + '" ' + n[2] + ">" + n[1] + "</button>";
    }).join("");
    shell(
      '<div class="adm">' +
        '<header class="adm-top">' +
          '<div class="adm-brand"><span class="logo">同</span><b>同窗集 · 管理端</b></div>' +
          '<nav class="adm-tabs">' + tabsHtml + "</nav>" +
          '<div class="adm-me"><span class="adm-badge">管理员 · 内置账号</span>' +
            '<button class="tb-btn" data-act="logout">退出</button></div>' +
        "</header>" +
        '<div class="adm-body">' +
          (title ? '<div class="adm-title">' + esc(title) + "</div>" : "") + inner +
        "</div>" +
      "</div>",
      { noTop: true, noTab: true, raw: true, search: false });
  }

  /** 非管理员：不渲染管理端顶栏/导航，只给一页「无权访问」（BR16 普通用户不可见入口） */
  function admDeniedShell(e) {
    shell('<div class="adm-denied-wrap">' + admError(e) + "</div>",
      { noTop: true, noTab: true, raw: true, search: false });
  }

  function admError(e) {
    if (e && e.status === 403) {
      return '<div class="empty adm-denied"><div class="ic">🚫</div><b>无权访问</b>' +
        '<div style="color:var(--text3);font-size:14px">' + esc(e.message || "管理端仅对内置管理员开放") + "</div>" +
        '<div class="act"><button class="btn ghost sm" data-nav="#/home">返回首页</button></div></div>';
    }
    return blockError(e);
  }

  /* ---------- P20 待办台 ---------- */
  function viewAdminTodos() {
    if (!S.me) { nav("#/admin"); return; }
    if (S.me.role !== "admin") { admDeniedShell({ status: 403, message: "管理端仅对内置管理员开放" }); return; }
    var token = ++renderToken;
    admShell(blockLoading("正在加载待办台…"), "todos", "待办台");
    api.admin.todos().then(function (t) {
      if (token !== renderToken) return;
      var goods = t.pendingGoods || [], reports = t.pendingReports || [];
      var stat = '<div class="adm-stats">' +
        '<div class="adm-stat"><span>待审核商品</span><b>' + goods.length + "</b></div>" +
        '<div class="adm-stat"><span>待处置举报</span><b>' + reports.length + "</b></div>" +
        "</div>";
      var left;
      if (!goods.length) {
        left = '<div class="adm-empty"><b>暂无待审核商品</b><span>新发布命中风控规则的商品会出现在这里</span></div>';
      } else {
        left = '<div class="adm-list" id="adm-goods">' + goods.map(function (g) {
          return '<div class="adm-row">' +
            '<div class="adm-row-main">' +
              '<div class="adm-thumb">' + imgbox(g.cover, "", g.images || []) + "</div>" +
              '<div class="adm-row-txt"><b>' + esc(g.title) + "</b>" +
                "<span>" + esc(g.sellerName) + " · " + esc(g.catName || "") + " · " + esc(g.priceText) + " · " + esc(g.createdAt) + "</span>" +
                (g.auditNote ? '<em class="adm-flag">' + esc(g.auditNote) + "</em>" : "") +
              "</div>" +
            "</div>" +
            '<div class="adm-row-acts">' +
              '<button class="btn sm fill" data-adm-review="' + esc(g.id) + '" data-approve="1">通过</button>' +
              '<button class="btn sm ghost danger" data-adm-review="' + esc(g.id) + '" data-approve="0" data-title="' + esc(g.title) + '">驳回</button>' +
              '<div class="adm-row-err"></div>' +
            "</div></div>";
        }).join("") + "</div>";
      }
      var right;
      if (!reports.length) {
        right = '<div class="adm-empty"><b>暂无待处理举报</b><span>用户提交的举报会出现在这里</span></div>';
      } else {
        right = '<div class="adm-list" id="adm-reports">' + reports.map(function (r) {
          return '<div class="adm-row">' +
            '<div class="adm-row-txt">' +
              "<b>" + esc(r.targetTitle) + (r.count > 1 ? ' <span class="adm-cnt">被举报 ' + r.count + " 次</span>" : "") + "</b>" +
              "<span>" + esc(r.targetSub) + " · " + esc(r.reasonLabel) + "</span>" +
              '<em class="adm-flag">' + esc(r.detail) + "</em>" +
              "<span>" + esc(r.reporterName) + " 举报 · " + esc(r.atText) + "</span>" +
            "</div>" +
            '<div class="adm-row-acts"><button class="btn sm fill" data-nav="#/admin/reports/' + esc(r.reportId) + '">去处置</button></div>' +
          "</div>";
        }).join("") + "</div>";
      }
      var bothZero = !goods.length && !reports.length;
      admShell(stat +
        (bothZero
          ? '<div class="adm-allclear"><span class="adm-clear-ic">✓</span><b>暂无待办事项</b>' +
            "<span>当前没有需要处理的审核或举报——这不是错误，是平台一切正常。</span></div>"
          : "") +
        '<div class="adm-cols">' +
          '<section class="adm-col"><h3>待审核商品 <i>' + goods.length + "</i></h3>" + left + "</section>" +
          '<section class="adm-col"><h3>待处理举报 <i>' + reports.length + "</i></h3>" + right + "</section>" +
        "</div>",
        "todos", "待办台");
    }).catch(function (e) {
      if (token !== renderToken) return;
      if (e && e.status === 403) { admDeniedShell(e); return; }
      admShell(admError(e), "todos", "待办台");
    });
  }

  function admReviewClick(btn) {
    var id = btn.getAttribute("data-adm-review");
    var approve = btn.getAttribute("data-approve") === "1";
    if (!approve) {
      admRejectModal(id, btn.getAttribute("data-title") || id);
      return;
    }
    var row = btn.closest(".adm-row");
    var errBox = row ? row.querySelector(".adm-row-err") : null;
    btn.disabled = true;
    api.admin.reviewGoods(id, true, null).then(function () {
      toast("已通过，商品已进入在售/待补图流程");
      viewAdminTodos();
    }).catch(function (e) {
      btn.disabled = false;
      if (errBox) errBox.textContent = (e.message || "操作失败") + "（可再点一次重试）";
      toast(e.message || "操作失败");
    });
  }

  function admReasonError(input, message) {
    var field = input.closest(".field");
    input.setAttribute("aria-invalid", message ? "true" : "false");
    field.classList.toggle("err", !!message);
    field.querySelector(".emsg").textContent = message;
  }

  function admRejectModal(id, title) {
    var mask = el('<div class="modal-mask" data-closable="1"></div>');
    var picked = ADM_REJECT_REASONS[0];
    mask.innerHTML = '<div class="modal"><h3>驳回商品</h3>' +
      '<div class="m-sub">' + esc(title) + " · 驳回必须给原因，卖家会收到通知。</div>" +
      '<div class="field"><label>驳回原因</label>' +
      ADM_REJECT_REASONS.map(function (r, i) {
        return '<label class="radio-row"><input type="radio" name="rj" value="' + esc(r) + '"' +
          (i === 0 ? " checked" : "") + ">" + esc(r) + "</label>";
      }).join("") +
      '<label class="radio-row"><input type="radio" name="rj" value="__custom">其他（填写原因）</label>' +
      '<input id="adm-rj-custom" maxlength="200" aria-label="自定义驳回原因" aria-describedby="adm-rj-err" placeholder="自定义原因（选「其他」时必填）" hidden>' +
      '<div class="emsg" id="adm-rj-err" role="status"></div></div>' +
      '<button class="btn fill danger" style="width:100%" id="adm-rj-ok">确认驳回</button>' +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);
    var custom = mask.querySelector("#adm-rj-custom");
    custom.addEventListener("input", function () { admReasonError(custom, ""); });
    mask.addEventListener("change", function (ev) {
      if (ev.target.name === "rj") {
        picked = ev.target.value;
        custom.hidden = picked !== "__custom";
        admReasonError(custom, "");
      }
    });
    mask.querySelector("#adm-rj-ok").addEventListener("click", function () {
      var btn = this;
      var reason = picked === "__custom" ? custom.value.trim() : picked;
      if (reason.length < 2) {
        admReasonError(custom, "请填写驳回原因（至少 2 个字）");
        custom.focus();
        return;
      }
      btn.disabled = true; btn.textContent = "提交中…";
      api.admin.reviewGoods(id, false, reason).then(function () {
        mask.remove();
        toast("已驳回，卖家会收到通知");
        viewAdminTodos();
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = "确认驳回";
        admReasonError(custom, e.message || "操作失败，请重试（原因已保留）");
      });
    });
  }

  /* ---------- P21 举报处置 ---------- */
  function viewAdminReport(id) {
    if (!S.me) { nav("#/admin/reports/" + id); return; }
    if (S.me.role !== "admin") { admDeniedShell({ status: 403, message: "管理端仅对内置管理员开放" }); return; }
    var token = ++renderToken;
    admShell(blockLoading("正在加载举报详情…"), "reports", "举报处置");
    api.admin.report(id).then(function (d) {
      if (token !== renderToken) return;
      admState.reportId = id;
      admState.detail = d;
      admShell(admReportHtml(d), "reports", "举报处置");
      bindAdmReportForm(d);
    }).catch(function (e) {
      if (token !== renderToken) return;
      if (e && e.status === 403) { admDeniedShell(e); return; }
      admShell(admError(e), "reports", "举报处置");
    });
  }

  function admReportHtml(d) {
    var t = d.target || {};
    var pending = d.status === "pending";
    var targetCard = "";
    if (t.type === "goods") {
      targetCard = '<div class="adm-snap">' +
        (t.cover ? '<div class="adm-thumb">' + imgbox(t.cover, "", t.images || []) + "</div>" : "") +
        '<div class="adm-row-txt"><b>' + esc(t.title) + "</b>" +
          "<span>" + esc(t.subtitle) + " · " + esc(t.priceText) + "</span>" +
          "<span>卖家：" + esc(t.ownerName) + " · " + esc(t.campus) + " · " + esc(t.verifyLabel) + " · 信誉 " + esc(t.reputationText) + "</span>" +
          "<span>状态：" + esc(t.statusLabel) + (t.ownerBanned ? " · 卖家已封禁" : "") + "</span>" +
          (t.hasActiveOrder ? '<em class="adm-flag">该商品还有进行中的订单，暂不能下架</em>' : "") +
        "</div></div>";
    } else if (t.type === "user") {
      targetCard = '<div class="adm-snap">' + avatarHtml(t.ownerName, t.ownerId, "lg") +
        '<div class="adm-row-txt"><b>' + esc(t.title) + "</b>" +
          "<span>" + esc(t.subtitle) + "</span>" +
          "<span>信誉：" + esc(t.reputationText) + " · 状态：" + esc(t.statusLabel) + "</span>" +
        "</div></div>";
    } else {
      targetCard = '<div class="adm-snap"><div class="adm-row-txt"><b>' + esc(t.title) + "</b>" +
        "<span>" + esc(t.subtitle) + "</span>" +
        "<span>卖家：" + esc(t.ownerName) + (t.ownerBanned ? "（已封禁）" : "") + " · 信誉 " + esc(t.reputationText) + "</span>" +
      "</div></div>";
    }
    var left = '<section class="adm-col"><h3>举报信息 <i>' + esc(d.id) + "</i></h3>" +
      '<div class="adm-card">' +
        '<div class="adm-kv"><span>举报人</span><b>' + esc(d.reporterName) + "</b></div>" +
        '<div class="adm-kv"><span>提交时间</span><b>' + esc(d.atText) + "</b></div>" +
        '<div class="adm-kv"><span>举报理由</span><b>' + esc(d.reasonLabel) + "</b></div>" +
        '<div class="adm-kv stacked"><span>补充说明</span><p>' + esc(d.detail) + "</p></div>" +
      "</div>" +
      '<h3 class="adm-sub">同一对象的举报 <i>' + (d.reports || []).length + " 条</i></h3>" +
      '<div class="adm-card">' + (d.reports || []).map(function (r) {
        return '<div class="adm-rep-row"><b>' + esc(r.id) + " · " + esc(r.reporterName) + " · " +
          esc(r.reasonLabel) + " · " + esc(r.statusLabel) + "</b>" +
          "<span>" + esc(r.detail) + "</span><span>" + esc(r.atText) + "</span></div>";
      }).join("") + "</div>" +
      '<h3 class="adm-sub">被举报对象</h3>' +
      '<div class="adm-card">' + targetCard + "</div>" +
      '<div class="adm-hist">同类举报累计 <b>' + (t.historyCount || 0) + "</b> 次</div></section>";

    var right;
    if (!pending) {
      right = '<section class="adm-col"><h3>已处置结果</h3>' +
        '<div class="adm-card adm-handled">' +
          '<div class="adm-kv"><span>状态</span><b>' + esc(d.statusLabel) + "</b></div>" +
          '<div class="adm-kv"><span>处置动作</span><b>' + esc(d.actionLabel || "—") + "</b></div>" +
          '<div class="adm-kv"><span>处置人</span><b>' + esc(d.handledByName || "—") + "</b></div>" +
          '<div class="adm-kv"><span>处置时间</span><b>' + esc(d.handledAtText || "—") + "</b></div>" +
          '<div class="adm-kv stacked"><span>理由 / 说明</span><p>' + esc(d.handleNote || "—") + "</p></div>" +
          '<button class="btn fill" data-nav="#/admin">返回待办台</button>' +
        "</div></section>";
    } else {
      var actions = [
        ["reject", "仅驳回举报", true, "驳回理由可不填；填了会通知举报人"],
        ["offShelf", "下架商品", t.type === "goods" && t.canOffShelf,
          t.type !== "goods" ? "仅举报对象是商品时可用"
            : (t.hasActiveOrder ? "有进行中订单，暂不能下架" : (t.status === "soldOut" ? "已售出，不能下架" : ""))],
        ["warn", "警告用户", true, "通知用户并扣 10 信誉分"],
        ["ban", "封禁用户", !t.ownerBanned,
          t.ownerBanned ? "该用户已被封禁"
            : "需输入昵称二次确认；有进行中订单会被拒绝"]
      ];
      right = '<section class="adm-col"><h3>处置面板</h3>' +
        '<div class="adm-card adm-handle" id="adm-handle" data-rid="' + esc(d.id) +
          '" data-nick="' + esc(t.ownerNickname || "") + '">' +
          '<div class="adm-actions">' + actions.map(function (a) {
            return '<label class="adm-act' + (a[2] ? "" : " dis") + '">' +
              '<input type="radio" name="adm-act" value="' + a[0] + '"' + (a[2] ? "" : " disabled") + ">" +
              "<b>" + a[1] + "</b>" + (a[3] ? "<i>" + esc(a[3]) + "</i>" : "") + "</label>";
          }).join("") + "</div>" +
          '<div class="field"><label for="adm-rs-reason">处置理由（除「仅驳回」外必填）</label>' +
            '<textarea id="adm-rs-reason" aria-describedby="adm-rs-reason-err" maxlength="300" placeholder="写清处置依据，会通知相关方"></textarea>' +
            '<div class="emsg" id="adm-rs-reason-err" role="status"></div></div>' +
          '<div class="field" id="adm-rs-banbox" hidden><label>封禁二次确认：输入用户昵称 <b>' +
            esc(t.ownerNickname || "") + "</b></label>" +
            '<input id="adm-rs-nick" autocomplete="off" placeholder="完整输入昵称"><div class="emsg"></div></div>' +
          '<div class="form-msg" id="adm-rs-err" role="status"></div>' +
          '<button class="btn fill" style="width:100%" id="adm-rs-ok" disabled>提交处置</button>' +
          '<div style="margin-top:10px;text-align:center"><button class="tb-btn" data-nav="#/admin">返回待办台</button></div>' +
        "</div></section>";
    }
    return '<div class="adm-cols adm-report">' + left + right + "</div>";
  }

  function bindAdmReportForm(d) {
    var box = document.getElementById("adm-handle");
    if (!box) return;
    var btn = box.querySelector("#adm-rs-ok");
    var act = "";
    function sync() {
      var reason = (box.querySelector("#adm-rs-reason").value || "").trim();
      var nickOk = act !== "ban" ||
        (box.querySelector("#adm-rs-nick").value || "").trim() === box.getAttribute("data-nick");
      btn.disabled = !act || (act !== "reject" && reason.length < 2) || !nickOk;
      box.querySelector("#adm-rs-banbox").hidden = act !== "ban";
      admReasonError(box.querySelector("#adm-rs-reason"),
        act && act !== "reject" && reason.length < 2 ? "该处置需要填写理由（至少 2 个字）" : "");
    }
    box.addEventListener("change", function (ev) {
      if (ev.target.name === "adm-act") { act = ev.target.value; sync(); }
    });
    box.addEventListener("input", function (ev) {
      if (ev.target.id === "adm-rs-reason" || ev.target.id === "adm-rs-nick") sync();
    });
    btn.addEventListener("click", function () {
      var reason = (box.querySelector("#adm-rs-reason").value || "").trim();
      var nick = (box.querySelector("#adm-rs-nick").value || "").trim();
      var errBox = box.querySelector("#adm-rs-err");
      errBox.textContent = "";
      btn.disabled = true; btn.textContent = "提交中…";
      api.admin.handleReport(d.id, {
        action: act, reason: reason || null, confirmNickname: act === "ban" ? nick : null
      }).then(function () {
        toast("已处置，已通知相关方");
        nav("#/admin");
      }).catch(function (e) {
        btn.textContent = "提交处置";
        if (e.status === 409 && !/进行中订单/.test(e.message || "")) {
          /* 已被他人处置 ≠ 提交失败：重新拉详情，表单转只读，看到处置结果 */
          toast(e.message || "该举报已被处置");
          viewAdminReport(d.id);
        } else {
          btn.disabled = false;
          errBox.textContent = e.message || "提交失败，请重试（已填理由保留）";
        }
      });
    });
  }

  /* ---------- P22 用户管理 ---------- */
  function viewAdminUsers() {
    if (!S.me) { nav("#/admin/users"); return; }
    if (S.me.role !== "admin") { admDeniedShell({ status: 403, message: "管理端仅对内置管理员开放" }); return; }
    var token = ++renderToken;
    admShell(blockLoading("正在加载用户列表…"), "users", "用户管理");
    loadAdmUsers(token);
  }

  function loadAdmUsers(token) {
    api.admin.users({ q: admState.userQ || null, status: admState.userFilter || "all" }).then(function (list) {
      if (token !== renderToken) return;
      admState.users = list || [];
      admShell(admUsersHtml(), "users", "用户管理");
      if (admState.usersSel && admState.users.some(function (u) { return u.id === admState.usersSel; })) {
        markAdmUserRow(admState.usersSel);
        loadAdmUserDetail(admState.usersSel);
      } else {
        admState.usersSel = null;
        admState.userDetail = null;
      }
    }).catch(function (e) {
      if (token !== renderToken) return;
      if (e && e.status === 403) { admDeniedShell(e); return; }
      admShell(admError(e), "users", "用户管理");
    });
  }

  function admUsersHtml() {
    var filters = [["all", "全部"], ["verified", "已认证"], ["notVerified", "未认证"], ["banned", "已封禁"]];
    var bar = '<div class="adm-toolbar">' +
      '<div class="adm-search"><input id="adm-q" placeholder="按昵称 / 学号 / 手机号后四位检索" value="' +
        esc(admState.userQ || "") + '"><button class="btn fill sm" data-adm-search>检索</button></div>' +
      '<div class="adm-filters">' + filters.map(function (f) {
        return '<button class="chip' + (admState.userFilter === f[0] ? " on" : "") +
          '" data-adm-filter="' + f[0] + '">' + f[1] + "</button>";
      }).join("") + "</div></div>";

    var list;
    if (!admState.users.length) {
      if (admState.userQ || (admState.userFilter && admState.userFilter !== "all")) {
        list = '<div class="adm-empty"><b>没有匹配的用户</b><span>换个关键词，或清空筛选条件再看看</span>' +
          '<button class="btn ghost sm" data-adm-clear>清空条件</button></div>';
      } else {
        list = '<div class="adm-empty"><b>系统中暂无用户</b><span>目前没有任何注册用户</span></div>';
      }
    } else {
      list = '<div class="adm-table">' +
        '<div class="adm-tr adm-th"><span>用户</span><span>学号 / 校区</span><span>认证</span><span>信誉</span><span>商品</span><span>注册</span></div>' +
        admState.users.map(function (u) {
          return '<button class="adm-tr adm-user-row' + (u.banned ? " banned" : "") + (admState.usersSel === u.id ? " on" : "") +
            '" data-adm-user="' + esc(u.id) + '">' +
            '<span class="adm-u"><span class="adm-u-av">' + avatarHtml(u.nickname, u.id, "sm") + "</span>" +
              "<b>" + esc(u.nickname) + (u.banned ? ' <em class="adm-ban-tag">已封禁</em>' : "") + "</b></span>" +
            "<span>" + esc(u.studentNoMasked) + " · " + esc(u.campus) + "</span>" +
            "<span>" + esc(u.verifyLabel) + "</span>" +
            "<span>" + (u.reputation == null ? "—" : esc(u.reputation)) + "</span>" +
            "<span>" + esc(u.goodsCount) + "</span>" +
            "<span>" + esc(u.joined) + "</span>" +
          "</button>";
        }).join("") + "</div>";
    }
    return bar + '<div class="adm-users-layout"><div class="adm-users-list">' + list + "</div>" +
      '<aside class="adm-user-detail" id="adm-user-detail">' +
      '<div class="adm-empty"><b>点左侧任意用户</b><span>查看认证信息、信誉、举报记录与封禁状态</span></div></aside></div>';
  }

  function markAdmUserRow(id) {
    var rows = document.querySelectorAll("[data-adm-user]");
    for (var i = 0; i < rows.length; i++) {
      rows[i].classList.toggle("on", rows[i].getAttribute("data-adm-user") === id);
    }
  }

  function loadAdmUserDetail(id) {
    var token = renderToken;
    api.admin.user(id).then(function (d) {
      if (token !== renderToken) return;
      admState.userDetail = d;
      var box = document.getElementById("adm-user-detail");
      if (box) { box.innerHTML = admUserDetailHtml(d); }
    }).catch(function (e) { toast(e.message || "加载用户详情失败"); });
  }

  function admUserDetailHtml(d) {
    var u = d.user || {};
    var reports = d.recentReports || [];
    var head = '<div class="adm-snap">' + avatarHtml(u.nickname, u.id, "lg") +
      '<div class="adm-row-txt"><b>' + esc(u.nickname) + "</b>" +
        "<span>" + esc(u.campus) + " · " + esc(u.verifyLabel) + (u.banned ? " · 已封禁" : "") + "</span>" +
      "</div></div>";
    var rows = [
      ["学号", d.studentNo || "—"], ["手机号", u.phoneMasked || "—"],
      ["校区", u.campus || "—"], ["注册日期", u.joined || "—"],
      ["信誉", u.reputation == null ? "未录入（新同学）" : u.reputation + " 分 · " + (u.level || "")],
      ["商品数", String(u.goodsCount || 0)],
      ["被举报次数", String(u.reportCount || 0)],
      ["进行中订单数", (u.activeOrders || 0) + " 笔（仅数量，管理员不查看订单内容）"]
    ].map(function (r) {
      return '<div class="adm-kv"><span>' + r[0] + "</span><b>" + esc(r[1]) + "</b></div>";
    }).join("");
    var repHtml = reports.length
      ? reports.map(function (r) {
          return '<div class="adm-rep-row"><b>' + esc(r.id) + " · " + esc(r.targetLabel) + " · " +
            esc(r.reasonLabel) + " · " + esc(r.statusLabel) + "</b>" +
            "<span>" + esc(r.detail) + "</span><span>" + esc(r.atText) + "</span></div>";
        }).join("")
      : '<div class="adm-empty sm"><b>暂无被举报记录</b></div>';
    var banBlock;
    if (u.banned) {
      banBlock = '<div class="adm-ban-info"><b>该用户已被封禁</b>' +
        "<span>封禁人：" + esc(u.bannedByName || "—") + " · " + esc(u.bannedAtText || "—") + "</span>" +
        "<span>理由：" + esc(u.banReason || "—") + "</span></div>" +
        '<button class="btn ghost sm" data-adm-unban="' + esc(u.id) + '">解禁</button>';
    } else {
      banBlock = '<div class="adm-ban-info"><b>账号正常</b><span>封禁前会校验进行中订单数</span></div>' +
        '<button class="btn sm fill danger" data-adm-ban="' + esc(u.id) + '">封禁</button>';
    }
    return head +
      '<div class="adm-card adm-user-kv">' + rows + "</div>" +
      '<h4 class="adm-sub2">最近被举报记录</h4><div class="adm-card">' + repHtml + "</div>" +
      '<div class="adm-ban-block">' + banBlock + "</div>";
  }

  function admBanModal(u) {
    if (!u) return;
    var mask = el('<div class="modal-mask" data-closable="1"></div>');
    mask.innerHTML = '<div class="modal"><h3>封禁用户「' + esc(u.nickname) + '」？</h3>' +
      '<div class="m-sub">封禁后该用户无法登录和交易，名下所有未售出商品<b>一并下架</b>；' +
      "<b>有进行中的订单时会被拒绝</b>。解禁后商品需其自行重新上架。</div>" +
      '<div class="field"><label>封禁理由（2—200 字）</label>' +
      '<textarea id="adm-ban-reason" maxlength="200" placeholder="写清违规事实与依据"></textarea>' +
      '<div class="emsg" id="adm-ban-reason-err"></div></div>' +
      '<div class="field"><label>输入用户昵称以确认：<b>' + esc(u.nickname) + "</b></label>" +
      '<input id="adm-ban-nick" autocomplete="off" placeholder="完整输入用户昵称"><div class="emsg"></div></div>' +
      '<div class="form-msg" id="adm-ban-err" role="status"></div>' +
      '<button class="btn fill danger" style="width:100%" id="adm-ban-ok" disabled>确认封禁</button>' +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);
    function sync() {
      var ok = (mask.querySelector("#adm-ban-nick").value || "").trim() === u.nickname;
      mask.querySelector("#adm-ban-ok").disabled = !ok;
    }
    mask.querySelector("#adm-ban-nick").addEventListener("input", sync);
    mask.querySelector("#adm-ban-ok").addEventListener("click", function () {
      var btn = this;
      var reason = (mask.querySelector("#adm-ban-reason").value || "").trim();
      var errBox = mask.querySelector("#adm-ban-err");
      if (reason.length < 2) { errBox.textContent = "请填写封禁理由（至少 2 个字）"; return; }
      errBox.textContent = "";
      btn.disabled = true; btn.textContent = "封禁中…";
      api.admin.banUser(u.id, { reason: reason, confirmNickname: u.nickname }).then(function (d) {
        mask.remove();
        toast("已封禁「" + u.nickname + "」，名下商品已下架");
        admState.userSel = u.id;
        admState.usersSel = u.id;
        admState.userDetail = d;
        loadAdmUsers(renderToken);
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = "确认封禁";
        errBox.textContent = e.message || "封禁失败，请重试";
      });
    });
  }

  function admUnbanModal(u) {
    if (!u) return;
    var mask = el('<div class="modal-mask" data-closable="1"></div>');
    mask.innerHTML = '<div class="modal"><h3>解除「' + esc(u.nickname) + '」的封禁？</h3>' +
      '<div class="m-sub">解禁后该用户可以重新登录；其名下商品<b>不会自动恢复上架</b>，需要用户自己操作。</div>' +
      '<div class="form-msg" id="adm-unban-err" role="status"></div>' +
      '<button class="btn fill" style="width:100%" id="adm-unban-ok">确认解禁</button>' +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);
    mask.querySelector("#adm-unban-ok").addEventListener("click", function () {
      var btn = this;
      btn.disabled = true; btn.textContent = "解禁中…";
      api.admin.unbanUser(u.id).then(function (d) {
        mask.remove();
        toast("已解除封禁，商品需用户自行重新上架");
        admState.usersSel = u.id;
        admState.userDetail = d;
        loadAdmUsers(renderToken);
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = "确认解禁";
        mask.querySelector("#adm-unban-err").textContent = e.message || "解禁失败，请重试";
      });
    });
  }

  /* ============================================================
   * P23 操作审计日志（2026-12-28 补前端页面）
   *   - 只读：管理员按操作人 / 路径检索 + 分页；
   *   - 记录来自 AuditInterceptor，所有写请求自动落库，不记请求体；
   *   - 普通用户 / 未登录：服务端 403 / 401，页面走 admError 统一画法。
   * ============================================================ */
  function viewAdminAudits() {
    if (!S.me) { nav("#/admin/audits"); return; }
    if (S.me.role !== "admin") { admDeniedShell({ status: 403, message: "管理端仅对内置管理员开放" }); return; }
    var token = ++renderToken;
    admShell(blockLoading("正在加载审计日志…"), "audits", "审计日志");
    loadAdminAudits(token);
  }

  function loadAdminAudits(token) {
    api.admin.audits({
      actor: admState.auditActor || null,
      path: admState.auditPath || null,
      page: admState.auditPage || 1,
      size: 20
    }).then(function (page) {
      if (token !== renderToken) return;
      admState.auditRows = (page && page.rows) || [];
      admState.auditTotal = (page && page.total) || 0;
      admState.auditPage = (page && page.page) || 1;
      admShell(admAuditsHtml(), "audits", "审计日志");
    }).catch(function (e) {
      if (token !== renderToken) return;
      if (e && e.status === 403) { admDeniedShell(e); return; }
      admShell(admError(e), "audits", "审计日志");
    });
  }

  function admAuditsHtml() {
    var rows = admState.auditRows || [];
    var size = 20;
    var total = admState.auditTotal || 0;
    var pages = Math.max(1, Math.ceil(total / size));
    var page = admState.auditPage || 1;
    var filtered = !!(admState.auditActor || admState.auditPath);

    var bar = '<div class="adm-toolbar">' +
      '<div class="adm-search adm-audit-search">' +
        '<input id="adm-audit-actor" placeholder="按操作人 ID / 昵称过滤" value="' + esc(admState.auditActor || "") + '">' +
        '<input id="adm-audit-path" placeholder="按路径过滤，如 /api/orders" value="' + esc(admState.auditPath || "") + '">' +
        '<button class="btn fill sm" data-adm-audit-search>查询</button>' +
      '</div>' +
      '<div class="adm-filters"><span class="chip on">共 ' + total + ' 条</span>' +
        (filtered ? '<button class="chip" data-adm-audit-clear>清空条件</button>' : "") +
      '</div></div>';

    var table;
    if (!rows.length) {
      table = filtered
        ? '<div class="adm-empty"><b>没有匹配的审计记录</b><span>换个关键词，或清空筛选条件再看看</span></div>'
        : '<div class="adm-empty"><b>暂无审计记录</b><span>所有写请求（发布、下单、支付、审核、封禁等）会自动记录在这里</span></div>';
    } else {
      table = '<div class="adm-audit-table">' +
        '<div class="adm-audit-row adm-audit-th"><span>时间</span><span>操作人</span><span>请求</span>' +
          '<span>状态</span><span>耗时</span><span>IP</span></div>' +
        rows.map(function (r) {
          var when = String(r.created_at || "").replace("T", " ").slice(0, 19);
          var who = r.actor_name ? (r.actor_name + "（" + r.actor_id + "）") : (r.actor_id || "—");
          var bad = Number(r.status) >= 400;
          return '<div class="adm-audit-row">' +
            '<span class="aa-time">' + esc(when) + '</span>' +
            '<span class="aa-who">' + esc(who) + '</span>' +
            '<span class="aa-req"><b>' + esc(r.method) + '</b> ' + esc(r.path) +
              (r.detail ? ' <em class="adm-flag">' + esc(r.detail) + '</em>' : '') + '</span>' +
            '<span class="aa-status' + (bad ? ' bad' : '') + '">' + esc(r.status) + '</span>' +
            '<span class="aa-cost">' + esc(r.cost_ms) + ' ms</span>' +
            '<span class="aa-ip">' + esc(r.ip || "—") + '</span>' +
          '</div>';
        }).join("") + '</div>';
    }

    var pager = '';
    if (total > size) {
      pager = '<div class="adm-pager">' +
        '<button class="btn ghost sm" data-adm-audit-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
        '<span>第 ' + page + ' / ' + pages + ' 页</span>' +
        '<button class="btn ghost sm" data-adm-audit-page="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + '>下一页</button>' +
        '</div>';
    }
    return bar + table + pager;
  }

  /* ============================================================
   * 修改密码（P18 账号安全）
   * ============================================================ */
  function showChangePassword() {
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    mask.innerHTML = '<div class="modal"><h3>修改密码</h3>' +
      '<div class="m-sub">先输入当前密码，再设置 6—20 位的新密码。修改后当前登录保持有效。</div>' +
      '<div class="field" data-f="old"><label for="pw-old">当前密码</label>' +
      '<input id="pw-old" type="password" autocomplete="current-password" placeholder="输入当前密码">' +
      '<div class="emsg"></div></div>' +
      '<div class="field" data-f="new"><label for="pw-new">新密码</label>' +
      '<input id="pw-new" type="password" autocomplete="new-password" placeholder="6—20 位">' +
      '<div class="emsg"></div></div>' +
      '<div class="field" data-f="again"><label for="pw-again">确认新密码</label>' +
      '<input id="pw-again" type="password" autocomplete="new-password" placeholder="再输入一次新密码">' +
      '<div class="emsg"></div></div>' +
      '<div class="form-msg" role="status" aria-live="polite"></div>' +
      '<button class="btn fill" style="width:100%" data-pw-submit>确认修改</button>' +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-pw-submit]");
      if (!btn) return;
      var oldV = mask.querySelector("#pw-old").value || "";
      var newV = mask.querySelector("#pw-new").value || "";
      var againV = mask.querySelector("#pw-again").value || "";
      var msg = mask.querySelector(".form-msg");
      function err(field, text) {
        var f = mask.querySelector('[data-f="' + field + '"]');
        f.classList.add("err");
        f.querySelector(".emsg").textContent = text;
      }
      mask.querySelectorAll(".field").forEach(function (f) {
        f.classList.remove("err");
        var e = f.querySelector(".emsg"); if (e) e.textContent = "";
      });
      msg.textContent = "";
      if (!oldV) { err("old", "请填写当前密码"); return; }
      if (newV.length < 6 || newV.length > 20) { err("new", "新密码 6—20 位"); return; }
      if (newV !== againV) { err("again", "两次输入的新密码不一致"); return; }
      if (newV === oldV) { err("new", "新密码不能和当前密码一样"); return; }
      btn.disabled = true;
      btn.textContent = "提交中…";
      api.auth.changePassword(oldV, newV).then(function () {
        mask.remove();
        toast("密码已修改，下次登录请使用新密码");
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "确认修改";
        if (e.status === 400 && /当前密码/.test(e.message || "")) { err("old", e.message); return; }
        msg.textContent = e.message || "修改失败，请稍后重试";
        if (e.isAuth) fail(e, "修改失败");
      });
    });
  }

  /* ============================================================
   * 求购关闭 / 编辑（自己的进行中求购）
   * ============================================================ */
  function showWantMatches(id) {
    var dialog = el('<dialog class="match-dialog" aria-labelledby="match-title"></dialog>');
    dialog.innerHTML = '<header><h2 id="match-title">同校区找物</h2>' +
      '<button type="button" aria-label="关闭" data-match-close>×</button></header>' +
      '<div class="match-content" aria-live="polite">正在核对在售商品…</div>';
    var content = dialog.querySelector(".match-content");
    document.body.appendChild(dialog);
    dialog.addEventListener("close", function () { dialog.remove(); });
    dialog.showModal();

    function draw(data) {
      if (!dialog.open) return;
      var w = ui.wantCache.find(function (row) { return row.id === id; });
      if (w && w.alertEnabled !== data.enabled) {
        w.alertEnabled = data.enabled;
        renderWants();
      }
      var criteria = [data.campus, data.topic].concat(data.specs, [data.rangeText]);
      var results = data.items.map(function (item) {
        return '<button class="match-item" data-match-id="' + esc(item.id) + '">' +
          '<span>' + esc(item.title) + '</span><b>' + money2(item.price) + ' ↗</b></button>';
      }).join("");
      var noTopic = '<p>还没认准品名。建议只写一种物品，比如“同济高数第七版上册”。</p>' +
        '<button class="btn ghost" data-match-edit>修改求购</button>';
      var canEnable = data.topic && data.systemNotices;
      var subscription = !data.systemNotices
        ? '<p>系统通知已关闭，到货提醒已暂停。</p><button class="btn ghost sm" data-match-settings>去设置</button>' : "";
      var toggle = canEnable || data.enabled
        ? '<button class="btn ' + (data.enabled ? 'ghost' : 'fill') + '" data-alert-toggle="' + !data.enabled +
          '" data-revision="' + data.revision + '">' + (data.enabled ? '关闭到货提醒' : '开启到货提醒') + '</button>' : "";
      content.innerHTML = '<h3>' + esc(data.title) + '</h3>' + (!data.topic ? noTopic :
        '<div class="match-criteria">' + criteria.map(function (value) { return '<b>' + esc(value) + '</b>'; }).join("") +
        '</div><p>只核对以上条件，已排除本人发布。成色和其他要求请与卖家确认。</p>' +
        '<strong>符合条件的在售商品 · ' + data.total + ' 件</strong>' +
        (results || '<p>暂时没有符合条件的商品。</p>') +
        (data.total > data.items.length ? '<p>按价格从低到高显示前 8 件。</p>' : '') +
        '<section class="match-watch"><strong>' + (data.enabled && canEnable ? '已开启站内提醒' : '到货提醒') + '</strong>' +
        '<p>只用这条公开求购查找新到商品，结果发到「消息 → 系统通知」。每件仅提醒一次，不会自动联系卖家。编辑或关闭求购后停止。</p>' +
        subscription + '</section>') + toggle + '<p class="match-error" role="alert"></p>';
    }
    function load() {
      api.previewWant(id).then(draw).catch(function (e) {
        content.innerHTML = '<p>' + esc(e.message) + '</p><button class="btn ghost sm" data-match-retry>重新查询</button>';
      });
    }
    dialog.addEventListener("click", function (event) {
      var b = event.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-match-close")) dialog.close();
      if (b.hasAttribute("data-match-retry")) load();
      if (b.dataset.matchId) { dialog.close(); nav("#/goods/" + b.dataset.matchId); }
      if (b.hasAttribute("data-match-settings")) { dialog.close(); nav("#/settings"); }
      if (b.hasAttribute("data-match-edit")) { dialog.close(); showWantEdit(id); }
      if (b.hasAttribute("data-alert-toggle")) {
        b.disabled = true;
        api.wantAlert(id, b.dataset.alertToggle === "true", Number(b.dataset.revision)).then(function (data) {
          if (!dialog.open) {
            if (location.hash === "#/wants") viewWants();
            return;
          }
          draw(data);
          var next = dialog.querySelector("[data-alert-toggle]");
          if (next) next.focus();
        }).catch(function (e) {
          if (!dialog.open) return;
          b.disabled = false;
          content.querySelector(".match-error").innerHTML = esc(e.message) +
            ' <button data-match-retry>重新查询</button>';
        });
      }
    });
    load();
  }

  function showWantEdit(id) {
    var w = (ui.wantCache || []).filter(function (x) { return x.id === id; })[0];
    if (!w) { toast("这条求购已不存在，请刷新"); return; }
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    mask.innerHTML = '<div class="modal"><h3>编辑求购</h3>' +
      '<div class="m-sub">保存后，旧报价和到货提醒会失效。可以按新条件重新开启提醒。</div>' +
      '<div class="field" data-f="wt"><label for="we-title">求购标题</label>' +
      '<input id="we-title" maxlength="40" value="' + esc(w.title || "") + '">' +
      '<div class="emsg"></div></div>' +
      '<div class="field"><label for="we-desc">补充说明</label><textarea id="we-desc" maxlength="200">' +
      esc(w.description || "") + '</textarea></div>' +
      '<div class="field" data-f="wp"><label>期望价位（可只填一边）</label>' +
      '<div class="pub-range">' +
      '<input id="we-min" type="number" min="0" step="0.01" value="' + (w.rangeMin == null ? "" : esc(w.rangeMin)) + '" placeholder="最低">' +
      '<span class="dash">—</span>' +
      '<input id="we-max" type="number" min="0" step="0.01" value="' + (w.rangeMax == null ? "" : esc(w.rangeMax)) + '" placeholder="最高">' +
      '</div><div class="emsg"></div></div>' +
      '<div class="form-msg" role="status" aria-live="polite"></div>' +
      '<button class="btn fill" style="width:100%" data-we-submit>保存修改</button>' +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-we-submit]");
      if (!btn) return;
      var title = (mask.querySelector("#we-title").value || "").trim();
      var minV = mask.querySelector("#we-min").value;
      var maxV = mask.querySelector("#we-max").value;
      var lo = minV === "" ? null : Number(minV);
      var hi = maxV === "" ? null : Number(maxV);
      var msg = mask.querySelector(".form-msg");
      mask.querySelectorAll(".field").forEach(function (f) {
        f.classList.remove("err");
        var e = f.querySelector(".emsg"); if (e) e.textContent = "";
      });
      msg.textContent = "";
      function err(field, text) {
        var f = mask.querySelector('[data-f="' + field + '"]');
        f.classList.add("err");
        f.querySelector(".emsg").textContent = text;
      }
      if (title.length < 4 || title.length > 40) { err("wt", "标题 4—40 个字"); return; }
      if (lo !== null && hi !== null && lo > hi) { err("wp", "最低价不能高于最高价"); return; }
      if ([minV, maxV].some(function (v) { return v && !/^\d{1,8}(?:\.\d{1,2})?$/.test(v); })) {
        err("wp", "期望价限 0 到 99999999.99 元，最多两位小数"); return;
      }
      btn.disabled = true;
      btn.textContent = "保存中…";
      api.updateWant(id, { title: title, description: mask.querySelector("#we-desc").value.trim(), rangeMin: lo, rangeMax: hi }).then(function () {
        mask.remove();
        toast("求购已更新");
        if (location.hash === "#/wants") viewWants();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "保存修改";
        msg.textContent = e.message || "保存失败，请稍后重试";
      });
    });
  }

  function closeWantConfirm(id) {
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    mask.innerHTML = '<div class="modal"><h3>关闭这条求购？</h3>' +
      '<div class="m-sub">关闭后它不再出现在「进行中」里，也不能再被编辑；历史记录仍可查看。</div>' +
      '<div class="form-msg" role="status" aria-live="polite"></div>' +
      '<button class="btn fill" style="width:100%" data-wc-ok>确认关闭</button>' +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">再想想</button></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-wc-ok]");
      if (!btn) return;
      btn.disabled = true;
      btn.textContent = "关闭中…";
      api.closeWant(id).then(function () {
        mask.remove();
        S.cateCounts = S.v1stats = null;
        toast("求购已关闭");
        if (location.hash !== "#/wants") return;
        ui.wantFilter = "mine";
        ui.wantGroup = "";
        viewWants();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "确认关闭";
        mask.querySelector(".form-msg").textContent = e.message || "关闭失败，请稍后重试";
      });
    });
  }

  /* ============================================================
   * 浏览历史（2026-12-28 补）：只存当前浏览器 localStorage，最多 30 条
   *   只记录看过的在售/他人商品；自己发布的商品不进历史。
   * ============================================================ */
  function historyKey() { return "tcj_history_v2:" + (S.me ? S.me.id : "guest"); }

  function readHistory() {
    try {
      var list = JSON.parse(localStorage.getItem(historyKey()) || "[]");
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  function pushHistory(g) {
    if (!g || !g.id) return;
    var list = readHistory().filter(function (x) { return x.id !== g.id; });
    list.unshift({
      id: g.id, title: g.title, priceText: g.priceText, cover: g.cover,
      images: (g.images || []).slice(0, 1), catName: g.catName || "",
      status: g.status, at: Date.now()
    });
    list = list.slice(0, 30);
    try { localStorage.setItem(historyKey(), JSON.stringify(list)); } catch (e) {}
  }

  function clearHistory() {
    try { localStorage.removeItem(historyKey()); } catch (e) {}
  }

  function viewHistory() {
    if (!S.me) { nav("#/history"); return; }
    var list = readHistory();
    var opts = {
      title: "浏览历史", noTab: true, search: false,
      crumb: '<button class="cb-back" data-nav="#/me" aria-label="返回个人中心">' +
        ICONS.back + ' 返回</button>' +
        '<a class="cb-link" data-nav="#/me">个人中心</a>' +
        '<span class="cb-sep">/</span><span class="cb-cur">浏览历史</span>'
    };
    if (!list.length) {
      shell(blockEmpty("🕘", "还没有浏览记录", "看过的商品会留在这里，方便回头再找",
        '<button class="btn fill sm" data-nav="#/home">去逛逛</button>'), opts);
      return;
    }
    var bar = '<div class="ms-bar"><span class="ms-count">共 <b>' + list.length + '</b> 条浏览记录</span>' +
      '<span class="ms-hint">只保存在当前浏览器</span>' +
      '<button class="btn ghost sm" data-act="clear-history">清空历史</button></div>';
    var grid = '<div class="fav-grid">' + list.map(function (g) {
      var off = g.status && g.status !== "onSale";
      return '<button class="fav-card' + (off ? " off" : "") + '" data-nav="#/goods/' + esc(g.id) + '">' +
        '<span class="fc-art">' + imgbox(g.cover, "", g.images || []) + '</span>' +
        '<span class="fc-b"><b class="fc-t">' + esc(g.title) + '</b>' +
          '<i class="fc-m">' + esc(g.catName || "商品") + (off ? " · 已失效" : "") + '</i>' +
          '<span class="fc-p price">' + money(g.priceText) + '</span>' +
        '</span></button>';
    }).join("") + '</div>';
    shell(bar + grid, opts);
  }

  var unmountMarket;
  function viewMarket() {
    shell('<main id="market">' + blockLoading("正在读取成交数据…") + '</main>',
      { title: "校园行情", search: false, navTabs: true, crumb: false });
    unmountMarket = window.MarketPage.mount(document.getElementById("market"), {
      esc: esc, money: money2, error: blockError,
      browse: function (cat) {
        ui.homeCat = cat;
        ui.homeTag = ui.homeQ = "";
        ui.homeNeed = null;
        ui.homeAvailable = true;
        ui.homeSort = "latest";
        ui.scrollFeed = true;
        nav("#/home");
      }
    });
  }

  function route() {
    if (unmountMarket) { unmountMarket(); unmountMarket = null; }
    document.querySelectorAll(".match-dialog, .marker-dialog").forEach(function (dialog) { dialog.close(); });
    stopChatPoll();   // 离开聊天页就停轮询；进入会话时 renderChat 会重新启动
    var h = location.hash || "#/home";
    if (h === "#/credit") {          // 旧地址归并到信誉明细（四个页签已拆成独立路由）
      h = "#/me/credit";
      if (history.replaceState) history.replaceState(null, "", h);
      else location.hash = h;
    }
    var changed = ui.lastRoute !== h;
    if (changed) {
      // 弹层挂在 body 上，不会随主视图一同销毁。返回、前进和地址栏跳转均需清理。
      document.querySelectorAll("body > .modal-mask").forEach(function (mask) { mask.remove(); });
      ui.pubUploading = ui.pubPick = ui.addPhotoFor = null;
      if (ui.lastRoute && /^#\/edit\//.test(ui.lastRoute)) ui.pubDraft = ui.otherDraft = null;
    }
    if (changed) renderToken++;  // 登录、发布等同步页面也要丢弃上一页尚未返回的请求。
    ui.lastRoute = h;
    if (h !== "#/wants") { ui.needText = ""; ui.needResult = null; }
    if (h !== "#/publish" && !(h === "#/login" && S.pending === "#/publish")) {
      ui.pendingWant = null;
      ui.pubMode = "sell";
      if (S.pending === "#/publish") S.pending = null;
    }
    if (h.indexOf("#/edit/") !== 0) ui.editId = ui.editData = null;
    /* 离开后释放内存副本。下次新发布时按当前账号和模式读取本机草稿。 */
    if (h !== "#/publish" && h.indexOf("#/edit/") !== 0) ui.pubDraft = ui.otherDraft = null;
    if (h === "#/login") loginPage();
    else if (h.indexOf("#/goods/") === 0) viewDetail(h.slice(8));
    else if (h.indexOf("#/seller/") === 0) viewSeller(h.slice(9));
    else if (h.indexOf("#/order/") === 0) viewOrder(h.slice(8));
    else if (h.indexOf("#/me/") === 0) {
      var meSub = h.slice(5);                      // "#/me/" 是 5 个字符：publish / orders / favs / credit
      if (ME_PAGES[meSub]) viewMeSub(meSub);
      else { history.replaceState(null, "", "#/me"); route(); }   // 拼错的子路径回总览
    }
    else if (h === "#/admin") viewAdminTodos();
    else if (h.indexOf("#/admin/reports/") === 0) viewAdminReport(h.slice(16));
    else if (h === "#/admin/users") viewAdminUsers();
    else if (h === "#/admin/audits") viewAdminAudits();
    else if (h === "#/history") viewHistory();
    else if (h === "#/publish") viewPublish();
    else if (h.indexOf("#/edit/") === 0) { ui.editId = h.slice(7); ui.editData = null; viewPublish(); }
    else if (h === "#/messages") viewMessages();
    else if (h === "#/notices") viewNotices();
    else if (h.indexOf("#/chat/") === 0) viewChat(h.slice(7));
    else if (h === "#/chat") viewChat();
    else if (h === "#/me") viewMe();
    else if (h === "#/settings") viewSettings();
    else if (h === "#/wants") viewWants();
    else if (h === "#/market") viewMarket();
    else if (h === "#/cate") viewCate();
    else viewHome();
    if (changed) window.scrollTo(0, 0);   // 同页重渲染（筛选/复用当前页）不跳回顶部
  }

  /* ============================================================
   * 十五、事件委托
   * ============================================================ */
  document.addEventListener("click", function (e) {
    /* 「回首页」类入口（logo / 面包屑首页 / 底部首页 / 页签首页）：顺手清掉筛选，
       否则回到的是上次筛过的首页，看起来像“没回去” */
    if (e.target.closest("[data-home-reset]")) {
      ui.homeCat = "all";
      ui.homeTag = "";
      ui.homeQ = "";
      ui.homeAvailable = false;
      ui.homeNeed = null;
      ui.homeSort = "latest";
      ui.lastCompact = false;
      ui.homeKey = "";
    }

    /* 点搜索框以外的地方就结束「保持输入焦点」状态，避免下一次重排把焦点抢回搜索框 */
    if (!e.target.closest("#home-q, #filter-q, [data-act='home-search']")) ui.homeFocus = false;

    /* 协议弹层：点遮罩空白处也能关（跟正常网站一致） */
    if (e.target.id === "agr-mask") { e.target.remove(); return; }
    if (e.target.classList && e.target.classList.contains("modal-mask") && e.target.hasAttribute("data-closable")) {
      e.target.remove();
      return;
    }

    /* 账号菜单：点面板外任何地方都收起；点头像本身交给下面的 act 处理开关 */
    var pop = document.getElementById("user-pop");
    if (pop && !pop.hidden && !e.target.closest("#user-pop") && !e.target.closest('[data-act="user-menu"]')) {
      pop.hidden = true;
    }

    /* 嵌在可点击卡片里的按钮要先于卡片导航处理，否则点按钮会跳页 */
    var editEl = e.target.closest("[data-edit-goods]");
    if (editEl) { openEditGoods(editEl.getAttribute("data-edit-goods")); return; }
    var gstEl = e.target.closest("[data-gstatus]");
    if (gstEl) {
      changeGoodsInline(gstEl.getAttribute("data-gstatus"), gstEl.getAttribute("data-to"));
      return;
    }
    var delEl = e.target.closest("[data-del-goods]");
    if (delEl) { confirmDeleteGoods(delEl.getAttribute("data-del-goods")); return; }

    var repEl = e.target.closest("[data-report]");
    if (repEl) {
      showReportDialog(repEl.getAttribute("data-report"), repEl.getAttribute("data-rid"));
      return;
    }

    var addEl = e.target.closest("[data-addimg]");
    if (addEl) { addPhoto(addEl.getAttribute("data-addimg")); return; }

    /* 子页面「‹ 返回」：回父页面（历史不可靠，直达/刷新后会跳出站点） */
    if (e.target.closest("[data-act='go-back']")) { nav(parentOf()); return; }

    /* 页面里所有跳转都走 nav()。但卡片里若嵌着更近的「动作」元素（收藏/想要/操作按钮），
       动作优先——否则点收藏心形会变成进详情页 */
    var navEl = e.target.closest("[data-nav]");
    var actInCard = e.target.closest("[data-act],[data-fav],[data-want-chat],[data-chat-goods]," +
      "[data-order-act],[data-home-tag],[data-mygoods-filter],[data-cat],[data-edit-goods],[data-del-goods]," +
      "[data-gstatus],[data-report],[data-addimg]");
    if (navEl && !(actInCard && navEl.contains(actInCard)) && !e.target.closest(".quick")) {
      nav(navEl.getAttribute("data-nav"));
      return;
    }
    // 卡片右下 hover 快捷条上的按钮自带动作，别让它们把人带进详情页

    var favEl = e.target.closest("[data-fav]");
    if (favEl) { toggleFav(favEl.getAttribute("data-fav")); return; }

    var markEl = e.target.closest("[data-mark-photo]");
    if (markEl) {
      var slotIndex = Number(markEl.dataset.markPhoto);
      var imageUrl = ui.pubImages[slotIndex];
      photoMarkers.open({
        url: imageUrl, points: ui.pubMarkers.filter(function (p) { return p.imageUrl === imageUrl; }),
        save: function (points) {
          if (ui.pubImages[slotIndex] !== imageUrl) return;
          ui.pubMarkers = ui.pubMarkers.filter(function (p) { return p.imageUrl !== imageUrl; }).concat(points);
          savePubDraft();
          paintPubSlot(slotIndex);
          toast("已更新标注，提交商品后生效");
        }
      });
      return;
    }

    var pickEl = e.target.closest("[data-pub-pick]");
    if (pickEl) { pickPubImage(Number(pickEl.getAttribute("data-pub-pick"))); return; }

    var delEl = e.target.closest("[data-pub-del]");
    if (delEl) {
      var di = Number(delEl.getAttribute("data-pub-del"));
      ui.pubMarkers = ui.pubMarkers.filter(function (p) { return p.imageUrl !== ui.pubImages[di]; });
      ui.pubImages[di] = null;
      savePubDraft();
      paintPubSlot(di);
      return;
    }

    var cgEl = e.target.closest("[data-chat-goods]");
    if (cgEl) { openChat(cgEl.getAttribute("data-chat-goods")); return; }

    var wcEl = e.target.closest("[data-want-chat]");
    if (wcEl) { openWantChat(wcEl.getAttribute("data-want-chat")); return; }
    var matchEl = e.target.closest("[data-want-match]");
    if (matchEl) { showWantMatches(matchEl.getAttribute("data-want-match")); return; }
    var weEl = e.target.closest("[data-want-edit]");
    if (weEl) { showWantEdit(weEl.getAttribute("data-want-edit")); return; }
    var wclEl = e.target.closest("[data-want-close]");
    if (wclEl) { closeWantConfirm(wclEl.getAttribute("data-want-close")); return; }

    var sortEl = e.target.closest("[data-sort]");
    if (sortEl) {
      ui.homeSort = sortEl.getAttribute("data-sort");
      ui.homeFocus = false;
      ui.scrollFeed = true;
      viewHome();
      return;
    }

    /* 设置页：通知开关 / 手机号可见范围只改本机偏好，立即生效并重画 */
    var prefEl = e.target.closest("[data-pref]");
    if (prefEl) {
      var pk = prefEl.getAttribute("data-pref");
      var map = { message: "notifyMessage", order: "notifyOrder", system: "notifySystem" };
      var s0 = settingsView && settingsView.settings;
      if (map[pk] && s0) {
        var payload = {};
        payload[map[pk]] = !s0[map[pk]];
        saveSettings(payload, "通知偏好已保存");
      }
      return;
    }
    var visEl = e.target.closest("[data-vis]");
    if (visEl) {
      var vis = visEl.getAttribute("data-vis");
      saveSettings({ phoneVisibility: vis }, "手机号可见范围已保存");
      return;
    }

    /* 首页热门关键词（hero 里的「热门关键词」） */
    var hqEl = e.target.closest("[data-home-q]");
    if (hqEl) {
      ui.homeQ = hqEl.getAttribute("data-home-q");
      ui.homeFocus = false;
      ui.scrollFeed = true;
      if (location.hash === "#/home") viewHome(); else nav("#/home");
      return;
    }

    /* 首页标签筛选：后端 tag 参数；分类切换时清掉不属于该分类的标签 */
    var htEl = e.target.closest("[data-home-tag]");
    if (htEl) {
      var tagCat = htEl.getAttribute("data-tag-cat");
      if (tagCat) ui.homeCat = tagCat;   // 品类卡里的标签点下去，分类与标签一起生效
      ui.homeTag = htEl.getAttribute("data-home-tag");
      ui.homeFocus = false;
      ui.scrollFeed = true;
      if (location.hash === "#/home") viewHome(); else nav("#/home");
      return;
    }

    var modeEl = e.target.closest("[data-login-mode]");
    if (modeEl) { ui.loginMode = modeEl.getAttribute("data-login-mode"); loginPage(); return; }

    if (e.target.closest("[data-slot]")) {
      // 骨架一致：加号槽还在，只是把「真机调相册」这件事说清楚
      toast("本版未接图片上传：发布后走「待补图」，72 小时内补实物图");
      return;
    }

    /* 求购页：筛选与排序都在前端做（数据量小），只重画内容区 */
    var wfEl = e.target.closest("[data-want-filter]");
    if (wfEl) {
      ui.wantFilter = wfEl.getAttribute("data-want-filter");
      ui.wantGroup = "";
      renderWants();
      return;
    }
    var wsEl = e.target.closest("[data-want-sort]");
    if (wsEl) {
      ui.wantSort = wsEl.getAttribute("data-want-sort");
      renderWants();
      return;
    }

    /* 订单筛选：买/卖角色走后端，状态走前端过滤；只重画列表区 */
    var orEl = e.target.closest("[data-order-role]");
    if (orEl) {
      ui.orderRole = orEl.getAttribute("data-order-role");
      ui.orderStatus = "all";
      loadMyOrders(renderToken);
      return;
    }
    var osEl = e.target.closest("[data-order-status]");
    if (osEl) {
      ui.orderStatus = osEl.getAttribute("data-order-status");
      loadMyOrders(renderToken);
      return;
    }

    var catEl = e.target.closest("[data-cat]");
    if (catEl) {
      var nextCat = catEl.getAttribute("data-cat");
      if (nextCat !== ui.homeCat) ui.homeTag = "";   // 换分类后旧标签多半不适用，直接清掉
      ui.homeCat = nextCat;
      ui.homeFocus = false;
      ui.scrollFeed = true;
      if (location.hash === "#/home") viewHome(); else nav("#/home");
      return;
    }

    if (e.target.closest("[data-act='clear-q']")) { ui.homeQ = ""; ui.homeFocus = false; viewHome(); return; }
    if (e.target.closest("[data-act='clear-filters']")) {
      ui.homeAvailable = false; ui.homeNeed = null;
      ui.homeCat = "all"; ui.homeTag = ""; ui.homeQ = ""; ui.homeSort = "latest"; ui.homeFocus = false;
      viewHome();
      return;
    }

    var tagEl = e.target.closest("[data-tag]");
    if (tagEl) { ui.pubTag = tagEl.getAttribute("data-tag"); savePubDraft(); viewPublish(); return; }

    var mdEl = e.target.closest("[data-mode]");
    if (mdEl) {
      var nextMode = mdEl.getAttribute("data-mode");
      if (ui.pubUploading != null) { toast("请等图片上传完成"); return; }
      if (nextMode !== ui.pubMode) {
        var previous = ui.pubDraft;
        ui.pubDraft = ui.otherDraft;
        ui.otherDraft = previous;
        ui.pubMode = nextMode;
        viewPublish();
      }
      return;
    }

    /* 我的发布：状态筛选（前端过滤，不重新请求） */
    var mgEl = e.target.closest("[data-mygoods-filter]");
    if (mgEl) {
      ui.myGoodsFilter = mgEl.getAttribute("data-mygoods-filter");
      loadMyGoods(renderToken);
      return;
    }

    var emEl = e.target.closest("[data-emoji]");
    if (emEl) {
      var ci = document.getElementById("chat-in");
      if (ci) { ci.value = (ci.value || "") + emEl.getAttribute("data-emoji"); ci.focus(); }
      return;
    }

    var ordEl = e.target.closest("[data-order-act]");
    if (ordEl) { orderAction(ordEl.getAttribute("data-order-act"), ordEl.getAttribute("data-what")); return; }

    var accept = e.target.closest("[data-accept-offer]");
    if (accept) {
      accept.disabled = true;
      api.conversations.accept(ui.chatId, accept.dataset.acceptOffer).then(function () {
        toast("已同意，等待买家下单");
        syncChatMessages();
      }).catch(function (err) { accept.disabled = false; fail(err, "无法接受出价"); syncChatMessages(); });
      return;
    }
    var bgOrder = e.target.closest("[data-bargain-order]");
    if (bgOrder) {
      var offer = chatCache.page.messages.find(function (message) {
        return String(message.id) === bgOrder.dataset.bargainOrder;
      });
      if (offer && offer.offer && offer.offer.usable) buyGoods(offer.offer.goodsId, offer);
      else toast("报价已失效，请刷新会话");
      return;
    }

    /* ---- 管理端交互（P20—P22） ---- */
    var arEl = e.target.closest("[data-adm-review]");
    if (arEl) { admReviewClick(arEl); return; }
    var ausEl = e.target.closest("[data-adm-user]");
    if (ausEl) {
      admState.usersSel = ausEl.getAttribute("data-adm-user");
      markAdmUserRow(admState.usersSel);
      loadAdmUserDetail(admState.usersSel);
      return;
    }
    if (e.target.closest("[data-adm-search]")) {
      admState.userQ = (document.getElementById("adm-q").value || "").trim();
      viewAdminUsers();
      return;
    }
    if (e.target.closest("[data-adm-clear]")) {
      admState.userQ = ""; admState.userFilter = "all";
      viewAdminUsers();
      return;
    }
    var affEl = e.target.closest("[data-adm-filter]");
    if (affEl) {
      admState.userFilter = affEl.getAttribute("data-adm-filter");
      viewAdminUsers();
      return;
    }
    var abnEl = e.target.closest("[data-adm-ban]");
    if (abnEl) { admBanModal(admState.userDetail && admState.userDetail.user); return; }
    var aubEl = e.target.closest("[data-adm-unban]");
    if (aubEl) { admUnbanModal(admState.userDetail && admState.userDetail.user); return; }
    if (e.target.closest("[data-adm-audit-search]")) {
      admState.auditActor = (document.getElementById("adm-audit-actor").value || "").trim();
      admState.auditPath = (document.getElementById("adm-audit-path").value || "").trim();
      admState.auditPage = 1;
      viewAdminAudits();
      return;
    }
    if (e.target.closest("[data-adm-audit-clear]")) {
      admState.auditActor = ""; admState.auditPath = ""; admState.auditPage = 1;
      viewAdminAudits();
      return;
    }
    var apEl = e.target.closest("[data-adm-audit-page]");
    if (apEl) {
      var np = parseInt(apEl.getAttribute("data-adm-audit-page"), 10);
      if (np && np !== admState.auditPage) { admState.auditPage = np; viewAdminAudits(); }
      return;
    }

    var actEl = e.target.closest("[data-act]");
    if (actEl) { act(actEl.getAttribute("data-act"), actEl); return; }

    if (e.target.closest("[data-chat-send]")) { doSend(); return; }
  });

  function isHomeQ(id) { return id === "home-q" || id === "filter-q"; }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      var p = document.getElementById("user-pop");
      if (p) p.hidden = true;
      var mm = document.querySelector(".modal-mask[data-closable]");
      if (mm) mm.remove();
    }
    if (e.key === "Enter" && e.target && e.target.id === "chat-in" && !e.isComposing) {
      var btn = document.querySelector("[data-chat-send]");
      if (btn) btn.click();
    }
    if (e.key === "Enter" && e.target && e.target.id === "need-text" && !e.isComposing) {
      e.preventDefault();
      showNeedSuggestion();
    }
    if (e.key === "Enter" && e.target && isHomeQ(e.target.id) && !e.isComposing) {
      var el = e.target;
      ui.homeQ = (el.value || "").trim();
      ui.homeFocus = true;
      ui.homeCaret = [el.selectionStart, el.selectionEnd];
      ui.scrollFeed = true;      // 搜索是明确动作：把结果滚进视野
      viewHome();
    }
  });

  /* 搜索框输入时防抖触发（停 400ms 才请求，别一个字母一发）
     桌面用 vnav 的 #home-q，移动端用筛选带里的 #filter-q，两个入口共用一份状态。
     中文输入法组词期间不搜索：否则重排会把候选框和未上屏的拼音打断。 */
  var qTimer = null;
  var composing = false;

  function scheduleHomeSearch(id, v, caret) {
    clearTimeout(qTimer);
    qTimer = setTimeout(function () {
      var box = document.getElementById(id);
      if (!box || box.value !== v) return;      // 输入已经变了，丢弃这次
      var next = (v || "").trim();
      if (next === ui.homeQ) return;
      ui.homeQ = next;
      ui.homeFocus = true;
      ui.homeCaret = caret || null;
      viewHome();
    }, 400);
  }

  document.addEventListener("compositionstart", function (e) {
    if (e.target && isHomeQ(e.target.id)) composing = true;
  });
  document.addEventListener("compositionend", function (e) {
    if (!e.target || !isHomeQ(e.target.id)) return;
    composing = false;
    var el = e.target;
    scheduleHomeSearch(el.id, el.value, [el.selectionStart, el.selectionEnd]);
  });

  document.addEventListener("input", function (e) {
    if (e.target && e.target.id === "need-text") {
      ui.needText = e.target.value;
      ui.needResult = null;
      document.getElementById("need-output").textContent = "";
      return;
    }
    if (!e.target || !isHomeQ(e.target.id)) return;
    if (composing || e.isComposing) return;
    scheduleHomeSearch(e.target.id, e.target.value,
      [e.target.selectionStart, e.target.selectionEnd]);
  });

  /* 发布页输入 → 草稿 ＋ 右侧预览。没这一步，换个标签重绘就把填好的字冲掉了 */
  document.addEventListener("input", function (e) {
    var t = e.target;
    if (!t || !ui.pubDraft) return;
    var d = ui.pubDraft;
    if (t.id === "f-title") {
      d.title = t.value;
      var sellerNeeds = document.getElementById("seller-needs-output");
      if (sellerNeeds) sellerNeeds.textContent = "";
    }
    else if (t.id === "f-price") d.price = t.value;
    else if (t.id === "f-desc") d.desc = t.value;
    else if (t.id === "f-pmin") d.pmin = t.value;
    else if (t.id === "f-pmax") d.pmax = t.value;
    else if (t.getAttribute && t.getAttribute("data-k")) d.fields[t.getAttribute("data-k")] = t.value;
    else return;
    paintPreview();
    savePubDraft();
  });

  /* 图片选择：发布页槽位 与 个人中心补图 共用一个隐藏 input */
  document.addEventListener("change", function (e) {
    /* 勾上协议复选框就撤掉红字提示 */
    if (e.target && e.target.id === "lg-agree") {
      var m = document.getElementById("lg-agree-err");
      if (m) m.style.display = "none";
      return;
    }
    /* 换分类：专属字段要跟着变，整页重绘一次；已填的内容在 ui.pubDraft 里，会回填 */
    if (e.target && e.target.id === "f-cat") {
      ui.pubCat = e.target.value;
      viewPublish();
      savePubDraft();
      return;
    }
    if (!e.target || e.target.id !== "pub-file") return;
    var f = e.target.files && e.target.files[0];
    if (!f) return;

    if (!S.me || ui.pubUploading != null) { toast("请等待当前图片上传完成"); return; }
    var uploader = S.me.id, album = ui.pubImages, sourceRoute = location.hash;
    function canApply() {
      return S.me && S.me.id === uploader && album === ui.pubImages && sourceRoute === location.hash;
    }
    var adding = !!ui.addPhotoFor;      // 「补图」模式：补到指定商品
    var goodsId = ui.addPhotoFor;       // 先抓下来，别在异步回调里再读
    /* 没点过具体槽位（比如直接往 input 里塞文件）就落到第一个空槽，别把图丢进 undefined */
    var idx = adding ? -1
      : (ui.pubPick == null
        ? (function () {
            for (var i = 0; i < ui.pubImages.length; i++) if (!ui.pubImages[i]) return i;
            return 0;
          })()
        : ui.pubPick);
    ui.pubPick = null;

    if (!adding && idx >= 0) { ui.pubUploading = idx; paintPubSlot(idx); }

    api.uploads(f).then(function (r) {
      if (!canApply()) return;
      if (adding) {
        return api.goods.addImages(goodsId, [r.url]).then(function (d) {
          if (!canApply()) return;
          toast(d.card.status === "needPhoto" ? "图已提交，商品仍在待补图" : "补图完成，商品已回「在售」");
          ui.addPhotoFor = null;
          route();
        });
      }
      ui.pubImages[idx] = r.url;
      savePubDraft();
      ui.pubUploading = null;
      paintPubSlot(idx);
      toast("图片已就绪（" + Math.max(1, Math.round(r.size / 1024)) + " KB）");
      return null;
    }).catch(function (e2) {
      if (!canApply()) return;
      ui.pubUploading = null;
      if (!adding && idx >= 0) paintPubSlot(idx);
      ui.addPhotoFor = null;
      fail(e2, adding ? "补图失败" : "上传失败");
    });
  });

  function act(a, node) {
    var id = node ? node.getAttribute("data-id") : null;
    switch (a) {
      case "search":
        ui.homeFocus = true;
        ui.scrollFeed = true;
        nav("#/home");
        break;
      case "home-search": {
        /* 点搜索按钮时以当前可见输入框为准（防抖还没落盘也照样生效） */
        var boxes = document.querySelectorAll("#home-q, #filter-q");
        for (var i = 0; i < boxes.length; i++) {
          if (!boxes[i].offsetParent) continue;
          ui.homeQ = (boxes[i].value || "").trim();
          break;
        }
        ui.homeFocus = true;
        ui.scrollFeed = true;
        viewHome();
        break;
      }
      case "user-menu": {
        var pop = document.getElementById("user-pop");
        if (pop) {
          pop.hidden = !pop.hidden;
          if (node) node.setAttribute("aria-expanded", pop.hidden ? "false" : "true");
        }
        break;
      }
      case "show-agreement": showAgreement(); break;
      case "show-privacy": showPrivacy(); break;
      case "show-meetmap": showMeetMap(); break;
      case "show-report": showReport(); break;
      case "show-contact": showContact(); break;
      case "verify": showVerify(); break;
      case "close-agreement": document.getElementById("agr-mask").remove(); break;
      case "close-modal": {
        var mask = node ? node.closest(".modal-mask") : null;
        if (mask) mask.remove();
        break;
      }
      case "delete-account": showDeleteAccount(); break;
      case "delete-orders": {
        var dm = node ? node.closest(".modal-mask") : null;
        if (dm) dm.remove();
        nav("#/me/orders");
        break;
      }
      case "edit-campus": showCampus(); break;
      case "open-feedback": showFeedback(); break;
      case "reset-settings":
        saveSettings({
          notifyMessage: true, notifyOrder: true, notifySystem: true, phoneVisibility: "deal"
        }, "已恢复默认设置");
        break;
      case "change-password": showChangePassword(); break;
      case "clear-draft":
        clearPubDraft();
        ui.pubDraft = null;
        if (ui.pubMode === "sell") { ui.pubImages = [null, null, null]; ui.pubMarkers = []; }
        ui.pubUploading = null;
        toast("草稿已清空");
        viewPublish();
        break;
      case "clear-history":
        clearHistory();
        toast("浏览历史已清空");
        viewHistory();
        break;
      case "do-verify": doVerify(); break;
      case "pub-submit": submitPublish(); break;
      case "open-bargain": openBargain(); break;
      case "chat-emoji": {
        var row = document.getElementById("emoji-row");
        if (row) row.hidden = !row.hidden;
        break;
      }
      case "retry": route(); break;
      case "home-more": loadMoreHome(); break;
      case "want-pub": startWant(null); break;
      case "want-status": changeWantStatus(id, node); break;
      case "seller-needs": checkSellerNeeds(node); break;
      case "price-reference": showPriceReference(node); break;
      case "need-suggest": showNeedSuggestion(); break;
      case "need-mount": showNeedSuggestion(node.getAttribute("data-mount") === "clip"); break;
      case "need-draft":
        startWant(location.hash === "#/wants" ? ui.needResult : ui.homeNeed || demand.suggest(ui.homeQ));
        break;
      case "need-clear": ui.homeAvailable = false; ui.homeNeed = null; viewHome(); break;
      case "need-search":
        ui.homeAvailable = false;
        ui.homeNeed = location.hash === "#/wants" ? ui.needResult : ui.homeNeed || demand.suggest(ui.homeQ);
        ui.homeCat = "all"; ui.homeTag = ""; ui.homeFocus = false; ui.scrollFeed = true;
        ui.homeQ = ui.homeNeed.topic.query;
        nav("#/home");
        break;
      case "need-campus":
        ui.wantLocal = !ui.wantLocal;
        ui.wantGroup = "";
        renderWants();
        break;
      case "need-group":
        ui.wantGroup = ui.wantGroup === node.getAttribute("data-label") ? "" : node.getAttribute("data-label");
        ui.wantFilter = "open";
        renderWants();
        break;
      case "notices-read":
        api.me.markNoticesRead().then(function () {
          S.meView = null;
          refreshBadges();
          toast("已全部标为已读");
          viewNotices();
        }).catch(function (e) { fail(e, "标记失败"); });
        break;
      case "retry-detail": viewDetail(app.dataset.retryId); break;
      case "fav": toggleFav(id); break;
      case "chat": openChat(id); break;
      case "buy": buyGoods(id); break;
      case "goods-off": changeGoods(id, "offShelf"); break;
      case "goods-on": changeGoods(id, "onSale"); break;
      case "mine-share": nav("#/me/publish"); break;
      case "logout": doLogout(); break;
      case "stub": toast("该入口见对应底图，本版未实现"); break;
      default: toast("该入口见对应底图，本版未实现");
    }
  }

  function showReview(orderId) {
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    var stars = 5;
    function starHtml() {
      var out = "";
      for (var i = 1; i <= 5; i++) {
        out += '<button type="button" class="' + (i <= stars ? "on" : "") + '" data-star="' + i +
          '" aria-label="' + i + ' 星">★</button>';
      }
      return out;
    }
    mask.innerHTML = '<div class="modal"><h3>评价这笔交易</h3>' +
      '<div class="m-sub">评价会公开在对方信誉页；每笔订单每方各可评价一次。</div>' +
      '<div class="field" data-f="star"><label>评分</label><div class="star-row">' + starHtml() + "</div>" +
      '<div class="emsg"></div></div>' +
      '<div class="field" data-f="rv"><label for="rv-text">评价内容（选填）</label>' +
      '<textarea id="rv-text" maxlength="300" placeholder="交易是否顺利？描述是否属实？"></textarea>' +
      '<div class="emsg"></div></div>' +
      '<div class="form-msg" role="status" aria-live="polite"></div>' +
      '<button class="btn fill" style="width:100%" data-rv-submit>提交评价</button>' +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">取消</button></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener("click", function (ev) {
      var st = ev.target.closest("[data-star]");
      if (st) {
        stars = Number(st.getAttribute("data-star")) || 5;
        mask.querySelector(".star-row").innerHTML = starHtml();
        return;
      }
      var btn = ev.target.closest("[data-rv-submit]");
      if (!btn) return;
      var text = (mask.querySelector("#rv-text").value || "").trim();
      var msg = mask.querySelector(".form-msg");
      btn.disabled = true;
      btn.textContent = "提交中…";
      api.orders.review(orderId, stars, text).then(function () {
        mask.remove();
        toast("评价已提交，感谢你的反馈");
        refreshBadges();
        route();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "提交评价";
        msg.textContent = e.message || "提交失败，请稍后重试";
      });
    });
  }

  function orderAction(id, what) {
    if (what === "去支付") {
      // 订单已在（"待付款"），直接进收银台，不必再确认面交信息
      var current = renderToken;
      api.orders.detail(id).then(function (o) { if (current === renderToken) openPay(null, o); })
        .catch(function (e) { fail(e); });
    } else if (what === "确认收货" || what === "确认已交付") {
      confirmOrderModal(id, what);
    } else if (what === "提醒买家付款") {
      api.orders.remind(id).then(function () { toast("已提醒买家付款"); })
        .catch(function (e) { fail(e, "提醒失败"); });
    } else if (what === "取消订单") {
      api.orders.cancel(id).then(function (o) {
        toast(o && o.refunded ? "订单已取消，模拟资金已原路退回（模拟退款）"
          : "订单已取消，商品已回到在售");
        refreshBadges();
        route();
      }).catch(function (e) { fail(e, "取消失败"); });
    } else if (what === "提醒对方") {
      api.orders.remind(id).then(function () {
        toast("已提醒对方确认");
      }).catch(function (e) { fail(e, "提醒失败"); });
    } else if (what === "去评价") {
      showReview(id);
    } else if (what === "联系对方") {
      api.orders.detail(id).then(function (o) { openChat(o.goodsId); })
        .catch(function (e) { fail(e); });
    } else {
      toast("该动作见对应底图，本版未实现");
    }
  }

  /* 确认收货 / 确认已交付 前的二次确认：把后果写清楚，避免误点 */
  function confirmOrderModal(id, what) {
    var isBuyer = what === "确认收货";
    var mask = el('<div class="modal-mask"></div>');
    mask.setAttribute("data-closable", "1");
    mask.innerHTML = '<div class="modal"><h3>' +
      (isBuyer ? "确认已经收到商品？" : "确认已经把商品交给买家？") + "</h3>" +
      '<div class="m-sub">' + (isBuyer
        ? "确认后表示你已验货并收货；等另一方也确认，订单会自动完成，模拟资金将放款给卖家。单方确认不会立刻完成。"
        : "确认后表示你已按约定完成交付；等另一方确认收货，订单会自动完成，模拟资金将放款给你。单方确认不会立刻完成。") +
      "</div>" +
      '<div class="form-msg" role="status" aria-live="polite"></div>' +
      '<button class="btn fill" style="width:100%" data-confirm-ok>' +
      (isBuyer ? "确认收货" : "确认已交付") + "</button>" +
      '<div style="text-align:center;margin-top:10px"><button class="tb-btn" data-act="close-modal">再想想</button></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-confirm-ok]");
      if (!btn) return;
      btn.disabled = true;
      btn.textContent = "确认中…";
      api.orders.confirm(id).then(function (o) {
        mask.remove();
        toast(o.status === "done" ? "双方都已确认，订单完成" : "已确认，等待对方确认（" + (o.pendingHint || "") + "）");
        refreshBadges();
        route();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = isBuyer ? "确认收货" : "确认已交付";
        mask.querySelector(".form-msg").textContent = (e && e.message) || "确认失败，请稍后重试";
      });
    });
  }

  function toggleFav(goodsId) {
    if (!S.me) { nav("#/goods/" + goodsId); toast("收藏需要先登录"); return; }
    api.me.toggleFavorite(goodsId).then(function (r) {
      toast(r.favorited ? "已加入收藏" : "已取消收藏");
      refreshBadges();
      route();
    }).catch(function (e) { fail(e, "收藏失败"); });
  }

  function openChat(goodsId) {
    if (!S.me) { S.pending = "#/goods/" + goodsId; location.hash = "#/login"; toast("私聊需要先登录"); return; }
    api.conversations.open(goodsId).then(function (r) {
      ui.chatId = r.convId;
      nav("#/chat/" + r.convId);          // 会话 id 进 hash：可直达、可刷新、可回退
    }).catch(function (e) { fail(e, "打开会话失败"); });
  }

  function openWantChat(wantId) {
    if (!S.me) {
      S.pending = "#/wants";     // 求购已独立成频道：登录后回到求购页，不是分类页
      location.hash = "#/login";
      toast("私聊需要先登录");
      return;
    }
    api.conversations.openWant(wantId).then(function (r) {
      ui.chatId = r.convId;
      nav("#/chat/" + r.convId);
    }).catch(function (e) { fail(e, "打开会话失败"); });
  }

  function buyGoods(goodsId, quote) {
    if (!S.me) { S.pending = "#/goods/" + goodsId; location.hash = "#/login"; toast("下单需要先登录"); return; }
    var current = renderToken;
    api.goods.detail(goodsId).then(function (d) {
      if (current !== renderToken) return;
      if (d.card.status !== "onSale") { toast("商品暂不可买，请刷新确认"); return; }
      openPay(d.card, null, quote);
    }).catch(function (e) { fail(e, "下单失败"); });
  }

  function changeGoods(id, status) {
    api.goods.changeStatus(id, status).then(function (d) {
      toast(status === "offShelf" ? "已下架" : "已重新上架");
      refreshBadges();
      viewDetail(id);
    }).catch(function (e) { fail(e, "改状态失败"); });
  }

  function clearSessionState() {
    if (window.TCJ_WS) window.TCJ_WS.sync(false);
    stopChatPoll();
    S.me = S.meView = S.pending = settingsView = null;
    S.badges = { m: 0, n: 0 };
    ui.chatId = null;
    chatCache = { list: [], page: null };
    ui.wantFilter = "open"; ui.wantLocal = false; ui.wantGroup = ""; ui.wantCache = [];
    ui.pendingWant = ui.needResult = ui.homeNeed = null; ui.needText = ""; ui.homeQ = "";
    ui.homeAvailable = false; ui.homeQuery = null; ui.homeKey = ""; ui.homeItems = [];
    ui.pubDraft = ui.otherDraft = null; ui.pubImages = []; ui.pubMarkers = [];
    ui.pubUploading = ui.pubPick = ui.addPhotoFor = ui.editData = ui.editId = null;
  }

  function doLogout() {
    if (window.TCJ_WS) window.TCJ_WS.sync(false);
    api.auth.logout().then(function () {
      toast("已退出登录");
    }).catch(function () {
      toast("暂时无法确认退出状态，请重试");
    }).finally(function () {
      clearSessionState();
      location.hash = "#/login";
      route();
    });
  }

  /* ============================================================
   * 十六、启动
   *   进门先问服务端「我是谁」（/api/auth/me）。这一步同时也是会话是否还有效的探测：
   *   401 就按访客渲染，而不是靠前端某个 localStorage 标记来决定显不显示登录态。
   * ============================================================ */
  function loadMeta() {
    var p1 = api.categories().then(function (cs) {
      S.categories = cs || [];
      if (!S.categories.some(function (c) { return c.id === ui.pubCat; }) && S.categories.length) {
        ui.pubCat = S.categories[0].id;
      }
    }).catch(function () { S.categories = []; });
    var p2 = api.meetPlaces().then(function (ps) {
      S.meetPlaces = ps || [];
    }).catch(function () { S.meetPlaces = []; });
    return Promise.all([p1, p2]);
  }

  window.addEventListener("hashchange", route);

  function boot() {
    api.auth.me()
      .then(function (me) { S.me = me; S.bootError = null; })
      .catch(function (e) {
        S.me = null;
        // 401 是正常状态（访客）；其余是后端不通，得让人知道是哪一步不对
        S.bootError = e.isAuth ? null : e.message;
      })
      .then(loadMeta)
      .then(refreshBadges)
      .then(function () {
        if (window.TCJ_WS) window.TCJ_WS.sync(!!S.me);
        var target = location.hash || "#/home";
        if (needLogin(target) && !S.me) {
          S.pending = target;
          target = "#/login";
        }
        if (target !== location.hash) location.hash = target;  // 交给 hashchange 渲染
        else route();
        if (S.bootError) toast(S.bootError);
      });
  }

  boot();
})();
