package edu.neusoft.tongchuangji.config;

import edu.neusoft.tongchuangji.repository.AuditLogRepository;
import edu.neusoft.tongchuangji.repository.UserRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * 操作审计拦截器（P23）。
 *
 * 记录所有「写」请求：谁、什么方法、什么路径、来源 IP、结果状态码、耗时。
 * 设计取舍：
 *  - 只记 query string，不读请求体（body 已被 Controller 消费，二次读会拿不到；
 *    且密码字段绝不能进审计表）；
 *  - 在 afterCompletion 里落库 —— 此时状态码已确定，无论成功/失败/抛异常都留痕；
 *  - actor 取 AuthInterceptor 写进 request 的 uid；登录/注册这类「还没身份」的写操作
 *    记成 anonymous（登录动作本身由专门的登录审计覆盖）。
 */
@Component
public class AuditInterceptor implements HandlerInterceptor {

    private static final String ATTR_START = "TCJ_AUDIT_START";

    private final AuditLogRepository audits;
    private final UserRepository users;

    @Value("${app.audit.enabled:true}")
    private boolean enabled;

    public AuditInterceptor(AuditLogRepository audits, UserRepository users) {
        this.audits = audits;
        this.users = users;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (enabled && isWrite(request.getMethod())) {
            request.setAttribute(ATTR_START, System.currentTimeMillis());
        }
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response,
                                Object handler, Exception ex) {
        if (!enabled || !isWrite(request.getMethod())) {
            return;
        }
        Object start = request.getAttribute(ATTR_START);
        int cost = start == null ? 0 : (int) (System.currentTimeMillis() - (Long) start);

        Object uid = request.getAttribute(AuthInterceptor.ATTR_UID);
        String actorId = uid == null ? "anonymous" : uid.toString();
        String actorName = uid == null ? null
                : users.findById(uid.toString()).map(UserRepository.UserRow::nickname).orElse(null);

        String path = request.getRequestURI();
        // 审计接口自身不记，避免「查询审计」把审计表越写越多
        if (path.startsWith("/api/admin/audits")) {
            return;
        }
        String detail = request.getQueryString() == null ? "" : request.getQueryString();
        audits.insert(actorId, actorName, request.getMethod(), path,
                detail, clientIp(request), response.getStatus(), cost);
    }

    private boolean isWrite(String method) {
        return "POST".equals(method) || "PUT".equals(method)
                || "DELETE".equals(method) || "PATCH".equals(method);
    }

    private String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        return request.getRemoteAddr();
    }
}
