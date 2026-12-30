package edu.neusoft.tongchuangji.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.*;

class WantMatcherTest {
    @ParameterizedTest
    @CsvSource({
            "求购同济高等数学第7版上册, 同济高数第七版 上下册",
            "浙大概率论第4版, 浙江大学概统第四版",
            "求购40L折叠收纳箱, ４０升 折叠整理箱",
            "单臂显示器支架, 屏幕单臂悬臂",
            "桌面显示器增高架, 桌面增高架",
            "通勤自行车, 捷安特山地车",
            "求一副调频耳机, FM 耳机",
            "降噪耳机, 头戴降噪耳机",
            "充电夹灯, 可充电夹式阅读灯",
            "护眼台灯, 护眼桌面阅读灯",
            "折叠小桌板, 床上小桌",
            "英语四级真题, CET4 真题",
            "物理实验报告册, 大学物理实验记录本"
    })
    void synonyms(String wanted, String item) {
        assertTrue(WantMatcher.parse(wanted, "").accepts(WantMatcher.parse(item, "")));
    }

    @ParameterizedTest
    @CsvSource({
            "高数第七版, 高数第八版",
            "高数第七版, 高等数学",
            "高数上册, 高数下册",
            "高数上下册, 高数下册",
            "高数第十版, 高数第十一版",
            "浙大概率论, 同济概率论",
            "收纳箱30L, 整理箱130L",
            "收纳箱30L, 整理箱",
            "降噪耳机, 四六级耳机",
            "充电夹灯, 不支持充电的夹灯",
            "单臂显示器支架, 双臂显示器支架",
            "充电夹灯, 充电台灯",
            "自行车, 自行车 U 型锁",
            "自行车26寸, 单车24英寸",
            "求购显示器支架, 显示器增高架"
    })
    void avoidsWrongItems(String wanted, String item) {
        assertFalse(WantMatcher.parse(wanted, "").accepts(WantMatcher.parse(item, "")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"自行车锁", "不需要台灯", "想要耳机", "高数或概率论", "高数第七版第八版", "收纳箱30L或50L"})
    void abstains(String title) {
        assertNull(WantMatcher.parse(title, ""));
    }

    @Test
    void publicDetailsNarrowMatches() {
        var want = WantMatcher.parse("同济高数", "第七版 ISBN 978-7-04-039661-4");
        assertTrue(want.accepts(WantMatcher.parse("同济高数第7版", "9787040396614")));
        assertFalse(want.accepts(WantMatcher.parse("同济高数第7版", "9787040396615")));
        assertFalse(WantMatcher.parse("床头夹灯", "需要能调光").accepts(WantMatcher.parse("夹灯", "不支持调光")));
    }
}
