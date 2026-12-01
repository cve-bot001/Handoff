# 导航与返回链路审查报告

> 审查时间：2026-11-15 15:40 ｜ 审查对象：v1.0（8081 运行中的正式目录）
> 方法：代码静态审查 + 无头浏览器逐页实测（桌面 1440×900 / 手机 390×844），不是凭印象。

---

## 一、结论先说

**不是路由坏了，是「返回」有三套互相冲突的实现，加一个点击优先级错误。**
主流程页面都能打开，但「从哪来、回哪去」没有统一规则，所以用起来"莫名其妙"。

具体是四类问题：**双返回按钮**、**返回跳去 about:blank**、**登录页卡在历史里**、**卡片内按钮被跳转劫持**。

---

## 二、P0：会让用户直接卡住或白屏

### P0-1 手机上每页有两个「‹ 返回」，行为还不一样

| 位置 | 实现 | 去哪 |
|---|---|---|
| 顶栏（y≈13） | `data-nav="' + (opt.back \|\| "#/home")` | 固定父页面（首页/消息/我的） |
| 正文（y≈72，面包屑） | `data-act="go-back"` → `history.back()` | 浏览器上一条历史，不可预测 |

证据：`artifacts/screenshots/audit-mobile-double-back.png`——商品详情页顶部连续两条「返回」。
扫描结果：分类/求购/详情/消息/聊天/个人中心/设置/订单 8 类页面，手机端**全部**命中。

根因：`.crumb-bar` 的样式里**没有任何移动端隐藏规则**。面包屑本来是"桌面件"，上一轮加通用面包屑时漏了这一条。

### P0-2 面包屑「返回」用 `history.back()`，直达或刷新后跳出站点

实测（每个都是新开标签页直达，再点面包屑返回）：

```
#/goods/G01   →  about:blank（白屏）
#/settings    →  about:blank
#/order/O01   →  about:blank
#/messages    →  about:blank
#/wants       →  about:blank
```

代码只有一句兜底：`if (history.length > 1) history.back(); else nav("#/home")`。
问题在于**`history.length` 几乎永远大于 1**（新标签页也有 about:blank 那条），所以兜底从不生效，`history.back()` 直接把用户送出站点。

即使不是直达，历史里的上一条也可能是：登录页、另一个商品的详情、编辑页、甚至上一个会话——这就是"返回到莫名奇怪页面"。

### P0-3 登录页留在历史里，登录后按返回又回登录页

实测链路：

```
未登录访问 #/settings  →  被送 #/login（登录页压进历史）
登录成功            →  回到 #/settings
点「返回」          →  #/login  ← 又看到登录表单
```

更严重的是：**已登录状态下访问 `#/login`，页面照样渲染登录表单**（实测 `#lg-phone` 存在）。
用户会以为自己被登出了，或者以为刚才没登录成功。

根因：登录跳转全是 `location.hash = "#/login"`（push），没有 `replace`；`loginPage()` 也不判断 `S.me`。

### P0-4 卡片内按钮的点击被卡片跳转吞掉

实测：首页悬停商品卡 → 点右上角心形收藏 → **跳到该商品详情页**，收藏没有发生。

根因在事件委托的顺序（`app.js`）：

```
L2990  data-nav 判定（跳转）      ← 先
L2993  data-fav 判定（收藏）      ← 后
L3147  data-act 判定（所有按钮动作）← 最后
```

`data-nav` 在 `data-act` / `data-fav` 之前就 `return` 了。凡是"卡片可点 + 里面有按钮"的地方都可能中招，
这就是"点着点着莫名跳到别的页面"的直接来源。目前受害的是首页/列表卡的收藏心形（10 个）。

---

## 三、P1：不算白屏，但用起来别扭

