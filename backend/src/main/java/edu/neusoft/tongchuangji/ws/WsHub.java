package edu.neusoft.tongchuangji.ws;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 实时推送中心：连接注册表 ＋ 本地投递 ＋ Redis Pub/Sub 跨实例广播。
 *
 * 为什么广播要绕一圈 Redis：
 * 单实例时直接写给本进程的 WebSocketSession 就够了，但一旦起两个 jar（8081 / 8082），
 * A 用户连在实例 1、B 用户连在实例 2，实例 1 若只投本地，B 永远收不到消息。
 * 所以每条推送先投本实例，再 publish 到 Redis 频道；其它实例订阅后投给连在自己身上的用户。
 * 消息带 origin=实例编号，订阅端跳过自己发的那条，避免重复。
 *
 * 消息仍以数据库为准：WebSocket 只负责「叫醒前端来拉」，不承载可靠消息存储。
 */
@Component
public class WsHub extends TextWebSocketHandler {

    private static final Logger log = LoggerFactory.getLogger(WsHub.class);

    /** Redis Pub/Sub 频道：跨实例广播实时事件 */
    public static final String CHANNEL = "tcj:ws:pubsub";

    private final StringRedisTemplate redis;
    private final ObjectMapper json;
    private final String instanceId = UUID.randomUUID().toString();

    /** uid -> 该用户当前所有连接（同一账号可在多标签页登录） */
    private final Map<String, Set<WebSocketSession>> online = new ConcurrentHashMap<>();

    public WsHub(StringRedisTemplate redis, ObjectMapper json) {
        this.redis = redis;
        this.json = json;
    }

    public String instanceId() {
        return instanceId;
    }

    public int onlineUsers() {
        return online.size();
    }

    public int onlineConnections() {
        return online.values().stream().mapToInt(Set::size).sum();
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        String uid = (String) session.getAttributes().get(WsHandshakeInterceptor.ATTR_UID);
        if (uid == null) {
            try { session.close(CloseStatus.POLICY_VIOLATION); } catch (IOException ignored) {}
            return;
        }
        online.computeIfAbsent(uid, k -> ConcurrentHashMap.newKeySet()).add(session);
        send(session, Map.of("type", "hello", "uid", uid, "instance", instanceId));
        log.debug("WS connected uid={} total={}", uid, onlineConnections());
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        String text = message.getPayload();
        if ("ping".equals(text)) {
            send(session, Map.of("type", "pong"));
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        String uid = (String) session.getAttributes().get(WsHandshakeInterceptor.ATTR_UID);
        if (uid != null) {
            Set<WebSocketSession> set = online.get(uid);
            if (set != null) {
                set.remove(session);
                if (set.isEmpty()) online.remove(uid, set);
            }
        }
        log.debug("WS closed uid={} total={}", uid, onlineConnections());
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        log.debug("WS transport error: {}", exception.getMessage());
        try { session.close(CloseStatus.SERVER_ERROR); } catch (IOException ignored) {}
    }

    /** 业务侧发来的实时事件：本地投递 + 跨实例广播 */
    @EventListener
    public void onRealtimeEvent(RealtimeEvent event) {
        push(event.uid(), event.type(), event.payload());
    }

    public void push(String uid, String type, Object payload) {
        if (uid == null) return;
        Map<String, Object> body = new ConcurrentHashMap<>();
        body.put("origin", instanceId);
        body.put("uid", uid);
        body.put("type", type);
        body.put("payload", payload == null ? Map.of() : payload);
        String raw;
        try {
            raw = json.writeValueAsString(body);
        } catch (Exception e) {
            log.warn("WS serialize failed: {}", e.getMessage());
            return;
        }
        deliverLocal(uid, raw);
        try {
            redis.convertAndSend(CHANNEL, raw);
        } catch (Exception e) {
            // Redis 短暂不可用时至少保证本实例投递，不打断主业务
            log.warn("WS pubsub failed: {}", e.getMessage());
        }
    }

    /** 订阅回调：跳过自己发的，其余投给连在本实例的用户 */
    public void deliverRemote(String raw) {
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> body = json.readValue(raw, Map.class);
            if (instanceId.equals(body.get("origin"))) return;
            Object uid = body.get("uid");
            if (uid != null) deliverLocal(uid.toString(), raw);
        } catch (Exception e) {
            log.warn("WS pubsub decode failed: {}", e.getMessage());
        }
    }

    private void deliverLocal(String uid, String raw) {
        Set<WebSocketSession> set = online.get(uid);
        if (set == null || set.isEmpty()) return;
        TextMessage msg = new TextMessage(raw);
        for (WebSocketSession s : set) {
            if (s.isOpen()) send(s, msg);
        }
    }

    private void send(WebSocketSession session, Object payload) {
        try {
            String raw = payload instanceof TextMessage ? ((TextMessage) payload).getPayload()
                    : json.writeValueAsString(payload);
            synchronized (session) {
                if (session.isOpen()) session.sendMessage(new TextMessage(raw));
            }
        } catch (Exception e) {
            log.debug("WS send failed: {}", e.getMessage());
        }
    }
}
