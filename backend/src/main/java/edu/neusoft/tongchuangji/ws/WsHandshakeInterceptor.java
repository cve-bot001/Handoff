package edu.neusoft.tongchuangji.ws;

import edu.neusoft.tongchuangji.repository.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;

import java.util.Map;

/**
 * WebSocket 握手鉴权：只认服务端会话里的 uid，杜绝匿名连接与封禁用户连接。
 *
 * 与 AuthInterceptor 同源——都从 HttpSession 的 TCJ_UID 取身份，
 * 因此浏览器带着登录 Cookie 握手即可，前端不用在 URL 里传任何身份参数。
 * 握手失败要写 401 状态码，方便客户端区分「未登录」和「网络断开」。
 */
@Component
public class WsHandshakeInterceptor implements HandshakeInterceptor {

    public static final String ATTR_UID = "TCJ_WS_UID";

    @Value("${app.session-user-key}")
    private String sessionKey;

    private final UserRepository users;

    public WsHandshakeInterceptor(UserRepository users) {
        this.users = users;
    }

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                   WebSocketHandler wsHandler, Map<String, Object> attributes) {
        String uid = null;
        if (request instanceof ServletServerHttpRequest sr) {
            HttpServletRequest req = sr.getServletRequest();
            var session = req.getSession(false);
            if (session != null) {
                Object v = session.getAttribute(sessionKey);
                if (v != null) uid = v.toString();
            }
        }
        if (uid == null) {
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }
        var u = users.findById(uid).orElse(null);
        if (u == null || u.banned()) {
            response.setStatusCode(HttpStatus.FORBIDDEN);
            return false;
        }
        attributes.put(ATTR_UID, uid);
        return true;
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                               WebSocketHandler wsHandler, Exception exception) {
        // 无需处理
    }
}
