"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

type Track = "AI" | "政策";
type Source = { id: string; track: Track; name: string; fakeid?: string; articleUrl?: string };
type TaskLog = { id?: string; index?: number; time: string; account?: string; result: "成功" | "失败"; reason?: string; message?: string };
type TaskRun = {
  id: string;
  index?: number;
  startedAt: string;
  finishedAt: string;
  result: "全部正常" | "部分异常" | "全部异常";
  success: number;
  failed: number;
  total: number;
  reason?: string;
  records: readonly TaskLog[];
};
type ArticleAction = { read?: boolean; transferred?: boolean; deleted?: boolean };
type ArticleActionMap = Record<string, ArticleAction>;
type Article = {
  id: string;
  type: Track;
  status: string;
  title: string;
  source: string;
  published: string;
  captured: string;
  category: string;
  grade?: string;
  score?: number;
  primaryTag?: string;
  secondaryTags?: readonly string[];
  tags: readonly string[];
  url: string;
  aiSummary: string;
  body: string;
  read?: boolean | "是" | "否";
  transferred?: boolean | "是" | "否";
  isRead?: boolean | "是" | "否";
  isTransferred?: boolean | "是" | "否";
};
type YangfanArticle = Pick<Article, "id" | "title" | "source" | "published" | "captured" | "url" | "body">;

export type DashboardData = {
  status: { checkedAt?: string; status?: string; aiNew?: number; policyNew?: number; filtered?: number; failed?: number };
  totals: { ai: number; policy: number; sources: number };
  sources: { ai: readonly (string | Source)[]; policy: readonly (string | Source)[] };
  latest: { ai: readonly Article[]; policy: readonly Article[] };
  taskLogs?: readonly TaskLog[];
  taskRuns?: readonly TaskRun[];
  rules: {
    strategy: string;
    fields: readonly string[];
    tags?: readonly string[];
    primaryTags?: { ai: readonly string[]; policy: readonly string[] };
    secondaryTags?: readonly string[];
  };
};

type View = "overview" | "aiArticles" | "policyArticles" | "sources" | "rules" | "taskLogs" | "myAccount" | "yangfanArticles";
const PAGE_SIZE = 20;
const ARTICLE_ACTIONS_KEY = "wechat-monitor-article-actions";
const OWN_ACCOUNTS_KEY = "wechat-monitor-own-accounts";
const LOCAL_MONITOR_URL =
  typeof window === "undefined" || ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
    ? "http://127.0.0.1:3031"
    : "https://api.fox-policy.online";

const navigation: readonly { view: View; href: string; label: string; icon: string }[] = [
  { view: "overview", href: "/", label: "数据看板", icon: "01" },
  { view: "aiArticles", href: "/ai-articles", label: "AI 文章", icon: "02" },
  { view: "policyArticles", href: "/policy-articles", label: "政策文章", icon: "03" },
  { view: "yangfanArticles", href: "/yangfan-articles", label: "洋帆中心", icon: "04" },
  { view: "sources", href: "/sources", label: "监测来源", icon: "05" },
  { view: "rules", href: "/rules", label: "收集规则", icon: "06" },
  { view: "taskLogs", href: "/task-logs", label: "任务日志", icon: "07" },
  { view: "myAccount", href: "/my-account", label: "我的文章", icon: "08" },
];

const pageHeadings = {
  aiArticles: { eyebrow: "AI Intelligence", title: "AI 文章" },
  policyArticles: { eyebrow: "Policy Intelligence", title: "政策文章" },
  sources: { eyebrow: "Monitoring Sources", title: "监测来源" },
  rules: { eyebrow: "Collection Rules", title: "收集规则" },
  taskLogs: { eyebrow: "Task Logs", title: "任务日志" },
  myAccount: { eyebrow: "My Publications", title: "我的文章" },
  yangfanArticles: { eyebrow: "Yangfan Center", title: "洋帆中心历史文章" },
};

function sourceRows(items: readonly (string | Source)[], track: Track): Source[] {
  return items.map((item, index) => typeof item === "string" ? { id: `${track}-${index}-${item}`, track, name: item } : item);
}

function flagIsYes(value: unknown) {
  return value === true || value === "是" || value === "yes" || value === "true" || value === 1;
}

function articleHandled(article: Article) {
  return flagIsYes(article.read ?? article.isRead) || flagIsYes(article.transferred ?? article.isTransferred);
}

function currentRoundCount(articles: readonly Article[]) {
  return articles.filter((article) => !articleHandled(article)).length;
}

function articleKey(article: Article) {
  return `${article.type}:${article.id}`;
}

function readStoredJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

function applyArticleActions(data: DashboardData, actions: ArticleActionMap): DashboardData {
  const apply = (article: Article) => {
    const action = actions[articleKey(article)];
    if (!action) return article;
    return {
      ...article,
      read: action.read ?? article.read,
      transferred: action.transferred ?? article.transferred,
    };
  };
  const keep = (article: Article) => !actions[articleKey(article)]?.deleted;
  return {
    ...data,
    latest: {
      ai: data.latest.ai.filter(keep).map(apply),
      policy: data.latest.policy.filter(keep).map(apply),
    },
  };
}

