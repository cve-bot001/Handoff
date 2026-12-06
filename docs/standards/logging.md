# 日志打印规范

适用范围：ALM 后端代码（Spring Boot 3.4.1 + Java 17，SLF4J + Logback）。

目标：统一日志的框架、级别、内容、分类与存储位置，使日志可检索、可排障、可审计、不泄密、不拖垮性能。本规范同时是人工 Code Review 与 AI 代码生成的依据。

---

## 0. 权威依据

| 来源 | 出处 | 在本规范的角色 |
|------|------|----------------|
| SLF4J User Manual | slf4j.org/manual | 日志门面用法、参数化占位 |
| Logback Manual | logback.qos.ch/manual | 日志实现、滚动策略、分级文件 |
| OWASP Logging Cheat Sheet | cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet | 日志安全、脱敏、注入防护 |
| 阿里巴巴 Java 开发手册（嵩山版） | Alibaba Java Coding Guidelines | `e.printStackTrace()` 禁用、空 catch 禁用、日志级别约定（已由 p3c-pmd 强制） |
| Spring Boot Logging Reference | docs.spring.io/spring-boot/reference/features/logging.html | profile 与 `logback-spring.xml` 约定 |

**冲突优先级**：本规范（项目约束） > OWASP Logging Cheat Sheet > 阿里手册 > Logback/Spring Boot 官方文档。

**现状基线**：本项目已使用 SLF4J（`org.slf4j.Logger` + `LoggerFactory.getLogger(...)`），**无 Lombok 依赖，因此不使用 `@Slf4j`**，统一手写 `private static final Logger log = LoggerFactory.getLogger(Xxx.class);`（见 §3）。当前**未配置 `logback-spring.xml`**，日志走 Spring Boot 默认控制台输出；本规范 §6 给出应落地的配置模板。

---

## 1. 总原则

1. **门面优先**：业务代码只依赖 SLF4J API，不直接依赖 Logback 类；切换实现不影响业务代码。
2. **日志是排障与审计的第一现场**：线上无调试器，日志要能独立还原问题。
3. **可检索**：关键字段（projectId、docName、workItemId、userId、SVN 路径）必须在日志中以稳定键名出现，便于 grep 与聚合。
4. **不泄密**：禁止输出密码、Token、JWT、Cookie、用户敏感字段（详见 §5）。
5. **不拖性能**：DEBUG/TRACE 默认关闭；高频路径不打 INFO；参数化而非字符串拼接（详见 §7）。
6. **最小必要**：一条日志说清一件事，不堆叠无关上下文；也不把一次操作拆得稀碎（"开始读文件""读完文件"这类成对调试日志只允许在 DEBUG）。

---

## 2. 日志框架与门面

### 2.1 统一用 SLF4J

```java
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

@Service
public class CommentXmlService {
    private static final Logger log = LoggerFactory.getLogger(CommentXmlService.class);
    // ...
}
```

- **禁止**：`System.out.println` / `System.err.println` / `e.printStackTrace()`（阿里/PMD 强制）。
- **禁止**：`java.util.logging`、`org.apache.logging.log4j.*`、`org.apache.commons.logging` 直接依赖。
- **禁止 Lombok `@Slf4j`**（项目未引入 Lombok 依赖）。
- Logger 声明为 `private static final`，按类持有，不要每个方法 new。

### 2.2 Logger 命名

- Logger 名默认等于类全限定名（`LoggerFactory.getLogger(Xxx.class)`），不要传字符串字面量，以便按包名路由与过滤。
- 不为"分组"自定义 Logger 名；如需分类文件输出，靠 §6 的 `<appender>` + 包名路由实现，不在业务代码里造 logger 名。

---

## 3. 声明模板（统一写法）

```java
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class XxxService {
    private static final Logger log = LoggerFactory.getLogger(XxxService.class);

    public void doSomething(String projectId, String docName) {
        log.info("doSomething start projectId={} docName={}", projectId, docName);
        try {
            // ...
        } catch (SvnException e) {
            log.error("doSomething failed projectId={} docName={}", projectId, docName, e);
            throw e;
        }
    }
}
```

