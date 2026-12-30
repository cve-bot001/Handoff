/* ============================================================
 * 同窗集 · WebSocket 实时客户端
 *
 * 设计口径：
 *   ① 握手只带浏览器 Cookie，服务端从 Redis 会话取 uid 鉴权，前端不传身份参数；
 *   ② 长连接只做「叫醒」：收到 chat / notice 后让 app.js 回源拉库，消息仍以数据库为准；
 *   ③ 5 秒轮询保留为降级兜底——WS 断开或服务端不支持时聊天照样能用，
 *      这正是把「轮询」升级为「长连接」时最稳的过渡方式，不牺牲任何既有行为。
 * ============================================================ */
(function (global) {
  "use strict";

  var socket = null;
  var manualClose = false;
  var retryDelay = 2000;
  var retryTimer = null;
  var pingTimer = null;

  function url() {
    var proto = location.protocol === "https:" ? "wss:" : "ws:";
    return proto + "//" + location.host + "/ws";
  }

  function clearTimers() {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
  }

  function hook(name) {
    return global.__tcj && typeof global.__tcj[name] === "function"
      ? global.__tcj[name] : null;
  }

  function onMessage(ev) {
    var msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    var type = msg.type;
    var payload = msg.payload || {};
    if (type === "hello") {
      retryDelay = 2000;
      var s = hook("onWsStatus"); if (s) s(true);
      return;
    }
    if (type === "pong") return;
    if (type === "chat") {
      // 正在看这个会话就立刻增量刷新；否则只刷新未读角标
      var sync = hook("syncChat");
      var badges = hook("refreshBadges");
      if (payload.convId && location.hash === "#/chat/" + payload.convId && sync) sync();
      else if (badges) badges();
      return;
    }
    if (type === "notice") {
      var b = hook("refreshBadges");
      if (b) b();
      var so = hook("syncOrder");
      if (so) so();
    }
  }

  function scheduleReconnect() {
    if (manualClose || retryTimer) return;
    retryTimer = setTimeout(function () {
      retryTimer = null;
      connect();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 1.6, 30000);
  }

  function connect() {
    if (manualClose) return;
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
    try {
      socket = new WebSocket(url());
    } catch (e) {
      scheduleReconnect();
      return;
    }
    socket.onopen = function () {
      retryDelay = 2000;
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(function () {
        if (socket && socket.readyState === WebSocket.OPEN) socket.send("ping");
      }, 25000);
    };
    socket.onmessage = onMessage;
    socket.onerror = function () { /* onclose 统一处理重连 */ };
    socket.onclose = function () {
      clearTimers();
      var s = hook("onWsStatus"); if (s) s(false);
      socket = null;
      scheduleReconnect();
    };
  }

  function disconnect() {
    manualClose = true;
    clearTimers();
    if (socket) {
      try { socket.close(); } catch (e) {}
      socket = null;
    }
  }

  /** 登录/启动后按当前登录态决定是否建连 */
  function sync(loggedIn) {
    if (loggedIn) {
      manualClose = false;
      connect();
    } else {
      disconnect();
    }
  }

  function connected() {
    return !!socket && socket.readyState === WebSocket.OPEN;
  }

  global.TCJ_WS = {
    connect: connect,
    disconnect: disconnect,
    sync: sync,
    connected: connected
  };
})(window);