function normalizeData(data: DashboardData): DashboardData {
  const ai = sourceRows(data.sources.ai, "AI");
  const policy = sourceRows(data.sources.policy, "政策");
  const latestRun = data.taskRuns?.[0];
  return {
    ...data,
    status: {
      ...data.status,
      aiNew: currentRoundCount(data.latest.ai),
      policyNew: currentRoundCount(data.latest.policy),
      failed: latestRun?.failed ?? data.status.failed,
    },
    totals: { ...data.totals, sources: ai.length + policy.length },
    sources: { ai, policy },
  };
}

function runStatusTone(data: DashboardData) {
  const latestRun = data.taskRuns?.[0];
  if (!latestRun) return (data.status.failed ?? 0) > 0 ? "warning" : "ok";
  if (latestRun.failed === 0) return "ok";
  if (latestRun.success === 0) return "error";
  return "warning";
}

function primaryTag(article: Article) {
  if (article.primaryTag) return article.primaryTag;
  const corpus = `${article.title} ${article.tags.join(" ")}`;
  if (article.type === "政策") {
    if (/公示|公告|名单|结果/.test(corpus)) return "公示公告";
    if (/申报|征集|申请|报名|截止|通知/.test(corpus)) return "申报通知";
    return "政策";
  }
  if (/智能体|Agent/i.test(corpus)) return "智能体";
  if (/大模型|模型|LLM/i.test(corpus)) return "大模型";
  return "AI 趋势";
}

function secondaryTags(article: Article) {
  if (article.secondaryTags) return article.secondaryTags;
  const main = primaryTag(article);
  return article.tags.filter((tag) => tag !== main && tag !== article.type);
}

function shortDate(value?: string) {
  if (!value) return "未知时间";
  return value.replace("T", " ").replace(".000Z", "");
}

function articleHref(article: Article) {
  const root = article.type === "AI" ? "/ai-articles" : "/policy-articles";
  return `${root}/${encodeURIComponent(article.id)}`;
}

