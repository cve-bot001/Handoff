/* 运行 node --test tools/_check_demand.js，无需服务器、数据库或额外依赖。 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { suggest, labelFor, priceRange, summarize } = require("../frontend/js/demand.js");

test("从校园场景推测物品，区分照明、收纳、设备和教材", () => {
  for (const [text, item] of [
    ["熄灯后想在上铺看书，怕影响室友，40 元以内", "充电夹灯"],
    ["晚上想在床上读书，不想吵到舍友", "充电夹灯"],
    ["我的书桌太暗看不清课本", "护眼台灯"],
    ["想在床上用电脑", "折叠小桌板"],
    ["宿舍衣柜塞不下了，预算20-30", "折叠收纳箱"],
    ["早八走路来不及", "通勤自行车"],
    ["宿舍太吵想听课", "降噪耳机"],
    ["大一要学微积分", "高等数学"],
    ["下学期学随机变量和概率分布", "概率论与数理统计"],
    ["第一次考四级想刷题", "大学英语四级真题"],
    ["六级要收听校园广播", "考试调频耳机"],
    ["物理实验要交纸质报告", "大学物理实验报告册"]
  ]) {
    const result = suggest(text);
    assert.equal(result.title, item, text);
    assert.equal(result.direct, false, text);
    assert.ok(result.tip && result.topic.query);
  }
});

test("追问安装条件只改变物品，保留预算和原文里的明确限制", () => {
  const text = "显示器底座占满书桌，80元以内";
  assert.equal(suggest(text).mount, "unknown");
  assert.equal(suggest(text, true).title, "单臂显示器支架");
  assert.equal(suggest(text, false).title, "桌面显示器增高架");
  assert.equal(suggest(text, false).range.max, 80);
  assert.equal(suggest("显示器太低不能夹").title, "桌面显示器增高架");
  assert.equal(suggest("显示器底座占地方，桌边不能夹").mount, "desk");
  assert.equal(suggest("显示器支架").direct, true);
});

test("拒绝不相关、否定、仅借用、配件、混合和信息不足的输入", () => {
  for (const text of [
    "", null, "想要个东西", "今天写作业", "自习书桌太窄", "餐厅太吵了", "寝室太吵睡不着",
    "宿舍太吵想学习，准备买耳塞", "六级真题", "四级成绩查询", "四级考试用收音机", "自行车 U 型锁",
    "降噪耳机的保护壳", "显示器连接线", "显示器坏了", "双臂显示器支架", "想转让充电夹灯",
    "上铺夜读，不要充电夹灯", "不需要降噪耳机", "只想借自行车", "夹灯和收纳箱", "同济高数第七版或第八版"
  ]) assert.equal(suggest(text).title, "", String(text));
});

test("预算包含端点，保留零、单边、倒置区间和精确到分的价格", () => {
  for (const [text, min, max] of [
    ["３０ 到 ４０ 元", 30, 40], ["预算：20-30", 20, 30], ["¥9.90 ~ ¥13.50", 9.9, 13.5],
    ["只收赠送", null, 0], ["预算 0 元", null, 0], ["40 元以内", null, 40], ["最多 12.50", null, 12.5],
    ["20 元以上", 20, null], ["最低 10 元、最多 40 元", 10, 40], ["预算 50 至 40", 50, 40]
  ]) assert.deepEqual(priceRange(text), { min, max }, text);
});

test("不把日期、尺寸、电话、教材版次和异常精度识别成金额", () => {
  for (const text of ["高数第7版", "2020—2025 年真题", "预算2026-12-30", "最多 20 mm", "预算20-30厘米",
    "容量最多 60L", "最多30分钟到", "预算 0.005 元", "预算 -50 元", "预算13812345678", "预算 100000000 元"]
  ) assert.deepEqual(priceRange(text), { min: null, max: null }, text);
});

test("草稿只带入识别出的品名和规格，明确物品不复制私密信息", () => {
  const result = suggest("求购同济高数第十一版下册，东区2栋301，电话13812345678，35元以内");
  assert.equal(result.title, "同济高等数学第11版下册");
  assert.equal(result.range.max, 35);
  assert.doesNotMatch(JSON.stringify(result), /13812345678|东区|301/);
  assert.equal(suggest("床头夹灯，联系我取货").title, "床头夹灯");
  assert.equal(suggest("收一个 60 升折叠收纳箱").title, "60L 折叠收纳箱");
  assert.equal(suggest("联系 13812345678，预算 70 元").title, "");
});

test("按明确标题归类，保留教材版本、册数、收纳箱容量和耳机用途", () => {
  assert.equal(labelFor("同济高数第七版上下册"), labelFor("同济高等数学第7版上下册"));
  assert.equal(labelFor("求购：概率论与数理统计（浙大四版）"), labelFor("浙江大学概统第4版"));
  assert.notEqual(labelFor("同济高数七版上册"), labelFor("同济高数八版上册"));
  assert.notEqual(labelFor("同济高数七版上册"), labelFor("同济高数七版下册"));
  assert.notEqual(labelFor("50L收纳箱"), labelFor("60L收纳箱"));
  assert.notEqual(labelFor("四级听力耳机"), labelFor("降噪耳机"));
  assert.equal(labelFor("熄灯后想看书"), "");
});

test("汇总用实际求购去重，校区只过滤对应记录，保留所有可查看的求购编号", () => {
  const base = { title: "充电夹灯", byUserId: "U1", byCampus: "东校区", open: true };
  const rows = [{}, { title: "床头夹灯" }, { byUserId: "U2", byCampus: "西校区" },
    { byUserId: "U3", mine: true }, { byUserId: "U4", open: false }, { byUserId: "U5", title: "上铺夜读" },
    { byUserId: null }].map((row, i) => ({ ...base, ...row, id: "W" + i }));
  assert.deepEqual(summarize(rows), [{ label: "夹灯", count: 2, ids: ["W0", "W1", "W2"] }]);
  assert.deepEqual(summarize(rows, "东校区"), [{ label: "夹灯", count: 1, ids: ["W0", "W1"] }]);
  assert.deepEqual(summarize(rows, "南校区"), []);
});
