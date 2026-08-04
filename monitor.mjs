import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { capturedArticle, closeArticleStorage, generateDashboardData, initializeArticleStorage, upsertArticle } from './dashboard-data.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const configPath = process.env.WAM_CONFIG || path.join(here, 'sources.json');
const rulesPath = process.env.WAM_RULES || path.join(here, 'filter_rules.json');
const runtimeDir = process.env.WAM_RUNTIME_DIR || path.join(here, '.runtime');
const authPath = process.env.WAM_AUTH_FILE || path.join(runtimeDir, 'auth.json');
const dashboardSyncPath = process.env.WAM_DASHBOARD_SYNC_FILE || path.join(runtimeDir, 'dashboard-sync.json');
const dashboardRequestScript = path.join(here, 'dashboard-request.ps1');
const statePath = path.join(runtimeDir, 'state.json');
const statusPath = process.env.WAM_STATUS_FILE || path.join(here, '监测状态.md');
const command = process.argv[2] || 'check';
const apiIntervalMs = Number(process.env.WAM_API_INTERVAL_MS || 5000);
const apiTimeoutMs = Number(process.env.WAM_API_TIMEOUT_MS || 30000);
const rateLimitCooldownMs = Number(process.env.WAM_RATE_LIMIT_COOLDOWN_MS || 15 * 60 * 1000);
// The public historical-article endpoint allows roughly one request per minute.
// Keep this separate from the normal monitoring cadence, which must stay responsive.
const historyApiCooldownMs = Number(process.env.WAM_HISTORY_API_COOLDOWN_MS || 65 * 1000);
const historyRateLimitRetryCount = Number(process.env.WAM_HISTORY_RATE_LIMIT_RETRIES || 5);
const authExpectedLifetimeMs = 4 * 24 * 60 * 60 * 1000;
const authReminderMs = 24 * 60 * 60 * 1000;
const runLockPath = path.join(runtimeDir, 'monitor.lock');
let nextApiAt = 0;
let ownsRunLock = false;

const loadJson = (file, fallback = null) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (error) { if (fallback !== null) return fallback; throw error; }
};
const saveJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
};
const nowShanghai = (date = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' }).format(date);
const dateShanghai = timestamp => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short' }).format(new Date(timestamp));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const cleanTitle = value => {
  const firstLine = String(value || '').split(/\r?\n/).map(x => x.trim()).find(Boolean) || '未命名文章';
  return firstLine.replace(/\s+/g, ' ').slice(0, 120);
};
const accountName = item => typeof item === 'string' ? item : item?.name || '';
const isPlaceholder = value => !value || value.startsWith('请替换');

function log(message) {
  const line = `[${nowShanghai()}] ${message}`;
  console.log(line);
  fs.mkdirSync(path.join(runtimeDir, 'logs'), { recursive: true });
  fs.appendFileSync(path.join(runtimeDir, 'logs', `${dateShanghai(Date.now())}.log`), `${line}\n`, 'utf8');
}

class RateLimitError extends Error {
  constructor(message = 'freq control') {
    super(message);
    this.name = 'RateLimitError';
  }
}

const isRateLimited = value => /freq\s*control|rate\s*limit|too many requests/i.test(String(value || ''));

function processIsRunning(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function acquireRunLock() {
  fs.mkdirSync(runtimeDir, { recursive: true });
  try {
    const descriptor = fs.openSync(runLockPath, 'wx');
    fs.writeFileSync(descriptor, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), command }));
    fs.closeSync(descriptor);
    ownsRunLock = true;
    return;
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
  }

  const existing = loadJson(runLockPath, {});
  if (processIsRunning(Number(existing.pid))) {
    throw new Error('\u5df2\u6709\u4e00\u4e2a\u6570\u636e\u83b7\u53d6\u4efb\u52a1\u6b63\u5728\u8fd0\u884c\uff0c\u672c\u6b21\u8bf7\u6c42\u5df2\u5ffd\u7565\u3002');
  }

  fs.rmSync(runLockPath, { force: true });
  const descriptor = fs.openSync(runLockPath, 'wx');
  fs.writeFileSync(descriptor, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), command }));
  fs.closeSync(descriptor);
  ownsRunLock = true;
}

function releaseRunLock() {
  if (!ownsRunLock) return;
  fs.rmSync(runLockPath, { force: true });
  ownsRunLock = false;
}

function startRateLimitCooldown(state, reason) {
  const until = new Date(Date.now() + rateLimitCooldownMs).toISOString();
  state.rate_limit_cooldown_until = until;
  state.last_rate_limit_at = new Date().toISOString();
  saveJson(statePath, state);
  const localTime = nowShanghai(new Date(until));
  return `\u4e0a\u6e38\u63a5\u53e3\u89e6\u53d1\u9650\u6d41\uff08${reason}\uff09\uff0c\u5df2\u505c\u6b62\u672c\u8f6e\u83b7\u53d6\uff0c\u5c06\u5728 ${localTime} \u540e\u518d\u8bd5\u3002`;
}

function saveAuthKey(authKey) {
  const savedAt = new Date();
  saveJson(authPath, {
    auth_key: authKey,
    saved_at: savedAt.toISOString(),
    expires_at: new Date(savedAt.getTime() + authExpectedLifetimeMs).toISOString(),
  });
}

function authExpiryNotice(auth) {
  const explicitExpiry = Date.parse(auth?.expires_at || '');
  const savedAt = Date.parse(auth?.saved_at || '');
  const expiresAt = Number.isFinite(explicitExpiry)
    ? explicitExpiry
    : Number.isFinite(savedAt) ? savedAt + authExpectedLifetimeMs : Number.NaN;
  if (!Number.isFinite(expiresAt)) return '';
  const remaining = expiresAt - Date.now();
  if (remaining > authReminderMs) return '';
  if (remaining <= 0) return 'X-Auth-Key 预计已过期，请双击“重新授权.bat”完成重新登录。';
  return `X-Auth-Key 预计将在 ${nowShanghai(new Date(expiresAt))} 过期，请提前双击“重新授权.bat”更新。`;
}

