package edu.neusoft.tongchuangji.ws;

/**
 * 一次实时推送意图：给某个用户（uid）推送一种类型（type）的消息体（payload）。
 *
 * 为什么用 Spring 事件而不是让 Service 直接依赖 WsHub：
 * 通知写入点散落在 MeRepository / OrderService / OrderExpiryJob / AdminService 等十多处，
 * 若每处都注入 WsHub，会形成「仓库 → 传输层」的反向依赖，还容易在事务未提交时推送。
 * 发事件后由 WsHub 监听并广播，业务代码只管发「有事发生了」，不关心谁在线、怎么投递。
 */
public record RealtimeEvent(String uid, String type, Object payload) {

    public static final String NOTICE = "notice";
    public static final String CHAT = "chat";
    public static final String ORDER = "order";
}
