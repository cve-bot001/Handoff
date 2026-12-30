package edu.neusoft.tongchuangji.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** 保留商品、订单、求购和会话的旧编号格式。持有前缀行锁直到对应业务记录一并提交。 */
@Repository
public class IdSequence {
    private final JdbcTemplate jdbc;

    public IdSequence(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public String next(String prefix) {
        if (jdbc.update("UPDATE id_sequence SET last_number=last_number+1 WHERE prefix=?", prefix) != 1) {
            throw new IllegalStateException("缺少编号前缀 " + prefix);
        }
        Integer number = jdbc.queryForObject("SELECT last_number FROM id_sequence WHERE prefix=?", Integer.class, prefix);
        return prefix + String.format("%02d", number);
    }
}
