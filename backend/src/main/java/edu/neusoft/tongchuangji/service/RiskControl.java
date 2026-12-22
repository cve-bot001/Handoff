package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.Fmt;
import edu.neusoft.tongchuangji.repository.GoodsRepository;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * 内容风控（第一版，规则式）。
 *
 * 入口只有几个「判断」，不替业务做决定：
 *  - 商品发布/编辑：违规词、站外引流词、异常低价 → 交人工审核（pendingReview），不直接进商品流；
 *  - 详情页：异常低价给「价格异常，请注意核实」（S33）；
 *  - 评价：违规 / 辱骂词 → 拦截并点出命中的词（S30 异常验收）；
 *  - 聊天：站外引流关键词 → 只提示不拦截（S33，避免误伤正常交流）。
 */
@Service
public class RiskControl {

    /** 违禁 / 违规（校园场景）词：命中就进人工审核，不直接拦提交 */
    private static final List<String> PROHIBITED_WORDS = List.of(
            "代考", "替考", "代写", "包过", "卖答案", "答案出售", "刷单", "假证", "假币", "假发票",
            "仿真枪", "管制刀具", "迷药", "催情", "赌博", "外挂", "代练", "香烟", "电子烟", "处方药", "翻墙软件");

    /** 评价里的辱骂词：直接拦截（S30） */
    private static final List<String> ABUSE_WORDS = List.of(
            "傻逼", "脑残", "去死", "妈的", "操你", "草泥马", "贱人", "滚蛋");

    /** 站外引流 / 私下转账词：商品里触发审核，聊天里只提示 */
    private static final List<String> OFFSITE_WORDS = List.of(
            "加微信", "加我微信", "微信号", "微信转账", "微信支付", "加qq", "qq号", "加v", "vx",
            "支付宝转账", "银行卡转账", "私下转账", "扫码转账", "脱离平台", "站外交易", "线下转账");

    /** 低于同类商品中位价的这个比例才算「显著偏低」；0 元赠送合法，不判 */
    private static final BigDecimal LOW_PRICE_RATIO = new BigDecimal("0.10");

    private final GoodsRepository goods;

    public RiskControl(GoodsRepository goods) {
        this.goods = goods;
    }

    /** 商品标题/描述里命中的违规或引流词（去重，按词表顺序） */
    public List<String> goodsRiskWords(String title, String desc) {
        String all = ((title == null ? "" : title) + " " + (desc == null ? "" : desc)).toLowerCase();
        List<String> hit = new ArrayList<>();
        for (String w : PROHIBITED_WORDS) {
            if (all.contains(w.toLowerCase()) && !hit.contains(w)) hit.add(w);
        }
        for (String w : OFFSITE_WORDS) {
            if (all.contains(w.toLowerCase()) && !hit.contains(w)) hit.add(w);
        }
        return hit;
    }

    /**
     * 异常低价：返回可展示的提示文案，正常返回 null。
     * 规则：同类非零价格的中位价（偶数个取中间两数的平均）× 10% 为下限；
     * 样本少于 3 件不判（数据不足不硬判）。
     */
    public String lowPriceTip(String catId, BigDecimal price) {
        if (price == null || price.compareTo(BigDecimal.ZERO) <= 0) return null;
        // 复制成可变列表再排序：不能假设 repository 返回的一定是可变 List（不可变 List 会抛 UnsupportedOperationException）
        List<BigDecimal> samples = new ArrayList<>(goods.pricesOfCategory(catId));
        if (samples.size() < 3) return null;
        Collections.sort(samples);
        int n = samples.size();
        BigDecimal median = (n % 2 == 1)
                ? samples.get(n / 2)
                : samples.get(n / 2 - 1).add(samples.get(n / 2))
                        .divide(BigDecimal.valueOf(2), 2, java.math.RoundingMode.HALF_UP);
        if (median.compareTo(BigDecimal.ZERO) <= 0) return null;
        if (price.compareTo(median.multiply(LOW_PRICE_RATIO)) < 0) {
            return "该价格（" + Fmt.money(price) + "）显著低于同类商品中位价（" + Fmt.money(median)
                    + "），请注意核实";
        }
        return null;
    }

    /** 商品发布/编辑的风控扫描：返回命中的原因列表（空 = 正常放行） */
    public List<String> scanGoods(String title, String desc, String catId, BigDecimal price) {
        List<String> reasons = new ArrayList<>();
        List<String> words = goodsRiskWords(title, desc);
        if (!words.isEmpty()) {
            reasons.add("违规关键词「" + String.join("」「", words) + "」");
        }
        if (lowPriceTip(catId, price) != null) {
            reasons.add("价格显著低于同类商品");
        }
        return reasons;
    }

    /** 文本类（评价）：命中违规/辱骂词时返回命中的词（点名用），否则 null */
    public String violationIn(String text) {
        if (text == null || text.isEmpty()) return null;
        String lower = text.toLowerCase();
        for (String w : PROHIBITED_WORDS) {
            if (lower.contains(w.toLowerCase())) return w;
        }
        for (String w : ABUSE_WORDS) {
            if (lower.contains(w)) return w;
        }
        return null;
    }

    /** 聊天站外引流检测：只提示不拦截（S33） */
    public boolean offsiteRisk(String text) {
        if (text == null || text.isEmpty()) return false;
        String lower = text.toLowerCase();
        for (String w : OFFSITE_WORDS) {
            if (lower.contains(w.toLowerCase())) return true;
        }
        return false;
    }
}
