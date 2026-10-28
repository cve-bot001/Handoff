package edu.neusoft.tongchuangji.common;

/**
 * 手机号脱敏。
 *
 * 规则（对应 BR12）：未建立托管关系时，对外只给 138****0000；
 * 订单资金托管后，买卖双方才互相可见完整号码 —— 这一步由 Service 决定是否调用 mask 还是给原号。
 */
public final class PhoneMask {

    private PhoneMask() {
    }

    public static String mask(String phone) {
        if (phone == null || phone.length() < 7) {
            return phone;
        }
        return phone.substring(0, 3) + "****" + phone.substring(phone.length() - 4);
    }
}
