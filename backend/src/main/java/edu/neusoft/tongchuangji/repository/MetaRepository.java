package edu.neusoft.tongchuangji.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 分类 / 标签 / 分类专属字段。
 * 发布页的「字段随分类联动」就靠这里的定义驱动，前端不写死字段名。
 */
@Repository
public class MetaRepository {

    public record Category(String id, String name, List<String> tags, List<Field> fields) {
    }

    public record Field(String key, String label, String type, List<String> options) {
    }

    private final JdbcTemplate jdbc;

    public MetaRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<Category> findAll() {
        List<Map<String, Object>> cats = jdbc.queryForList(
                "SELECT id,name FROM category ORDER BY sort,id");

        Map<String, List<String>> tagMap = new LinkedHashMap<>();
        jdbc.query("SELECT cat_id,tag FROM category_tag ORDER BY cat_id,sort,tag",
                rs -> {
                    tagMap.computeIfAbsent(rs.getString("cat_id"), k -> new ArrayList<>())
                            .add(rs.getString("tag"));
                });

        Map<String, List<Field>> fieldMap = new LinkedHashMap<>();
        jdbc.query("SELECT cat_id,field_key,field_label,field_type,options FROM category_field ORDER BY cat_id,sort",
                rs -> {
                    String opts = rs.getString("options");
                    List<String> options = opts == null || opts.isBlank()
                            ? List.of()
                            : List.of(opts.split(","));
                    fieldMap.computeIfAbsent(rs.getString("cat_id"), k -> new ArrayList<>())
                            .add(new Field(rs.getString("field_key"), rs.getString("field_label"),
                                    rs.getString("field_type"), options));
                });

        List<Category> out = new ArrayList<>();
        for (Map<String, Object> c : cats) {
            String id = (String) c.get("id");
            out.add(new Category(id, (String) c.get("name"),
                    tagMap.getOrDefault(id, List.of()),
                    fieldMap.getOrDefault(id, List.of())));
        }
        return out;
    }
}
