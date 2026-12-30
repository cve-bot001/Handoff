/* 手写的场景测试，不使用用户数据。标签代表期望的物品类别，null 表示应当留给用户手填。
   样例与分类器一起交付，便于复算和发现漏识，不能当作线上准确率。 */
const assert = require("node:assert/strict");
const { suggest } = require("../frontend/js/demand.js");

const cases = [
  ["宿舍熄灯后我还得在上铺读书，不能吵到舍友", "充电夹灯"],
  ["晚上在床上背单词不想打扰室友睡觉", "充电夹灯"],
  ["自习桌上光线太暗，眼睛很累", "护眼台灯"],
  ["书桌上的课本太暗了看不清", "护眼台灯"],
  ["想趴在床上用电脑完成课设", "折叠小桌板"],
  ["上铺连放笔记本的地方都没有", "折叠小桌板"],
  ["显示器底座好占空间，想让它悬空", "单臂显示器支架", true],
  ["电脑屏幕太低，桌边没法夹，想抬起来", "桌面显示器增高架", false],
  ["换季衣服多到衣柜放不下，床底还有空", "折叠收纳箱"],
  ["床下有一大堆杂物，怎么整理合适", "折叠收纳箱"],
  ["赶早八每天走路迟到，想骑车上课", "通勤自行车"],
  ["从宿舍到教学楼走路太久了，想骑过去", "通勤自行车"],
  ["室友说话太吵，我想安静听网课", "降噪耳机"],
  ["宿舍隔音不好，想听课又不想被打扰", "降噪耳机"],
  ["准备学大一微积分，想找一本旧教材", "高等数学"],
  ["下学期要学导数和积分，想提前预习", "高等数学"],
  ["随机变量和概率分布要用什么教材", "概率论与数理统计"],
  ["下学期上随机变量那门课要买书", "概率论与数理统计"],
  ["准备参加四级考试，想做往年试题", "大学英语四级真题"],
  ["大二第一次考四级，要刷点试卷", "大学英语四级真题"],
  ["四六级考场要求能接收校园广播", "考试调频耳机"],
  ["英语听力考试需要收听校内调频", "考试调频耳机"],
  ["大学物理实验课要求交纸质报告", "大学物理实验报告册"],
  ["物理实验要手写记录，有没有空白本子", "大学物理实验报告册"],
  ["想卖掉我的台灯", null],
  ["不想买耳机，室友已经关掉音响了", null],
  ["我只想借两天自行车", null],
  ["想买双臂显示器支架和自行车", null],
  ["大学英语四级成绩出来了吗", null],
  ["收纳箱和台灯我都要", null],
  ["今天食堂几点关门", null],
  ["手机摔坏了，想找地方修屏幕", null],
  ["收一个自行车锁", null],
  ["打算买个降噪耳机的充电盒", null],
  ["高数第六版和第七版哪个好", null],
  ["晚自习结束去操场跑步", null]
];

assert.equal(new Set(cases.map(row => row[0])).size, cases.length);
const source = require("node:fs").readFileSync(require.resolve("../frontend/js/demand.js"), "utf8");
const tally = { total: cases.length, positive: 0, correct: 0, wrong: 0, missed: 0, rejected: 0, falsePositive: 0 };
for (const [sentence, target, canClamp] of cases) {
  assert.ok(!source.includes(JSON.stringify(sentence)), "不得重复分类器内的示例");
  const actual = suggest(sentence, canClamp).topic?.name || null;
  if (target) {
    tally.positive++;
    if (actual === target) tally.correct++;
    else if (!actual) tally.missed++;
    else tally.wrong++;
  } else if (actual) tally.falsePositive++;
  else tally.rejected++;
  if (target !== actual) console.log(sentence, "期望", target || "手填", "实际", actual || "手填");
}
console.log(JSON.stringify(tally));
assert.equal(tally.falsePositive, 0, "负例错误发出商品建议");
assert.equal(tally.wrong, 0, "正例建议了另一类物品");
assert.ok(tally.correct >= 22, "场景测试出现新的漏识别");
