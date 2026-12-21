package edu.neusoft.tongchuangji.common;

import java.util.List;

/**
 * BR04：面交地点只能选校内公共地点，不接受自定义任意地址。
 * 这里集中登记可选地点；前端通过 /api/meta/meet-places 拉取，后端下单时再校验一次。
 */
public final class MeetPlaces {

    private MeetPlaces() {
    }

    public static final List<String> ALL = List.of(
            "图书馆一楼大厅",
            "图书馆门口",
            "一食堂门口",
            "二食堂门口",
            "三食堂门口",
            "教学楼 A 座门口",
            "体育馆东门",
            "六号楼楼下");

    public static boolean isPublic(String place) {
        return place != null && ALL.contains(place.trim());
    }

    public static String suggest() {
        return String.join(" · ", ALL);
    }
}
