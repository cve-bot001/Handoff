package edu.neusoft.tongchuangji.controller;

import edu.neusoft.tongchuangji.common.ApiResponse;
import edu.neusoft.tongchuangji.common.MeetPlaces;
import edu.neusoft.tongchuangji.repository.MetaRepository;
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

    public MetaController(MetaRepository meta) {
        this.meta = meta;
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
}
