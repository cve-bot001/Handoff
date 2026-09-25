# Java 后端 AI 代码规范

适用范围：ALM 后端代码（Spring Boot 3.4.1 + Java 17 + SVNKit + Redis + Apache POI + jjwt）。

目标：让 AI 生成的代码可直接合入、可维护、符合项目工程约束，并能稳定复现/验证。

权威依据：本规范以 **《阿里巴巴 Java 开发手册（黄山版）》** 为基线（项目 `pom.xml` 已集成 `p3c-pmd` 静态检查，`verify` 阶段执行阿里命名/注释/并发/常量/异常/流程控制/OOP/ORM/集合等规则集），并结合 **《Oracle Java Code Conventions》** 与 **《Effective Java》第三版** 的可读性建议。凡阿里手册有强制约定者，本规范以"【阿里】"标注其级别（强制/推荐/参考）。

---

## 1. 总原则

- 以现有代码风格为准：先读相邻文件与本规范，再改动。`PROJECT_STRUCTURE.md` 与 `AGENTS.md` 是权威模块地图，改动前先读。
- 最小改动原则：只改实现需求必须改的地方，避免"顺手重构"。无明确收益的重命名、抽函数、拆类必须先说明理由并获得确认。
- 不引入新依赖：`pom.xml` 当前依赖见 `§配置`。引入新 GAV 必须说明必要性、版本来源、许可证，并经审批。**禁止引入 Lombok**——本项目手写 getter/setter、构造器注入，保持一致。
- 不泄露信息：禁止在日志、异常消息、响应体中输出密钥、Token、Cookie、账号密码、JWT 明文。`aero.jwt.secret`、`AERO_REDIS_PASSWORD` 等只允许出现在配置占位符里。
- 先验证再交付：功能变更必须说明验证方式。能运行就运行（`mvn test` / `mvn spring-boot:run`），不能运行则给出明确手动验证步骤。
- **SVN 是数据库**：所有持久化经 `com.aero.svn.SvnService` 写入 `data/svn-repo/`，禁止引入 SQL/JPA/MyBatis。新增实体类型 = 新增 SVN 路径 + JSON/HTML 文件，不是新增表。

---

## 2. 包结构与模块边界

### 2.1 顶层包（`com.aero.*`）

| 包 | 职责 | 约束 |
|---|---|---|
| `svn/` | 持久化 + 版本 + 基线 | 唯一的 SVN 读写出口；其他包不直接操作 `SVNRepository` |
| `common/` | `ApiResponse`、`PageResult`、`XmlSerializationService` | 跨模块共享 DTO/工具，不含业务逻辑 |
| `config/` | `AsyncConfig`、`WebConfig`、`GlobalExceptionHandler`、`DataInitializer` | 仅装配/横切，不写业务 |
| `document/` | LiveDoc CRUD、版本、Word 导入导出 | 自包含 controller/service/repository/domain/dto |
| `workitem/` | 工作项、评论、链接、工作流 | 同上 |
| `user/` | JWT 认证 + 用户 CRUD | 同上 |
| `simulink/` | MATLAB/Simulink 集成 | 同上 |

### 2.2 模块内分层（强制）

每个功能包内部按 `controller → service → repository → svn` 分层，目录与职责对应：

```
workitem/
├── controller/    # REST 入口，只做路由、参数绑定、调用 service、返回包装
├── service/       # 业务编排（校验、组合、事务边界、反向链接等业务规则）
├── repository/    # 实体 ↔ JSON/XML 序列化的持久化适配（读/写/merge SVN）
├── domain/        # 实体与值对象（带 Jackson XML 注解的 POJO）
└── dto/           # 请求/响应 DTO、枚举、Link 角色等
```

- **模块自治**【阿里·强制】：`document/`、`workitem/`、`svn/` 等各自自包含，跨模块只允许经 `svn/`（持久化）或 `common/`（共享 DTO）。禁止 `workitem` 直接 `@Autowired` `document` 的 Service。
- **Controller 不碰持久化**【阿里·强制】：Controller 只调用 Service，不直接调 `SvnService` / `Repository`。
- **Service 不返回 SVN 内部类型**：Service 对外返回 domain/DTO，不把 `SVNDirEntry`、`SVNException` 暴露到 Controller。

---

## 3. 命名规范【阿里·强制】

### 3.1 通用