function dashboardSyncConfig() {
  const config = loadJson(dashboardSyncPath, {});
  const siteUrl = String(config.site_url || process.env.WAM_DASHBOARD_URL || '').replace(/\/$/, '');
  const token = String(config.token || process.env.WAM_DASHBOARD_TOKEN || '');
  const accessToken = String(config.access_token || process.env.WAM_DASHBOARD_ACCESS_TOKEN || '');
  return siteUrl && token ? { siteUrl, token, accessToken } : null;
}

async function dashboardRequest(endpoint, options = {}) {
  const sync = dashboardSyncConfig();
  if (!sync) return null;
  let response;
  try {
    response = await fetch(`${sync.siteUrl}${endpoint}`, {
      ...options,
      headers: {
        'content-type': 'application/json',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
        'accept': 'application/json, text/plain, */*',
        'x-monitor-token': sync.token,
        ...(sync.accessToken ? { 'OAI-Sites-Authorization': `Bearer ${sync.accessToken}` } : {}),
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    if (process.platform === 'win32' && fs.existsSync(dashboardRequestScript)) return dashboardRequestViaWindows(sync, endpoint, options);
    throw error;
  }
  if (response.status === 403 && process.platform === 'win32' && fs.existsSync(dashboardRequestScript)) {
    return dashboardRequestViaWindows(sync, endpoint, options);
  }
  if (!response.ok) throw new Error(`网站同步失败：${response.status} ${response.statusText}`);
  return response.status === 204 ? null : response.json();
}

function dashboardRequestViaWindows(sync, endpoint, options) {
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', dashboardRequestScript,
    '-Endpoint', endpoint,
    '-Method', options.method || 'GET',
  ], {
    encoding: 'utf8',
    input: options.body || '',
    env: {
      ...process.env,
      WAM_DASHBOARD_URL: sync.siteUrl,
      WAM_DASHBOARD_TOKEN: sync.token,
      WAM_DASHBOARD_ACCESS_TOKEN: sync.accessToken,
    },
  });
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim().replace(/\s+/g, ' ').slice(0, 180);
    throw new Error(`网站同步失败：Windows 后备通道${detail ? `（${detail}）` : ''}`);
  }
  const output = String(result.stdout || '').replace(/^\uFEFF/, '').trim();
  return output ? JSON.parse(output) : null;
}

async function syncSourcesFromDashboard() {
  if (!dashboardSyncConfig()) return;
  try {
    const payload = await dashboardRequest('/api/sources', { method: 'PUT' });
    const remote = Array.isArray(payload?.sources) ? payload.sources : [];
    if (!remote.length) throw new Error('网站返回的监测名单为空，已保留本地名单');
    const config = loadJson(configPath);
    const existing = new Map([
      ...(config.ai_accounts || []), ...(config.policy_accounts || []),
    ].map(item => [accountName(item), typeof item === 'string' ? {} : item]));
    const rows = track => remote
      .filter(item => item?.track === track && String(item?.name || '').trim())
      .map(item => {
        const prior = existing.get(String(item.name).trim()) || {};
        return {
          name: String(item.name).trim(),
          fakeid: String(item.fakeid || prior.fakeid || ''),
          article_url: String(item.articleUrl || prior.article_url || ''),
        };
      });
    config.ai_accounts = rows('AI');
    config.policy_accounts = rows('政策');
    saveJson(configPath, config);
    log(`已从网站同步监测名单：AI ${config.ai_accounts.length}，政策 ${config.policy_accounts.length}`);
  } catch (error) {
    log(`${error.message}；本轮继续使用本地名单`);
  }
}

async function publishDashboardSnapshot() {
  if (!dashboardSyncConfig()) return;
  try {
    const data = await generateDashboardData();
    await dashboardRequest('/api/dashboard', { method: 'POST', body: JSON.stringify({ data }) });
    log(`已更新网站数据：最近检查 ${data.status.checkedAt || '未知'}`);
  } catch (error) {
    log(`${error.message}；本地监测结果已保留，等待下轮重试`);
  }
}

function writeStatus({ result, details = [], counts = {} }) {
  const config = loadJson(configPath, {});
  const authNote = isWeMPRss(config)
    ? '当前使用 WeRSS 获取公众号文章。请保持 WeRSS 本地服务运行，并在提示授权失效时重新扫码。'
    : isWeweRss(config)
      ? '当前使用 WeWe RSS 获取公众号文章。请保持 WeWe RSS 本地服务处于运行状态。'
      : '密钥有效期约为扫码登录后的 4 天。若显示“认证过期”，双击 `重新授权.bat` 更新密钥。';
  const lines = [
    '# 公众号监测状态', '', `- 最近检查：${nowShanghai()}`, `- 状态：${result}`,
    `- 新增 AI 文章：${counts.ai || 0} 篇`, `- 新增政策文章：${counts.policy || 0} 篇`,
    `- 已过滤：${counts.filtered || 0} 篇`, `- 失败：${counts.failed || 0} 项`, '',
    '## 说明', '', ...(details.length ? details.map(x => `- ${x}`) : ['- 本次运行正常。']), '',
    authNote, ''
  ];
  fs.writeFileSync(statusPath, lines.join('\n'), 'utf8');
}

function decodeEntities(value) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, code) => {
    if (code[0] !== '#') return named[code.toLowerCase()] ?? _;
    const number = code[1].toLowerCase() === 'x' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
    return Number.isFinite(number) ? String.fromCodePoint(number) : _;
  });
}

