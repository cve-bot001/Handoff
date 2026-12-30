package edu.neusoft.tongchuangji.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class UploadRepository {
    private final JdbcTemplate jdbc;

    public UploadRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public void record(String fileName, String userId) {
        jdbc.update("INSERT INTO goods_upload(file_name,user_id,created_at) VALUES(?,?,NOW())", fileName, userId);
    }

    public boolean ownedBy(String fileName, String userId) {
        return !jdbc.queryForList("SELECT 1 FROM goods_upload WHERE file_name=? AND user_id=?",
                Integer.class, fileName, userId).isEmpty();
    }
}