| # | 问题 | 实测证据 | 原因 |
|---|---|---|---|
| P1-5 | **登录后首页渲染两遍** | 登录成功瞬间 `/api/goods` 发了 **4 次**（hero 3 条 + 列表 20 条，各两遍） | `afterLogin()` 里 `location.hash = back` 之后又手动 `route()`，同时 `hashchange` 还会再触发一次 |
| P1-6 | **已登录仍能打开登录页** | 见 P0-3 | `loginPage()` 没有 `if (S.me) return nav(...)` |
| P1-7 | **编辑保存后，返回会回到编辑页** | 保存 → `#/goods/{id}` → 点返回 → 回到 `#/edit/{id}`（表单内容是旧的） | 保存后用 `nav()` 压栈，没有 replace |
| P1-8 | **手机顶栏「返回」固定去首页**，与来处无关 | 我的发布 → 编辑 → 返回 → 首页（而不是回到我的发布） | `opt.back` 默认写死 `"#/home"`，只有聊天/设置/订单/通知单独指定 |
| P1-9 | **桌面各页顶部高度不一致** | 首页/分类/求购有页签行（`padding-top:132px`），详情/消息/个人中心只有 logo 行 | 页签行只在 3 个页面渲染，内容起始位置靠每个页面各自补 padding |
| P1-10 | **聊天页返回有两个去向** | 桌面面包屑 → 历史；手机顶栏 → 固定 `#/messages` | 同一页面两套返回 |

---

## 四、P2：小的不一致（顺手可修）

| # | 问题 | 说明 |
|---|---|---|
| P2-11 | **系统通知条目点不动** | `.notice-row` 没有 `data-nav`，看着像可点，点了没反应 |
| P2-12 | **手机端收藏按钮永远看不见** | `.glove { display:none }`，只在 `.gcard:hover` 时显示——手机没有 hover |
| P2-13 | **`#/credit` 与 `#/me` 表示同一页** | `#/credit` 会把 `ui.meTab="credit"` 再渲染个人中心，hash 不统一，刷新后语义丢失 |
| P2-14 | **`nav()` 到相同 hash 时重渲染整页并 `scrollTo(0,0)`** | 在列表里点当前页会跳回顶部 |

---

## 五、逐页导航矩阵（现状）

| 页面 | 桌面 面包屑返回 | 手机 顶栏返回 | 手机 面包屑返回 | 应有父页面 |
|---|---|---|---|---|
| 首页 | — | — | — | — |
| 分类 `#/cate` | history.back | `#/home` | history.back | 首页 |
| 求购 `#/wants` | history.back | `#/home` | history.back | 首页 |
| 商品详情 | history.back | `#/home` | history.back | 来处列表（首页/分类/求购/聊天/卖家） |
| 卖家主页 | history.back | `#/home` | history.back | 来处 |
| 消息 | history.back | `#/home` | history.back | 首页 |
| 聊天 | history.back | `#/messages` | history.back | 消息 |
| 通知 | history.back | `#/messages` | history.back | 消息 |
| 个人中心 | history.back | `#/home` | history.back | 首页 |
| 设置 | history.back | `#/me` | history.back | 个人中心 |
| 订单详情 | history.back | `#/me` | history.back | 个人中心（订单页） |
| 发布 | history.back | `#/home` | history.back | 首页 |
| 编辑 | history.back | `#/home` | history.back | 我的发布 |
| 登录 | — | — | — | 首页（访客出口已有） |

---

## 六、建议的统一模型

一条规则解决全部：**「返回」永远回到该页的父页面（显式声明），不依赖浏览器历史；浏览器后退仍然可用。**

1. **页面声明父级**：`shell({ parent: "#/messages" })`，`go-back` 一律 `nav(parent)`。
   详情页的父级用 `ui.from` 记录来处（从首页/分类/求购/聊天/卖家进来各自不同），并保留列表筛选状态。
2. **手机隐藏面包屑**：`@media (max-width:719.9px) { .crumb-bar { display:none } }`——手机上只留顶栏那一条。
3. **点击优先级重排**：`data-act` / `data-fav` / 各种业务按钮 → 先于 `data-nav`。卡片跳转只在"点的是卡片本身"时生效。
4. **登录页**：已登录访问 `#/login` 直接跳 `S.pending || "#/home"`；登录成功用 `history.replaceState` 把登录页那条历史换掉。
5. **`afterLogin` 只改 hash**，去掉手动 `route()`（hash 未变时才手动渲染）。
6. **编辑保存用 replace**（`history.replaceState`），保存后返回不再回到编辑页。
7. 顺手：通知条目补跳转；手机常显收藏按钮；`#/credit` 归并到 `#/me`。

