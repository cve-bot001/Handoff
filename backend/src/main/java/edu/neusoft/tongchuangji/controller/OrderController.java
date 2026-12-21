package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.common.SessionUtil;
import edu.neusoft.tongchuangji.dto.OrderView;
import edu.neusoft.tongchuangji.dto.Requests;
import edu.neusoft.tongchuangji.service.OrderService;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/orders")
public class OrderController {

    private final OrderService orders;

    public OrderController(OrderService orders) {
        this.orders = orders;
    }

    @GetMapping
    public ApiResponse<List<OrderView>> list(@RequestParam(defaultValue = "all") String role,
                                             HttpSession session) {
        return ApiResponse.ok(orders.list(SessionUtil.currentUserId(session), role));
    }

    @GetMapping("/{id}")
    public ApiResponse<OrderView> detail(@PathVariable String id, HttpSession session) {
        return ApiResponse.ok(orders.detail(SessionUtil.currentUserId(session), id));
    }

    @PostMapping
    public ApiResponse<OrderView> create(@Valid @RequestBody Requests.CreateOrder req, HttpSession session) {
        return ApiResponse.ok(orders.create(SessionUtil.currentUserId(session), req));
    }

    /**
     * 模拟支付。
     * 成功 → 200；失败 → HTTP 402（PAYMENT_REQUIRED）＋请求号，
     * 前端据此展示「失败回执 + 重试」，而不是当成普通报错吞掉。
     */
    @PostMapping("/{id}/pay")
    public ResponseEntity<ApiResponse<OrderService.PayResult>> pay(@PathVariable String id,
                                                                  @Valid @RequestBody Requests.Pay req,
                                                                  HttpSession session) {
        OrderService.PayResult r = orders.pay(SessionUtil.currentUserId(session), id, req);
        if (!r.success()) {
            return ResponseEntity.status(HttpStatus.PAYMENT_REQUIRED)
                    .body(ApiResponse.fail(40200, r.message(), r));
        }
        return ResponseEntity.ok(ApiResponse.ok(r));
    }

    @PostMapping("/{id}/confirm")
    public ApiResponse<OrderView> confirm(@PathVariable String id, HttpSession session) {
        return ApiResponse.ok(orders.confirm(SessionUtil.currentUserId(session), id));
    }

    @PostMapping("/{id}/cancel")
    public ApiResponse<OrderView> cancel(@PathVariable String id,
                                         @RequestBody(required = false) Requests.Cancel req,
                                         HttpSession session) {
        return ApiResponse.ok(orders.cancel(SessionUtil.currentUserId(session), id, req));
    }

    /** 订单完成后互评：每方各一次，评价会给对方加信誉分 */
    @PostMapping("/{id}/review")
    public ApiResponse<OrderView> review(@PathVariable String id,
                                         @Valid @RequestBody Requests.Review req,
                                         HttpSession session) {
        return ApiResponse.ok(orders.review(SessionUtil.currentUserId(session), id, req));
    }

    /** 支付流水（模拟）：订单参与方可查，含失败回执 / 成功托管 / 退款 / 放款 */
    @GetMapping("/{id}/payments")
    public ApiResponse<List<edu.neusoft.tongchuangji.dto.PaymentView>> payments(@PathVariable String id,
                                                                                 HttpSession session) {
        return ApiResponse.ok(orders.payments(SessionUtil.currentUserId(session), id));
    }

    /** P13 待收货：已确认的一方提醒对方尽快确认（给对方发一条站内通知） */
    @PostMapping("/{id}/remind")
    public ApiResponse<java.util.Map<String, Object>> remind(@PathVariable String id, HttpSession session) {
        orders.remind(SessionUtil.currentUserId(session), id);
        return ApiResponse.ok(java.util.Map.of("reminded", true));
    }
}
