/* 浏览器测试共享入口。使用本机 Edge、Chrome，或 Playwright 安装的 WebKit。 */
const { chromium, webkit } = require("playwright-core");

function launchBrowser() {
  const channel = process.env.BROWSER_CHANNEL || "msedge";
  return channel === "webkit"
    ? webkit.launch({ headless: true })
    : chromium.launch({ channel, headless: true });
}

module.exports = { launchBrowser };