要点：
- 方法名出现在日志正文里（`doSomething start/failed`），便于定位——不要只打参数不打动作。
- 参数用 `{}` 占位，最后一个参数传异常对象本身（SLF4J 自动识别 `Throwable` 打印堆栈），不要 `e.getMessage()` 拼进字符串。

---

## 4. 日志级别使用规范

| 级别 | 语义 | 本项目典型场景 | 默认开关 |
|------|------|----------------|----------|
| ERROR | 系统错误或不可恢复故障，需人工介入 | SVN 写入失败致数据不一致；外部依赖（Redis）断连且无兜底；`GlobalExceptionHandler` 兜底未捕获异常 | 开 |
| WARN | 可恢复的异常或潜在风险，需关注但不必立即介入 | 缓存失效回退 SVN；评论加载失败但页面可降级；请求参数非法被拒；重试成功 | 开 |
| INFO | 关键业务里程碑与系统运行状态，生产常驻 | 应用启动完成；SVN 仓库就绪；用户登录/登出；工作项状态流转；文档创建/删除；基线创建；Tag 创建 | 开（但需控量，见 §7.2） |
| DEBUG | 排障细节，生产默认关 | 缓存命中/未命中；单次 SVN 读路径解析过程；参数校验细节 | 关 |
| TRACE | 极细粒度，几乎仅本地用 | 方法入参全量；循环逐次迭代状态 | 关 |

### 4.1 选择原则

- **不确定就降一级**：INFO 是有成本的（生产常驻、占磁盘），只在"值得长期保留"的里程碑用。
- **ERROR 要慎用**：误把可恢复异常标 ERROR 会触发告警噪音；凡已捕获并降级处理的异常打 WARN。
- **DEBUG/TRACE 不得承担排障唯一手段**：生产默认关，关键排障信息应在 WARN/INFO 留痕，DEBUG 作为补充。

### 4.2 禁止

- 禁止用 `log.info` 打循环逐次状态、高频路径每次执行都打（缓存查/目录遍历等）。
- 禁止 `log.debug` 打完又 `log.info` 打一遍同样内容（双重日志）。
- 禁止把异常当 ERROR 却不处理也不上抛（吞异常 + ERROR 组合是最差的）。

---

## 5. 日志内容规范

### 5.1 格式

- 统一结构：`动作描述 + 关键参数键值对`。
  - ✅ `log.info("create workitem projectId={} type={} id={}", pid, type, id);`
  - ❌ `log.info(pid + "," + type + "," + id);`（拼接 + 无键名 + 无动作）
- 多参数用键值对而非位置罗列，便于 grep：`projectId=X docName=Y` 而非 `X Y`。
- 时间戳、线程、类名由 Logback pattern 输出，**不要**在正文手写时间或类名。

### 5.2 参数化（SLF4J `{}` 占位）

- **必须**用 `{}` 占位符，禁止字符串拼接。
  - ✅ `log.debug("cache miss key={}", key);`
  - ❌ `log.debug("cache miss key=" + key);`（DEBUG 关闭时仍会执行拼接，浪费）
- 异常对象作为最后一个参数传入，SLF4J 自动打堆栈：
  - ✅ `log.error("svn write failed path={}", path, e);`
  - ❌ `log.error("svn write failed: " + e.getMessage());`（丢堆栈）
  - ❌ `log.error("svn write failed path=" + path, e);`（拼接）

### 5.3 禁止输出

- **凭据与敏感信息**：密码、JWT、Token、Cookie、Authorization 头、用户手机号/邮箱/身份证等个人数据（PII）。
- **完整请求体/响应体**：可能包含敏感字段；如需排查，打字段名与长度，不打全量。
- **SVN 内部路径里的密钥片段**：若 `repo-path` 含密钥，打日志只用相对逻辑路径（`documents/pid/sid/docName`），不打带密钥的绝对路径。
- **堆参数全量**：大集合只打 size，不打 `toString()` 全量。

