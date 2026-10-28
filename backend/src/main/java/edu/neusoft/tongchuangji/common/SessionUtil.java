package edu.neusoft.tongchuangji.common;

import jakarta.servlet.http.HttpSession;

/**
 * 会话工具：登录态的读与写都收在这里，避免各处散落魔法字符串。
 */
public final class SessionUtil {

    /** 会话里只放用户 id（U01…），其余信息一律现查数据库，保证「身份来自服务端」 */
    public static final String KEY_UID = "TCJ_UID";

    private SessionUtil() {
    }

    public static void login(HttpSession session, String userId) {
        session.setAttribute(KEY_UID, userId);
    }

    public static void logout(HttpSession session) {
        session.invalidate();
    }

    /** 拦截器已保证登录态存在；这里再兜一层，便于 Service 单测直接调用 */
    public static String currentUserId(HttpSession session) {
        Object uid = session == null ? null : session.getAttribute(KEY_UID);
        if (uid == null) {
            throw BizException.unauthorized();
        }
        return uid.toString();
    }

    public static String currentUserIdOrNull(HttpSession session) {
        Object uid = session == null ? null : session.getAttribute(KEY_UID);
        return uid == null ? null : uid.toString();
    }
}
