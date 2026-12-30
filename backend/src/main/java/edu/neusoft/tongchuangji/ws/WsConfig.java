package edu.neusoft.tongchuangji.ws;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.listener.ChannelTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

/**
 * WebSocket 端点与 Redis Pub/Sub 订阅装配。
 *
 * /ws 与 /api/** 同源，共用浏览器 Cookie；握手鉴权交给 WsHandshakeInterceptor，
 * 因此这里不需要（也不应该）放行匿名连接。
 */
@Configuration
@EnableWebSocket
public class WsConfig implements WebSocketConfigurer {

    private final WsHub hub;
    private final WsHandshakeInterceptor handshake;

    @Value("${app.ws.enabled:true}")
    private boolean enabled;

    @Value("${app.ws.path:/ws}")
    private String path;

    public WsConfig(WsHub hub, WsHandshakeInterceptor handshake) {
        this.hub = hub;
        this.handshake = handshake;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        if (!enabled) return;
        registry.addHandler(hub, path)
                .addInterceptors(handshake)
                .setAllowedOriginPatterns("*");
    }

    /** 订阅跨实例广播频道：别的实例推来的消息投给连在本实例的用户 */
    @Bean
    public RedisMessageListenerContainer wsPubSubContainer(RedisConnectionFactory cf) {
        RedisMessageListenerContainer c = new RedisMessageListenerContainer();
        c.setConnectionFactory(cf);
        c.addMessageListener((message, channel) -> {
            String raw = new String(message.getBody(), java.nio.charset.StandardCharsets.UTF_8);
            hub.deliverRemote(raw);
        }, new ChannelTopic(WsHub.CHANNEL));
        return c;
    }
}
