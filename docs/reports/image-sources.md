# 图片素材来源

> 2026-11-15 补：把界面里原本用「emoji / 色块 / 线框」表示的图位，换成真实照片。

## 来源与授权

- **站点**：[Pexels](https://www.pexels.com)（免费图库）
- **授权**：[Pexels License](https://www.pexels.com/license/) —— 可免费用于商业与非商业项目，无需署名；
  不得转售原图、不得暗示模特为产品背书。
- **获取方式**：按商品品类关键词检索 → 下载 → 统一转 JPEG、长边压到 1000px（频道卡裁 4:3 / 800×600）。
- **筛选原则**：优先「干净背景的产品照」，避免带水印的电商图；找不到完全同款时，用同品类、
  同使用场景的实拍替代（课程演示用，不宣称是具体那件货）。

## 每个图位对应的检索词

| 图位 | 检索词（Pexels） | 说明 |
|---|---|---|
| G01 同济高数教材 | `textbooks stack` / `stack of books white background` | 手持一摞书 + 书架 |
| G02 考研英语真题 | `used books stack` | 旧书近景 |
| G03 小米台灯 Pro | `desk lamp` / `bedside table lamp` | 台灯在书桌上 |
| G04 iPad 第 9 代 | `ipad tablet device` | 平板主屏 + 手持平板 |
| G05 折叠收纳箱 | `storage box clothes` | 打包纸箱（同场景替代） |
| G06 捷安特自行车 | `bicycle city` | 整车侧拍 + 靠墙 |
| G07 森海塞尔 IE100 | `earbuds white background` | 入耳式耳机 |
| G08 四级真题 | `english books study` | 英语书 + 平板 |
| G11 迷你洗衣机 | `laundry washing machine` | 滚筒内景 + 两台机器 |
| G12 索尼 XM4 | `headphones` | 头戴耳机产品图 |
| G13 床上电脑桌 | `laptop on bed` | 床上用电脑 + 桌面俯拍 |
| G15 物理实验报告册 | `spiral notebook pen` | 线圈本 |
| 频道卡·教材 | `books library shelf` | 图书馆书架 |
| 频道卡·宿舍大件 | `dorm room student` | 宿舍实景 |
| 频道卡·同校数码 | `gadgets flat lay` | 桌面数码平铺 |
| 频道卡·求购 | `writing list notebook` | 手写清单 |

## 故意没有配图的图位

- **G09 ThinkPad 电源适配器**：它是「待补图 72 小时自动下架（BR07）」的演示样本，
  配了图这条规则就没法演示。卡片与详情会明确显示「待补图 / 待补实物图」。
- **用户头像**：仍用确定性几何头像（按昵称 + id 生成）。理由是把图库里的陌生人照片
  当成「同学」展示并不合适，而几何头像本来就是这套设计的一部分，且不依赖网络。

## 文件位置

```
frontend/img/goods/g01-1.jpg … g15-2.jpg    商品实拍（12 件 × 2 张）
frontend/img/cats/book.jpg / dorm.jpg / digi.jpg / want.jpg   首页频道卡
frontend/img/login-art.jpg                  登录页左侧大图（此前已有）
```

`database/data.sql` 末尾用 `UPDATE goods SET images=...` 写入这些路径；
只给 `cover` 符号、没有 `images` 数组的地方（订单快照、聊天上下文）走前端 `PHOTO` 映射兜底。