### 5.4 安全（OWASP）

- 日志注入：用户输入写日志前过滤换行符 `\n`、`\r`，防止伪造日志行（攻击者注入 `\nERROR admin login ok`）。
- 不要把日志写到用户可读的目录（见 §6 存储位置）。
- 审计日志（§8.4）单独通道，不可被业务日志覆盖。

---

## 6. 日志分类与存储位置

按用途分五类，每类独立 appender，落盘到不同文件，避免互相淹没。

| 类别 | appender/文件 | 内容 | 保留期（建议） | 滚动策略 |
|------|----------------|------|----------------|----------|
| **6.1 应用日志（APP）** | ` RollingFileAppender → logs/app/aero-app.log` | 所有业务 INFO/WARN/ERROR 默认落此 | 30 天 | 按大小 100MB + 按天，保留 30 份 |
| **6.2 错误日志（ERROR）** | `RollingFileAppender → logs/error/aero-error.log` | 仅 ERROR 级，独立聚合便于告警 | 90 天 | 按大小 100MB + 按天，保留 90 份 |
| **6.3 访问日志（ACCESS）** | `RollingFileAppender → logs/access/aero-access.log` | HTTP 请求摘要：方法、路径、状态码、耗时、userId、projectId、IP | 30 天 | 按天，保留 30 份 |
| **6.4 审计日志（AUDIT）** | `RollingFileAppender → logs/audit/aero-audit.log` | 不可抵赖的关键操作：登录/登出、权限变更、文档创建/删除/导出、基线/Tag 创建、工作项状态流转。**追加写，不滚动覆盖历史** | ≥1 年（合规要求） | 按年归档，不按天覆盖；必要时压缩归档 |
| **6.5 SVN 持久化日志（SVN）** | `RollingFileAppender → logs/svn/aero-svn.log` | `SvnService` 的 readFile/writeFile/createTag/getDiff 等调用与耗时、SVN 修订号 | 30 天 | 按天，保留 30 份 |

### 6.6 控制台

- 开发环境（`local`/`dev` profile）：控制台输出全部级别，便于调试。
- 生产环境：控制台仅输出启动 banner 与 ERROR；其余只落盘，避免容器 stdout 暴涨。

### 6.7 存储根目录

- 生产：`/data/logs/aero/`（容器内挂载持久卷，见 `deploy/docker-compose.yml`）。
- 开发：项目内 `logs/`（已被 `.gitignore`，勿提交）。
- 目录权限：仅应用运行用户可读写，审计日志目录额外设为追加只读（防篡改）。

### 6.8 `logback-spring.xml` 模板（应落地到 `aero/backend/src/main/resources/logback-spring.xml`）

