/* ============================================================
 * api.js —— 同窗集前端与后端的唯一通道
 *
 * 三件事说清楚：
 * 1) 身份不靠前端声明。会话 cookie 由浏览器自动带上（credentials: same-origin），
 *    前端任何地方都不写「我是 U01」——后端只认会话里存的那个 id。
 * 2) 统一响应体 {code, message, data}：code === 0 才算成功，成功直接把 data 交给调用方；
 *    失败一律抛 ApiError（带 HTTP status + 业务 code + message + data），
 *    这样「401 未登录」「403 未认证」「402 支付失败」「409 状态冲突」在调用处能分开处理。
 * 3) 校验失败时 data 是 {字段: 提示}，前端据此把红字点名字段（不是笼统一句「操作失败」）。
 * ============================================================ */
(function () {
  "use strict";

  /* 同源部署：后端把 ../frontend 当静态资源托管，所以直接写 /api/... 即可 */
  var BASE = "";

  function ApiError(status, code, message, data) {
    var e = new Error(message || "请求失败");
    e.name = "ApiError";
    e.status = status;   // HTTP 状态码（401 / 402 / 403 / 404 / 409 / 500 / 0）
    e.code = code;       // 业务码
    e.data = data == null ? null : data;
    e.isAuth = status === 401;
    e.isPayFail = status === 402;
    return e;
  }

  function query(params) {
    if (!params) return "";
    var parts = [];
    Object.keys(params).forEach(function (k) {
      var v = params[k];
      if (v === undefined || v === null || v === "") return;
      parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
    });
    return parts.length ? "?" + parts.join("&") : "";
  }

  function request(method, path, body) {
    var url = BASE + path;
    var init = {
      method: method,
      headers: { "Accept": "application/json" },
      credentials: "same-origin"   // 会话 cookie 跟着走
    };
    if (body instanceof FormData) {
      init.body = body;            // 上传图片：让浏览器自己设 multipart 边界，别手工拼
    } else if (body !== undefined) {
      init.headers["Content-Type"] = "application/json;charset=UTF-8";
      init.body = JSON.stringify(body);
    }

    return fetch(url, init).then(function (res) {
      var ct = res.headers.get("content-type") || "";
      var parsed = ct.indexOf("application/json") >= 0
        ? res.json().catch(function () { return null; })
        : res.text().then(function (t) { return { code: res.status, message: String(t || "").slice(0, 200), data: null }; });

      return parsed.then(function (payload) {
        if (res.ok && payload && payload.code === 0) {
          return payload.data;
        }
        var msg = (payload && payload.message) ? payload.message
          : ("请求失败（HTTP " + res.status + "）");
        throw ApiError(res.status, payload ? payload.code : res.status, msg,
          payload ? payload.data : null);
      });
    }, function () {
      // 网络层就断了：最常见的原因是后端没起来，直接把地址说出来，省得来回猜
      throw ApiError(0, 0, "连不上服务器（" + url + "）——确认后端是否已启动", null);
    });
  }

  window.api = {
    ApiError: ApiError,

    get: function (path, params) { return request("GET", path + query(params)); },
    post: function (path, body) { return request("POST", path, body === undefined ? {} : body); },

    /* ---------- 身份（验证码登录已按 cave 2026-10-19 的要求整体移除，只留密码登录与注册） ---------- */
    auth: {
      me: function () { return request("GET", "/api/auth/me"); },
      login: function (phone, password) { return request("POST", "/api/auth/login", { phone: phone, password: password }); },
      register: function (payload) { return request("POST", "/api/auth/register", payload); },
      logout: function () { return request("POST", "/api/auth/logout"); },
      verify: function (payload) { return request("POST", "/api/auth/verify", payload); },
      changePassword: function (oldPassword, newPassword) {
        return request("POST", "/api/auth/password", { oldPassword: oldPassword, newPassword: newPassword });
      }
    },

    /* ---------- 元数据 ---------- */
    categories: function () { return request("GET", "/api/meta/categories"); },
    meetPlaces: function () { return request("GET", "/api/meta/meet-places"); },

    /* ---------- 商品 ---------- */
    market: function (params) { return request("GET", "/api/market" + query(params)); },

    goods: {
      /** 商品流：分类 / 标签 / 关键词 / 状态 / 卖家 / 排序 / 分页，一次请求全支持 */
      list: function (params) { return request("GET", "/api/goods" + query(params)); },
      detail: function (id) { return request("GET", "/api/goods/" + encodeURIComponent(id)); },
      publish: function (payload) { return request("POST", "/api/goods", payload); },
      update: function (id, payload) { return request("PUT", "/api/goods/" + encodeURIComponent(id), payload); },
      remove: function (id) { return request("DELETE", "/api/goods/" + encodeURIComponent(id)); },
      changeStatus: function (id, status) { return request("POST", "/api/goods/" + encodeURIComponent(id) + "/status", { status: status }); },
      /** 补图（BR07）：「待补图」的商品补到有图就自动回「在售」 */
      addImages: function (id, images) { return request("POST", "/api/goods/" + encodeURIComponent(id) + "/images", { images: images }); }
    },

    /* ---------- 商品图上传 ---------- */
    uploads: function (file) {
      var fd = new FormData();
      fd.append("file", file);
      return request("POST", "/api/uploads", fd);
    },

    /* ---------- 会话与消息 ---------- */
    conversations: {
      list: function () { return request("GET", "/api/conversations"); },
      messages: function (id) { return request("GET", "/api/conversations/" + encodeURIComponent(id) + "/messages"); },
      send: function (id, text) { return request("POST", "/api/conversations/" + encodeURIComponent(id) + "/messages", { text: text }); },
      bargain: function (id, price, goodsId) { return request("POST", "/api/conversations/" + encodeURIComponent(id) + "/bargain", { price: price, goodsId: goodsId }); },
      accept: function (id, messageId) {
        return request("POST", "/api/conversations/" + encodeURIComponent(id) + "/bargain/" + encodeURIComponent(messageId) + "/accept", {});
      },
      open: function (goodsId) { return request("POST", "/api/conversations/open", { goodsId: goodsId }); },
      openWant: function (wantId) { return request("POST", "/api/conversations/open", { wantId: wantId }); }
    },

    /* ---------- 订单（含模拟支付） ---------- */
    orders: {
      list: function (role) { return request("GET", "/api/orders" + query({ role: role || "all" })); },
      detail: function (id) { return request("GET", "/api/orders/" + encodeURIComponent(id)); },
      create: function (goodsId, meetPlace, meetAt, offerId) {
        return request("POST", "/api/orders", { goodsId: goodsId, meetPlace: meetPlace, meetAt: meetAt, offerId: offerId });
      },
      /** 成功 → 200 的 PayResult；失败 → 402，由调用方 catch（e.isPayFail）走「失败回执 + 重试」 */
      pay: function (id, method) { return request("POST", "/api/orders/" + encodeURIComponent(id) + "/pay", { method: method }); },
      payments: function (id) { return request("GET", "/api/orders/" + encodeURIComponent(id) + "/payments"); },
      confirm: function (id) { return request("POST", "/api/orders/" + encodeURIComponent(id) + "/confirm", {}); },
      remind: function (id) { return request("POST", "/api/orders/" + encodeURIComponent(id) + "/remind", {}); },
      cancel: function (id, reason) { return request("POST", "/api/orders/" + encodeURIComponent(id) + "/cancel", { reason: reason || null }); },
      review: function (id, stars, text) {
        return request("POST", "/api/orders/" + encodeURIComponent(id) + "/review", { stars: stars, text: text || null });
      }
    },

    /* ---------- 我的 ---------- */
    me: {
      view: function () { return request("GET", "/api/me"); },
      goods: function (params) { return request("GET", "/api/me/goods" + query(params)); },
      favorites: function () { return request("GET", "/api/me/favorites"); },
      toggleFavorite: function (goodsId) { return request("POST", "/api/me/favorites/" + encodeURIComponent(goodsId), {}); },
      notices: function () { return request("GET", "/api/me/notices"); },
      markNoticesRead: function () { return request("POST", "/api/me/notices/read", {}); },
      report: function (targetType, targetId, reason, detail) {
        return request("POST", "/api/me/reports", {
          targetType: targetType, targetId: targetId, reason: reason, detail: detail
        });
      },
      reports: function () { return request("GET", "/api/me/reports"); },
      credit: function () { return request("GET", "/api/me/credit"); },
      settings: function () { return request("GET", "/api/me/settings"); },
      updateSettings: function (payload) { return request("POST", "/api/me/settings", payload); },
      updateCampus: function (campus) { return request("POST", "/api/me/campus", { campus: campus }); },
      deleteAccount: function () { return request("POST", "/api/me/delete", {}); },
      feedback: function (text) { return request("POST", "/api/me/feedback", { text: text }); }
    },

    /* ---------- 管理端（P20—P22，仅内置管理员；普通用户请求一律 403） ---------- */
    admin: {
      todos: function () { return request("GET", "/api/admin/todos"); },
      reviewGoods: function (id, approve, reason) {
        return request("POST", "/api/admin/goods/" + encodeURIComponent(id) + "/review",
          { approve: !!approve, reason: reason || null });
      },
      report: function (id) { return request("GET", "/api/admin/reports/" + encodeURIComponent(id)); },
      handleReport: function (id, payload) {
        return request("POST", "/api/admin/reports/" + encodeURIComponent(id) + "/handle", payload);
      },
      users: function (params) { return request("GET", "/api/admin/users" + query(params)); },
      user: function (id) { return request("GET", "/api/admin/users/" + encodeURIComponent(id)); },
      banUser: function (id, payload) {
        return request("POST", "/api/admin/users/" + encodeURIComponent(id) + "/ban", payload);
      },
      unbanUser: function (id) {
        return request("POST", "/api/admin/users/" + encodeURIComponent(id) + "/unban", {});
      },
      audits: function (params) { return request("GET", "/api/admin/audits" + query(params)); }
    },

    /* ---------- 用户与求购 ---------- */
    userCredit: function (id) { return request("GET", "/api/users/" + encodeURIComponent(id) + "/credit"); },
    wants: function () { return request("GET", "/api/wants"); },
    previewWant: function (id) { return request("GET", "/api/me/wants/" + encodeURIComponent(id) + "/matches"); },
    wantAlert: function (id, enabled, revision) {
      return request("PUT", "/api/me/wants/" + encodeURIComponent(id) + "/alert", { enabled: enabled, revision: revision });
    },
    publishWant: function (payload) { return request("POST", "/api/wants", payload); },
    setWantOpen: function (id, open) {
      return request("PUT", "/api/wants/" + encodeURIComponent(id) + "/status", { open: open });
    },
    updateWant: function (id, payload) { return request("PUT", "/api/wants/" + encodeURIComponent(id), payload); },
    closeWant: function (id) { return request("POST", "/api/wants/" + encodeURIComponent(id) + "/close", {}); }
  };
})();
