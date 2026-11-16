package edu.neusoft.tongchuangji.dto;

import java.util.List;

/**
 * 个人中心聚合视图：一次请求把首屏要的都拿走，避免进页面就连发五六个请求。
 */
public record MeView(UserView user, UserView.Stats stats, List<Notice> notices,
                     int unreadNotices, int unreadMessages) {

    public record Notice(String id, String text, boolean read, String atText) {
    }
}