export function Dashboard({ data: initialData, view = "overview", articleId, taskRunId, yangfanArticleId }: { data: DashboardData; view?: View; articleId?: string; taskRunId?: string; yangfanArticleId?: string }) {
  const [rawData, setRawData] = useState(initialData);
  const [articleActions, setArticleActions] = useState<ArticleActionMap>({});
  const data = useMemo(() => normalizeData(applyArticleActions(rawData, articleActions)), [rawData, articleActions]);

  useEffect(() => {
    setArticleActions(readStoredJson<ArticleActionMap>(ARTICLE_ACTIONS_KEY, {}));
  }, []);

  const updateArticleAction = (article: Article, patch: ArticleAction) => {
    setArticleActions((current) => {
      const key = articleKey(article);
      const next = { ...current, [key]: { ...current[key], ...patch } };
      window.localStorage.setItem(ARTICLE_ACTIONS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const refreshDashboard = useCallback(async () => {
    try {
      const local = await fetch(`${LOCAL_MONITOR_URL}/dashboard`);
      if (local.ok) {
        const payload = await local.json() as { data?: DashboardData };
        if (payload.data) {
          setRawData(payload.data);
          return;
        }
      }
    } catch {
      // The local bridge is optional when the dashboard is opened elsewhere.
    }
    try {
      const response = await fetch("/api/dashboard", { cache: "no-store" });
      if (!response.ok) return;
      const payload = await response.json() as { data?: DashboardData };
      if (payload.data) setRawData(payload.data);
    } catch {
      // Keep the bundled snapshot visible while live sync recovers.
    }
  }, []);

  useEffect(() => {
    void refreshDashboard();
    const timer = window.setInterval(() => { void refreshDashboard(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [refreshDashboard]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="公众号监测首页">
          <span className="brand-mark">W</span>
          <span className="brand-copy"><strong>公众号监测</strong><small>园区运营工作台</small></span>
        </Link>
        <nav className="side-nav" aria-label="主导航">
          {navigation.map((item) => (
            <Link aria-current={view === item.view ? "page" : undefined} className={view === item.view ? "active" : ""} href={item.href} key={item.view} title={item.label}>
              <span className="nav-index" aria-hidden="true">{item.icon}</span><span className="nav-label">{item.label}</span>
            </Link>
          ))}
        </nav>
        <Link className="wechat-login-entry" href="/my-account">
          <span className="login-entry-mark" aria-hidden="true">+</span>
          <span><strong>登录公众号</strong><small>授权后同步最新发文</small></span>
        </Link>
        <div className="sidebar-status">
          <span className={`status-dot ${runStatusTone(data)}`} />
          <span className="status-copy">
            <strong>{data.status.status || "运行正常"}</strong>
            <small>最近检查：{data.status.checkedAt || "等待首次检查"}</small>
            <small>每 2 小时检查一次</small>
          </span>
        </div>
      </aside>
      <main className="dashboard-shell">
        {view === "overview" ? <Overview data={data} onRefresh={refreshDashboard} /> : null}
        {view === "aiArticles" ? <ArticlesView data={data} track="AI" articleId={articleId} onArticleAction={updateArticleAction} /> : null}
        {view === "policyArticles" ? <ArticlesView data={data} track="政策" articleId={articleId} onArticleAction={updateArticleAction} /> : null}
        {view === "sources" ? <SourcesView data={data} onDataChange={setRawData} /> : null}
        {view === "rules" ? <RulesView data={data} /> : null}
        {view === "taskLogs" ? <TaskLogsView data={data} taskRunId={taskRunId} /> : null}
        {view === "myAccount" ? <MyAccountView data={data} /> : null}
        {view === "yangfanArticles" ? <YangfanArticlesView articleId={yangfanArticleId} /> : null}
      </main>
    </div>
  );
}

function Overview({ data, onRefresh }: { data: DashboardData; onRefresh: () => Promise<void> }) {
  const totalArticles = data.totals.ai + data.totals.policy;
  const [runState, setRunState] = useState<"idle" | "running" | "succeeded" | "issues" | "failed">("idle");
  const [message, setMessage] = useState("");
  const getLatestData = async () => {
    setRunState("running");
    setMessage("正在获取最新数据");
    try {
      const start = await fetch(`${LOCAL_MONITOR_URL}/runs`, { method: "POST" });
      let payload = await start.json() as { run?: { id?: string }; error?: string };
      if (start.status === 409) {
        const health = await fetch(`${LOCAL_MONITOR_URL}/health`);
        const current = health.ok ? await health.json() as { active?: { id?: string } } : null;
        if (!current?.active?.id) throw new Error(payload.error || "已有获取任务正在运行，请稍后重试");
        payload = { run: { id: current.active.id } };
        setMessage("已有获取任务正在运行，正在读取进度");
      } else if (!start.ok) {
        throw new Error(payload.error || "未能启动获取任务");
      }
      const id = payload.run?.id;
      if (!id) throw new Error("未能创建获取任务");
      for (let attempt = 0; attempt < 300; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        const status = await fetch(`${LOCAL_MONITOR_URL}/runs/${encodeURIComponent(id)}`);
        if (!status.ok) throw new Error("获取任务状态丢失");
        const task = await status.json() as { run?: { status?: string; output?: string } };
        if (task.run?.status === "running") continue;
        await onRefresh();
        if (task.run?.status === "succeeded") {
          setRunState("succeeded");
          setMessage("数据已更新");
        } else {
          setRunState("issues");
          const output = task.run?.output ?? "";
          setMessage(/WeWe RSS.*微信读书账号已失效/i.test(output) ? "WeWe RSS 登录已失效，请重新扫码" : /认证已过期|尚未保存 X-Auth-Key/i.test(output) ? "会话已失效，请重新生成 X-Auth-Key" : "已完成，部分账号异常，请查看任务日志");
        }
        return;
      }
      throw new Error("获取超时，请查看任务日志");
    } catch (error) {
      setRunState("failed");
      setMessage(error instanceof TypeError ? "无法连接本机数据服务，请确认本机监测服务正在运行" : error instanceof Error ? error.message : "获取失败");
    }
  };
  return <>
    <section className="overview-hero"><div><p className="eyebrow">WeChat Intelligence Desk</p><h1>公众号数据看板</h1></div><div className="dashboard-refresh"><button aria-busy={runState === "running"} className={runState === "running" ? "is-running" : ""} disabled={runState === "running"} onClick={() => void getLatestData()} type="button"><span aria-hidden="true">↻</span>{runState === "running" ? "获取中" : "获取最新数据"}</button>{message ? <small className={runState}>{message}</small> : null}</div></section>
    <section className="metric-grid" aria-label="数据总览">
      <Metric href="/ai-articles" title="AI 本轮更新" value={data.status.aiNew ?? 0} suffix="条" note="未标记已读/已转的 AI 文章" tone="purple" />
      <Metric href="/policy-articles" title="政策本轮更新" value={data.status.policyNew ?? 0} suffix="条" note="未标记已读/已转的政策资讯" tone="green" />
      <Metric title="文章总量" value={totalArticles} suffix="条" note="AI 与政策文章累计" tone="blue" />
      <Metric title="监测来源" value={data.totals.sources} suffix="个" note="持续跟踪的公众号" tone="amber" />
    </section>
    <section className="overview-band" aria-label="监测概况">
      <div className="overview-band-head"><div><p className="eyebrow">Monitoring Overview</p><h2>本轮监测概况</h2></div></div>
      <div className="overview-stats">
        <OverviewStat label="AI 累计" value={data.totals.ai} />
        <OverviewStat label="政策累计" value={data.totals.policy} />
        <OverviewStat label="已过滤" value={data.status.filtered ?? 0} />
        <OverviewStat label="失败任务" value={data.status.failed ?? 0} warning={(data.status.failed ?? 0) > 0} />
      </div>
    </section>
  </>;
}

function ArticlesView({ data, track, articleId, onArticleAction }: { data: DashboardData; track: Track; articleId?: string; onArticleAction: (article: Article, patch: ArticleAction) => void }) {
  const articles = useMemo(() => [...(track === "AI" ? data.latest.ai : data.latest.policy)], [data.latest.ai, data.latest.policy, track]);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("全部来源");
  const [tag, setTag] = useState("全部主标签");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const filtered = articles.filter((article) => {
    const text = `${article.title} ${article.body} ${article.source} ${primaryTag(article)} ${secondaryTags(article).join(" ")} ${article.aiSummary}`.toLowerCase();
    return (source === "全部来源" || article.source === source)
      && (tag === "全部主标签" || primaryTag(article) === tag)
      && text.includes(query.trim().toLowerCase());
  });
  const visible = filtered.slice(0, visibleCount);
  const selected = articleId ? articles.find((article) => article.id === articleId) : undefined;
  const sources = Array.from(new Set(articles.map((item) => item.source))).sort((a, b) => a.localeCompare(b, "zh-CN"));
  const primaryTags = Array.from(new Set(articles.map((item) => primaryTag(item)))).sort((a, b) => a.localeCompare(b, "zh-CN"));
  const view = track === "AI" ? "aiArticles" : "policyArticles";

  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [query, source, tag, track]);

  if (articleId && !articles.length) return <section className="empty-state compact"><p>正在读取文章内容。</p></section>;
  if (articleId) return selected ? <ArticleDetailPage article={selected} /> : <MissingArticle track={track} />;

  return <>
    <PageHeading view={view} meta={`${filtered.length} 条可查看`} />
    <section className="article-page">
      <div className="toolbar article-toolbar" aria-label="文章筛选">
        <label className="search-box"><span>搜索</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="标题或正文" /></label>
        <label className="select-box"><span>来源</span><select value={source} onChange={(event) => setSource(event.target.value)}><option>全部来源</option>{sources.map((item) => <option key={item}>{item}</option>)}</select></label>
        {track === "政策" ? <label className="select-box"><span>主标签</span><select value={tag} onChange={(event) => setTag(event.target.value)}><option>全部主标签</option>{primaryTags.map((item) => <option key={item}>{item}</option>)}</select></label> : null}
      </div>
      <div className="article-list full-list">{visible.map((article) => <ArticleCard article={article} key={article.id} onArticleAction={onArticleAction} />)}</div>
      {visibleCount < filtered.length ? <div className="load-more"><button type="button" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>加载更多</button></div> : null}
    </section>
  </>;
}

function ArticleCard({ article, onArticleAction }: { article: Article; onArticleAction: (article: Article, patch: ArticleAction) => void }) {
  const isRead = flagIsYes(article.read ?? article.isRead);
  const isTransferred = flagIsYes(article.transferred ?? article.isTransferred);
  return <article className="article-card action-card">
    <Link className="article-card-main" href={articleHref(article)}>
      <div className="article-topline"><span>{article.source}</span><span>{shortDate(article.published)}</span></div>
      <h3>{article.title}</h3>
      <p>{article.aiSummary}</p>
      <ArticleTags article={article} />
    </Link>
    <div className="article-actions" aria-label={`${article.title} 操作`}>
      <button className={isRead ? "active" : ""} type="button" onClick={() => onArticleAction(article, { read: !isRead })}>{isRead ? "已读" : "已读"}</button>
      <button className={isTransferred ? "active" : ""} type="button" onClick={() => onArticleAction(article, { transferred: !isTransferred })}>{isTransferred ? "已转" : "已转"}</button>
      <button className="danger" type="button" onClick={() => onArticleAction(article, { deleted: true })}>删除</button>
    </div>
  </article>;
}

function ArticleDetailPage({ article }: { article: Article }) {
  const listHref = article.type === "AI" ? "/ai-articles" : "/policy-articles";
  return <article className="article-detail-page">
    <Link className="back-link" href={listHref}><span aria-hidden="true" className="back-link-arrow">&lt;</span><span>返回{article.type === "AI" ? "AI文章" : "政策文章"}</span></Link>
    <header className="article-detail-hero">
      <div className="article-topline"><span>{article.source}</span><span>{shortDate(article.published)}</span></div>
      <h1>{article.title}</h1>
      <ArticleTags article={article} />
    </header>
    <section className="detail-block article-body"><h2>正文</h2><p>{article.body}</p></section>
    {article.url ? <a className="source-link" href={article.url} rel="noreferrer" target="_blank">查看微信原文</a> : null}
  </article>;
}

function MissingArticle({ track }: { track: Track }) {
  return <section className="empty-state"><h1>没有找到这篇文章</h1><p>它可能还没有同步到当前网页数据里。</p><Link href={track === "AI" ? "/ai-articles" : "/policy-articles"}>返回文章列表</Link></section>;
}

function SourcesView({ data, onDataChange }: { data: DashboardData; onDataChange: (data: DashboardData) => void }) {
  const [pendingKey, setPendingKey] = useState("");
  const [error, setError] = useState("");
  const mutate = async (request: Promise<Response>) => {
    setError("");
    const response = await request;
    const payload = response.status === 204 ? {} : await response.json() as { data?: DashboardData; error?: string };
    if (!response.ok) throw new Error(payload.error || "更新监测来源失败");
    const latest = await fetch("/api/dashboard", { cache: "no-store" });
    const latestPayload = await latest.json() as { data?: DashboardData };
    if (latestPayload.data) onDataChange(normalizeData(latestPayload.data));
  };
  const waitForRun = async (id: string) => {
    for (let attempt = 0; attempt < 90; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
      const response = await fetch(`${LOCAL_MONITOR_URL}/runs/${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error("同步任务状态丢失");
      const payload = await response.json() as { run?: { status?: string; output?: string } };
      if (payload.run?.status === "running") continue;
      if (payload.run?.status !== "succeeded") throw new Error(payload.run?.output || "同步到 WeWe RSS 失败");
      return;
    }
    throw new Error("同步超时，请在任务日志中查看详情");
  };
  const add = async (track: Track, name: string, articleUrl: string) => {
    setPendingKey(`add-${track}`);
    try {
      await mutate(fetch("/api/sources", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ track, name, articleUrl }) }));
      const response = await fetch(`${LOCAL_MONITOR_URL}/sync-sources`, { method: "POST" });
      const payload = await response.json() as { run?: { id?: string }; error?: string };
      if (!response.ok || !payload.run?.id) throw new Error(payload.error || "来源已保存，但未能同步到 WeWe RSS");
      await waitForRun(payload.run.id);
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : "更新监测来源失败"); throw reason; }
    finally { setPendingKey(""); }
  };
  const remove = async (source: Source) => {
    setPendingKey(source.id);
    try { await mutate(fetch(`/api/sources?id=${encodeURIComponent(source.id)}`, { method: "DELETE" })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "更新监测来源失败"); }
    finally { setPendingKey(""); }
  };
  return <>
    <PageHeading view="sources" meta={`${data.totals.sources} 个公众号`} />
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    <section className="source-page">
      <SourceGroup title="AI 公众号" items={sourceRows(data.sources.ai, "AI")} accent="ai" pendingKey={pendingKey} onAdd={add} onRemove={remove} />
      <SourceGroup title="政策公众号" items={sourceRows(data.sources.policy, "政策")} accent="policy" pendingKey={pendingKey} onAdd={add} onRemove={remove} />
    </section>
  </>;
}

function RulesView({ data }: { data: DashboardData }) {
  const primary = data.rules.primaryTags ?? { ai: ["AI 趋势", "大模型", "智能体"], policy: ["政策", "公示公告", "申报通知"] };
  const secondary = data.rules.secondaryTags ?? data.rules.tags ?? [];
  return <><PageHeading view="rules" meta="当前生效版本" /><section className="rules-page">
    <div className="rules-card rule-strategy"><p className="eyebrow">Collection Strategy</p><h2>当前收集口径</h2><p>{data.rules.strategy}</p></div>
    <div className="rules-card"><p className="eyebrow">Data Fields</p><h2>记录字段</h2><div className="field-list">{data.rules.fields.map((field, index) => <span key={field}><small>{String(index + 1).padStart(2, "0")}</small>{field}</span>)}</div></div>
    <div className="rules-card"><p className="eyebrow">Primary Tags</p><h2>主标签</h2><TagSection label="AI 文章" tags={primary.ai} /><TagSection label="政策文章" tags={primary.policy} /></div>
    <div className="rules-card secondary-rule-card"><p className="eyebrow">Secondary Tags</p><h2>副标签</h2><div className="tag-row relaxed secondary-tags">{secondary.map((tag) => <span key={tag}>{tag}</span>)}</div></div>
  </section></>;
}

function TaskLogsView({ data, taskRunId }: { data: DashboardData; taskRunId?: string }) {
  const runs = [...(data.taskRuns ?? [])];
  const selected = taskRunId ? runs.find((run) => run.id === taskRunId) : undefined;
  if (taskRunId) return selected ? <TaskRunDetail run={selected} /> : <MissingTaskRun />;
  return <>
    <PageHeading view="taskLogs" meta={`${runs.length} 次运行`} />
    <section className="log-page">
      <div className="log-table run-table" role="table" aria-label="抓取公众号单次运行日志">
        <div className="log-row run-row log-head" role="row"><span>序号</span><span>时间</span><span>运行状态</span><span>获取记录</span></div>
        {runs.length ? runs.map((run, index) => <Link className="log-row run-row log-link" role="row" href={`/task-logs/${encodeURIComponent(run.id)}`} key={run.id}>
          <span>{run.index ?? index + 1}</span>
          <span>{run.finishedAt || run.startedAt}</span>
          <span><strong className={`run-badge ${runTone(run)}`}>{run.result}</strong>{run.reason ? <small>{run.reason}</small> : null}</span>
          <span>{run.total} 条记录，成功 {run.success}，失败 {run.failed}</span>
        </Link>) : <div className="empty-state compact"><p>暂无抓取记录。下一次监测完成后会自动显示。</p></div>}
      </div>
    </section>
  </>;
}

function MyAccountView({ data }: { data: DashboardData }) {
  const [name, setName] = useState("");
  const [accounts, setAccounts] = useState<string[]>([]);
  const allArticles = [...data.latest.ai, ...data.latest.policy];
  const ownArticles = allArticles.filter((article) => accounts.includes(article.source));
  const monitoredArticles = allArticles.filter((article) => !accounts.includes(article.source));
  const matched = monitoredArticles.filter((article) => ownArticles.some((own) => sameArticleSignal(article, own))).slice(0, 20);

  const saveAccounts = (next: string[]) => {
    setAccounts(next);
    window.localStorage.setItem(OWN_ACCOUNTS_KEY, JSON.stringify(next));
  };

  useEffect(() => {
    setAccounts(readStoredJson<string[]>(OWN_ACCOUNTS_KEY, []));
  }, []);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const nextName = name.trim();
    if (!nextName || accounts.includes(nextName)) return;
    saveAccounts([...accounts, nextName]);
    setName("");
  };

  return <>
    <PageHeading view="myAccount" meta={`${accounts.length} 个账号`} />
    <section className="owned-account-page">
      <article className="owned-account-card account-login-card">
        <div className="account-login-copy">
          <p className="eyebrow">WeChat Authorization</p>
          <h2>登录并授权公众号</h2>
          <p>完成微信公众号授权后，系统会在每轮监测时同步该账号最新发文，并用于转载和政策内容对比。</p>
        </div>
        <form className="owned-account-form" onSubmit={submit}>
          <label><span>公众号名称</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder="授权后自动带入；当前可先填写用于匹配" /></label>
          <button disabled={!name.trim()} type="submit">保存</button>
        </form>
        <p className="account-login-note">当前版本已完成文章展示和匹配入口；实际登录同步还需要接入公众号平台授权。</p>
        <div className="owned-account-list">
          {accounts.map((account) => <span key={account}>{account}<button type="button" aria-label={`删除 ${account}`} onClick={() => saveAccounts(accounts.filter((item) => item !== account))}>×</button></span>)}
        </div>
      </article>
      <div className="owned-account-stats">
        <OverviewStat label="我的文章" value={ownArticles.length} />
        <OverviewStat label="疑似已发" value={matched.length} />
        <OverviewStat label="待对比资讯" value={monitoredArticles.length} />
      </div>
      <article className="owned-account-card">
        <div className="panel-head compact"><div><p className="eyebrow">Published Articles</p><h2>已发布内容</h2></div></div>
        <div className="match-list">
          {ownArticles.length ? ownArticles.map((article) => <Link className="match-row" href={articleHref(article)} key={articleKey(article)}>
            <span>{shortDate(article.published)}</span>
            <strong>{article.title}</strong>
            <small>{article.source}</small>
          </Link>) : <div className="empty-state compact"><p>尚未同步到已发布内容。完成授权后，这里会显示公众号历史与最新发文。</p></div>}
        </div>
      </article>
      <article className="owned-account-card">
        <div className="panel-head compact"><div><p className="eyebrow">Published Comparison</p><h2>疑似已发内容</h2></div></div>
        <div className="match-list">
          {matched.length ? matched.map((article) => <Link className="match-row" href={articleHref(article)} key={articleKey(article)}>
            <span>{article.type}</span>
            <strong>{article.title}</strong>
            <small>{article.source} · {shortDate(article.published)}</small>
          </Link>) : <div className="empty-state compact"><p>暂无匹配记录。</p></div>}
        </div>
      </article>
    </section>
  </>;
}

function YangfanArticlesView({ articleId }: { articleId?: string }) {
  const [articles, setArticles] = useState<YangfanArticle[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [runState, setRunState] = useState<"idle" | "running" | "succeeded" | "failed">("idle");
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");

  const loadArticles = useCallback(async () => {
    const response = await fetch(`${LOCAL_MONITOR_URL}/yangfan`);
    if (!response.ok) throw new Error("暂时无法读取本地历史文章数据");
    const payload = await response.json() as { data?: { articles?: YangfanArticle[] } };
    setArticles(payload.data?.articles ?? []);
    setLoaded(true);
  }, []);

  useEffect(() => { void loadArticles().catch(() => { setMessage("请先启动本地数据获取服务"); setLoaded(true); }); }, [loadArticles]);
  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [query]);

  const startHistoryFetch = async () => {
    setRunState("running");
    setMessage("正在读取历史文章，请保持此页面打开");
    try {
      const response = await fetch(`${LOCAL_MONITOR_URL}/yangfan-history`, { method: "POST" });
      const payload = await response.json() as { run?: { id?: string }; error?: string };
      if (!response.ok || !payload.run?.id) throw new Error(payload.error || "未能启动历史文章获取任务");
      for (let attempt = 0; attempt < 1800; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        const status = await fetch(`${LOCAL_MONITOR_URL}/runs/${encodeURIComponent(payload.run.id)}`);
        if (!status.ok) throw new Error("历史文章任务状态丢失");
        const task = await status.json() as { run?: { status?: string; output?: string } };
        if (task.run?.status === "running") {
          const progress = (task.run.output ?? "").match(/历史文章进度：[^\n]+/g)?.at(-1);
          if (progress) setMessage(progress);
          continue;
        }
        await loadArticles();
        if (task.run?.status === "succeeded") {
          setRunState("succeeded");
          setMessage("历史文章已更新");
        } else {
          setRunState("failed");
          setMessage(/认证已过期|尚未保存 X-Auth-Key/i.test(task.run?.output ?? "") ? "会话已失效，请重新生成 X-Auth-Key" : "获取完成，但部分内容未能保存");
        }
        return;
      }
      throw new Error("获取超时，请稍后刷新本页面");
    } catch (error) {
      setRunState("failed");
      setMessage(error instanceof Error ? error.message : "获取失败");
    }
  };

  const filtered = articles.filter((article) => `${article.title} ${article.body}`.toLowerCase().includes(query.trim().toLowerCase()));
  const visible = filtered.slice(0, visibleCount);
  const selected = articleId ? articles.find((article) => article.id === articleId) : undefined;
  if (articleId) {
    if (!loaded) return <section className="empty-state compact"><p>正在读取文章内容。</p></section>;
    return selected ? <YangfanArticleDetailPage article={selected} /> : <section className="empty-state"><h1>没有找到这篇文章</h1><p>它可能还没有同步到当前页面。</p><Link href="/yangfan-articles">返回历史文章列表</Link></section>;
  }
  return <>
    <PageHeading view="yangfanArticles" meta={`已保存 ${articles.length} 篇`} />
    <section className="yangfan-page">
      <div className="yangfan-toolbar">
        <label className="search-box"><span>搜索</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="标题或正文" /></label>
        <div className="yangfan-fetch"><button aria-busy={runState === "running"} className={runState === "running" ? "is-running" : ""} disabled={runState === "running"} onClick={() => void startHistoryFetch()} type="button">{runState === "running" ? "获取中" : "获取全部历史文章"}</button>{message ? <small className={runState}>{message}</small> : null}</div>
      </div>
      <p className="yangfan-note">将保存日期、标题和完整正文；再次获取时会自动跳过已保存的文章。</p>
      <div className="yangfan-list">
        {visible.map((article) => <article className="yangfan-card" key={article.id}><Link className="yangfan-card-link" href={`/yangfan-articles/${encodeURIComponent(article.id)}`}>
          <header><span>{article.source || "洋帆中心"}</span><time>{shortDate(article.published)}</time></header>
          <h2>{article.title}</h2>
          <div className="yangfan-body">{article.body}</div>
        </Link></article>)}
        {!visible.length ? <div className="empty-state compact"><p>还没有保存历史文章。点击“获取全部历史文章”开始抓取。</p></div> : null}
      </div>
      {visibleCount < filtered.length ? <div className="load-more"><button type="button" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>加载更多</button></div> : null}
    </section>
  </>;
}

function YangfanArticleDetailPage({ article }: { article: YangfanArticle }) {
  return <article className="article-detail-page yangfan-detail-page">
    <Link className="back-link" href="/yangfan-articles"><span aria-hidden="true" className="back-link-arrow">&lt;</span><span>返回洋帆中心</span></Link>
    <header className="article-detail-hero"><div className="article-topline"><span>{article.source || "洋帆中心"}</span><span>{shortDate(article.published)}</span></div><h1>{article.title}</h1></header>
    <section className="detail-block article-body"><h2>正文</h2><div className="yangfan-body">{article.body}</div></section>
    {article.url ? <a className="source-link" href={article.url} rel="noreferrer" target="_blank">查看微信原文</a> : null}
  </article>;
}

function sameArticleSignal(article: Article, own: Article) {
  const title = article.title.trim();
  if (!title) return false;
  if (own.title.trim() === title) return true;
  if (own.body.includes(title)) return true;
  const probe = article.body.replace(/\s+/g, "").slice(0, 48);
  return probe.length > 20 && own.body.replace(/\s+/g, "").includes(probe);
}

function TaskRunDetail({ run }: { run: TaskRun }) {
  return <article className="task-run-detail">
    <Link className="back-link" href="/task-logs">返回任务日志</Link>
    <header className="article-detail-hero">
      <p className="eyebrow">Task Run</p>
      <h1>第 {run.index ?? "-"} 次运行</h1>
      <div className="run-summary">
        <span>{run.finishedAt || run.startedAt}</span>
        <strong className={`run-badge ${runTone(run)}`}>{run.result}</strong>
        <span>成功 {run.success}</span>
        <span>失败 {run.failed}</span>
      </div>
    </header>
    <section className="log-page nested-log-page">
      <div className="log-table" role="table" aria-label="单次运行获取记录列表">
        <div className="log-row log-head" role="row"><span>序号</span><span>时间</span><span>结果</span><span>失败原因</span></div>
        {run.records.map((log, index) => <div className="log-row" role="row" key={log.id ?? `${log.time}-${index}`}>
          <span>{index + 1}</span>
          <span>{log.time}</span>
          <span><strong className={log.result === "失败" ? "log-fail" : "log-ok"}>{log.result}</strong>{log.account ? <small>{log.account}</small> : null}</span>
          <span>{log.result === "失败" ? (log.reason || log.message || "未记录") : "无"}</span>
        </div>)}
      </div>
    </section>
  </article>;
}

function MissingTaskRun() {
  return <section className="empty-state"><h1>没有找到这次运行</h1><p>它可能还没有同步到当前网页数据里。</p><Link href="/task-logs">返回任务日志</Link></section>;
}

function runTone(run: TaskRun) {
  if (run.failed === 0) return "ok";
  if (run.success === 0) return "error";
  return "warning";
}

function PageHeading({ view, meta }: { view: Exclude<View, "overview">; meta: string }) {
  const heading = pageHeadings[view];
  return <header className="page-heading"><div><p className="eyebrow">{heading.eyebrow}</p><h1>{heading.title}</h1></div><span className="page-meta">{meta}</span></header>;
}

function Metric({ title, value, suffix, note, tone, href }: { title: string; value: number; suffix: string; note: string; tone: "purple" | "green" | "blue" | "amber"; href?: string }) {
  const content = <><span>{title}</span><strong>{value}<small>{suffix}</small></strong><p>{note}</p></>;
  return href ? <Link className={`metric-card metric-${tone} metric-link`} href={href}>{content}</Link> : <article className={`metric-card metric-${tone}`}>{content}</article>;
}

function OverviewStat({ label, value, warning = false }: { label: string; value: number; warning?: boolean }) {
  return <div className={warning ? "overview-stat warning" : "overview-stat"}><span>{label}</span><strong>{value}</strong></div>;
}

function ArticleTags({ article }: { article: Article }) {
  const secondary = secondaryTags(article);
  return <div className="tag-row"><span className={`primary-tag ${article.type === "AI" ? "ai" : "policy"}`}>{primaryTag(article)}</span>{secondary.map((tag) => <span className="secondary-tag" key={tag}>{tag}</span>)}</div>;
}

function SourceGroup({ title, items, accent, pendingKey, onAdd, onRemove }: { title: string; items: Source[]; accent: "ai" | "policy"; pendingKey: string; onAdd: (track: Track, name: string, articleUrl: string) => Promise<void>; onRemove: (source: Source) => void }) {
  const [name, setName] = useState("");
  const [articleUrl, setArticleUrl] = useState("");
  const track: Track = accent === "ai" ? "AI" : "政策";
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const next = name.trim();
    if (!next) return;
    try { await onAdd(track, next, articleUrl.trim()); setName(""); setArticleUrl(""); } catch { /* Error is rendered by the parent. */ }
  };
  return <article className="source-card"><div className="panel-head compact"><div><p className="eyebrow">{accent === "ai" ? "AI Intelligence" : "Policy Intelligence"}</p><h2>{title}</h2></div><span className={`type-badge ${accent}`}>{items.length} 个</span></div>
    <form className="source-add-form source-add-form-detailed" onSubmit={submit}><label><span className="sr-only">新增{title}</span><input maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="输入公众号准确名称" /></label><label><span className="sr-only">公众号文章链接</span><input value={articleUrl} onChange={(event) => setArticleUrl(event.target.value)} placeholder="粘贴该号任意一篇微信文章链接" type="url" /></label><button disabled={!name.trim() || !articleUrl.trim() || pendingKey === `add-${track}`} type="submit">{pendingKey === `add-${track}` ? "同步中" : "添加并同步"}</button></form>
    <p className="source-add-note">添加后会自动同步到本机 WeWe RSS；文章链接只用于确认公众号身份。</p>
    <div className="source-list">{items.map((item) => <div className="source-row" key={item.id}><span>{item.name}</span><button aria-label={`删除 ${item.name}`} disabled={pendingKey === item.id} onClick={() => onRemove(item)} title="删除监测来源" type="button">{pendingKey === item.id ? "…" : "×"}</button></div>)}</div>
  </article>;
}

function TagSection({ label, tags }: { label: string; tags: readonly string[] }) {
  return <div className="tag-section"><strong>{label}</strong><div className="tag-row primary-tags">{tags.map((tag) => <span key={tag}>{tag}</span>)}</div></div>;
}