```xml
<?xml version="1.0" encoding="UTF-8"?>
<configuration>
    <springProperty name="LOG_HOME" source="aero.log.path" defaultValue="logs"/>

    <appender name="CONSOLE" class="ch.qos.logback.core.ConsoleAppender">
        <encoder>
            <pattern>%d{yyyy-MM-dd HH:mm:ss.SSS} [%thread] %-5level %logger{40} - %msg%n</pattern>
        </encoder>
    </appender>

    <appender name="APP" class="ch.qos.logback.core.rolling.RollingFileAppender">
        <file>${LOG_HOME}/app/aero-app.log</file>
        <rollingPolicy class="ch.qos.logback.core.rolling.SizeAndTimeBasedRollingPolicy">
            <fileNamePattern>${LOG_HOME}/app/aero-app.%d{yyyy-MM-dd}.%i.log.gz</fileNamePattern>
            <maxFileSize>100MB</maxFileSize>
            <maxHistory>30</maxHistory>
            <totalSizeCap>5GB</totalSizeCap>
        </rollingPolicy>
        <encoder>
            <pattern>%d{yyyy-MM-dd HH:mm:ss.SSS} [%thread] %-5level %logger{40} - %msg%n</pattern>
        </encoder>
    </appender>

    <appender name="ERROR" class="ch.qos.logback.core.rolling.RollingFileAppender">
        <file>${LOG_HOME}/error/aero-error.log</file>
        <filter class="ch.qos.logback.classic.filter.LevelFilter">
            <level>ERROR</level>
            <onMatch>ACCEPT</onMatch>
            <onMismatch>DENY</onMismatch>
        </filter>
        <rollingPolicy class="ch.qos.logback.core.rolling.SizeAndTimeBasedRollingPolicy">
            <fileNamePattern>${LOG_HOME}/error/aero-error.%d{yyyy-MM-dd}.%i.log.gz</fileNamePattern>
            <maxFileSize>100MB</maxFileSize>
            <maxHistory>90</maxHistory>
            <totalSizeCap>5GB</totalSizeCap>
        </rollingPolicy>
        <encoder>
            <pattern>%d{yyyy-MM-dd HH:mm:ss.SSS} [%thread] %-5level %logger{40} - %msg%n</pattern>
        </encoder>
    </appender>

    <appender name="SVN" class="ch.qos.logback.core.rolling.RollingFileAppender">
        <file>${LOG_HOME}/svn/aero-svn.log</file>
        <rollingPolicy class="ch.qos.logback.core.rolling.TimeBasedRollingPolicy">
            <fileNamePattern>${LOG_HOME}/svn/aero-svn.%d{yyyy-MM-dd}.log.gz</fileNamePattern>
            <maxHistory>30</maxHistory>
        </rollingPolicy>
        <encoder>
            <pattern>%d{yyyy-MM-dd HH:mm:ss.SSS} [%thread] %-5level %logger{40} - %msg%n</pattern>
        </encoder>
    </appender>

    <logger name="com.aero.svn" level="INFO" additivity="false">
        <appender-ref ref="SVN"/>
        <appender-ref ref="APP"/>
    </logger>
    <logger name="com.aero" level="INFO"/>

    <root level="INFO">
        <appender-ref ref="APP"/>
        <appender-ref ref="ERROR"/>
        <appender-ref ref="CONSOLE"/>
    </root>

    <springProfile name="prod">
        <root level="WARN">
            <appender-ref ref="APP"/>
            <appender-ref ref="ERROR"/>
        </root>
    </springProfile>
</configuration>
```

> 审计日志（AUDIT）建议用独立 Logger（如 `com.aero.audit`）+ 独立 appender + `additivity=false`，且 rollingPolicy 不覆盖历史（按年归档压缩），模板略；落地时按 §8.4 约束实现。

---

## 7. 性能规范

### 7.1 参数化与守卫

- 一律 `{}` 占位，SLF4J 在 DEBUG 关闭时不构造字符串。
- 极高频路径 + 构造代价高的参数：用 `isDebugEnabled()` 守卫（仅当参数本身需先序列化时，普通 `{}` 不需要）。
  ```java
  if (log.isDebugEnabled()) {
      log.debug("payload {}", toJson(expensiveObj)); // toJson 才有成本
  }
  ```

### 7.2 INFO 控量

- 高频操作（缓存查、目录遍历、单次 SVN 读）不打 INFO，最多 DEBUG。
- INFO 只打里程碑：一次完整业务动作的"完成态"（如"workitem created id=X"），不打中间态。
- 批量操作打汇总一条，不打逐条：`log.info("preheat workitems project={} count={}", pid, n);`

### 7.3 异步日志

- 当前 Logback 同步写；若日志成为瓶颈，引入 `AsyncAppender` 包裹 APP，队列满时丢弃 TRACE/DEBUG（生产可接受）。
- 审计日志**不异步**（必须先落盘再返回，保证不可丢）。

---

## 8. 分类日志规范（按本项目模块）

### 8.1 应用日志（APP）——业务模块

- `document/`、`workitem/`、`simulink/`、`user/`、`config/` 的 Service：INFO 记里程碑，WARN 记可恢复异常，ERROR 记不可恢复。
- Controller 层不打业务 INFO（访问日志由 §8.3 覆盖），只在异常时 WARN/ERROR。

