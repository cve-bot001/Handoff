package edu.neusoft.tongchuangji.service;

import edu.neusoft.tongchuangji.repository.AuditLogRepository;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

/**
 * 操作审计查询（P23）。
 *
 * 只有管理员能查 —— 这个约束由 Controller 层先过 requireAdmin 保证；
 * 这里只负责把 repository 的行转换成前端好渲染的结构。
 */
@Service
public class AuditService {

    private final AuditLogRepository audits;

    public AuditService(AuditLogRepository audits) {
        this.audits = audits;
    }

    public record AuditPage(List<Map<String, Object>> rows, int total, int page, int size) {
    }

    /** 分页查询；page 从 1 开始，size 限 5—100，防一次拉爆。 */
    public AuditPage list(String actorQ, String pathQ, int page, int size) {
        if (page < 1) {
            page = 1;
        }
        if (size < 5) {
            size = 5;
        } else if (size > 100) {
            size = 100;
        }
        int total = audits.count(actorQ, pathQ);
        List<Map<String, Object>> rows = audits.list(actorQ, pathQ, size, (page - 1) * size);
        return new AuditPage(rows, total, page, size);
    }
}
