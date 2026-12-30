/* 校园行情只读 /api/market。按需载入本地 ECharts，保留逐日文字明细。 */
(function () {
  "use strict";

  var library;
  var days = 30, anchor = "today";
  var palette = ["#00ba70", "#ffd43b", "#ff7966", "#7c9cf5", "#c29bf2"];
  var ink = "#171716";

  function loadCharts() {
    if (window.echarts) return Promise.resolve(window.echarts);
    if (!library) library = new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = "vendor/echarts-5.6.0/echarts.min.js";
      script.onload = function () { resolve(window.echarts); };
      script.onerror = function () { library = null; script.remove(); reject(new Error("图表加载失败")); };
      document.head.appendChild(script);
    });
    return library;
  }

  function mount(root, helpers) {
    var esc = helpers.esc, money = helpers.money;
    var charts = [], serial = 0;
    var observer = new ResizeObserver(function () {
      charts.forEach(function (chart) { chart.resize(); });
    });
    function clear() {
      observer.disconnect();
      charts.forEach(function (chart) { chart.dispose(); });
      charts = [];
    }
    function draw(echarts, report) {
      function plot(selector, option) {
        var box = root.querySelector(selector);
        var chart = echarts.init(box, null, { renderer: "svg" });
        charts.push(chart);
        chart.setOption(Object.assign({
          color: palette, animation: !matchMedia("(prefers-reduced-motion: reduce)").matches,
          animationDuration: 420, textStyle: { fontFamily: "inherit", color: ink },
          tooltip: { trigger: "item", renderMode: "richText", confine: true, borderWidth: 2 }
        }, option));
        observer.observe(box);
      }

      plot("#market-trend", {
        grid: { left: 30, right: 21, top: 16, bottom: 32 },
        tooltip: { trigger: "axis", renderMode: "richText", confine: true, borderColor: ink, borderWidth: 2 },
        xAxis: {
          type: "category", boundaryGap: false, data: report.daily.map(function (d) { return d.date.slice(5); }),
          axisLine: { lineStyle: { color: ink, width: 2 } }, axisTick: { show: false },
          axisLabel: { hideOverlap: true, color: "#474640", fontSize: 11, showMinLabel: true, showMaxLabel: true }
        },
        yAxis: {
          type: "value", min: 0, minInterval: 1, splitNumber: 4, max: report.count ? null : 4,
          splitLine: { lineStyle: { type: "dashed", color: "#dad5c9" } }
        },
        series: [{
          type: "line", name: "成交单数", data: report.daily.map(function (d) { return d.count; }),
          symbol: "circle", symbolSize: report.daily.length > 30 ? 5 : 8, showSymbol: report.daily.length <= 7,
          lineStyle: { color: "#007848", width: 3 }, itemStyle: { borderColor: ink, borderWidth: 1.5, color: "#00ce78" },
          areaStyle: { color: "#a8f0cf", opacity: 0.6 }, emphasis: { scale: 1.5 }
        }]
      });
      plot("#market-share", {
        title: { text: report.count + " 单", left: "center", top: "42%", textStyle: { fontSize: 21, fontWeight: 900, color: ink } },
        series: [{
          type: "pie", radius: ["57%", "86%"], label: { show: false }, stillShowZeroSum: false,
          emptyCircleStyle: { color: "#f3ecdf" }, minShowLabelAngle: 15,
          data: report.categories.map(function (c, i) {
            return { name: c.name, value: c.count, itemStyle: { color: palette[i % palette.length], borderColor: ink, borderWidth: 2 } };
          }).filter(function (v) { return v.value > 0; })
        }]
      });
    }

    function controls(report) {
      var dates = report.start + " 至 " + report.end;
      var history = anchor === "latest";
      return '<header class="market-bar"><div><h1>校园行情</h1><p>' + (history ? "历史区间 · " : "") +
        esc(dates) + '</p></div><div class="market-actions"><div class="market-range" role="group" aria-label="统计天数">' +
        [7, 30, 90].map(function (d) {
          return '<button data-days="' + d + '" aria-pressed="' + (days === d) + '">' + d + ' 天</button>';
        }).join("") + '</div><button class="btn ghost sm" data-market-refresh>刷新</button></div></header>' +
        (history ? '<div class="market-tip">当前截止到最近成交日。<button data-anchor="today">回到今天 ↗</button></div>'
          : !report.count ? '<div class="market-tip">近 ' + days + ' 天暂无完成的订单。' +
            (report.lastDay ? '<button data-anchor="latest">查看截至 ' + esc(report.lastDay) + ' 的成交 ↗</button>' :
              '<button data-nav="#/home" data-home-reset>去逛集市 ↗</button>') + '</div>' : "");
    }

    function markup(r) {
      var stock = r.categories.reduce(function (n, c) { return n + c.available; }, 0);
      var cards = [["完成交易", r.count, "单"], ["成交总额", money(r.amount), "模拟"],
        ["其中免费赠送", r.gifts, "单"], ["当前在售", stock, "件"]];
      var ratios = r.categories.map(function (c, i) {
        return '<li><i style="background:' + palette[i % palette.length] + '"></i><span>' + esc(c.name) + '</span>' +
          '<b>' + c.count + ' 单</b><strong>' + (r.count ? (100 * c.count / r.count).toFixed(1) + "%" : "—") + '</strong></li>';
      }).join("");
      var stockRows = r.categories.map(function (c) {
        var refs = r.references.filter(function (v) { return v.categoryId === c.id; });
        var samples = refs.map(function (v) {
          return '<li><span>' + esc(v.tag) + ' · ' + v.samples + ' 笔</span><b>' +
            (v.median == null ? "样本不足" : money(v.median)) + '</b></li>';
        }).join("");
        return '<div class="col"><article class="market-stock"><h3>' + esc(c.name) + '</h3>' +
          (samples ? '<ul>' + samples + '</ul>' : '<p>暂无带标签的付费成交</p>') +
          (c.available ? '<button class="btn ghost sm" data-market-cat="' + esc(c.id) + '">看在售 ' + c.available + ' 件 ↗</button>'
            : '<button class="btn ghost sm" data-nav="#/wants">暂无在售 · 去求购 ↗</button>') + '</article></div>';
      }).join("");
      return controls(r) +
        '<section class="row row-cols-2 row-cols-md-4 g-3 market-kpis">' + cards.map(function (card) {
          return '<div class="col"><div><span>' + card[0] + '</span><strong>' + card[1] + '<small>' + card[2] + '</small></strong></div></div>';
        }).join("") + '</section>' +
        '<div class="row g-3 market-plots"><section class="col-12 col-lg-7"><div class="market-paper">' +
        '<h2>每日成交量 <small>单位 · 单</small></h2><div id="market-trend" role="img" aria-label="每日成交折线图，下方可展开逐日明细"></div>' +
        '<details><summary>逐日明细</summary><ol>' + r.daily.map(function (d) {
          return '<li><span>' + esc(d.date) + '</span><b>' + d.count + ' 单</b></li>';
        }).join("") + '</ol></details></div></section>' +
        '<section class="col-12 col-lg-5"><div class="market-paper"><h2>成交分类占比</h2>' +
        '<div id="market-share" role="img" aria-label="按成交单数统计的分类环图"></div><ul class="market-legend">' + ratios +
        '</ul></div></section></div><p class="market-foot">按模拟放款日期统计，仅计已完成且未退款的订单。当前在售件数随库存变化。</p>' +
        '<div class="market-reference"><h2>二手成交参考价</h2><p>同分类、同标签满 3 笔付费成交才显示中位价。版本和成色会影响价格。</p>' +
        '<div class="row row-cols-1 row-cols-md-3 g-3">' + stockRows + '</div></div>';
    }

    function refresh() {
      var n = ++serial;
      function current() { return n === serial && root.isConnected; }
      root.setAttribute("aria-busy", "true");
      api.market({ days: days, anchor: anchor }).then(function (report) {
        if (!current()) return;
        clear();
        root.innerHTML = markup(report);
        root.setAttribute("aria-busy", "false");
        loadCharts().then(function (echarts) {
          if (current()) draw(echarts, report);
        }).catch(function () {
          if (!current()) return;
          clear();
          root.querySelectorAll('[role="img"]').forEach(function (el) { el.hidden = true; });
          root.querySelector("details").open = true;
          root.querySelector(".market-plots").insertAdjacentHTML("beforebegin",
            '<div class="market-tip">图表加载失败，已显示明细。<button data-market-refresh>重试</button></div>');
        });
      }).catch(function (e) {
        if (!current()) return;
        clear();
        root.setAttribute("aria-busy", "false");
        root.innerHTML = helpers.error(e);
      });
    }

    root.addEventListener("click", function (e) {
      var btn = e.target.closest("button");
      if (!btn) return;
      if (btn.dataset.days) days = Number(btn.dataset.days);
      else if (btn.dataset.anchor) anchor = btn.dataset.anchor;
      else if (btn.dataset.marketCat) { helpers.browse(btn.dataset.marketCat); return; }
      else if (!btn.hasAttribute("data-market-refresh")) return;
      refresh();
    });
    refresh();
    return function () { serial++; anchor = "today"; clear(); };
  }
  window.MarketPage = { mount: mount };
})();