### 8.2 错误日志（ERROR）

- `GlobalExceptionHandler` 的 `unhandled runtime exception` / `unhandled exception` 是 ERROR 主来源。
- Service 中 `catch` 后无法降级的异常打 ERROR 并上抛；能降级的打 WARN。
- ERROR 必须带完整上下文（projectId/docName/workItemId 等业务键）+ 异常堆栈。

### 8.3 访问日志（ACCESS）

- 由全局拦截器统一打：`方法 路径 状态码 耗时ms userId projectId`。
- 不在 Controller 里手打"收到请求"。
- 慢请求（>500ms）额外 WARN：`slow request POST /api/... cost=800ms`。

### 8.4 审计日志（AUDIT）

- 范围：登录/登出、用户/角色/权限变更、文档创建/删除/导出、基线/Tag 创建、工作项状态流转、SVN 仓库级操作（createTag/init）。
- 内容：操作人（userId）、动作（动词）、对象（projectId/docName/workItemId）、时间、来源 IP、结果（成功/失败）。
- 特性：**追加写、不覆盖、不与业务日志混存**；失败的操作也必须审计。
- 谁负责：每个领域 Service 在完成关键写操作后调用 `AuditService.log(...)`（如尚无该服务，作为本规范落地项新增）。

### 8.5 SVN 持久化日志（SVN）

- `SvnService` 的每次 `readFile`/`writeFile`/`writeFiles`/`createTag`/`getDiff`：INFO 记调用与 SVN 逻辑路径与耗时；ERROR 记 SVN 异常。
- 修订号回显：写入成功后 INFO 记 `revision=N`，便于追溯版本。
- **禁止**打 SVN 绝对路径中可能含密钥的部分（见 §5.3）。

---

## 9. 异常日志规范

- `catch` 块中：
  - 可恢复 → `log.warn("动作 failed 键=值", e)` + 降级处理。
  - 不可恢复 → `log.error("动作 failed 键=值", e)` + 抛出或转全局异常处理。
- **禁止**：`log.error(e.getMessage())`（丢堆栈与上下文）、`log.error("xxx" + e)`（拼接）、`e.printStackTrace()`。
- 异常链：`throw new XxxException("msg", e)` 保留 cause；日志打最外层，堆栈里会含 cause 链。
- 业务校验失败（如参数非法）打 WARN 而非 ERROR——这是预期内的拒绝，不是系统故障。

---

## 10. 验收清单（每次交付自检）

- [ ] 是否用 SLF4J `{}` 占位，无字符串拼接？
- [ ] 异常是否作为最后参数传入，未丢堆栈？
- [ ] 是否未出现 `System.out` / `printStackTrace` / 空 catch？
- [ ] 日志级别是否恰当（可恢复=WARN，不可恢复=ERROR，里程碑=INFO，细节=DEBUG）？
- [ ] 是否未输出密码/Token/JWT/Cookie/PII/完整请求体？
- [ ] 用户输入写日志前是否过滤换行符（防注入）？
- [ ] 高频路径是否避免了 INFO？
- [ ] 关键业务键（projectId/docName/workItemId/userId）是否在日志里稳定出现？
- [ ] 关键写操作（审计范围）是否打了审计日志？
- [ ] 新增 `logback-spring.xml` 配置是否与 §6.8 模板一致、文件路径正确？

---

## 11. AI 输出模板（推荐直接复制）

让 AI 写涉及日志的代码时，附加这段要求：

```
日志要求：
- 用 SLF4J private static final Logger log = LoggerFactory.getLogger(Xxx.class);
- {} 占位，异常作为最后参数
- 级别：里程碑 INFO，可恢复异常 WARN，不可恢复 ERROR，排障细节 DEBUG
- 禁止 System.out/printStackTrace/字符串拼接
- 禁止输出密码/Token/JWT/PII/完整请求体
- 关键键：projectId/docName/workItemId/userId 必须出现
```
