# Repository Guidelines

## Project Structure & Module Organization

- Handoff’s Spring Boot 3.5 backend lives in `backend/src/main/java/edu/neusoft/tongchuangji/`. Put HTTP handling in `controller/`, business rules in `service/`, and `JdbcTemplate` queries in `repository/`.
- Spring serves `frontend/` and bundles it into the JAR. Under `frontend/js/`, `api.js` handles requests, `app.js` routes views, `demand.js` recognizes items locally, `markers.js` draws photo annotations, and `market.js` renders ECharts. Keep third-party licenses in `frontend/vendor/`.
- `database/` holds the schema and seed data. `tools/` contains integration tests and fixtures. Update [the API contract](docs/api/api-contract.md) when endpoints change.

## Build & Local Development

Use JDK 21, Maven, MySQL 5.7 and Redis 7. Set `DB_PASSWORD` and run commands from the repository root.

1. Run JUnit tests and build with `mvn -f backend/pom.xml package`.
2. Initialize a **disposable database**. This drops and recreates tables in `tongchuangji`. For existing data, follow the [migration instructions](README.md#一怎么跑起来).

   ```sh
   cat database/schema.sql database/data.sql | mysql -u root -p --default-character-set=utf8mb4
   ```

3. Start from `backend/` for live frontend changes. Open `http://127.0.0.1:8081/`.

   ```sh
   (cd backend && mvn spring-boot:run -Dspring-boot.run.arguments=--server.port=8081)
   ```

## Coding Style & Naming

Follow `.editorconfig`. Use UTF-8, LF, a final newline, four spaces for Java, and two elsewhere. The build has no dedicated linter. Use PascalCase for Java classes (`OrderService`) and camelCase for Java methods and JavaScript functions. Keep layout in `app.css` and theme overrides in `theme-brutal.css`.

## Testing Guidelines

Run `node --test tools/_check_demand.js` for recognition and `python3 tools/check_contract.py` for endpoint coverage. Add JUnit tests under `backend/src/test/java/`. No coverage percentage is enforced.

Run `python3 tools/verify_all.py --reset-test-db --full` against a **dedicated test server, MySQL and Redis**. Each suite replaces test data in `tongchuangji` and clears `tcj:*`. Install Python `websockets` and Node `playwright-core`. Tests default to Edge. Set `BROWSER_CHANNEL=chrome` or install WebKit with `npx playwright-core install webkit` and set `BROWSER_CHANNEL=webkit`. Run browsers sequentially when sharing databases. See [test setup](README.md#验证).

Name focused checks `_check_<feature>.py` and `_check_<feature>_e2e.js`. Preserve seed distinctions such as U04’s `null` reputation and U05’s zero.

## Commits & Pull Requests

Follow [the commit convention](docs/standards/commit-convention.md). Use `type(scope): summary` with an imperative summary of at most 50 characters and no final period. Recent commits use Chinese, e.g. `fix(frontend): 修正未登录求购回跳仍指向分类页`.

For feature PRs against `develop`, describe the change, link related issues, report test results or skipped checks, and attach mobile and desktop screenshots for UI changes.
