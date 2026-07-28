import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the overview without detailed data", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.ok(html.length < 200_000, "首页不应在服务端携带完整文章正文");
  assert.match(html, /<title>公众号数据看板<\/title>/);
  assert.match(html, /公众号数据看板/);
  assert.match(html, /AI 本轮更新/);
  assert.match(html, /政策本轮更新/);
  assert.match(html, /文章总量/);
  assert.match(html, /监测来源/);
  assert.match(html, /获取最新数据/);
  assert.match(html, /最近检查：(?:<!-- -->)?2026-07-21/);
  assert.match(html, /每 2 小时检查一次/);
  assert.match(html, /href="\/ai-articles"/);
  assert.match(html, /href="\/policy-articles"/);
  assert.match(html, /href="\/sources"/);
  assert.match(html, /href="\/rules"/);
  assert.match(html, /href="\/task-logs"/);
  assert.match(html, /href="\/my-account"/);
  assert.match(html, /登录公众号/);
  assert.doesNotMatch(html, /给园区运营同事一起看的内部工作台/);
  assert.doesNotMatch(html, /AI 摘要/);
  assert.doesNotMatch(html, /查看微信原文/);
  assert.doesNotMatch(html, /class="status-card"/);
  assert.doesNotMatch(html, /Your site is taking shape|react-loading-skeleton|codex-preview/i);
});

test("server-renders lightweight shells for detailed routes", async () => {
  const [aiArticles, policyArticles, sources, rules, taskLogs, myAccount, yangfanArticles] = await Promise.all([
    render("/ai-articles").then((response) => response.text()),
    render("/policy-articles").then((response) => response.text()),
    render("/sources").then((response) => response.text()),
    render("/rules").then((response) => response.text()),
    render("/task-logs").then((response) => response.text()),
    render("/my-account").then((response) => response.text()),
    render("/yangfan-articles").then((response) => response.text()),
  ]);
  assert.match(aiArticles, /AI 文章/);
  assert.match(aiArticles, /标题或正文/);
  assert.match(policyArticles, /政策文章/);
  assert.match(policyArticles, /全部来源/);
  assert.match(policyArticles, /全部主标签/);
  assert.match(sources, /监测来源/);
  assert.match(sources, /政策公众号/);
  assert.match(sources, /输入公众号准确名称/);
  assert.match(rules, /当前收集口径/);
  assert.match(rules, /记录字段/);
  assert.match(rules, /主标签/);
  assert.match(rules, /公示公告/);
  assert.match(rules, /申报通知/);
  assert.match(taskLogs, /任务日志/);
  assert.match(taskLogs, /获取记录/);
  assert.match(myAccount, /我的文章/);
  assert.match(myAccount, /登录并授权公众号/);
  assert.match(myAccount, /已发布内容/);
  assert.match(myAccount, /疑似已发内容/);
  assert.match(yangfanArticles, /洋帆中心历史文章/);
  assert.match(yangfanArticles, /获取全部历史文章/);
  assert.match(yangfanArticles, /标题或正文/);
});

test("uses real monitoring data and custom dashboard code", async () => {
  const [data, page, component, packageJson] = await Promise.all([
    readFile(new URL("../app/dashboardData.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/Dashboard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(data, /"ai": 132/);
  assert.match(data, /"policy": 273/);
  assert.match(data, /"primaryTag":/);
  assert.match(data, /"公示公告"/);
  assert.match(data, /"智能体"/);
  assert.match(data, /"taskLogs":/);
  assert.match(page, /<Dashboard data=\{dashboardOverviewData\}/);
  assert.match(component, /use client/);
  assert.match(component, /setQuery/);
  assert.match(component, /ArticleDetailPage/);
  assert.match(component, /OWN_ACCOUNTS_KEY/);
  assert.match(component, /ARTICLE_ACTIONS_KEY/);
  assert.match(component, /useState<ArticleActionMap>\(\{\}\)/);
  assert.match(component, /useState<string\[\]>\(\[\]\)/);
  assert.match(component, /setAccounts\(readStoredJson<string\[\]>\(OWN_ACCOUNTS_KEY, \[\]\)\)/);
  assert.match(component, /\/api\/dashboard/);
  assert.match(component, /\/api\/sources/);
  assert.match(component, /LOCAL_MONITOR_URL/);
  assert.match(component, /\/dashboard/);
  assert.match(component, /\/yangfan/);
  assert.match(component, /\/yangfan-history/);
  assert.match(component, /已有获取任务正在运行，正在读取进度/);
  assert.match(component, /无法连接本机数据服务/);
  assert.match(component, /会话已失效，请重新生成 X-Auth-Key/);
  assert.match(component, /部分账号异常，请查看任务日志/);
  assert.doesNotMatch(component, /\/invalid session\|认证已过期/i);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
});

test("keeps the Windows setup launcher ASCII-only", async () => {
  const launcher = await readFile(new URL("../../首次设置.bat", import.meta.url));
  assert.equal([...launcher].every((byte) => byte <= 0x7f), true);
  assert.match(launcher.toString("ascii"), /node "%~dp0monitor\.mjs" setup/);
});