function extractBalancedDiv(html) {
  const idIndex = html.search(/id=["']js_content["']/i);
  if (idIndex < 0) return html;
  const start = html.lastIndexOf('<div', idIndex);
  if (start < 0) return html.slice(idIndex);
  const tags = /<\/?div\b[^>]*>/gi;
  tags.lastIndex = start;
  let depth = 0, match;
  while ((match = tags.exec(html))) {
    if (/^<div\b/i.test(match[0])) depth++;
    else if (--depth === 0) return html.slice(start, match.index + match[0].length);
  }
  return html.slice(start);
}

function htmlToMarkdown(rawHtml) {
  let body = extractBalancedDiv(rawHtml)
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<img\b[^>]*(?:data-src|src)=["']([^"']+)["'][^>]*>/gi, '\n\n![图片]($1)\n\n')
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
    .replace(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
    .replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
    .replace(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(?:p|section|div|li|blockquote)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  body = decodeEntities(body).replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return body;
}

function matching(corpus, terms = []) {
  const lower = corpus.toLowerCase();
  return terms.filter(term => term && !term.startsWith('请替换') && lower.includes(term.toLowerCase()));
}

function classifyPolicy(title, digest, body, rules) {
  const titleDigest = `${title}\n${digest || ''}`;
  const corpus = `${titleDigest}\n${body}`;
  const strongTerms = rules.strong_policy_terms || ['申报', '补贴', '奖励', '扶持', '资助', '兑现', '征集', '认定', '减免', '贴息', '创新券', '科技服务券', '高新技术企业', '高企', '专精特新', '科技项目', '项目申报', '知识产权', '专利', '人才计划', '隐形冠军', '未来工厂', '首台套', '首版次', '首批次'];
  const policy = matching(corpus, rules.policy_terms);
  const policyTitle = matching(titleDigest, rules.policy_terms);
  const strong = matching(corpus, strongTerms);
  const strongTitle = matching(titleDigest, strongTerms);
  const business = matching(corpus, rules.business_terms);
  const park = matching(corpus, rules.park_terms);
  const excluded = matching(titleDigest, rules.exclude_terms);
  const score = policy.length + policyTitle.length * 3 + strongTitle.length * 5 + business.length + park.length * 2 - excluded.length * 5;
  const hasPolicySignal = strongTitle.length > 0 || policyTitle.some(term => !['项目', '公告', '通知'].includes(term));
  const hasRelationSignal = business.length > 0 || park.length > 0;
  const keep = hasPolicySignal && hasRelationSignal && score >= rules.minimum_policy_score && excluded.length === 0;
  const urgent = matching(corpus, ['申报', '截止', '兑现', '征集', '补贴', '奖励']);
  return { keep, score, hits: [...new Set([...strongTitle, ...policyTitle, ...business, ...park])], grade: urgent.length && score >= 8 ? 'S 进选题池' : score >= 8 ? 'A 做知识卡片' : 'B 存参考资料' };
}

async function apiRequest(baseUrl, endpoint, authKey) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const waitMs = Math.max(0, nextApiAt - Date.now());
    if (waitMs) await sleep(waitMs);
    nextApiAt = Date.now() + apiIntervalMs;
    let response;
    try {
      response = await fetch(`${baseUrl.replace(/\/$/, '')}${endpoint}`, {
        headers: { 'X-Auth-Key': authKey, 'User-Agent': 'Obsidian-WeChat-Monitor/1.0' },
        signal: AbortSignal.timeout(apiTimeoutMs),
      });
    } catch (error) {
      const reason = error?.name === 'TimeoutError' ? `请求超过 ${Math.round(apiTimeoutMs / 1000)} 秒` : (error?.message || '网络请求失败');
      throw new Error(`API 请求失败：${endpoint}（${reason}）`);
    }
    if (response.status === 429) throw new RateLimitError('freq control');
    if (!response.ok) throw new Error(`API ${response.status} ${response.statusText}`);
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('json')) throw new Error(`API 返回了非 JSON 内容：${contentType}`);
    const data = await response.json();
    const message = String(data?.base_resp?.err_msg || data?.message || '');
    if (isRateLimited(message)) throw new RateLimitError(message);
    if (/invalid session/i.test(message)) {
      if (attempt < 3) {
        log(`上游返回临时会话异常，等待后重试（${attempt}/3）：${endpoint}`);
        nextApiAt = Date.now() + apiIntervalMs;
        continue;
      }
      throw new Error('上游接口会话异常，已重试 3 次仍未恢复');
    }
    return data;
  }
  throw new Error(`API 多次触发限速：${endpoint}`);
}

function isWeweRss(config) {
  return config.article_provider === 'wewe-rss';
}

function isWeMPRss(config) {
  return config.article_provider === 'we-mp-rss';
}

function usesRssProvider(config) {
  return isWeweRss(config) || isWeMPRss(config);
}

function weMPRssBaseUrl(config) {
  return String(process.env.WAM_WE_MPRSS_URL || config.we_mprss_url || 'http://127.0.0.1:8001').replace(/\/$/, '');
}

function weMPRssCredentials() {
  const auth = loadJson(authPath, {});
  const accessKey = String(process.env.WAM_WE_MPRSS_ACCESS_KEY || auth?.we_mprss?.access_key || '').trim();
  const secretKey = String(process.env.WAM_WE_MPRSS_SECRET_KEY || auth?.we_mprss?.secret_key || '').trim();
  if (!accessKey || !secretKey) throw new Error('WeRSS 的 AIPARK 接口凭证尚未配置。');
  return { accessKey, secretKey };
}

