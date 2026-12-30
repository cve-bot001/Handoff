package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.service.MarketService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class MarketController {
    private final MarketService market;

    public MarketController(MarketService market) {
        this.market = market;
    }

    @GetMapping("/api/market")
    public ApiResponse<MarketService.Report> report(@RequestParam(defaultValue = "30") int days,
                                                   @RequestParam(defaultValue = "today") String anchor) {
        return ApiResponse.ok(market.report(days, anchor));
    }
}