- 包名全小写、单数：`com.aero.workitem`，不 `workitems`。
- 类名 UpperCamelCase：`WorkItemService`、`DocumentController`。
- 方法/变量 lowerCamelCase：`listByDocument`、`projectId`。
- 常量全大写下划线：`DIR_CACHE_KEY_PREFIX`、`PREHEAT_MAX_DEPTH`。
- 抽象类以 `Abstract` 开头；异常类以 `Exception` 结尾；测试类以被测类名 + `Test` 结尾。

### 3.2 分层命名约定（与现有一致）

| 层 | 后缀 | 示例 |
|---|---|---|
| Controller | `Controller` | `WorkItemController` |
| Service | `Service` | `WorkItemService` |
| Repository（接口） | `Repository` | `WorkItemRepository` |
| Repository（实现） | `RepositoryImpl` 或 `PolarionXxxRepository` | `AeroWorkItemRepository` |
| DTO | `Request` / `Response` / `DTO` | `WorkItemCreateRequest` |
| 实体 | 名词，无后缀 | `WorkItem`、`Document` |
| 配置类 | `Config` | `AsyncConfig` |

### 3.3 方法命名

- 查询：`list` / `get` / `findById`（返回单个）/ `exists`（返回 boolean）。
- 写：`create` / `update` / `delete` / `save`（upsert）。
- 布尔返回：`is`/`has`/`can` 前缀，如 `hasReverse`、`isResolved`。
- 领域动词保留业务语义：`addComment`、`addLinkedWorkItem`、`invalidateDirectoryCache`。

---

## 4. 类与对象设计

### 4.1 依赖注入（强制）

- **构造器注入**，不用 `@Autowired` 字段注入。本项目无 Lombok，手写构造器；不可变依赖声明为 `private final`。

```java
@Service
public class WorkItemService {
    private final SvnService svn;
    private final WorkItemRepository workItemRepository;

    public WorkItemService(SvnService svn, WorkItemRepository workItemRepository) {
        this.svn = svn;
        this.workItemRepository = workItemRepository;
    }
}
```

- 可选依赖（如 Redis 可能未启用）用 `ObjectProvider<T>` 注入，运行时 `getIfAvailable()` 判空，参考 `SvnService` 对 `RedisTemplate` 的处理。
- **禁止**在 Bean 里用 `new` 创建同包业务对象后手动注入——让 Spring 装配。

### 4.2 实体与 DTO

- 实体（`domain/`）：带 `@JacksonXmlRootElement` / `@JacksonXmlProperty` 的 POJO，手写 getter/setter，字段私有。
- DTO（`dto/`）：请求体与响应体，`@JsonInclude(JsonInclude.Include.NON_NULL)` 控制空值序列化。
- **不要把实体直接当请求体回传**需要校验的场景——Controller 入参用专用 Request DTO + `@Valid`，Service 内部转换为实体。
- 集合字段返回前判空或初始化为空集合，避免 NPE：参考 `WorkItemRepository` 的 `new ArrayList<>()`。

### 4.3 不可变与并发

- 常量用 `private static final`；集合常量用 `Set.of(...)` / `List.of(...)`（不可变）。
- 共享可变状态用 `ConcurrentHashMap`，不用 `HashMap` + 自加锁【阿里·并发·强制】。
- `SimpleDateFormat` 非线程安全，用 `DateTimeFormatter` 或局部变量【阿里·并发·强制】。
- 单例 Bean 默认无状态；如需有状态缓存，明确文档化失效策略（见 `CacheService`）。

---

## 5. 方法签名与异常

### 5.1 异常处理（强制）

本项目当前**无自定义业务异常类**——`GlobalExceptionHandler` 用 `RuntimeException` + 中文 message 表示认证失败，`IllegalArgumentException` 表示参数校验，其余归 500。这是已知技术债（Phase 1 安全加固）。新增代码遵循：