async function weMPRssRequest(config, endpoint, options = {}) {
  const { accessKey, secretKey } = weMPRssCredentials();
  let response;
  try {
    response = await fetch(`${weMPRssBaseUrl(config)}${endpoint}`, {
      ...options,
      headers: {
        Authorization: `AK-SK ${accessKey}:${secretKey}`,
        'User-Agent': 'AIPARK-WeChat-Monitor/1.0',
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    throw new Error(`WeRSS 请求超时或无法连接：${error instanceof Error ? error.message : String(error)}`);
  }
  const text = await response.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { /* Keep the HTTP error below. */ }
  if (!response.ok) throw new Error(`WeRSS ${response.status} ${payload?.message || payload?.detail || text.slice(0, 180) || response.statusText}`);
  if (payload?.code !== undefined && Number(payload.code) !== 0) throw new Error(payload?.message || 'WeRSS 接口请求失败');
  return payload?.data ?? payload;
}

async function weMPRssFeeds(config) {
  const feeds = [];
  for (let offset = 0; offset < 10000; offset += 100) {
    const payload = await weMPRssRequest(config, `/api/v1/wx/mps?limit=100&offset=${offset}`);
    const page = Array.isArray(payload?.list) ? payload.list : [];
    feeds.push(...page);
    if (page.length < 100) break;
  }
  return feeds;
}

async function validateWeMPRss(config) {
  await weMPRssRequest(config, '/api/v1/wx/mps?limit=1&offset=0');
  return true;
}

function weMPRssSearchId(item) {
  return String(item?.faker_id || item?.fakeid || item?.mp_id || item?.id || '').trim();
}

function weMPRssSearchName(item) {
  return String(item?.mp_name || item?.nickname || item?.name || '').trim();
}

async function syncWeMPRssSubscriptions(config) {
  if (!isWeMPRss(config)) return;
  const existing = new Set((await weMPRssFeeds(config)).map(feed => String(feed.mp_name || '').trim()));
  let added = 0;
  for (const source of configuredSources(config).filter(item => !existing.has(item.name))) {
    let fakeid = String(source.fakeid || '').trim();
    let candidate = null;
    if (!fakeid) {
      const searched = await weMPRssRequest(config, `/api/v1/wx/mps/search/${encodeURIComponent(source.name)}?limit=10&offset=0`);
      const matches = Array.isArray(searched?.list) ? searched.list : [];
      candidate = matches.find(item => weMPRssSearchName(item) === source.name) || matches[0] || null;
      fakeid = weMPRssSearchId(candidate);
    }
    if (!fakeid) throw new Error(`${source.name}：WeRSS 未能确认公众号身份，请先完成 WeRSS 微信扫码授权。`);
    await weMPRssRequest(config, '/api/v1/wx/mps', {
      method: 'POST',
      body: JSON.stringify({
        mp_name: source.name,
        mp_id: fakeid,
        avatar: String(candidate?.avatar || candidate?.round_head_img || ''),
        mp_intro: String(candidate?.signature || candidate?.intro || ''),
      }),
    });
    log(`已同步 WeRSS 订阅：${source.name}`);
    added += 1;
    await sleep(1200);
  }
  return added;
}

async function refreshWeMPRssSubscriptions(config, state = null) {
  if (!isWeMPRss(config)) return;
  const names = new Set(configuredSources(config).map(source => source.name));
  const targets = (await weMPRssFeeds(config)).filter(feed => names.has(feed.mp_name));
  if (!targets.length) return;

  // The upstream returns "freq control" when many accounts are forced at once.
  // Rotate one manual refresh per AIPARK run and let WeRSS's own job queue do the rest.
  const refreshState = state || loadJson(statePath, {});
  const index = Math.max(0, Number(refreshState.we_mprss_refresh_cursor || 0)) % targets.length;
  const feed = targets[index];
  await weMPRssRequest(config, `/api/v1/wx/mps/update/${encodeURIComponent(feed.id)}?start_page=0&end_page=1`);
  refreshState.we_mprss_refresh_cursor = (index + 1) % targets.length;
  if (!state) saveJson(statePath, refreshState);
  log(`已请求 WeRSS 更新：${feed.mp_name}（其余来源由 WeRSS 队列按节奏处理）`);
}

async function syncProviderSubscriptions(config) {
  if (isWeMPRss(config)) return syncWeMPRssSubscriptions(config);
  return syncWeweSubscriptions(config);
}

async function refreshProviderSubscriptions(config, state = null) {
  if (isWeMPRss(config)) return refreshWeMPRssSubscriptions(config, state);
  return refreshWeweSubscriptions(config);
}

function weweBaseUrl(config) {
  return String(process.env.WAM_WEWE_RSS_URL || config.wewe_rss_url || 'http://127.0.0.1:4000').replace(/\/$/, '');
}

async function weweRequest(config, endpoint) {
  let response;
  try {
    response = await fetch(`${weweBaseUrl(config)}${endpoint}`, {
      headers: { 'User-Agent': 'Obsidian-WeChat-Monitor/1.0' },
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    throw new Error(`WeWe RSS 请求超时或无法连接：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) throw new Error(`WeWe RSS ${response.status} ${response.statusText}`);
  return response.json();
}

function weweAuthCode(config) {
  const provided = String(process.env.WAM_WEWE_AUTH_CODE || '').trim();
  if (provided) return provided;
  const container = String(config.wewe_rss_container || 'aipark-wewe-rss').trim();
  const result = spawnSync('docker', ['exec', container, 'printenv', 'AUTH_CODE'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status === 0) return String(result.stdout || '').trim();
  return '';
}

async function weweAdminRequest(config, endpoint, options = {}) {
  const authCode = weweAuthCode(config);
  if (!authCode) throw new Error('无法读取 WeWe RSS 本地授权配置，请确认 Docker 与 WeWe RSS 服务正在运行。');
  let response;
  try {
    response = await fetch(`${weweBaseUrl(config)}${endpoint}`, {
      ...options,
      headers: {
        authorization: authCode,
        'content-type': 'application/json',
        'User-Agent': 'Obsidian-WeChat-Monitor/1.0',
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    throw new Error(`WeWe RSS 管理接口超时或无法连接：${error instanceof Error ? error.message : String(error)}`);
  }
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* The response status below carries the useful error. */ }
  if (!response.ok) throw new Error(`WeWe RSS ${response.status} ${data?.error?.message || text.slice(0, 180) || response.statusText}`);
  if (data?.error) throw new Error(data.error.message || 'WeWe RSS 管理接口请求失败');
  return data;
}

async function validateWeweReader(config) {
  const accountInput = encodeURIComponent(JSON.stringify({ json: null }));
  const accountResponse = await weweAdminRequest(config, `/trpc/account.list?input=${accountInput}`, { method: 'GET' });
  const accounts = accountResponse?.result?.data?.items || [];
  if (!accounts.some(account => Number(account.status) === 1)) {
    throw new Error('WeWe RSS 的微信读书账号已失效，请在 WeWe RSS 中重新扫码登录一次。');
  }
}

function configuredSources(config) {
  return [
    ...(config.ai_accounts || []).map(item => ({ ...(typeof item === 'string' ? { name: item } : item), track: 'AI' })),
    ...(config.policy_accounts || []).map(item => ({ ...(typeof item === 'string' ? { name: item } : item), track: '政策' })),
  ].filter(item => !isPlaceholder(item.name));
}

async function weweTrpc(config, name, input) {
  return weweAdminRequest(config, `/trpc/${name}`, { method: 'POST', body: JSON.stringify(input) });
}

async function syncWeweSubscriptions(config) {
  if (!isWeweRss(config)) return;
  const feeds = await weweRequest(config, '/feeds/');
  const existing = new Set(feeds.map(feed => feed.name));
  for (const source of configuredSources(config).filter(item => !existing.has(item.name))) {
    const articleUrl = String(source.article_url || '').trim();
    if (!articleUrl) {
      log(`等待同步 ${source.name}：缺少用于确认公众号身份的微信文章链接`);
      continue;
    }
    const resolved = await weweTrpc(config, 'platform.getMpInfo', { wxsLink: articleUrl });
    const matches = resolved?.result?.data;
    const feed = Array.isArray(matches) ? matches.find(item => item.name === source.name) : null;
    if (!feed) throw new Error(`${source.name}：分享链接无法确认该公众号，请检查名称和链接是否属于同一个号`);
    await weweTrpc(config, 'feed.add', {
      id: feed.id, mpName: feed.name, mpCover: feed.cover, mpIntro: feed.intro,
      updateTime: Number(feed.updateTime), status: 1,
    });
    await weweTrpc(config, 'feed.refreshArticles', { mpId: feed.id });
    log(`已同步 WeWe RSS 订阅：${source.name}`);
    await sleep(800);
  }
}

async function refreshWeweSubscriptions(config) {
  if (!isWeweRss(config)) return;
  const names = new Set(configuredSources(config).map(source => source.name));
  const feeds = await weweRequest(config, '/feeds/');
  const targets = feeds.filter(feed => names.has(feed.name));
  for (const feed of targets) {
    await weweTrpc(config, 'feed.refreshArticles', { mpId: feed.id });
    log(`已手动更新 WeWe RSS：${feed.name}`);
    await sleep(800);
  }
  log(`手动更新完成：已刷新 ${targets.length} 个监测来源`);
}

function wewePublishedAt(item) {
  const value = item.date_published || item.date_modified || item.published || item.modified;
  const timestamp = Date.parse(value || '');
  return Number.isFinite(timestamp) ? Math.floor(timestamp / 1000) : Math.floor(Date.now() / 1000);
}

function normalizeWeweArticle(item) {
  const link = item.url || item.external_url || item.id || '';
  return {
    aid: String(item.id || link),
    title: cleanTitle(item.title),
    digest: String(item.summary || item.content_text || '').slice(0, 500),
    link,
    create_time: wewePublishedAt(item),
    cached_body: String(item.content_html || item.content_text || ''),
  };
}

function normalizeWeMPRssArticle(item) {
  const link = String(item.url || '');
  return {
    aid: String(item.id || link),
    title: cleanTitle(item.title),
    digest: String(item.description || item.summary || '').slice(0, 500),
    link,
    create_time: Number(item.publish_time || Math.floor(Date.now() / 1000)),
    cached_body: String(item.content || ''),
    we_mprss_id: String(item.id || ''),
  };
}

async function validateAuth(baseUrl, authKey, config) {
  if (isWeMPRss(config)) return validateWeMPRss(config);
  if (isWeweRss(config)) {
    await weweRequest(config, '/feeds/');
    return true;
  }
  const data = await apiRequest(baseUrl, '/api/public/v1/authkey', authKey);
  return data?.code === 0;
}

async function resolveAccount(baseUrl, source, authKey, config) {
  if (isWeMPRss(config)) {
    const feeds = await weMPRssFeeds(config);
    const exact = feeds.find(item => item.mp_name === source.name);
    if (!exact) throw new Error(`WeRSS 缺少订阅：${source.name}`);
    return { fakeid: exact.id, nickname: exact.mp_name };
  }
  if (isWeweRss(config)) {
    const feeds = await weweRequest(config, '/feeds/');
    const exact = feeds.find(item => item.name === source.name);
    if (!exact) throw new Error(`WeWe RSS missing subscription: ${source.name}`);
    return { fakeid: exact.id, nickname: exact.name };
  }
  if (source.fakeid) return { fakeid: source.fakeid, nickname: source.name };
  const data = await apiRequest(baseUrl, `/api/public/v1/account?keyword=${encodeURIComponent(source.name)}&begin=0&size=20`, authKey);
  if (data?.base_resp?.ret !== 0) throw new Error(data?.base_resp?.err_msg || '搜索公众号失败');
  const list = data.list || [];
  const exact = list.find(item => item.nickname === source.name);
  if (exact) return exact;
  if (list.length === 1) return list[0];
  if (!list.length) throw new Error('没有搜索到该公众号；可能关闭了“允许通过名称搜索”');
  throw new Error(`搜索结果不唯一，请填写准确名称。候选：${list.slice(0, 5).map(x => x.nickname).join('、')}`);
}

async function fetchArticleList(baseUrl, fakeid, authKey, begin = 0, config) {
  if (isWeMPRss(config)) {
    const data = await weMPRssRequest(config, `/api/v1/wx/articles?mp_id=${encodeURIComponent(fakeid)}&limit=20&offset=${begin}`);
    return (data?.list || []).map(normalizeWeMPRssArticle);
  }
  if (isWeweRss(config)) {
    const page = Math.floor(begin / 20) + 1;
    // Read the feed index first. Full-text mode may fetch every article body in
    // the page and fail the entire account when one remote article is unavailable.
    const data = await weweRequest(config, `/feeds/${encodeURIComponent(fakeid)}.json?limit=20&page=${page}`);
    return (data.items || []).map(normalizeWeweArticle);
  }
  const data = await apiRequest(baseUrl, `/api/public/v1/article?fakeid=${encodeURIComponent(fakeid)}&begin=${begin}&size=20`, authKey);
  if (data?.base_resp?.ret !== 0) throw new Error(data?.base_resp?.err_msg || '获取文章列表失败');
  return data.articles || [];
}

async function fetchTrackedArticleBody(article, config) {
  if (isWeMPRss(config)) {
    if (article.cached_body) return htmlToMarkdown(article.cached_body);
    if (!article.we_mprss_id) throw new Error('WeRSS 文章缺少内部编号，无法读取正文。');
    const detail = await weMPRssRequest(config, `/api/v1/wx/articles/${encodeURIComponent(article.we_mprss_id)}`);
    const body = htmlToMarkdown(String(detail?.content || detail?.content_html || detail?.content_text || ''));
    if (body.length < 20) throw new Error('WeRSS 尚未获取到这篇文章的正文。');
    return body;
  }
  return fetchArticleBody(article.link, article.cached_body);
}

async function fetchYangfanHistory() {
  const config = loadJson(configPath);
  const auth = loadJson(authPath, {});
  await initializeArticleStorage();
  const source = { name: '洋帆中心', fakeid: '' };
  if (!usesRssProvider(config) && !auth.auth_key) throw new Error('尚未保存 X-Auth-Key，请运行“重新授权.bat”。');
  if (!(await validateAuth(config.base_url, auth.auth_key, config))) throw new Error('认证已过期，请运行“重新授权.bat”。');

  const resolved = await resolveAccount(config.base_url, source, auth.auth_key, config);
  let begin = 0;
  let discovered = 0;
  let saved = 0;
  let rateLimitRetries = 0;
  const seen = new Set();
  log(`开始获取 ${resolved.nickname || source.name} 的全部历史文章`);
  while (true) {
    // Auth validation and account lookup also consume the upstream API quota.
    // Pause before every history page so a full backfill does not trip freq control.
    if (!usesRssProvider(config)) {
      log(`历史文章请求将等待 ${Math.ceil(historyApiCooldownMs / 1000)} 秒，避免触发上游限流（当前第 ${Math.floor(begin / 20) + 1} 页）`);
      await sleep(historyApiCooldownMs);
    }

    let articles;
    try {
      articles = await fetchArticleList(config.base_url, resolved.fakeid, auth.auth_key, begin, config);
      rateLimitRetries = 0;
    } catch (error) {
      if (!(error instanceof RateLimitError) || rateLimitRetries >= historyRateLimitRetryCount) throw error;
      rateLimitRetries += 1;
      log(`历史文章接口仍在限流，已保留已抓取内容；${Math.ceil(historyApiCooldownMs / 1000)} 秒后从第 ${Math.floor(begin / 20) + 1} 页继续（第 ${rateLimitRetries}/${historyRateLimitRetryCount} 次重试）`);
      await sleep(historyApiCooldownMs);
      continue;
    }
    if (!articles.length) break;
    for (const article of articles) {
      const key = article.link || article.aid || `${article.title}-${article.create_time}`;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      discovered += 1;
      let body;
      try { body = await fetchTrackedArticleBody(article, config); }
      catch (error) { body = fallbackBody(article, error); }
      const id = crypto.createHash('sha256').update(key).digest('hex').slice(0, 12);
      const record = capturedArticle({
        id, type: '洋帆中心', source: resolved.nickname || source.name, article, body,
        decision: { hits: [] }, published: dateShanghai(Number(article.create_time || Date.now() / 1000) * 1000), captured: nowShanghai(),
      });
      if (await upsertArticle(record)) saved += 1;
      await sleep(350);
    }
    log(`历史文章进度：已读取 ${discovered} 篇，新增 ${saved} 篇`);
    if (articles.length < 20) break;
    begin += articles.length;
  }
  log(`洋帆中心历史文章完成：共读取 ${discovered} 篇，新增 ${saved} 篇`);
}

async function fetchArticleBody(url, cachedBody = '') {
  if (cachedBody) {
    const body = htmlToMarkdown(cachedBody);
    if (body.length >= 20) return body;
  }
  const response = await fetch(url, { headers: { Referer: 'https://mp.weixin.qq.com/', Origin: 'https://mp.weixin.qq.com', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' } });
  if (!response.ok) throw new Error(`正文下载失败：${response.status}`);
  const html = await response.text();
  const body = htmlToMarkdown(html);
  if (body.length < 20) throw new Error('正文为空或被微信限制访问');
  return body;
}

function fallbackBody(article, error) {
  const lines = [
    '> 正文暂时无法自动抓取，先保留标题、摘要和原文链接，避免错过这次更新。',
    '',
    `- 抓取失败原因：${error.message}`,
  ];
  if (article.digest) lines.push(`- 摘要：${article.digest}`);
  return lines.join('\n');
}

async function setup() {
  const config = loadJson(configPath), rules = loadJson(rulesPath);
  if (usesRssProvider(config)) {
    await validateAuth(config.base_url, '', config);
    console.log('RSS 服务连接正常，无需填写 X-Auth-Key。');
    return;
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const splitList = value => value.split(/[、，,;；]+/).map(x => x.trim()).filter(Boolean);
  const currentAi = (config.ai_accounts || []).map(accountName).filter(x => !isPlaceholder(x));
  const currentPolicy = (config.policy_accounts || []).map(accountName).filter(x => !isPlaceholder(x));
  console.log('\n先配置监测名单。多个名称可用中文逗号分隔，直接回车会保留现有设置。');
  if (currentAi.length) console.log(`现有 AI 公众号：${currentAi.join('、')}`);
  const aiAnswer = (await rl.question('AI 公众号准确名称：')).trim();
  if (aiAnswer) config.ai_accounts = splitList(aiAnswer).map(name => ({ name, fakeid: '' }));
  if (currentPolicy.length) console.log(`现有政策公众号：${currentPolicy.join('、')}`);
  const policyAnswer = (await rl.question('政策与官方公众号准确名称：')).trim();
  if (policyAnswer) config.policy_accounts = splitList(policyAnswer).map(name => ({ name, fakeid: '' }));
  const customTerms = (await rl.question('补充园区、产业或企业关键词（没有可直接回车）：')).trim();
  if (customTerms) rules.park_terms = [...new Set([...(rules.park_terms || []), ...splitList(customTerms)])];
  saveJson(configPath, config);
  saveJson(rulesPath, rules);
  console.log('\n名单已保存。请在浏览器完成：扫码登录 → 打开“开放 API”页面 → 复制 X-Auth-Key。');
  const authKey = (await rl.question('请粘贴 X-Auth-Key（输入时会显示在窗口中）：')).trim();
  rl.close();
  if (!authKey) throw new Error('没有输入密钥，设置未修改。');
  process.stdout.write('正在验证密钥…');
  if (!(await validateAuth(config.base_url, authKey, config))) throw new Error('密钥无效或已过期，请重新扫码登录。');
  saveAuthKey(authKey);
  console.log('成功。密钥已保存，接下来可运行“立即检查.bat”。');
}

async function reauthorize() {
  const config = loadJson(configPath);
  if (usesRssProvider(config)) {
    console.log('当前使用 RSS 服务，不需要 X-Auth-Key。');
    return;
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const authKey = (await rl.question('请粘贴新的 X-Auth-Key：')).trim();
  rl.close();
  if (!authKey) throw new Error('没有输入 X-Auth-Key，原有密钥未修改。');
  process.stdout.write('正在验证密钥…');
  if (!(await validateAuth(config.base_url, authKey, config))) throw new Error('密钥无效或已过期，请重新扫码登录后再试。');
  saveAuthKey(authKey);
  console.log('成功。新密钥已保存，预计有效至 4 天后。');
}

async function check({ syncDashboard = true, skipProviderRefresh = false } = {}) {
  if (syncDashboard) await syncSourcesFromDashboard();
  const config = loadJson(configPath), rules = loadJson(rulesPath), auth = loadJson(authPath, {});
  const state = loadJson(statePath, { seen: [], account_ids: {} });
  const counts = { ai: 0, policy: 0, filtered: 0, failed: 0 }, details = [];
  let authNotice = '';
  const sources = configuredSources(config);
  if (!sources.length) {
    writeStatus({ result: '等待配置', details: ['尚未填写公众号名单，请编辑 sources.json。'] });
    throw new Error('尚未填写公众号名单。');
  }
  const cooldownUntil = Date.parse(state.rate_limit_cooldown_until || '');
  if (!usesRssProvider(config) && Number.isFinite(cooldownUntil) && cooldownUntil > Date.now()) {
    const detail = `上游接口仍处于限流冷却期，将在 ${nowShanghai(new Date(cooldownUntil))} 后再试。`;
    counts.failed = 1;
    writeStatus({ result: '部分失败', details: [detail], counts });
    log(detail);
    process.exitCode = 2;
    return;
  }
  if (isWeweRss(config)) {
    try {
      await validateWeweReader(config);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      writeStatus({ result: '等待 WeWe RSS 登录', details: [message] });
      throw error;
    }
  }
  if (isWeMPRss(config)) {
    try {
      await validateWeMPRss(config);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      writeStatus({ result: '等待 WeRSS 配置', details: [message] });
      throw error;
    }
  }
  if (!usesRssProvider(config) && !auth.auth_key) {
    writeStatus({ result: '等待登录', details: ['尚未保存 X-Auth-Key，请双击“重新授权.bat”。'] });
    throw new Error('尚未保存 X-Auth-Key。');
  }
  authNotice = usesRssProvider(config) ? '' : authExpiryNotice(auth);
  if (authNotice) {
    details.push(authNotice);
    log(authNotice);
  }
  try {
    if (!(await validateAuth(config.base_url, auth.auth_key, config))) {
      writeStatus({ result: '认证过期', details: ['X-Auth-Key 已失效；请双击“重新授权.bat”更新。'] });
      throw new Error('认证已过期，请运行“重新授权.bat”。');
    }
  } catch (error) {
    if (!(error instanceof RateLimitError)) throw error;
    const detail = startRateLimitCooldown(state, error.message);
    counts.failed = 1;
    details.push(detail);
    writeStatus({ result: '部分失败', details, counts });
    log(detail);
    process.exitCode = 2;
    return;
  }
  if (isWeMPRss(config)) {
    try {
      const added = await syncWeMPRssSubscriptions(config);
      if (added || skipProviderRefresh) log('WeRSS 订阅刚完成首次同步，等待其内部抓取队列完成后再读取文章。');
      else await refreshWeMPRssSubscriptions(config, state);
      await sleep(2500);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      counts.failed = 1;
      details.push(`WeRSS：${message}`);
      writeStatus({ result: '等待 WeRSS 授权', details, counts });
      log(`WeRSS 同步失败｜${message}`);
      process.exitCode = 2;
      return;
    }
  }
  const provider = isWeMPRss(config) ? 'we-mp-rss' : isWeweRss(config) ? 'wewe-rss' : 'mptext-api';
  if (state.article_provider !== provider) {
    state.account_ids = {};
    state.article_provider = provider;
    log(`抓取通道已切换为 ${provider}，已重置公众号 ID 缓存。`);
  }
  const seen = new Set(state.seen || []);
  await initializeArticleStorage();
  const earliest = Date.now() - (config.backfill_days || 7) * 86400000;
  for (const source of sources) {
    try {
      const cachedId = state.account_ids[source.name];
      const resolved = await resolveAccount(config.base_url, { ...source, fakeid: source.fakeid || cachedId }, auth.auth_key, config);
      state.account_ids[source.name] = resolved.fakeid;
      const articles = await fetchArticleList(config.base_url, resolved.fakeid, auth.auth_key, 0, config);
      const candidates = articles.filter(article => article.link && !seen.has(article.link) && Number(article.create_time || article.update_time || 0) * 1000 >= earliest).reverse();
      for (const article of candidates) {
        try {
          let body;
          try {
            body = await fetchTrackedArticleBody(article, config);
          } catch (error) {
            body = fallbackBody(article, error);
          }
          const title = cleanTitle(article.title);
          const corpus = `${title}\n${article.digest || ''}\n${body}`;
          const decision = source.track === 'AI'
            ? { keep: true, score: 10, hits: matching(corpus, ['AI', '人工智能', '大模型', '教育', '学习', '智能体']), grade: 'B 存参考资料' }
            : classifyPolicy(title, article.digest || '', body, rules);
          if (!decision.keep) { counts.filtered++; seen.add(article.link); continue; }
          const id = crypto.createHash('sha256').update(article.link).digest('hex').slice(0, 12);
          const record = capturedArticle({
            id, type: source.track, source: source.name, article, body, decision,
            published: dateShanghai(Number(article.create_time || Date.now() / 1000) * 1000), captured: nowShanghai(),
          });
          if (await upsertArticle(record)) {
            if (source.track === 'AI') counts.ai++; else counts.policy++;
            log(`已保存至 AIPARK 数据库 [${source.track}] ${source.name}｜${cleanTitle(article.title)}`);
          }
          seen.add(article.link);
          await sleep(500);
        } catch (error) {
          counts.failed++; details.push(`${source.name}《${cleanTitle(article.title)}》：${error.message}`); log(`失败 ${source.name}｜${cleanTitle(article.title)}｜${error.message}`);
        }
      }
      log(`检查完成 ${source.name}：发现 ${candidates.length} 篇未处理文章`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof RateLimitError) {
        const detail = startRateLimitCooldown(state, message);
        counts.failed = 1;
        details.push(detail);
        writeStatus({ result: '部分失败', details, counts });
        log(detail);
        process.exitCode = 2;
        return;
      }
      counts.failed++; details.push(`${source.name}：${message}`); log(`账号检查失败 ${source.name}｜${message}`);
    } finally {
      state.seen = [...seen].slice(-5000);
      state.last_check = new Date().toISOString();
      saveJson(statePath, state);
    }
  }
  state.seen = [...seen].slice(-5000); state.last_check = new Date().toISOString(); saveJson(statePath, state);
  const result = counts.failed ? '部分失败' : authNotice ? '即将过期' : '运行正常';
  writeStatus({ result, details, counts });
  log(`本轮完成：AI ${counts.ai}，政策 ${counts.policy}，过滤 ${counts.filtered}，失败 ${counts.failed}`);
  if (counts.failed) process.exitCode = 2;
}

try {
  if (['check', 'refresh-and-check', 'yangfan-history'].includes(command)) acquireRunLock();
  if (command === 'setup') await setup();
  else if (command === 'reauth') await reauthorize();
  else if (command === 'check') await check();
  else if (command === 'sync-sources') {
    await syncSourcesFromDashboard();
    await syncProviderSubscriptions(loadJson(configPath));
  }
  else if (command === 'refresh-and-check') {
    await syncSourcesFromDashboard();
    const config = loadJson(configPath);
    const added = await syncProviderSubscriptions(config);
    if (!added) await refreshProviderSubscriptions(config);
    await check({ syncDashboard: false, skipProviderRefresh: Boolean(added) });
  }
  else if (command === 'yangfan-history') await fetchYangfanHistory();
  else if (command === 'publish') await publishDashboardSnapshot();
  else if (command === 'status') console.log(fs.existsSync(statusPath) ? fs.readFileSync(statusPath, 'utf8') : '尚无运行状态。');
  else throw new Error(`未知命令：${command}`);
} catch (error) {
  console.error(`\n运行失败：${error.message}`);
  process.exitCode = 1;
} finally {
  if (ownsRunLock && (command === 'check' || command === 'yangfan-history')) await publishDashboardSnapshot();
  await closeArticleStorage();
  releaseRunLock();
}