---

## 七、影响面

- 改动集中在 `frontend/js/app.js`（路由/事件委托/shell/登录）+ `frontend/css/app.css`（面包屑移动端规则）两个文件；
- **不涉及后端**，接口与数据不动；
- 现有 e2e 77 条里涉及 `.cb-back`、`go-back`、退出登录的断言需要同步调整；
- 建议修完补一节导航专项断言（双端 14 页 × 返回去向 + 收藏不跳页 + 登录回跳）。

---

## 八、修复结果（2026-11-15 16:10，cave 拍板「回父页面＋全部修完」）

### 改动

| 问题 | 修法 | 文件 |
|---|---|---|
| P0-1 手机双返回 | 手机隐藏 `.crumb-bar`，只留顶栏一条；顶栏返回改用 `parentOf()` | app.css / app.js |
| P0-2 返回跳 about:blank | 全面弃用 `history.back()`；新增 `parentOf(h)` 按路由推导父级（详情→来处列表、卖家→上一页、聊天/通知→消息、设置/订单/编辑→个人中心、其余→首页） | app.js |
| P0-3 登录页留在历史 | 登录成功/发布保存改用 `history.replaceState`（`replaceHash()`）；`loginPage()` 检测到已登录直接跳走 | app.js |
| P0-4 卡片内按钮被跳转吞掉 | 事件委托里先判断「更近的动作元素」，只有点卡片本体才跳转 | app.js |
| P1-5 登录后双重渲染 | 去掉手动 `route()`，`replaceHash()` 只渲染一次 | app.js |
| P1-7 编辑保存后返回回编辑页 | 保存后 `replaceHash("#/goods/{id}")`，并把父级设为 `#/me` | app.js |
| P1-8 手机顶栏返回固定首页 | 改走 `parentOf()` | app.js |
| P1-9 桌面各页顶部高度不一 | 页签行在所有站点页渲染，`.page` 统一 `padding-top:128px` | app.js / app.css |
| **新发现** 聊天页桌面无任何出口 | 恢复 `.chat-top .back`（原被 `display:none` 隐藏）；聊天是全屏 raw 布局，这条是唯一出口 | app.css |
| P2-11 通知点不动 | 正文里带 `O##` / `G##` 的通知直接跳订单/商品，并标「点开查看」 | app.js / app.css |
| P2-12 手机收藏不可见 | 手机端 `.gcard .glove` 常显 | app.css |
| P2-13 `#/credit` 与 `#/me` 重复 | `#/credit` 归并为 `#/me`（replaceState） | app.js |
| P2-14 同页重渲染跳顶 | 只有 hash 变化才 `scrollTo(0,0)` | app.js |
| 详情底部操作条挤成一团 | 举报改文字按钮；桌面操作条收成 1000px 悬浮条、按钮定宽右对齐 | app.css |

### 验证

- **导航专项 41/41**：手机 8 类页面各只有一条返回、面包屑全隐藏；5 个直达页面返回均回父级且不出站；
  筛选态进详情后返回保留筛选；卖家主页→详情→首页两级返回正确；未登录→登录→设置→返回=`#/me`；
  已登录访问登录页自动跳走；点收藏不跳页且有「已加入收藏」反馈；登录后首页只请求一轮（2 次）；
  编辑保存后返回=`#/me`；手机收藏可见；通知可点且跳到 `#/order/O02`；桌面 6 页内容起始位置全为 128px。
- **e2e 83/83**（新增 `[10.5] 导航与返回` 6 条），脚本异常 0 条。
- **接口冒烟 82/82**（顺带修了 smoke 被 `HTTP_PROXY` 拦成本机 502 的问题）。
- 截图：`artifacts/screenshots/nav2-01-mobile-detail.png`（单返回）、`nav2-05-desktop-detail-bar.png`（操作条）、
  `nav2-02-desktop-messages.png`（统一双行导航）。

### 遗留（不在本轮范围）

- 浏览器「后退」键仍会按历史走（这是浏览器行为，不拦截）；页面内的「返回」已全部改为确定性跳转。
- `#/cate` 分类页仍承担「品类入口」职责，若以后要做独立搜索结果页（P05），可把筛选入口收敛过去。
