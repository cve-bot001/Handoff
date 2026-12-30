package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.repository.MarketRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

@Service
public class MarketService {
    public record Day(LocalDate date, int count) {}
    public record Category(String id, String name, int available, int count) {}
    public record Reference(String categoryId, String tag, int samples, BigDecimal median) {}
    public record Report(LocalDate start, LocalDate end, LocalDate today, LocalDate lastDay,
                         int count, int gifts, BigDecimal amount, List<Day> daily,
                         List<Category> categories, List<Reference> references) {}
    private record Group(String category, String tag) {}

    private final MarketRepository repo;

    public MarketService(MarketRepository repo) {
        this.repo = repo;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Report report(int days, String anchor) {
        if (days != 7 && days != 30 && days != 90) throw BizException.badRequest("仅支持 7、30 或 90 天");
        if (!"today".equals(anchor) && !"latest".equals(anchor)) throw BizException.badRequest("统计截止日无效");
        var window = repo.window();
        var end = "latest".equals(anchor) && window.lastDay() != null ? window.lastDay() : window.today();
        var start = end.minusDays(days - 1);
        var daily = new LinkedHashMap<LocalDate, Integer>();
        start.datesUntil(end.plusDays(1)).forEach(d -> daily.put(d, 0));
        var categories = new LinkedHashMap<String, Category>();
        for (var c : repo.currentStock()) {
            categories.put(c.id(), new Category(c.id(), c.name(), c.available(), 0));
        }
        Map<Group, Prices> buckets = new TreeMap<>(java.util.Comparator.comparing(Group::category)
                .thenComparing(Group::tag));
        int total = 0, gifts = 0;
        BigDecimal amount = BigDecimal.ZERO;
        for (var sale : repo.sales(start, end.plusDays(1))) {
            daily.merge(sale.day(), sale.count(), Integer::sum);
            categories.compute(sale.categoryId(), (id, c) -> c == null
                    ? new Category(id, "历史分类", 0, sale.count())
                    : new Category(id, c.name(), c.available(), c.count() + sale.count()));
            total += sale.count();
            amount = amount.add(sale.amount().multiply(BigDecimal.valueOf(sale.count())));
            if (sale.amount().signum() == 0) {
                gifts += sale.count();
            } else if (sale.tag() != null && !sale.tag().isBlank()) {
                var key = new Group(sale.categoryId(), sale.tag());
                buckets.computeIfAbsent(key, k -> new Prices()).add(sale.amount(), sale.count());
            }
        }
        var refs = buckets.entrySet().stream().map(e -> new Reference(e.getKey().category(), e.getKey().tag(),
                e.getValue().size, e.getValue().median())).toList();
        return new Report(start, end, window.today(), window.lastDay(), total, gifts, amount,
                daily.entrySet().stream().map(e -> new Day(e.getKey(), e.getValue())).toList(),
                List.copyOf(categories.values()), refs);
    }

    /** 按累计频次找中间两个位置，重复价格无需逐单展开。少于三笔付费成交不报参考价。 */
    private static class Prices {
        final TreeMap<BigDecimal, Integer> counts = new TreeMap<>();
        int size;

        void add(BigDecimal price, int count) {
            size += count;
            counts.merge(price, count, Integer::sum);
        }

        BigDecimal median() {
            if (size < 3) return null;
            BigDecimal lower = null;
            int seen = 0;
            for (var entry : counts.entrySet()) {
                seen += entry.getValue();
                if (lower == null && seen > (size - 1) / 2) lower = entry.getKey();
                if (seen > size / 2) {
                    return lower.add(entry.getKey()).divide(BigDecimal.TWO, 2, RoundingMode.HALF_UP);
                }
            }
            throw new IllegalStateException("价格分组与样本量不一致");
        }
    }
}
