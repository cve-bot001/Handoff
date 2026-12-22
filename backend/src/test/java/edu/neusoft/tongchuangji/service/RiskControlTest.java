package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.repository.GoodsRepository;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 风控单元测试：违规词/辱骂词/引流词/异常低价，纯逻辑 + mock 价格样本。 */
class RiskControlTest {

    private final GoodsRepository goods = mock(GoodsRepository.class);
    private final RiskControl risk = new RiskControl(goods);

    @Test
    void prohibitedWordHits() {
        List<String> hit = risk.goodsRiskWords("包过四级答案出售", "正常描述");
        assertFalse(hit.isEmpty());
        assertTrue(hit.contains("包过"));
    }

    @Test
    void offsiteWordHits() {
        assertFalse(risk.goodsRiskWords("便宜出", "加微信详聊").isEmpty());
        assertTrue(risk.offsiteRisk("加我微信转账"));
        assertFalse(risk.offsiteRisk("当面交易，校园内"));
    }

    @Test
    void cleanTextHasNoRisk() {
        assertTrue(risk.goodsRiskWords("九成新高等数学教材", "无笔记，封面完好").isEmpty());
        assertNull(risk.violationIn("这本书保存得很好"));
    }

    @Test
    void abuseWordInReviewIsCaught() {
        assertEquals("傻逼", risk.violationIn("卖家是傻逼"));
        assertNull(risk.violationIn("卖家很靠谱"));
    }

    @Test
    void lowPriceNeedsEnoughSamples() {
        // 样本少于 3 件不判
        when(goods.pricesOfCategory("CAT-BOOK")).thenReturn(List.of(new BigDecimal("100")));
        assertNull(risk.lowPriceTip("CAT-BOOK", new BigDecimal("1")));
    }

    @Test
    void lowPriceBelowTenPercentOfMedian() {
        when(goods.pricesOfCategory("CAT-DIGI")).thenReturn(List.of(
                new BigDecimal("100"), new BigDecimal("100"), new BigDecimal("100")));
        // 中位价 100，10% 下限 10；5 元显著偏低
        assertNotNull(risk.lowPriceTip("CAT-DIGI", new BigDecimal("5")));
        // 0 元赠送合法，不判
        assertNull(risk.lowPriceTip("CAT-DIGI", BigDecimal.ZERO));
        // 正常价不判
        assertNull(risk.lowPriceTip("CAT-DIGI", new BigDecimal("95")));
    }
}
