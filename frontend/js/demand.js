/* 校园找物。只处理本次输入与公开求购标题，不保存搜索历史，不读取会话。 */
(function (root) {
  "use strict";

  // 同义词用于核对物品。场景短句只用来推测用途，不能作为库存或人数证据。
  var topics = [
    {
      name: "充电夹灯", query: "夹灯", terms: /充电夹灯|床头夹灯|夹式阅读灯|夹子灯|夹灯/,
      context: /^(?=.*(?:灯|夜|晚|暗|上铺|床|断电|睡|室友|舍友))(?=.*(?:灯光|照明|夜读|看书|读书|作业|复习|单词|学习|看不清))/,
      tip: "夹在床沿可以腾出桌面。熄灯后要用，先确认能否充电和调光。",
      examples: ["熄灯后在上铺看书", "晚上背单词不想影响室友", "寝室断电还要复习", "床上写作业没有插座", "夜读怕打扰舍友", "宿舍关灯看不清书", "床头需要照明", "室友睡了想看书", "上铺夜读", "熄灯后想看书", "半夜在床上学习不想打扰室友", "晚上躺床上看书太暗了"]
    }, {
      name: "护眼台灯", query: "台灯", terms: /台灯|桌面阅读灯/,
      context: /^(?=.*(?:书桌|桌面|自习桌))(?=.*(?:暗|光|照明|阴影|费眼|看不清))/,
      tip: "桌面照明可以选可调亮度的台灯。先看底座占多大地方、插座离桌面多远。",
      examples: ["书桌太暗看不清课本", "桌面光线不足写作业费眼", "想给自习桌补光", "书桌上写字有阴影"]
    }, {
      name: "折叠小桌板", query: "桌板", terms: /床上电脑桌|床上折叠桌|折叠小?桌板|床上小桌/,
      context: /^(?=.*(?:上铺|床上|床边))(?=.*(?:电脑|笔记本|桌子|地方放|地方搁))/,
      tip: "小桌板可以放电脑或摊开笔记。先核对床铺宽度、桌腿稳固性和折叠后的厚度。",
      examples: ["上铺没地方放笔记本电脑", "想在床上用电脑", "床上写作业没有桌子", "上铺想放电脑和课本", "在床上用笔记本没地方搁"]
    }, {
      name: "单臂显示器支架", query: "显示器支架", terms: /(?:显示器|屏幕|显示屏)(?:单臂)?(?:悬臂|支架|挂臂)|单臂支架/,
      context: /^(?=.*(?:屏幕|显示[屏器]|外接屏))(?=.*(?:占|低|抬|夹|放不下|悬|高度|太挤|打孔|腾出|底座))/,
      tip: "把显示器悬起来，桌面能腾出放书的位置。先核对桌沿厚度、屏幕安装孔和承重。",
      examples: ["显示器底座占满了整张桌子", "书桌太挤课本摊不开", "电脑屏幕太低想抬高", "腾出桌面放键盘", "外接屏想悬空", "显示屏占地方没法写作业", "显示器下面放不下书", "显示器太低桌沿不能夹", "想抬高屏幕不想打孔", "显示器底下收键盘不能夹装"]
    }, {
      name: "桌面显示器增高架", query: "增高架", terms: /显示器增高架|屏幕增高架|桌面增高架/,
      tip: "桌沿不能夹装时，可以用放在桌上的增高架。先量好屏幕底座和桌面宽度。",
      examples: [] // 与支架共用一种用途，再按安装条件区分。
    }, {
      name: "折叠收纳箱", query: "收纳箱", terms: /收纳箱|储物箱|整理箱|收纳盒/,
      context: /衣|柜|被子|床下|床底|杂物|收纳/,
      tip: "可以把换季衣物放到床下。先量床底净高，再核对箱子尺寸。",
      examples: ["换季衣服没地方放", "床底空间想利用起来", "宿舍衣柜塞不下了", "寝室杂物太多想收起来", "被子怎么打包搬宿舍", "床下收纳衣服"]
    }, {
      name: "通勤自行车", query: "自行车", terms: /自行车|脚踏车|山地车|单车/,
      context: /太远|好远|通勤|骑|走路|走半小时/,
      tip: "校内短途可以考虑骑车。先确认车架尺寸和交接地点。",
      examples: ["宿舍离教学楼太远", "早八走路来不及", "每天上课路上要走半小时", "校内通勤想骑车", "从寝室到教室太远了", "早八走路上课总迟到", "教学楼离宿舍好远上课怕迟到"]
    }, {
      name: "降噪耳机", query: "降噪耳机", terms: /降噪耳机|降噪头戴|头戴降噪|主动降噪耳[塞机]/,
      context: /^(?=.*(?:噪|声音|杂音|吵))(?=.*(?:听|学习|复习|自习|专心|上课|看书))/,
      tip: "需要听课又想减少杂音，可以考虑降噪耳机。试戴时核对续航和佩戴舒适度。",
      examples: ["自习室太吵听不清网课", "想屏蔽噪音专心复习", "宿舍吵想安静听歌", "周围声音太大没法专心学习", "图书馆里太吵了没法自习", "宿舍太吵了想学习"]
    }, {
      name: "高等数学", query: "高数", terms: /高数|高等数学/,
      context: /微积分|极限|导数|积分/,
      tip: "先按课程名查书，再核对老师指定的版次、上下册和 ISBN。",
      examples: ["大一要学微积分", "开学上极限导数和积分", "新学期要学函数极限", "微积分需要什么教材"]
    }, {
      name: "概率论与数理统计", query: "概率论", terms: /概率论|概率统计|数理统计|概统/,
      context: /概率|检验|随机变量/,
      tip: "同名教材有不同版本，请根据书单核对编者、版次和 ISBN。",
      examples: ["下学期学随机变量和概率分布", "条件概率和假设检验用什么书"]
    }, {
      name: "考试调频耳机", query: "调频耳机", terms: /调频耳机|四六级耳机|[四六]级听力耳机|fm耳机/,
      context: /调频|收音|广播|校台|频率/,
      tip: "考试听力设备要符合学校要求。核对考场频段，提前试收音并确认电池能用。",
      examples: ["四级听力考试要收校园广播", "六级考场要调频收音", "英语考试听力需要接收校台频率", "四六级需要调频听广播"]
    }, {
      name: "大学英语四级真题", query: "四级真题", terms: /四级(?:考试)?真题|cet4真题|英语四级试卷/,
      context: /四级|cet4/,
      tip: "刷题前确认真题年份、答案册和听力材料是否齐全。",
      examples: ["第一次考四级想刷题", "准备英语四级考试", "四级听力想找往年试卷", "想练四级阅读", "下学期要考四级"]
    }, {
      name: "大学物理实验报告册", query: "物理实验", terms: /物理实验(?:报告册|手册|记录本)/,
      context: /物理实验|大物实验/,
      tip: "实验课用册可能随学期更新，先确认版本及是否有空白记录页。",
      examples: ["大物实验课要记数据", "物理实验要交纸质报告"]
    }
  ];

  function normal(value) {
    return String(value == null ? "" : value).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  }

  function priceRange(text) {
    // 先屏蔽完整的非金额数值，避免从「最多 20–30 mm」中截出 20 当预算。
    var s = normal(text)
      .replace(/\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/g, "#")
      .replace(/(?:\d+(?:\.\d+)?(?:到|至|[-~—–]))?\d+(?:\.\d+)?(?:寸|厘米|毫米|米|公斤|千克|斤|升|毫升|天|小时|分钟|秒|年|月|日|本|个|件|张|版|瓦|英寸|[a-z%])/g, "#");
    var range = s.match(/(?:预算(?:是|为)?[:¥]?|¥)(\d{1,8}(?:\.\d{1,2})?)(?:元|块钱?)?(?:到|至|[-~—–])¥?(\d{1,8}(?:\.\d{1,2})?)(?![.\d])/)
      || s.match(/(?:^|[^\d.-])(\d{1,8}(?:\.\d{1,2})?)(?:元|块钱?)?(?:到|至|[-~—–])¥?(\d{1,8}(?:\.\d{1,2})?)(?:元|块)/);
    if (range) return { min: Number(range[1]), max: Number(range[2]) };
    if (/零元|只要免费|求免费|只收赠送/.test(s)) return { min: null, max: 0 };
    var floor = s.match(/(?:^|[^\d.-])(\d{1,8}(?:\.\d{1,2})?)(?:元|块钱?)(?:以上|起)/)
      || s.match(/(?:最低|至少|最少|预算下限)[:¥]?(\d{1,8}(?:\.\d{1,2})?)(?![.\d])/);
    if (floor) s = s.replace(floor[0], "#");
    var amount = s.match(/(?:预算(?:上限|是|为)?[:¥]?|不超过|最高|最多|至多|¥)(\d{1,8}(?:\.\d{1,2})?)(?![.\d])/)
      || s.match(/(?:^|[^\d.-])(\d{1,8}(?:\.\d{1,2})?)(?:元|块钱?|以内|以下)/);
    return { min: floor ? Number(floor[1]) : null, max: amount ? Number(amount[1]) : null };
  }

  // 用中文字符二、三元组构造 TF-IDF 向量，按余弦相似度取同类最接近的两条样本投票。
  function grams(s) {
    var terms = new Set();
    for (var n = 2; n <= 3; n++) {
      for (var i = 0; i <= s.length - n; i++) terms.add(s.slice(i, i + n));
    }
    return terms;
  }
  var samples = [], frequency = new Map();
  topics.forEach(function (topic) {
    topic.examples.forEach(function (text) {
      var features = grams(text);
      features.forEach(function (x) { frequency.set(x, (frequency.get(x) || 0) + 1); });
      samples.push({ topic: topic, features: features });
    });
  });
  function weight(term) {
    var idf = 1 + Math.log((samples.length + 1) / (1 + (frequency.get(term) || 0)));
    return idf * idf;
  }
  function length(features) {
    var sum = 0;
    features.forEach(function (k) { sum += weight(k); });
    return Math.sqrt(sum) || 1;
  }
  samples.forEach(function (row) { row.length = length(row.features); });

  function infer(text, titlesOnly, canClamp) {
    var s = normal(text);
    if (!s || /转让|出售|想卖|卖掉|出掉|不要买|不需要|无需|借|求租|想租|不想买|不买|不收|不用了|已经买|已找到|已经有/.test(s)) return null;
    if (/不要.{0,6}(?:灯|支架|耳机|自行车|高数|收纳|显示器|桌板|真题|教材)|代写|答案解析|四六级真题|成绩|分数|考多少分|怎么写/.test(s)) return null;
    var direct = topics.filter(function (t) { return t.terms.test(s); });
    if (direct.length > 1) return null;
    if (direct.length) {
      var t = direct[0];
      if (/(?:高数|概率论)/.test(t.query) && /版.*版/.test(s)) return null;
      // 不能从「双臂支架」「自行车锁」等词擅自改写成其他型号或整车。
      if (/双臂|(?:自行车|单车|山地车|脚踏车).{0,5}(?:锁|配件|铃|车篮|头盔|泵|打气筒)|耳机(?:的|保护|的保护)?(?:[壳套垫线]|收纳|耳罩|配件|充电盒)/.test(s)) return null;
      return { topic: t, direct: true };
    }
    if (titlesOnly || /耳塞|收音机|睡不着/.test(s)) return null;
    var f = grams(s.replace(/预算|以内|以下|[\d¥元块,。!?、]/g, ""));
    var size = length(f), votes = new Map();
    samples.forEach(function (row) {
      if (!row.topic.context.test(s)) return;
      if (row.topic.query === "四级真题" && /调频|收音|广播|校台|六级/.test(s)) return;
      var count = 0, dot = 0;
      row.features.forEach(function (k) { if (f.has(k)) { count++; dot += weight(k); } });
      if (count < 2) return;
      var candidates = votes.get(row.topic) || [];
      candidates.push(dot / (size * row.length));
      votes.set(row.topic, candidates);
    });
    var ranked = [];
    votes.forEach(function (v, topic) {
      v.sort(function (a, b) { return b - a; });
      ranked.push({ topic: topic, score: v[0] + (v[1] || 0) / 2 });
    });
    ranked.sort(function (a, b) { return b.score - a.score; });
    var top = ranked[0];
    if (!top || top.score < 0.115 || ranked[1] && top.score < 1.4 * ranked[1].score) return null;
    if (top.topic.query === "显示器支架") {
      if (/双臂/.test(s)) return null;
      if (canClamp == null && /不能夹|夹不住|没法夹|不想打孔|无法夹/.test(s)) canClamp = false;
      var stand = canClamp === false ? topics.find(function (t) { return t.query === "增高架"; }) : top.topic;
      return { topic: stand, direct: false, mount: canClamp == null ? "unknown" : canClamp ? "clip" : "desk" };
    }
    return { topic: top.topic, direct: false };
  }

  function edition(s) {
    var found = normal(s).match(/(?:^|[^\d一二三四五六七八九十])第?(\d{1,2}|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])版/);
    if (!found) return "";
    if (/^\d+$/.test(found[1])) return Number(found[1]) + "版";
    var digits = "零一二三四五六七八九";
    var parts = found[1].split("十");
    var n = parts.length === 1 ? digits.indexOf(parts[0])
      : (digits.indexOf(parts[0]) || 1) * 10 + digits.indexOf(parts[1]);
    return n + "版";
  }

  function textbook(text, name) {
    var school = /同济/.test(text) ? "同济" : /浙大|浙江大学/.test(text) ? "浙大" : "";
    var version = edition(text);
    var volume = text.match(/上下册|上册|下册/);
    return school + name + (version ? "第" + version : "") + (volume ? volume[0] : "");
  }

  // 只把识别到的品名和白名单规格带入公开草稿，不复制原句、联系方式或地点。
  function itemTitle(hit, text) {
    var topic = hit.topic;
    if (!hit.direct) return topic.name;
    if (topic.query === "高数" || topic.query === "概率论") return textbook(text, topic.name);
    if (topic.query === "显示器支架") return /单臂/.test(text) ? topic.name : topic.query;
    if (topic.query === "夹灯") return /充电/.test(text) ? topic.name : "床头夹灯";
    if (topic.query === "台灯") return /护眼/.test(text) ? topic.name : "台灯";
    if (topic.query === "收纳箱") {
      var capacity = normal(text).match(/(?:^|\D)(\d{1,3})(?:升|l)/);
      return (capacity ? capacity[1] + "L " : "") + (/折叠/.test(text) ? "折叠" : "") + text.match(topic.terms)[0];
    }
    if (topic.query === "自行车" && /山地车/.test(text)) return "山地自行车";
    return topic.name;
  }

  function suggest(text, canClamp) {
    var s = normal(text).slice(0, 160);
    var hit = infer(s, false, canClamp), range = priceRange(s);
    if (!hit) return { title: "", range: range, tip: "暂时没认准。可以补充用途、型号或课程名，也可以直接写求购。" };
    var topic = hit.topic;
    var title = itemTitle(hit, s);
    return { title: title, range: range, topic: topic, direct: hit.direct, tip: topic.tip, mount: hit.mount };
  }

  // 只合并明确同类的标题，场景推断不参与人数统计。
  function labelFor(title) {
    var hit = infer(title, true);
    if (!hit) return "";
    var label = hit.topic.query;
    if (label === "高数" || label === "概率论") return textbook(normal(title), label);
    if (label === "收纳箱") return itemTitle(hit, normal(title)).replace(/储物箱|整理箱/, "收纳箱");
    return label;
  }

  function summarize(wants, campus) {
    var groups = new Map();
    wants.forEach(function (w) {
      if (!w.open || w.mine || !w.byUserId || (campus && w.byCampus !== campus)) return;
      var label = labelFor(w.title);
      if (!label) return;
      var group = groups.get(label) || { label: label, authors: new Set(), ids: [] };
      group.authors.add(w.byUserId);
      group.ids.push(w.id);
      groups.set(label, group);
    });
    return Array.from(groups.values()).map(function (g) {
      return { label: g.label, count: g.authors.size, ids: g.ids };
    }).sort(function (a, b) { return b.count - a.count; });
  }

  var model = { suggest: suggest, summarize: summarize, priceRange: priceRange, labelFor: labelFor };
  if (typeof module !== "undefined" && module.exports) module.exports = model;
  else root.demand = model;
})(globalThis);
