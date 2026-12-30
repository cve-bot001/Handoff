package edu.neusoft.tongchuangji.config;

import edu.neusoft.tongchuangji.common.BizException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.util.List;

/**
 * 登录拦截器。
 *
 * 职责只有一件：确认「这次请求是谁发的」。
 * 身份只认服务端会话里存的那个用户 id —— 请求体里写什么都不算数。
 *
 * 关于访客放行（S01：不进登录也能浏览商品）：
 * 放行的判据是「只读 + 这条路径本来就对访客开放」，两个条件同时满足才放行。
 * 早先的写法是把整条路径（如 /api/goods/**）从拦截器里排除掉，那样会连
 * POST /api/goods（发布）一起放进门 —— 结果是未登录的发布请求会先跑到参数校验，
 * 拿回一个 400「标题太短」，而不是 401「还没登录」。对错都说不清楚。
 * 现在按方法区分：读放行、写一律先要身份，报错的第一句就是「还没登录」。
 */
@Component
public class AuthInterceptor implements HandlerInterceptor {

    public static final String ATTR_UID = "TCJ_CURRENT_UID";

    /** 对访客开放「读」的路径前缀（写操作不在此列，必须带身份） */
    private static final List<String> PUBLIC_READ_PREFIX = List.of(
            "/api/health",
            "/api/meta/",
            "/api/goods",
            "/api/wants",
            "/api/users/"
    );

    @Value("${app.session-user-key}")
    private String sessionKey;

    private final edu.neusoft.tongchuangji.repository.UserRepository users;

    public AuthInterceptor(edu.neusoft.tongchuangji.repository.UserRepository users) {
        this.users = users;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        Object uid = request.getSession(false) == null
                ? null
                : request.getSession(false).getAttribute(sessionKey);

        if (uid == null && !isPublicRead(request)) {
            throw BizException.unauthorized();
        }
        if (uid != null) {
            String userId = uid.toString();
            // BR17：封禁即时生效——已登录的会话也不能继续操作（解禁后无需重新登录即可恢复）
            var u = users.findById(userId).orElse(null);
            if (u != null && u.banned()) {
                throw new BizException(edu.neusoft.tongchuangji.common.ErrorCodes.ACCOUNT_BANNED,
                        "账号已被封禁：" + (u.banReason() == null ? "违反平台规则" : u.banReason()),
                        org.springframework.http.HttpStatus.FORBIDDEN);
            }
            request.setAttribute(ATTR_UID, userId);
        }
        return true;
    }

    private boolean isPublicRead(HttpServletRequest request) {
        String method = request.getMethod();
        if (!"GET".equals(method) && !"HEAD".equals(method)) {
            return false;
        }
        String path = request.getRequestURI();
        return "/api/market".equals(path) || PUBLIC_READ_PREFIX.stream().anyMatch(path::startsWith);
    }
}
