package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.common.MeetPlaces;
import edu.neusoft.tongchuangji.repository.MetaRepository;
import edu.neusoft.tongchuangji.service.OrderDelayQueue;
import edu.neusoft.tongchuangji.ws.WsHub;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 元数据：分类、标签、分类专属字段。
 * 发布页的「字段随分类联动」由它驱动，前端不写死任何字段名。
 */
@RestController
@RequestMapping("/api")
public class MetaController {

    private final MetaRepository meta;
    private final OrderDelayQueue delayQueue;
    private final StringRedisTemplate redis;
    private final WsHub wsHub;

    @Value("${app.delay-queue.zset-key:tcj:order:delay}")
    private String delayKey;

    public MetaController(MetaRepository meta, OrderDelayQueue delayQueue, StringRedisTemplate redis,
                          WsHub wsHub) {
        this.meta = meta;
        this.delayQueue = delayQueue;
        this.redis = redis;
        this.wsHub = wsHub;
    }

    @GetMapping("/health")
    public ApiResponse<Map<String, Object>> health() {
        return ApiResponse.ok(Map.of("status", "up", "service", "tongchuangji"));
    }

    @GetMapping("/meta/categories")
    public ApiResponse<List<MetaRepository.Category>> categories() {
        return ApiResponse.ok(meta.findAll());
    }

    /** BR04：校内公共面交地点白名单（收银台下拉用，服务端下单时也会校验） */
    @GetMapping("/meta/meet-places")
    public ApiResponse<List<String>> meetPlaces() {
        return ApiResponse.ok(MeetPlaces.ALL);
    }

    /** WebSocket 诊断（只读）：在线用户/连接数与实例编号，供专项测试与双实例验证。 */
    @GetMapping("/meta/ws")
    public ApiResponse<Map<String, Object>> ws() {
        return ApiResponse.ok(Map.of(
                "instance", wsHub.instanceId(),
                "onlineUsers", wsHub.onlineUsers(),
                "onlineConnections", wsHub.onlineConnections(),
                "channel", WsHub.CHANNEL));
    }

    /** 延迟队列诊断（只读）：队列长度与任务清单，供专项测试/运维查看。 */
    @GetMapping("/meta/delay-queue")
    public ApiResponse<Map<String, Object>> delayQueue() {
        java.util.Set<String> members = redis.opsForZSet().range(delayKey, 0, -1);
        return ApiResponse.ok(Map.of(
                "size", delayQueue.size(),
                "tasks", members == null ? java.util.List.of() : members));
    }
}
