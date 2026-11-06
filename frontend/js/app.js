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
    badges: { m: 0, n: 0 },
    cateCounts: null,  // 分类页各品类的在卖件数（发一次货就作废重取）
    pending: null,     // 被拦截的页面：登录成功后回到它（S01 异常验收，不是丢回首页）
    bootError: null
  };

  /* 页内局部状态：同页内切换不该丢（与底图「回到原页、保留输入」的口径一致） */
  var ui = {
    homeCat: "all",
    homeQ: "",          // 首页搜索关键词（后端 q 参数，标题/描述 LIKE）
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
    wantFilter: "open",   // 求购页：进行中 / 全部 / 已关闭
    wantSort: "latest",   // 求购页：最新 / 响应最多
    wantCache: [],        // 求购列表缓存（筛选排序在前端做，不重复请求）
    pubMode: "sell",
    pubTag: "",
    pubImages: [],      // 发布页已上传成功的商品图 url（≤3，与后端 MAX_IMAGES 一致）
    pubDraft: null,     // 发布页草稿（标题/价格/描述/专属字段）：整页重绘时据此回填，不丢输入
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
          '<span class="spacer"></span><span class="campus">东校区</span>'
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
        '<a data-nav="#/wants" class="' + (onWants ? " on" : "") + '">求购广场</a>';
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
      h === "#/settings" || h.indexOf("#/order/") === 0;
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
    if (h === "#/settings" || h.indexOf("#/order/") === 0 || h.indexOf("#/edit/") === 0) return "#/me";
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
      S.me = null;
      S.pending = location.hash;
      location.hash = "#/login";
      toast("登录状态已失效，请重新登录");
      return;
    }
    toast((prefix ? prefix + "：" : "") + (e && e.message ? e.message : "操作失败"));
  }
  function refreshBadges() {
    if (!S.me) { S.badges = { m: 0, n: 0 }; return Promise.resolve(); }
    return api.me.view().then(function (v) {
      S.meView = v;
      S.me = v.user;
      S.badges = { m: v.unreadMessages, n: v.unreadNotices };
    }).catch(function () { /* 徽标刷新失败不打断主流程 */ });
  }

  /* ============================================================
  /* 本阶段还没做的页面，路由暂不挂载 */
})();