- **优先用异常类型而非 message 串区分语义**：参数校验抛 `IllegalArgumentException`；业务规则违反（如"标题工作项不允许删除"）抛 `IllegalStateException` 或自定义 `BusinessException`（若引入须经评审）。
- **不要吞异常**：`catch` 后必须至少 `log.warn`/`log.error` 并记录原因，或重新抛出。允许的"静默忽略"仅限资源释放/abort 的 `catch (XxxException ignored) {}`，且必须注释说明为何忽略。
- **资源/事务中止必须放 finally 或 try-with-erasable**：`SvnService.modifyFiles` 在 `catch` 里 `editor.abortEdit()` 中止 FSFS 事务，避免锁泄漏——类似场景必须照做。
- **不向客户端泄漏内部细节**：异常 message 可能含 SVN 路径、堆栈。对外响应统一经 `GlobalExceptionHandler`，不把 `e.getMessage()` 原样塞进 `ApiResponse` 的 `detail`。

### 5.2 throws 声明

- 现状：Controller/Service 方法普遍 `throws Exception`（过宽，已知债）。**新增方法应声明具体受检异常**（如 `throws SVNException`、`throws IOException`），不要无脑 `throws Exception`。
- 受检 vs 非受检：SVNKit 的 `SVNException` 是受检，保留声明；业务校验用非受检（`IllegalArgumentException` 等）。

### 5.3 参数校验

- Controller 入参用 `@Valid` + `jakarta.validation` 注解（`@NotBlank`、`@Size` 等），`spring-boot-starter-validation` 已引入。
- Service 内部对跨字段、依赖外部状态的业务规则做显式 `if` 校验 + 抛 `IllegalArgumentException`。
- 提前 return / fail-fast：参数不合法立即抛出，不深入业务。

---

## 6. SVN 持久化规范（项目特有，强制）

### 6.1 一切写经 SvnService

- 写实体 = 调 `SvnService.writeFile` / `writeFiles` / `deleteFile` / `createDirectory`。
- **多文件写不是事务**：`writeFiles` 一次 commit 包含多个文件，但中途异常会留下部分提交。跨实体原子性需求必须说明并走业务补偿（如先写主实体、失败删回滚）。
- 每次写产生一个 SVN revision——版本历史是免费的，**不要在业务里再建一套历史表**。

### 6.2 路径约定

实体类型与 SVN 路径一一对应，新增实体必须沿用：

```
workitems/{projectId}/{id}.json
documents/{projectId}/{spaceId}/{docName}/{meta.json,content.html}
projects/{id}.json   users/{id}.json   templates/{id}.json
baselines/{projectId}/{id}.json   tags/{tagName}/
```

- 路径分隔符统一用 `/`（SVNKit 内部路径），不混用 `File.separator`。
- 中文/空格路径合法但需 UTF-8 编码，缓存 key 读写注意字符集（见 `SvnService.refreshAllDirCache`）。

### 6.3 缓存一致性

- 写操作成功后**必须失效受影响目录缓存**：调 `invalidateDirectoryCache(dir)` 或 `invalidateDirectoryCachePublic`，参考 `modifyFiles` 失效祖先目录。
- 缓存是 best-effort：Redis 不可用时回退 SVN 回源，**不得让缓存失败阻塞主流程**。
- 禁止 `KEYS` / `FLUSHDB`（云 Redis 禁用），用 `SCAN`。

---

## 7. 控制器与 REST

### 7.1 路由约定

- 所有端点在 `/api/` 下。文档端点嵌套：`/api/projects/{pid}/spaces/{sid}/documents/...`。
- 资源命名用复数名词：`/workitems`、`/documents`。
- HTTP 动词语义：GET 查询、POST 新建、PUT 整体更新、DELETE 删除、PATCH 局部更新（本项目目前用 PUT 居多，保持一致）。

### 7.2 响应包装

- 列表查询返回 `PageResult<T>`（见 `WorkItemController.list`）。
- 统一响应可用 `ApiResponse.ok(data)` / `ApiResponse.error(msg)`。
- **错误响应不泄漏**：经 `GlobalExceptionHandler`，返回 `{message, detail}`，`detail` 只放对用户有意义的信息，不放 SVN 路径/堆栈。

### 7.3 参数绑定

- 路径参数 `@PathVariable`、查询参数 `@RequestParam(required=false)`、请求体 `@RequestBody` + `@Valid`。
- 不要用 `Map<String,String>` 当请求体（现有 `addComment` 如此是债）——新增端点用专用 DTO。

---

## 8. 注释规范【阿里·强制】

### 8.1 何时写注释

- 类/方法**做什么、为什么这么设计**写注释；**怎么做**（能从代码读出的）不写。
- 公共 API、跨模块被调用的方法必须写 Javadoc。
- 复杂业务规则、SVN 路径含义、缓存失效边界条件必须注释"为什么"。

