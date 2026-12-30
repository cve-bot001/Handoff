package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.common.BizException;
import edu.neusoft.tongchuangji.repository.MarketRepository;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class MarketServiceTest {
    private final MarketRepository repo = mock(MarketRepository.class);
    private final MarketService market = new MarketService(repo);
    private final LocalDate today = LocalDate.of(2028, 3, 1);

    @Test
    void emptyWindowRetainsEveryDayAndAvailableStock() {
        when(repo.window()).thenReturn(new MarketRepository.Window(today, null));
        when(repo.currentStock()).thenReturn(List.of(new MarketRepository.Stock("A", "教材", 2)));
        var report = market.report(7, "latest");
        assertEquals(7, report.daily().size());
        assertEquals(today, report.end());
        assertEquals(LocalDate.of(2028, 2, 29), report.daily().get(5).date());
        assertEquals(0, report.count());
        assertEquals(2, report.categories().getFirst().available());
        assertTrue(report.references().isEmpty());
        verify(repo).sales(today.minusDays(6), today.plusDays(1));
    }

    @Test
    void medianRespectsRepeatedPricesExcludesGiftsAndSeparatesCategories() {
        var last = today.minusDays(100);
        when(repo.window()).thenReturn(new MarketRepository.Window(today, last));
        when(repo.currentStock()).thenReturn(List.of(new MarketRepository.Stock("A", "教材", 0)));
        when(repo.sales(last.minusDays(29), last.plusDays(1))).thenReturn(List.of(
                new MarketRepository.Sale(last, "A", "英语", new BigDecimal("11.01"), 2),
                new MarketRepository.Sale(last, "A", "英语", new BigDecimal("20"), 2),
                new MarketRepository.Sale(last, "A", "英语", BigDecimal.ZERO, 3),
                new MarketRepository.Sale(last, "B", "英语", new BigDecimal("100"), 2),
                new MarketRepository.Sale(last, "A", "专业课", new BigDecimal("6.00"), 3)));
        var report = market.report(30, "latest");
        assertEquals(12, report.count());
        assertEquals(3, report.gifts());
        assertEquals(new BigDecimal("280.02"), report.amount());
        assertEquals(12, report.daily().getLast().count());
        assertEquals(10, report.categories().getFirst().count());
        var refs = report.references();
        assertEquals(new BigDecimal("6.00"), refs.get(0).median());
        assertEquals(new BigDecimal("15.51"), refs.get(1).median());
        assertEquals(4, refs.get(1).samples());
        assertNull(refs.get(2).median());
    }

    @Test
    void rejectsUnboundedQueries() {
        assertThrows(BizException.class, () -> market.report(365, "today"));
        assertThrows(BizException.class, () -> market.report(7, "all"));
        verifyNoInteractions(repo);
    }
}
