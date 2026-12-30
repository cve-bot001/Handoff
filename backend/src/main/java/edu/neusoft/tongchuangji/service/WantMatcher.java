package edu.neusoft.tongchuangji.service;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 只比较确认公开的商品和求购。标题确定物品，详情可补充规格。
 * 规格缺失也不发通知，避免例如“七版”命中未写版本或“八版”的旧书。
 */
final class WantMatcher {
    private WantMatcher() {}

    private record Topic(String name, Pattern expression) {
        Topic(String name, String regex) {
            this(name, Pattern.compile(regex));
        }
    }

    private static final List<Topic> TOPICS = List.of(
            new Topic("夹灯", "夹灯|夹式阅读灯|夹子灯"),
            new Topic("台灯", "台灯|桌面阅读灯"),
            new Topic("小桌板", "床上电脑桌|床上折叠桌|折叠小?桌板|床上小桌"),
            new Topic("显示器支架", "(?:显示器|屏幕|显示屏)(?:单臂|双臂)?(?:悬臂|支架|挂臂)|单臂支架"),
            new Topic("显示器增高架", "显示器增高架|屏幕增高架|桌面增高架"),
            new Topic("收纳箱", "收纳箱|储物箱|整理箱|收纳盒"),
            new Topic("自行车", "自行车|脚踏车|山地车|单车"),
            new Topic("降噪耳机", "降噪耳机|降噪头戴|头戴降噪|主动降噪耳[塞机]"),
            new Topic("高数", "高数|高等数学"),
            new Topic("概率论", "概率论|概率统计|数理统计|概统"),
            new Topic("调频耳机", "调频耳机|四六级耳机|[四六]级听力耳机|fm耳机"),
            new Topic("四级真题", "四级(?:考试)?真题|cet4真题|英语四级试卷"),
            new Topic("物理实验报告册", "物理实验(?:报告册|手册|记录本)"));
    private static final Pattern EXCLUDE = Pattern.compile(
            "不要|不求|不收|不出|不卖|无需|不需|求修|已出|配件|说明书|维修|收纳包|耳机套|耳罩|充电盒|"
                    + "自行车(?:u型)?锁|车锁|车铃|打气筒|车座|灯泡|灯罩|灯架|支架底座|转接板|习题解答|辅导书|答案解析");
    private static final Pattern EDITION = Pattern.compile("第?(\\d{1,2}|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])版");
    private static final Pattern CAPACITY = Pattern.compile("(?<!\\d)(\\d{1,3})(?:升|l)");
    private static final Pattern SIZE = Pattern.compile("(?<!\\d)(\\d{1,2})(?:英?寸)");
    private static final Pattern ISBN = Pattern.compile("(?<!\\d)(97[89]\\d{10}|\\d{9}[\\dx])(?!\\d)");
    private static final String DIGITS = "零一二三四五六七八九";

    record Profile(String topic, List<String> specs) {
        boolean accepts(Profile item) {
            return item != null && topic.equals(item.topic) && item.specs.containsAll(specs);
        }
    }

    static Profile parse(String title, String details) {
        String name = normalize(title);
        if (EXCLUDE.matcher(name).find()) return null;
        String topic = null;
        for (var t : TOPICS) {
            if (!t.expression.matcher(name).find()) continue;
            if (topic != null) return null;
            topic = t.name;
        }
        if (topic == null) return null;
        String text = name + " " + normalize(details);
        Set<String> specs = new LinkedHashSet<>();
        switch (topic) {
            case "高数", "概率论" -> {
                if (text.contains("同济")) specs.add("同济");
                if (text.contains("浙大") || text.contains("浙江大学")) specs.add("浙大");
                if (specs.size() > 1) return null;
                var versions = EDITION.matcher(text);
                String version = null;
                while (versions.find()) {
                    String found = "第" + number(versions.group(1)) + "版";
                    if (version != null && !version.equals(found)) return null;
                    version = found;
                    specs.add(found);
                }
                if (text.contains("上册") || text.contains("上下册")) specs.add("上册");
                if (text.contains("下册")) specs.add("下册");
                var isbn = ISBN.matcher(text.replace("-", ""));
                if (isbn.find()) specs.add("ISBN " + isbn.group(1).toUpperCase(Locale.ROOT));
            }
            case "收纳箱" -> {
                if (!oneSize(CAPACITY, text, "L", specs)) return null;
                flag(text, specs, "折叠");
            }
            case "显示器支架", "显示器增高架" -> {
                if (text.contains("单臂") && text.contains("双臂")) return null;
                flag(text, specs, "单臂", "双臂");
            }
            case "夹灯", "台灯" -> flag(text, specs, "充电", "调光", "护眼");
            case "自行车" -> {
                if (!oneSize(SIZE, text, "寸", specs)) return null;
                flag(text, specs, "山地", "折叠");
            }
            case "物理实验报告册" -> flag(text, specs, "空白");
            default -> { }
        }
        return new Profile(topic, List.copyOf(specs));
    }

    private static String normalize(String text) {
        return text == null ? "" : Normalizer.normalize(text, Normalizer.Form.NFKC)
                .toLowerCase(Locale.ROOT).replaceAll("\\s+", "");
    }

    private static void flag(String text, Set<String> specs, String... terms) {
        for (var term : terms) {
            if (text.contains(term) && !text.matches(".*(?:不|无|非|没|不能|不支持|不带|不可|无法|不能够|没有|不用|不要|不需要)(?:式|可)?" + term + ".*")) {
                specs.add(term);
            }
        }
    }

    private static boolean oneSize(Pattern regex, String text, String suffix, Set<String> specs) {
        var match = regex.matcher(text);
        List<String> found = new ArrayList<>();
        while (match.find()) {
            if (!found.isEmpty() && !found.getFirst().equals(match.group(1))) return false;
            found.add(match.group(1));
        }
        if (!found.isEmpty()) specs.add(found.getFirst() + suffix);
        return true;
    }

    private static int number(String text) {
        if (Character.isDigit(text.charAt(0))) return Integer.parseInt(text);
        int ten = text.indexOf('十');
        if (ten < 0) return DIGITS.indexOf(text);
        return (ten > 0 ? DIGITS.indexOf(text.charAt(0)) : 1) * 10
                + (ten + 1 < text.length() ? DIGITS.indexOf(text.charAt(ten + 1)) : 0);
    }
}