### 8.2 格式

- Javadoc 用 `/** */`，字段注释用 `/** */` 或行内 `//`，保持与相邻文件一致。
- 注释用中文（与现有代码一致），但**类名/标识符用英文**。
- TODO 格式：`// TODO(姓名/工号): 描述`，禁止裸 `// todo`。
- 已注释掉的代码块**禁止提交**，删除或留注释说明为何保留。

### 8.3 示例（取自 `SvnService`，符合规范）

```java
/**
 * 目录缓存 key 前缀。带版本后缀，便于在缓存策略升级（如 TTL 模型变化）
 * 时让旧 key 自然失效、不误用。
 */
private static final String DIR_CACHE_KEY_PREFIX = "aero:svn:dir:v2:";
```

---

## 9. 并发与异步

- 异步任务用 `@Async("taskExecutor")`，线程池配置见 `AsyncConfig`（core 5 / max 10 / queue 25，前缀 `aero-async-`）。
- 手动起线程必须设 `daemon=true` 并命名（参考 `onApplicationReady` 的 `svn-dir-cache-preheat`），禁止裸 `new Thread(() -> ...).start()` 无名线程。
- 长任务加超时/深度上限（参考 `PREHEAT_MAX_DEPTH`），避免拖垮启动。
- 共享可变集合用并发类型；不可变快照用 `List.copyOf` / `new ArrayList<>(src)`。

---

## 10. 测试规范

- 测试与生产代码同包不同目录（`src/test/java` 镜像 `src/main/java`）。
- 命名：`被测类Test`，方法 `test<场景>` 或 `should<期望> when<条件>`。
- 用 JUnit 5 + Spring Boot Test（`spring-boot-starter-test` 已引入）。
- 单测命令：`mvn test -Dtest=ClassName#method`。
- 涉及 SVN 的测试用临时仓库（`@TempDir`），不碰生产 `data/svn-repo/`。
- 断言用 AssertJ（自带）或 JUnit 断言，禁止 `System.out.println` 当断言。

---

## 11. 安全与合规

- 禁止硬编码密钥：`aero.jwt.secret`、Redis 密码走 `${ENV:fallback}` 占位符，fallback 仅限本地。
- **当前密码明文存储、无全局 JWT 过滤器——已知债，不在本次修复，但新增代码不得加重该问题**。
- 用户输入做 XSS/路径穿越校验：文档名、docName 拼进 SVN 路径前拒绝 `../`、`//`。
- Word 导入导出（`DocumentImportExportService`）的样式映射表改一处必须前后端同步，见前端规范 §7。
- 不在日志里打印完整请求体/响应体（可能含敏感数据）。

---

## 12. 验收清单（每次交付自检）

- 是否先读了 `PROJECT_STRUCTURE.md` / 相邻文件，沿用现有风格？
- 是否只改了必要文件？有无顺手重构/格式化？
- 是否引入了新依赖（含 Lombok）？如有是否经审批？
- 分层是否正确？Controller 是否直接碰了 `SvnService`？
- 异常是否分类处理？是否泄漏 SVN 路径/堆栈给客户端？
- 写 SVN 后是否失效了目录缓存？
- 日志是否遵循日志规范（见《日志规范》）？有无残留 `System.out` / `e.printStackTrace()`？
- `mvn test` 是否通过？`p3c-pmd` 的 `verify` 是否有违规？
- 是否有注释掉的代码块残留？
- 是否有硬编码密钥/账号密码？

---

## 13. AI 输出模板（推荐直接复制）

向 AI 提需求时，建议使用以下结构：

```
1) 需求：
- 目标：要实现/修复什么
- 路径：com.aero.<模块>.<层>.<类>（或文件路径）
- 复现步骤：至少 3 步（接口调用 / 数据状态）
- 期望结果：可观察的行为/响应变化
- 约束：不能改什么、必须保留什么、分层边界

2) 交付要求：
- 只改必要文件，不引入新依赖（尤其 Lombok）
- Controller/Service/Repository 分层清晰
- 写 SVN 后失效相关缓存
- 异常分类、不泄漏内部细节
- 日志遵循《日志规范》
- 给出验证步骤（mvn test / curl 示例）
- 列出改动文件与关键实现点
```
